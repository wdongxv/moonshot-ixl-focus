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
│   ├── content.js            隔离世界：专注模式（登录入口/精简 Dashboard/隐藏分数/答对计数 pill）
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
| `inject/content.js` | .defaultClient 隔离世界 | DOM 改造、登录跳转、答对计数 pill |

- 原生 WKWebView 的 `WKUserScript(…, in: .page)` 可以直接进主世界，
  **不再需要 Safari 扩展时代的 bootstrap `<script>` 绕行**。
- 两个世界仍通过 `window.postMessage`（tag `ixl-cute-hook`）通信，JS 业务逻辑零改动。
- 首页固定加载 `https://www.ixl.com/dashboard`；未登录时保留主页面并显示登录按钮。
- 登录按钮通过 `target="_blank"` 打开独立登录窗口，不会替换主 Dashboard。

## 功能

- 未登录显示登录按钮，点击后打开独立 `/signin` 登录页
- Dashboard 只显示老师布置的任务卡
- 做题页隐藏 SmartScore / 扣分（仅视觉层，DOM 不删，老师端分数不变）
- 右上角答对计数 pill（按 pesId 分会话存 sessionStorage，key `ixl-cute-counter-v1`）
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
