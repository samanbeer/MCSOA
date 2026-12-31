import Foundation
import Network

/// Lightweight loopback HTTP server (`127.0.0.1:3001`) that lets the Node.js backend
/// start/stop/control the in-process iOS OpenJDK JVM instead of calling `child_process.spawn('java')`.
final class LocalBridgeServer {
    private static weak var sharedInstance: LocalBridgeServer?

    private var listener: NWListener?
    private let queue = DispatchQueue(label: "com.samanbeer.mcsoa.jvmbridge", qos: .userInitiated)
    private let stateLock = NSLock()

    private var activeServerId: String?
    private var maxRamMb: Int = 1536
    /// Set before the backend starts; see `LocalSecrets`.
    var requiresToken: Bool = true
    private var allowMultiJvm: Bool = false
    private var lastExitCode: Int?
    private var nextSeq: Int = 1
    private var logBuffer: [[String: Any]] = []

    func start(port: UInt16 = 3001, maxRamMb: Int, allowMultiJvm: Bool) {
        self.maxRamMb = maxRamMb
        self.allowMultiJvm = allowMultiJvm
        Self.sharedInstance = self

        mcsoa_jvm_set_callbacks(
            { streamPtr, linePtr in
                guard let inst = LocalBridgeServer.sharedInstance,
                      let streamPtr = streamPtr,
                      let linePtr = linePtr else { return }
                inst.appendLog(stream: String(cString: streamPtr), text: String(cString: linePtr))
            },
            { exitCode in
                LocalBridgeServer.sharedInstance?.handleJvmExit(code: Int(exitCode))
            }
        )

        guard let nwPort = NWEndpoint.Port(rawValue: port) else { return }
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = NWEndpoint.hostPort(host: .ipv4(.loopback), port: nwPort)

        do {
            let listener = try NWListener(using: params)
            listener.newConnectionHandler = { [weak self] conn in
                self?.handleConnection(conn)
            }
            listener.start(queue: queue)
            self.listener = listener
        } catch {
            // Loopback listener failed to bind
        }
    }

    private func appendLog(stream: String, text: String) {
        stateLock.lock()
        defer { stateLock.unlock() }
        logBuffer.append(["seq": nextSeq, "stream": stream, "text": text])
        nextSeq += 1
        if logBuffer.count > 1000 {
            logBuffer.removeFirst(logBuffer.count - 1000)
        }
    }

    private func handleJvmExit(code: Int) {
        stateLock.lock()
        defer { stateLock.unlock() }
        lastExitCode = code
        activeServerId = nil
    }

    private func bundledJavaHome(preferredMajor: Int) -> (path: String, major: Int)? {
        guard let resURL = Bundle.main.resourceURL else { return nil }
        let runtimes = resURL.appendingPathComponent("java_runtimes", isDirectory: true)
        let candidates: [(String, Int)] = preferredMajor <= 17
            ? [("java-17-openjdk", 17), ("java-21-openjdk", 21)]
            : [("java-21-openjdk", 21), ("java-17-openjdk", 17)]

        for (folder, major) in candidates {
            let candidate = runtimes.appendingPathComponent(folder, isDirectory: true)
            let libjli = candidate.appendingPathComponent("lib/libjli.dylib").path
            if FileManager.default.fileExists(atPath: libjli) {
                return (candidate.path, major)
            }
        }
        return nil
    }

