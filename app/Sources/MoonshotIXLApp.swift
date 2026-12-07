//
//  MoonshotIXLApp.swift
//  探月 IXL 专注模式 — 原生 WKWebView 容器（iOS / macOS 共享）
//

import SwiftUI

@main
struct MoonshotIXLApp: App {
    var body: some Scene {
        WindowGroup {
            IXLWebViewContainer()
        }
    }
}
