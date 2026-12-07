# 探月 IXL 专注模式（Safari Web Extension，macOS + iOS）

给 Susie 用的 IXL 儿童专注模式 + 糖果屋皮肤，打包成 macOS / iOS 双平台 Safari 扩展 App。
纯前端实现，不收集任何数据，不拦截/修改业务请求，服务端 SmartScore 照常计分。

## 目录结构

```
ixl-inject/
├── extension/                  Web Extension 源码（改注入逻辑主要动这里）
│   ├── manifest.json           Manifest V3，匹配 *://*.ixl.com/*
│   ├── content/
│   │   ├── bootstrap.js        ISOLATED/document_start：用 <script> 注入主世界脚本
│   │   ├── content.js          ISOLATED：专注模式（跳登录/精简 Dashboard/隐藏分数/答对计数 pill）
│   │   ├── content.css         糖果屋皮肤
│   │   └── extension.css       隐藏 SmartScore + pill 样式
│   ├── injected/
│   │   └── inject_main.js      MAIN 世界：只读包装 fetch/XHR，广播答题正确性
│   └── icons/                  icon16 / icon48 / icon128
├── tools/make_icons.py         备用图标生成脚本（纯标准库；当前图标沿用源扩展）
└── app/探月 IXL 专注模式/     converter 生成的 Xcode 工程（--copy-resources，勿手改）
```

## 双层注入与 Safari 兼容要点

- `inject_main.js` 必须运行在页面**主世界（MAIN world）**才能包装页面自身的 `fetch`/`XHR`。
- Safari 的 `safari-web-extension-converter` **不支持 manifest 的 `"world": "MAIN"` 键**（会告警并把脚本丢进 ISOLATED，导致钩子失效）。
- 因此采用标准兼容方案：`content/bootstrap.js` 在 `document_start` 用
  `chrome.runtime.getURL('injected/inject_main.js')` 建 `<script>` 标签注入主世界，
  并在 `web_accessible_resources` 中放行该文件。
- `content.js` 保持 ISOLATED 世界不变，两个世界通过 `window.postMessage`（tag `ixl-cute-hook`）通信。

## 功能（来自 ixl-cute-extension，已实测）

- 未登录自动跳 `/signin`
- Dashboard 只显示老师布置的任务卡
- 做题页隐藏 SmartScore / 扣分（仅视觉层，DOM 不删，老师端分数不变）
- 右上角答对计数 pill（按 pesId 分会话存 sessionStorage，key `ixl-cute-counter-v1`）
- 糖果屋皮肤（导航/按钮/题卡/技能树/滚动条等圆角柔色化）
- MutationObserver + 1 秒 URL 轮询兼容 IXL 的 SPA 路由

## 修改扩展后重新生成工程

扩展文件是 `--copy-resources` 复制进 Xcode 工程的副本，改完 `extension/` 必须重跑：

```bash
cd /Users/dxw/Documents/Projects/ixl-inject
xcrun safari-web-extension-converter extension \
  --project-location "$PWD/app" \
  --app-name "探月 IXL 专注模式" \
  --bundle-identifier cn.moonshotacademy.ixlinject \
  --swift --copy-resources --no-open --no-prompt --force
```

## 编译验证（已通过）

```bash
PROJ="app/探月 IXL 专注模式/探月 IXL 专注模式.xcodeproj"
xcodebuild -project "$PROJ" -scheme "探月 IXL 专注模式 (macOS)" \
  -configuration Debug -destination 'generic/platform=macOS' CODE_SIGNING_ALLOWED=NO build
xcodebuild -project "$PROJ" -scheme "探月 IXL 专注模式 (iOS)" \
  -configuration Debug -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO build
```

两个 scheme 均 **BUILD SUCCEEDED**，converter 零警告，`.appex` 内 9 个资源齐全。

## 本机调试启用

- macOS：Xcode 运行 App → Safari → 设置 → 开发者 → 允许未签名扩展 → 勾选 探月 IXL 专注模式
- iOS：真机需配签名团队；设置 → Safari → 扩展 → 启用
- 上架/真机分发需要 Apple Developer 账号并在 Xcode 配置 Signing Team。
