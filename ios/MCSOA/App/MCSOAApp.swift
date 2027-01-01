import SwiftUI
import WebKit

@main
struct MCSOAApp: App {
    @StateObject private var updater = UpdateManager()
    @StateObject private var nodeRunner = NodeRunner()
    @StateObject private var keepAlive = BackgroundKeepAlive()

    private let bridgeServer = LocalBridgeServer()

    var body: some Scene {
        WindowGroup {
            RootContentView(
                updater: updater,
                nodeRunner: nodeRunner,
                keepAlive: keepAlive,
                bridgeServer: bridgeServer
            )
            .preferredColorScheme(.dark)
        }
    }
}

struct RootContentView: View {
    @ObservedObject var updater: UpdateManager
    @ObservedObject var nodeRunner: NodeRunner
    @ObservedObject var keepAlive: BackgroundKeepAlive
    let bridgeServer: LocalBridgeServer

    @State private var webViewReady = false
    @State private var webViewReloadToken = UUID()
    @State private var jitEnabled = mcsoa_is_jit_enabled()
    @State private var isTrollStore = mcsoa_is_trollstore()
    @State private var maxRamMb = JetsamGuard.recommendedMaxRamMb()
    @State private var showSettingsSheet = false
    @State private var showRestartNotice = false

    var body: some View {
        ZStack {
            Color(red: 0.05, green: 0.06, blue: 0.08).ignoresSafeArea()

            if webViewReady {
                VStack(spacing: 0) {
                    topStatusStrip
                    MCSOAWebView(url: URL(string: "http://127.0.0.1:3000/server")!)
                        .id(webViewReloadToken)
                        .ignoresSafeArea(edges: .bottom)
                }
            } else {
                setupOverlay
            }
        }
        .sheet(isPresented: $showSettingsSheet) {
            iOSControlSheet(
                jitEnabled: jitEnabled,
                isTrollStore: isTrollStore,
                maxRamMb: maxRamMb,
                keepAlive: keepAlive,
                updater: updater,
                onApplyCoreUpdate: applyPendingCoreUpdate
            )
        }
        .alert("Update installed", isPresented: $showRestartNotice) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("Close MCSOA completely and open it again to start using the new version.")
        }
        .task {
            await bootstrap()
        }
    }

    private var topStatusStrip: some View {
        HStack(spacing: 10) {
            Circle()
                .fill(jitEnabled ? Color.green : Color.orange)
                .frame(width: 8, height: 8)
            Text(jitEnabled ? "JIT Active" : "No JIT")
                .font(.caption.weight(.semibold))
                .foregroundColor(jitEnabled ? .green : .orange)

            Text("·")
                .foregroundColor(.gray)

            Text("Max \(maxRamMb) MB")
                .font(.caption.monospacedDigit())
                .foregroundColor(.gray)

            if keepAlive.isEnabled {
                Text("· BG Active")
                    .font(.caption.weight(.semibold))
                    .foregroundColor(.cyan)
            }

            Spacer()

            if updater.pendingCoreUpdate != nil || updater.pendingAppUpdate != nil {
                Button("Update") {
                    showSettingsSheet = true
                }
                .font(.caption.weight(.bold))
                .padding(.horizontal, 10)
                .padding(.vertical, 4)
                .background(Color.green)
                .foregroundColor(.black)
                .clipShape(Capsule())
            }

            Button {
                jitEnabled = mcsoa_is_jit_enabled()
                maxRamMb = JetsamGuard.recommendedMaxRamMb()
                showSettingsSheet = true
            } label: {
                Image(systemName: "slider.horizontal.3")
                    .font(.subheadline)
                    .foregroundColor(.white)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .background(Color(red: 0.08, green: 0.10, blue: 0.13))
    }

    private var setupOverlay: some View {
        VStack(spacing: 18) {
            Image(systemName: "server.rack")
                .font(.system(size: 52, weight: .bold))
                .foregroundColor(Color(red: 0.15, green: 0.72, blue: 0.20))

            Text("MCSOA for iOS")
                .font(.title.bold())
                .foregroundColor(.white)

            Text(updater.statusMessage)
                .font(.subheadline)
                .foregroundColor(.gray)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 28)

            if updater.isBusy {
                ProgressView(value: updater.progress)
                    .tint(Color(red: 0.15, green: 0.72, blue: 0.20))
                    .frame(maxWidth: 260)
            } else {
                ProgressView()
                    .tint(.green)
            }

            if let err = updater.lastError {
                Text(err)
                    .font(.caption)
                    .foregroundColor(.red)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 24)
                Button("Retry") {
                    Task { await bootstrap() }
                }
                .buttonStyle(.borderedProminent)
                .tint(.green)
            }
        }
    }

    private func bootstrap() async {
        jitEnabled = mcsoa_is_jit_enabled()
        isTrollStore = mcsoa_is_trollstore()
        maxRamMb = JetsamGuard.recommendedMaxRamMb()

        bridgeServer.start(port: 3001, maxRamMb: maxRamMb, allowMultiJvm: isTrollStore)

        // Ensure mcsoa-core.tar.gz is installed on first launch
        if !updater.isCoreInstalled {
            _ = await updater.checkAndSyncCoreIfNeeded(runningServersCount: 0)
        }

        guard updater.isCoreInstalled else { return }

        // Core versions before this file existed do not send the token yet
        let helper = updater.mcsoaRootURL.appendingPathComponent("backend/dist/iosBridge.js").path
        bridgeServer.requiresToken = FileManager.default.fileExists(atPath: helper)
        nodeRunner.start(mcsoaRoot: updater.mcsoaRootURL, maxRamMb: maxRamMb)
        let ok = await nodeRunner.waitUntilHealthy(timeoutSeconds: 25)
        if ok {
            webViewReady = true
            // Non-blocking OTA check once running
            Task {
                let health = await nodeRunner.fetchHealth()
                _ = await updater.checkAndSyncCoreIfNeeded(runningServersCount: health?.runningServers ?? 0)
            }
        } else {
            updater.lastError = "MCSOA backend did not respond on port 3000."
        }
    }

    private func applyPendingCoreUpdate() {
        guard let manifest = updater.pendingCoreUpdate else { return }
        Task {
            let health = await nodeRunner.fetchHealth()
            if (health?.runningServers ?? 0) > 0 {
                updater.lastError = "Stop active Minecraft servers before applying the core update."
                return
            }
            do {
                try await updater.downloadAndInstallCore(manifest: manifest)
                // The embedded Node.js runs until the app ends, so the new version needs a restart
                showSettingsSheet = false
                showRestartNotice = true
            } catch {
                updater.lastError = error.localizedDescription
            }
        }
    }
}

