import Foundation

/// Other apps on the device can reach 127.0.0.1 as well. These secrets, new on every start, prove
/// to the backend and to the JVM bridge that a request comes from MCSOA itself.
enum LocalSecrets {
    static let panel = random()
    static let bridge = random()

    private static func random() -> String {
        // SystemRandomNumberGenerator is cryptographically secure on Apple platforms
        (0..<4).map { _ in String(UInt64.random(in: .min ... .max), radix: 16) }.joined()
    }
}
