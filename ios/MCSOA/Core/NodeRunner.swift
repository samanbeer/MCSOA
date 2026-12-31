import Foundation

/// Runs the existing MCSOA Node.js backend (`backend/dist/index.js`) inside the iOS process
/// using `NodeMobile.xcframework` on a dedicated background thread.
final class NodeRunner: ObservableObject {
    @Published private(set) var isRunning: Bool = false
    @Published private(set) var isHealthy: Bool = false
    @Published private(set) var runningServersCount: Int = 0

    private var nodeThread: Thread?
    private let port: Int = 3000
    private let bridgeURL: String = "http://127.0.0.1:3001"

    func start(mcsoaRoot: URL, maxRamMb: Int) {
        guard !isRunning else { return }

        let entryScript = mcsoaRoot.appendingPathComponent("backend/dist/index.js").path
        guard FileManager.default.fileExists(atPath: entryScript) else {
            return
        }

        // Configure environment before spawning NodeMobile
        setenv("PORT", "\(port)", 1)
        setenv("HOST", "0.0.0.0", 1)
        setenv("MCSOA_ROOT", mcsoaRoot.path, 1)
        setenv("MCSOA_MOBILE", "1", 1)
        setenv("MCSOA_IOS_JVM_BRIDGE", bridgeURL, 1)
        setenv("MCSOA_IOS_MAX_RAM_MB", "\(maxRamMb)", 1)
        setenv("MCSOA_LOCAL_SECRET", LocalSecrets.panel, 1)
        setenv("MCSOA_IOS_BRIDGE_TOKEN", LocalSecrets.bridge, 1)
        setenv("NODE_ENV", "production", 1)

        isRunning = true

        let thread = Thread { [weak self] in
            let args = ["node", entryScript]
            var cArgs = args.map { strdup($0) }
            defer {
                for ptr in cArgs { free(ptr) }
                DispatchQueue.main.async {
                    self?.isRunning = false
                    self?.isHealthy = false
                }
            }
            _ = cArgs.withUnsafeMutableBufferPointer { buf in
                node_start(Int32(buf.count), buf.baseAddress)
            }
        }
        thread.name = "com.samanbeer.mcsoa.nodejs"
        thread.stackSize = 4 * 1024 * 1024
        self.nodeThread = thread
        thread.start()
    }

    func waitUntilHealthy(timeoutSeconds: Double = 20) async -> Bool {
        let deadline = Date().addingTimeInterval(timeoutSeconds)
        while Date() < deadline {
            if let health = await fetchHealth() {
                await MainActor.run {
                    self.isHealthy = health.ok
                    self.runningServersCount = health.runningServers
                }
                if health.ok { return true }
            }
            try? await Task.sleep(nanoseconds: 350_000_000)
        }
        return false
    }

    struct HealthResponse: Codable {
        let ok: Bool
        let version: String?
        let runningServers: Int
    }

    func fetchHealth() async -> HealthResponse? {
        guard let url = URL(string: "http://127.0.0.1:\(port)/api/health") else { return nil }
        var req = URLRequest(url: url)
        req.timeoutInterval = 2
        guard let (data, resp) = try? await URLSession.shared.data(for: req),
              let http = resp as? HTTPURLResponse,
              http.statusCode == 200 else {
            return nil
        }
        return try? JSONDecoder().decode(HealthResponse.self, from: data)
    }
}
