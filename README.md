# 探月 IXL 专注模式（WKWebView 原生 App，macOS + iOS）

面向探月学校全体同学的 IXL 专注模式 + 糖果屋皮肤。
App 用 WKWebView 打开 IXL Dashboard。孩子在 App 内做 IXL 原题，答案由 IXL 判定。
每轮默认 10 题，可提前结束。练习中隐藏分数和逐题反馈，结算只显示已答、答对、答错的题数。

> 历史：本项目最初是 Safari Web Extension（converter 双平台 App），因 Xcode Cloud 签名链
> 冗长而改为原生 WKWebView 容器。Safari 扩展相关文件（manifest、bootstrap、.appex 工程）
已移除。

## 目录结构

```
ixl-inject/
├── inject/                   注入资源
│   ├── content.js            隔离世界：登录、Dashboard、任务弹窗与练习页逻辑
│   ├── content.css           糖果屋皮肤
│   └── extension.css         专注模式与本轮结算样式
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
| `inject/content.js` | .defaultClient 隔离世界 | 登录态、Dashboard 精简、任务日期、练习弹窗与本轮结算 |

- 首页固定加载 `https://www.ixl.com/dashboard`；未登录时保留主页面并显示登录按钮。
- 登录按钮通过 `target="_blank"` 打开独立登录窗口，不会替换主 Dashboard。

## 注入代码运行逻辑

### 1. 登录与首页

`content.js` 在 `document_start` 执行，通过用户菜单和 IXL 自带的 Sign in 按钮判断登录态：

- 未登录时隐藏页面中的其他可见元素，只显示居中的“登录 IXL”按钮。
- 点击登录按钮使用 `window.open('/signin', '_blank')` 打开独立登录窗口；每次使用新的
  `_blank` 上下文，避免关闭登录窗口后第二次无法打开。
- 登录页首次渲染 `Remember` 复选框时自动勾选一次；之后尊重用户手动取消，不会反复强制勾选。
- 已登录时移除登录遮罩。App 的首页始终为 `https://www.ixl.com/dashboard`。

### 2. Dashboard 老师任务

Dashboard 加载后，`focusDashboard()` 将页面限制为原生 `From your teacher` 面板：

- 隐藏问候语、学习计划、评估、学习统计、其他两个技能标签以及站点导航和页脚。
- 原生老师任务列表铺满整个窗口，列表自身保持滚动和原有点击行为。
- 隐藏任务卡上的 SmartScore。
- 从同源只读接口
  `/dashboard/student/api/suggestions?userId=<uid>` 获取 `suggestedDate`，按 skill ID
  匹配原生任务卡，在卡片中插入中文“布置于 YYYY年M月D日”标签。
- IXL 重渲染任务卡后，App 会补上布置日期。
- App 每秒检查一次 Dashboard：若老师任务面板缺失，或任务卡持续不可见且没有合法的
  “暂无任务”提示，连续 8 秒后通过 `dashboardHealth` 消息通知原生容器。iOS/macOS
  在 WKWebView 上方显示真正的原生“刷新首页”按钮；任务恢复后自动隐藏，点击后调用
  `WKWebView.reload()`。

### 3. 独立任务窗口

在 Dashboard 捕获老师任务链接的点击事件，阻止主页面直接跳转，然后通过
`window.open(link.href, '_blank')` 打开约 `1200×900` 的独立任务窗口。因此做题期间
Dashboard 保持原样。

### 4. 练习页专注模式

进入数学、英语、科学、社会学或其他 IXL practice 页面后：

- 隐藏 SmartScore、计时、已答题数、逐题反馈和庆祝提示。IXL 照常判题、调整难度并记录学习进度。
- 结合 IXL 已答题数和原生反馈记录本轮每道题。遇到 IXL 的错题回顾时，App 使用原生继续按钮进入下一题。
- 每轮默认 10 题，答满自动结算，也可以点击「结束练习」提前结算。结果只显示已答、答对、答错，点击「返回任务」刷新 Dashboard。
- 每次打开或重新加载练习页时开始新的一轮。若某类题型的判题反馈未被识别，提前结束时会提示统计缺失。

### 5. 页面更新

- 监测 IXL 的页面更新来补上任务日期、读取判题反馈，并用 URL 轮询处理页面跳转。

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
- macOS target 通过 `app/Mac.entitlements`（`CODE_SIGN_ENTITLEMENTS`）启用
  App Sandbox（`com.apple.security.app-sandbox=true`，Mac App Store / TestFlight
  强制要求）与出站网络（`com.apple.security.network.client=true`，WKWebView 加载
  IXL 远程页面必需，缺失会整页白屏）。无需文件/下载类权限：注入资源随 bundle
  分发，cookie/缓存由 `WKWebsiteDataStore` 写入 App 容器自动允许。iOS target 不加
  该文件——iOS 沙盒由系统强制，无此 entitlement 项。改工程配置后记得 `xcodegen generate`。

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