struct iOSControlSheet: View {
    let jitEnabled: Bool
    let isTrollStore: Bool
    let maxRamMb: Int
    @ObservedObject var keepAlive: BackgroundKeepAlive
    @ObservedObject var updater: UpdateManager
    let onApplyCoreUpdate: () -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationView {
            List {
                Section("Runtime & JIT") {
                    HStack {
                        Text("JIT Acceleration (CS_DEBUGGED)")
                        Spacer()
                        Text(jitEnabled ? "Enabled" : "Disabled")
                            .foregroundColor(jitEnabled ? .green : .orange)
                            .bold()
                    }
                    HStack {
                        Text("Install Environment")
                        Spacer()
                        Text(isTrollStore ? "TrollStore" : "AltStore / SideStore")
                            .foregroundColor(.secondary)
                    }
                    HStack {
                        Text("Safe RAM Limit (Jetsam)")
                        Spacer()
                        Text("\(maxRamMb) MB")
                            .foregroundColor(.secondary)
                    }
                    if !jitEnabled && !isTrollStore {
                        Button("Enable JIT via StikDebug") {
                            if let url = URL(string: "stikdebug://enable-jit?bundleId=com.samanbeer.mcsoa") {
                                UIApplication.shared.open(url)
                            }
                        }
                        .foregroundColor(.green)
                    }
                }

                Section("Background Keep-Alive") {
                    Toggle("Keep Server Alive in Background", isOn: Binding(
                        get: { keepAlive.isEnabled },
                        set: { keepAlive.setEnabled($0) }
                    ))
                    Text("Uses silent AVAudioSession playback so iOS does not suspend your Minecraft server when switching apps.")
                        .font(.caption)
                        .foregroundColor(.secondary)
                }

                if let core = updater.pendingCoreUpdate {
                    Section("MCSOA Core Update (OTA)") {
                        Text("New Core: \(core.coreVersion)").bold()
                        if let notes = core.coreChangelog, !notes.isEmpty {
                            Text(notes).font(.caption).foregroundColor(.secondary)
                        }
                        Button("Install Core Update Now") {
                            onApplyCoreUpdate()
                            dismiss()
                        }
                        .foregroundColor(.green)
                    }
                }

                if let appUpd = updater.pendingAppUpdate {
                    Section("Native iOS App Update") {
                        Text("New App Version: \(appUpd.ipaVersion ?? "Latest")").bold()
                        if isTrollStore {
                            Button("Update in TrollStore") {
                                updater.openTrollStoreUpdate()
                            }
                            .foregroundColor(.green)
                        } else {
                            Text("Open AltStore / SideStore → Updates tab to update MCSOA in one tap.")
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                    }
                }
            }
            .navigationTitle("MCSOA iOS")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }
}

struct MCSOAWebView: UIViewRepresentable {
    let url: URL

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 0.05, green: 0.06, blue: 0.08, alpha: 1)
        webView.scrollView.bounces = true
        let cookie = HTTPCookie(properties: [
            .name: "mc_local",
            .value: LocalSecrets.panel,
            .domain: url.host ?? "127.0.0.1",
            .path: "/",
        ])
        let request = URLRequest(url: url)
        if let cookie = cookie {
            config.websiteDataStore.httpCookieStore.setCookie(cookie) { webView.load(request) }
        } else {
            webView.load(request)
        }
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(panel: url) }

    /// Keeps the panel in the app and opens every other link, such as the Minecraft EULA, in Safari.
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        private let panel: URL

        init(panel: URL) { self.panel = panel }

        private func isPanel(_ url: URL) -> Bool {
            url.scheme == panel.scheme && url.host == panel.host && url.port == panel.port
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let url = navigationAction.request.url,
                  navigationAction.navigationType == .linkActivated, !isPanel(url) else {
                decisionHandler(.allow)
                return
            }
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
        }

        // Links with target="_blank" ask for a new window, which the app does not have
        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            if let url = navigationAction.request.url {
                if isPanel(url) { webView.load(navigationAction.request) } else { UIApplication.shared.open(url) }
            }
            return nil
        }
    }
}