    private func handleConnection(_ conn: NWConnection) {
        conn.start(queue: queue)
        conn.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, _, _ in
            guard let self = self, let data = data, let raw = String(data: data, encoding: .utf8) else {
                conn.cancel()
                return
            }
            let (status, jsonObj) = self.routeRequest(raw)
            let body = (try? JSONSerialization.data(withJSONObject: jsonObj)) ?? Data("{}".utf8)
            let header = "HTTP/1.1 \(status) OK\r\nContent-Type: application/json\r\nContent-Length: \(body.count)\r\nConnection: close\r\n\r\n"
            var resp = Data(header.utf8)
            resp.append(body)
            conn.send(content: resp, completion: .contentProcessed { _ in
                conn.cancel()
            })
        }
    }

    private func routeRequest(_ raw: String) -> (Int, [String: Any]) {
        let parts = raw.components(separatedBy: "\r\n\r\n")
        let headLines = (parts.first ?? "").components(separatedBy: "\r\n")
        let reqLine = (headLines.first ?? "").components(separatedBy: " ")
        guard reqLine.count >= 2 else { return (400, ["error": "Malformed HTTP request"]) }

        var headers: [String: String] = [:]
        for line in headLines.dropFirst() {
            guard let colon = line.firstIndex(of: ":") else { continue }
            headers[line[..<colon].lowercased()] =
                line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
        }
        // Only browsers send Origin, and no web page has any business here
        if headers["origin"] != nil || (requiresToken && headers["x-mcsoa-bridge"] != LocalSecrets.bridge) {
            return (403, ["error": "Forbidden"])
        }

        let method = reqLine[0]
        let fullPath = reqLine[1]
        let pathOnly = fullPath.components(separatedBy: "?").first ?? fullPath
        let bodyStr = parts.count > 1 ? parts[1] : ""
        let jsonBody = (try? JSONSerialization.jsonObject(with: Data(bodyStr.utf8)) as? [String: Any]) ?? [:]

        switch (method, pathOnly) {
        case ("GET", "/status"):
            stateLock.lock()
            let running = mcsoa_jvm_is_running()
            let sid = activeServerId as Any
            let exitCode = lastExitCode as Any
            stateLock.unlock()
            let java21 = bundledJavaHome(preferredMajor: 21) != nil
            let java17 = bundledJavaHome(preferredMajor: 17) != nil
            return (200, [
                "ok": true,
                "running": running,
                "serverId": sid,
                "exitCode": exitCode,
                "maxRamMb": maxRamMb,
                "jitEnabled": mcsoa_is_jit_enabled(),
                "isTrollStore": mcsoa_is_trollstore(),
                "allowMultiJvm": allowMultiJvm,
                "bundledJava": [java21 ? 21 : 0, java17 ? 17 : 0].filter { $0 > 0 },
            ])

        case ("GET", "/logs"):
            var since = 0
            if let qIdx = fullPath.firstIndex(of: "?") {
                let query = String(fullPath[fullPath.index(after: qIdx)...])
                for pair in query.components(separatedBy: "&") {
                    let kv = pair.components(separatedBy: "=")
                    if kv.count == 2 && kv[0] == "since", let v = Int(kv[1]) {
                        since = v
                    }
                }
            }
            stateLock.lock()
            let lines = logBuffer.filter { ($0["seq"] as? Int ?? 0) > since }
            let running = mcsoa_jvm_is_running()
            let exitCode = lastExitCode
            stateLock.unlock()
            var payload: [String: Any] = ["lines": lines, "running": running]
            if let code = exitCode { payload["exitCode"] = code }
            return (200, payload)

        case ("POST", "/start"):
            guard let serverId = jsonBody["serverId"] as? String,
                  let cwd = jsonBody["cwd"] as? String,
                  var args = jsonBody["args"] as? [String] else {
                return (400, ["error": "Missing serverId, cwd, or args"])
            }
            let requiredJava = jsonBody["requiredJava"] as? Int ?? 21

            if mcsoa_jvm_is_running() && !allowMultiJvm {
                return (409, ["error": "Only 1 Minecraft server can run at a time on AltStore/SideStore iOS (1 JVM per process)."])
            }

            guard let javaRuntime = bundledJavaHome(preferredMajor: requiredJava) else {
                return (500, ["error": "Bundled iOS OpenJDK runtime not found inside app bundle."])
            }

            // Enforce iOS Jetsam RAM cap on -Xmx flags
            args = args.map { arg in
                if arg.hasPrefix("-Xmx"), arg.hasSuffix("M"),
                   let mb = Int(arg.dropFirst(4).dropLast(1)), mb > maxRamMb {
                    return "-Xmx\(maxRamMb)M"
                }
                return arg
            }

            stateLock.lock()
            logBuffer.removeAll()
            lastExitCode = nil
            activeServerId = serverId
            stateLock.unlock()

            let cStrings = args.map { strdup($0) }
            defer { for p in cStrings { free(p) } }
            let constPtrs = cStrings.map { UnsafePointer<CChar>($0) }
            let rc = constPtrs.withUnsafeBufferPointer { buf in
                mcsoa_jvm_start(javaRuntime.path, cwd, Int32(buf.count), buf.baseAddress)
            }

            if rc != 0 {
                stateLock.lock()
                activeServerId = nil
                stateLock.unlock()
                return (500, ["error": "Failed to start in-process JVM (code \(rc))"])
            }

            return (200, [
                "ok": true,
                "javaVersion": javaRuntime.major,
                "javaPath": javaRuntime.path,
                "maxRamMb": maxRamMb,
            ])

        case ("POST", "/command"):
            let cmd = jsonBody["command"] as? String ?? ""
            let ok = mcsoa_jvm_send_command(cmd)
            return (ok ? 200 : 400, ["ok": ok])

        case ("POST", "/stop"):
            let ok = mcsoa_jvm_send_command("stop\n")
            return (200, ["ok": ok])

        default:
            return (404, ["error": "Not found"])
        }
    }
}
