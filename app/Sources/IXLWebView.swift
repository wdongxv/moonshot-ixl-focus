//
//  IXLWebView.swift
//  探月 IXL 专注模式
//
//  WKWebView 容器：打开 IXL 首页，并在 document_start 注入 inject/ 下的资源：
//  - inject/content.js（隔离世界：专注界面与本轮统计）
//  - inject/content.css + inject/extension.css（以 <style> 注入）
//

import SwiftUI
import WebKit

enum IXLInjector {
    /// App 首页始终从学生 Dashboard 开始；未登录时由页面内按钮另开登录窗口。
    static let homeURL = URL(string: "https://www.ixl.com/dashboard")!

    static func makeConfiguration() -> WKWebViewConfiguration {
        let configuration = WKWebViewConfiguration()
        let controller = WKUserContentController()
        controller.add(
            NavigationCoordinator.shared,
            contentWorld: .defaultClient,
            name: "dashboardHealth"
        )

        // 1. CSS（document_start，隔离世界；样式对共享 DOM 立即生效）
        for cssPath in ["inject/content.css", "inject/extension.css"] {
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

        // 2. 隔离世界业务脚本
        if let content = loadBundleText(path: "inject/content.js") {
            controller.addUserScript(
                WKUserScript(
                    source: content,
                    injectionTime: .atDocumentStart,
                    forMainFrameOnly: true,
                    in: .defaultClient
                )
            )
        } else {
            NSLog("[IXL] 缺失业务脚本：inject/content.js")
        }

        configuration.userContentController = controller
        return configuration
    }

    static func makeWebView() -> WKWebView {
        let webView = WKWebView(frame: .zero, configuration: makeConfiguration())
        webView.navigationDelegate = NavigationCoordinator.shared
        webView.uiDelegate = NavigationCoordinator.shared
        NavigationCoordinator.shared.registerMainWebView(webView)
        webView.allowsBackForwardNavigationGestures = true
        webView.load(URLRequest(url: homeURL))
        return webView
    }

    // MARK: - Bundle 资源读取

    /// 读取蓝色文件夹引用中的文本资源（inject/ 平铺在 bundle 内）。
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

/// 处理 target="_blank" 等需要新窗口的导航：使用独立窗口展示，保留主 Dashboard。
final class NavigationCoordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    static let shared = NavigationCoordinator()

    private weak var mainWebView: WKWebView?
#if os(iOS)
    private var popupController: UIViewController?
    private var refreshButton: UIButton?
#elseif os(macOS)
    private var popupWindow: NSWindow?
    private var refreshButton: NSButton?
#endif

    func registerMainWebView(_ webView: WKWebView) {
        mainWebView = webView
        installRefreshButton(on: webView)
    }

    private func installRefreshButton(on webView: WKWebView) {
#if os(iOS)
        let button = UIButton(type: .system)
        var configuration = UIButton.Configuration.filled()
        configuration.title = "刷新首页"
        configuration.buttonSize = .large
        configuration.cornerStyle = .large
        button.configuration = configuration
        button.accessibilityLabel = "首页加载失败，点击刷新"
        button.translatesAutoresizingMaskIntoConstraints = false
        button.isHidden = true
        button.addTarget(self, action: #selector(refreshDashboard), for: .touchUpInside)
        webView.addSubview(button)
        NSLayoutConstraint.activate([
            button.centerXAnchor.constraint(equalTo: webView.centerXAnchor),
            button.centerYAnchor.constraint(equalTo: webView.centerYAnchor),
        ])
        refreshButton = button
#elseif os(macOS)
        let button = NSButton(title: "刷新首页", target: self, action: #selector(refreshDashboard))
        button.bezelStyle = .rounded
        button.controlSize = .large
        button.translatesAutoresizingMaskIntoConstraints = false
        button.isHidden = true
        webView.addSubview(button)
        NSLayoutConstraint.activate([
            button.centerXAnchor.constraint(equalTo: webView.centerXAnchor),
            button.centerYAnchor.constraint(equalTo: webView.centerYAnchor),
        ])
        refreshButton = button
#endif
    }

    @objc private func refreshDashboard() {
        refreshButton?.isHidden = true
        mainWebView?.reload()
    }

    private func setRefreshButtonVisible(_ visible: Bool) {
        DispatchQueue.main.async { [weak self] in
            self?.refreshButton?.isHidden = !visible
        }
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard message.name == "dashboardHealth",
              message.webView === mainWebView,
              let state = message.body as? String else { return }
        setRefreshButtonVisible(state == "failed")
    }

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        let popup = WKWebView(frame: .zero, configuration: configuration)
        popup.navigationDelegate = self
        popup.uiDelegate = self

#if os(iOS)
        let controller = UIViewController()
        popup.translatesAutoresizingMaskIntoConstraints = false
        controller.view.addSubview(popup)
        NSLayoutConstraint.activate([
            popup.leadingAnchor.constraint(equalTo: controller.view.leadingAnchor),
            popup.trailingAnchor.constraint(equalTo: controller.view.trailingAnchor),
            popup.topAnchor.constraint(equalTo: controller.view.topAnchor),
            popup.bottomAnchor.constraint(equalTo: controller.view.bottomAnchor),
        ])
        controller.modalPresentationStyle = .pageSheet
        controller.isModalInPresentation = true
        popupController = controller
        let scene = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }
        let presenter = scene?.windows.first(where: { $0.isKeyWindow })?.rootViewController
        presenter?.present(controller, animated: true)
#elseif os(macOS)
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 760, height: 720),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        // The coordinator owns the window under ARC, including while AppKit closes it.
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.title = navigationAction.request.url?.path.hasPrefix("/signin") == true ? "登录 IXL" : "IXL 专注练习"
        window.contentView = popup
        window.center()
        window.makeKeyAndOrderFront(nil)
        popupWindow = window
#endif

        return popup
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView !== mainWebView,
              webView.url?.path.hasPrefix("/dashboard") == true else { return }

#if os(macOS)
        guard popupWindow?.contentView === webView else { return }
#endif
        mainWebView?.load(URLRequest(url: IXLInjector.homeURL))
#if os(iOS)
        popupController?.dismiss(animated: true)
        popupController = nil
#elseif os(macOS)
        popupWindow?.close()
#endif
    }
}

#if os(macOS)
extension NavigationCoordinator: NSWindowDelegate {
    func windowWillClose(_ notification: Notification) {
        if let window = notification.object as? NSWindow, popupWindow === window {
            popupWindow = nil
        }
    }
}
#endif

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
