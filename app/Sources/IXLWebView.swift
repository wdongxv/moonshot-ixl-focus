//
//  IXLWebView.swift
//  探月 IXL 专注模式
//
//  WKWebView 容器：打开 IXL 首页，并在 document_start 注入
//  - injected/inject_main.js（.page 主世界：包装页面自身 fetch/XHR）
//  - content/content.js（.defaultClient 隔离世界：DOM 改造与答对计数）
//  - content/content.css + content/extension.css（以 <style> 注入）
//
//  两个世界通过 window.postMessage（tag: ixl-cute-hook）通信，
//  与原 Safari Web Extension 的运行模型一致，但无需 bootstrap 脚本绕行。
//

import SwiftUI
import WebKit

enum IXLInjector {
    /// IXL 入口；未登录时 content.js 会自行 location.replace('/signin')。
    static let homeURL = URL(string: "https://www.ixl.com/")!

    static func makeConfiguration() -> WKWebViewConfiguration {
        let configuration = WKWebViewConfiguration()
        let controller = WKUserContentController()

        // 1. CSS（document_start，隔离世界；样式对共享 DOM 立即生效）
        for cssPath in ["content/content.css", "content/extension.css"] {
            if let css = loadBundleText(path: cssPath) {
                let script = WKUserScript(
                    source: styleInjectionScript(css: css),
                    injectionTime: .atDocumentStart,
                    forMainFrameOnly: true,
                    in: .defaultClient
                )
                controller.addUserScript(script)
            } else {
                NSLog("[IXL] 缺失样式资源：\(cssPath)")
            }
        }

        // 2. 主世界脚本：直接以 .page 世界注入，原生 WKWebView 支持，
        //    不再需要 Safari 扩展里的 bootstrap <script> 方案。
        if let hook = loadBundleText(path: "injected/inject_main.js") {
            controller.addUserScript(
                WKUserScript(
                    source: hook,
                    injectionTime: .atDocumentStart,
                    forMainFrameOnly: true,
                    in: .page
                )
            )
        } else {
            NSLog("[IXL] 缺失主世界脚本：injected/inject_main.js")
        }

        // 3. 隔离世界业务脚本
        if let content = loadBundleText(path: "content/content.js") {
            controller.addUserScript(
                WKUserScript(
                    source: content,
                    injectionTime: .atDocumentStart,
                    forMainFrameOnly: true,
                    in: .defaultClient
                )
            )
        } else {
            NSLog("[IXL] 缺失业务脚本：content/content.js")
        }

        configuration.userContentController = controller
        return configuration
    }

    static func makeWebView() -> WKWebView {
        let webView = WKWebView(frame: .zero, configuration: makeConfiguration())
        webView.navigationDelegate = NavigationCoordinator.shared
        webView.uiDelegate = NavigationCoordinator.shared
        webView.allowsBackForwardNavigationGestures = true
        webView.load(URLRequest(url: homeURL))
        return webView
    }

    // MARK: - Bundle 资源读取

    /// 读取蓝色文件夹引用中的文本资源（保留 content/、injected/ 子目录结构）。
    private static func loadBundleText(path: String) -> String? {
        let url = URL(fileURLWithPath: path)
        let directory = url.deletingLastPathComponent().path
        let fileName = url.deletingPathExtension().lastPathComponent
        let ext = url.pathExtension
        guard let resourceURL = Bundle.main.url(
            forResource: fileName,
            withExtension: ext,
            subdirectory: directory
        ) else {
            return nil
        }
        return try? String(contentsOf: resourceURL, encoding: .utf8)
    }

    /// 把 CSS 文本安全编码成 JS 字符串后包进 <style> 注入脚本。
    private static func styleInjectionScript(css: String) -> String {
        // JSONEncoder 允许直接编码字符串，产出带引号的合法 JS 字符串字面量；
        // 不能用 JSONSerialization，它要求顶层对象是数组/字典。
        let encoded: String
        if let data = try? JSONEncoder().encode(css),
           let json = String(data: data, encoding: .utf8) {
            encoded = json
        } else {
            encoded = "\"\""
        }
        return """
        (function () {
          var s = document.createElement('style');
          s.textContent = \(encoded);
          (document.head || document.documentElement).appendChild(s);
        })();
        """
    }
}

/// 处理 target="_blank" 等需要新窗口的导航：在当前 WebView 内打开，避免点击无反应。
final class NavigationCoordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
    static let shared = NavigationCoordinator()

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url {
            webView.load(URLRequest(url: url))
        }
        return nil
    }
}

// MARK: - 跨平台 SwiftUI 封装

#if os(iOS)
import UIKit

struct IXLWebViewContainer: UIViewRepresentable {
    func makeUIView(context: Context) -> WKWebView {
        IXLInjector.makeWebView()
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

#elseif os(macOS)
import AppKit

struct IXLWebViewContainer: NSViewRepresentable {
    func makeNSView(context: Context) -> WKWebView {
        IXLInjector.makeWebView()
    }

    func updateNSView(_ nsView: WKWebView, context: Context) {}
}
#endif
