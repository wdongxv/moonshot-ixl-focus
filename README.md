# 探月 IXL 专注模式（WKWebView 原生 App，macOS + iOS）

面向探月学校全体同学的 IXL 专注模式 + 糖果屋皮肤。
App 启动即用 WKWebView 打开 IXL Dashboard，并在页面加载前注入专注模式 JS/CSS。
纯前端注入，不收集任何数据，不拦截/修改业务请求，服务端 SmartScore 照常计分。

> 历史：本项目最初是 Safari Web Extension（converter 双平台 App），因 Xcode Cloud 签名链
> 冗长而改为原生 WKWebView 容器。Safari 扩展相关文件（manifest、bootstrap、.appex 工程）
已移除，注入脚本本身零改动复用。

## 目录结构

```
ixl-inject/
├── inject/                   注入资源（只放运行时必要的 4 个文件）
│   ├── content.js            隔离世界：登录、Dashboard、任务弹窗与练习页逻辑
│   ├── content.css           糖果屋皮肤
│   ├── extension.css         隐藏 SmartScore + pill 样式
│   └── inject_main.js        主世界：只读包装 fetch/XHR，广播答题正确性
├── app/
│   ├── project.yml           xcodegen 工程定义（改 target/配置动这里）
│   ├── Sources/              Swift 源码，iOS / macOS 两个 target 共享
│   │   ├── MoonshotIXLApp.swift
│   │   └── IXLWebView.swift  WKWebView 配置与注入逻辑
│   ├── Assets.xcassets/      iOS 图标（单张 1024，actool 派生全套尺寸）
│   ├── AppIcon.icns          macOS 图标（10 尺寸，由 iconutil 生成）
│   ├── Mac-Info.plist        macOS partial plist：仅声明 CFBundleIconFile
│   └── 探月 IXL 专注模式.xcodeproj   xcodegen 生成，已提交（Xcode Cloud 直接构建）
└── tools/make_app_icon.py    纯标准库图标生成器（iOS PNG + macOS icns）
```

## App 图标

两个平台同一套设计：满版 `#2563eb` 蓝底 + 白色「i」，无透明通道（圆角由系统裁，
App Store 拒收带 alpha 的图标）。`python3 tools/make_app_icon.py` 一键重新生成：

- **iOS**：`Assets.xcassets/AppIcon.appiconset` 放单张 1024 PNG，`actool` 自动派生
  全部尺寸（含 iPhone 120×120、iPad 152×152）并写入 `CFBundleIconName`，
  对应构建设置 `ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon`。
- **macOS**：Xcode 27 的 `actool` 已把 mac appiconset 视作 3D Icon Stack，
  经典槽位/single-size 写法都会报 `unassigned child`。因此 macOS 走经典
  `.icns` 路线（16–1024 共 10 个尺寸），配合 `Mac-Info.plist` 里的
  `CFBundleIconFile=AppIcon`；`GENERATE_INFOPLIST_FILE` 保持开启，片段自动合并。

## 注入架构

`IXLWebView.swift` 用 `WKUserContentController` 注册三个 `WKUserScript`，全部
`documentStart`、仅主 frame：

| 资源 | 世界 | 作用 |
|---|---|---|
| `inject/content.css` + `inject/extension.css` | defaultClient | 编码成 JS 字符串后建 `<style>` 注入，样式对共享 DOM 立即生效 |
| `inject/inject_main.js` | **.page 主世界** | 直接包装页面自身 `fetch`/`XMLHttpRequest` |
| `inject/content.js` | .defaultClient 隔离世界 | 登录态、Dashboard 精简、任务状态/日期、练习弹窗与完成逻辑 |

- 原生 WKWebView 的 `WKUserScript(…, in: .page)` 可以直接进主世界，
  **不再需要 Safari 扩展时代的 bootstrap `<script>` 绕行**。
- 两个世界仍通过 `window.postMessage`（tag `ixl-cute-hook`）通信，JS 业务逻辑零改动。
- 首页固定加载 `https://www.ixl.com/dashboard`；未登录时保留主页面并显示登录按钮。
- 登录按钮通过 `target="_blank"` 打开独立登录窗口，不会替换主 Dashboard。

## 注入代码运行逻辑

### 1. 登录与首页

`content.js` 在 `document_start` 执行，通过用户菜单和 IXL 自带的 Sign in 按钮判断登录态：

- 未登录时隐藏页面中的其他可见元素，只显示居中的“登录 IXL”按钮。
- 点击登录按钮使用 `window.open('/signin', '_blank')` 打开独立登录窗口；每次使用新的
  `_blank` 上下文，避免关闭登录窗口后第二次无法打开。
- 已登录时移除登录遮罩。App 的首页始终为 `https://www.ixl.com/dashboard`。

### 2. Dashboard 老师任务

Dashboard 加载后，`focusDashboard()` 将页面限制为原生 `From your teacher` 面板：

- 隐藏问候语、学习计划、评估、学习统计、其他两个技能标签以及站点导航和页脚。
- 原生老师任务列表铺满整个窗口，列表自身保持滚动和原有点击行为。
- 隐藏每张任务卡原始 SmartScore，但继续读取其文本用于状态判断：分数大于 `80`
  显示“✓ 已完成”，大于 `90` 优先显示“🌟 优秀作业”；`80` 和 `90` 本身不触发。
- 从同源只读接口
  `/dashboard/student/api/suggestions?userId=<uid>` 获取 `suggestedDate`，按 skill ID
  匹配原生任务卡，在卡片中插入中文“布置于 YYYY年M月D日”标签。
- 日期和状态注入均为幂等操作，React/IXL 重渲染后会自动补回，不会重复添加。

### 3. 独立任务窗口

在 Dashboard 捕获老师任务链接的点击事件，阻止主页面直接跳转，然后通过
`window.open(link.href, '_blank')` 打开约 `1200×900` 的独立任务窗口。因此做题期间
Dashboard 保持原样。

### 4. 练习页专注模式

进入数学、英语、科学、社会学或其他 IXL practice 页面后：

- 将答题区域扩展为全屏，隐藏站点导航、面包屑、页脚和其他非答题内容。
- 隐藏 SmartScore、计时、已答题数以及自定义答对题数 pill；这些元素只在视觉层隐藏，
  IXL 仍会正常记录和更新真实数据。
- 注入代码在隐藏状态下读取真实 SmartScore。分数严格大于 `90` 时，在右下角显示
  “完成 ✓”按钮。
- 点击“完成”先通过 `window.opener.location.reload()` 刷新原 Dashboard，再关闭任务窗口；
  如果 WebView 不允许脚本直接关闭，则回退到 `/dashboard`，由已有窗口导航逻辑收尾。

### 5. 更新与路由兼容

- `MutationObserver` 监听 IXL 动态渲染，持续补充任务日期、状态徽章和完成按钮。
- 1 秒 URL 轮询处理 IXL 的 SPA/整页混合导航，并重新执行对应页面模式。
- `inject_main.js` 在页面主世界只读包装 `fetch`/`XMLHttpRequest`，把练习响应中的判题结果
  通过 `window.postMessage` 广播给隔离世界；它不修改、重试或阻止任何请求。
- 旧的答对计数仍按 `pesId` 存在 `sessionStorage`（key `ixl-cute-counter-v1`）中，但练习页
  已按当前需求隐藏其 pill。

## 功能

- 未登录显示登录按钮，点击后打开独立 `/signin` 登录页
- Dashboard 全屏显示老师任务，补充布置日期及“已完成/优秀作业”状态
- 点击任务打开独立窗口，完成后刷新原 Dashboard
- 做题页全屏并隐藏 SmartScore、时间和已答题数（仅视觉层，老师端数据不变）
- SmartScore 大于 90 后显示“完成”按钮
- 糖果屋皮肤（导航/按钮/题卡/技能树/滚动条等圆角柔色化）
- MutationObserver + 1 秒 URL 轮询兼容 IXL 的 SPA 路由

## 修改资源后重新生成工程

`inject/` 以**蓝色文件夹引用**方式整体打包（bundle 内保持 `inject/` 目录），
改里面的 JS/CSS 不需要重新生成工程，下次构建自动带上。
只有改 target、scheme、签名、部署目标等工程配置时才需要：

```bash
cd app
xcodegen generate
```

## 签名与 App Store 合规

- Bundle ID 沿用 `cn.moonshotacademy.ixlinject`（App Store Connect 已有记录，直接复用），
  Team `SQBU8EUR5G`，自动签名，写在 `project.yml` 里。
- 出口合规 `ITSAppUsesNonExemptEncryption = false` 通过
  `INFOPLIST_KEY_ITSAppUsesNonExemptEncryption` 构建设置生成，
  不再需要 converter 时代的补丁脚本。本应用只用系统 HTTPS/TLS，属出口豁免。
- 两个平台 scheme 已共享（`xcshareddata/xcschemes`），Xcode Cloud 可直接选中。

## Xcode Cloud → TestFlight

1. Xcode → Report Navigator（⌘9）→ Cloud，分别给两个 scheme 建 workflow：
   `探月 IXL 专注模式 (iOS)`、`探月 IXL 专注模式 (macOS)`。
2. Start Conditions：Branch Changes → main。
3. Action 选 **Archive**（Build 不出包），再加 **Deploy to TestFlight**，
   Internal Testing 选 `App Store Connect Users` 组（免审核）。
4. 首次若 Archive 出 ad-hoc 签名包，是 Cloud 侧未授权：workflow 的 Signing 区点
   **Grant Access**，由 Account Holder/Admin 确认后 Cloud 自动生成分发证书。
5. 工程零第三方依赖，不需要 `ci_pre_xcodebuild.sh` / `ci_post_xcodebuild.sh`。

## 命令行编译验证

```bash
cd app
xcodebuild -project "探月 IXL 专注模式.xcodeproj" \
  -scheme "探月 IXL 专注模式 (iOS)" \
  -destination 'generic/platform=iOS Simulator' build
xcodebuild -project "探月 IXL 专注模式.xcodeproj" \
  -scheme "探月 IXL 专注模式 (macOS)" \
  -destination 'platform=macOS' build
```

两个 scheme 均 BUILD SUCCEEDED、零图标警告。产物核验：iOS .app 内含
`CFBundleIconName=AppIcon` 及派生的 120/152 PNG；macOS .app 的 Resources 内含
`AppIcon.icns`（10 尺寸）且 Info.plist 含 `CFBundleIconFile=AppIcon`。
