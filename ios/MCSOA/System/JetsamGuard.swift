import Darwin
import Foundation

/// Computes a safe maximum JVM heap size based on iOS Jetsam memory limits (`os_proc_available_memory`).
enum JetsamGuard {
    static func availableMemoryMb() -> Int {
        let bytes = os_proc_available_memory()
        if bytes > 0 {
            return Int(bytes / (1024 * 1024))
        }
        // Fallback: 45% of physical RAM
        let physicalMb = Int(ProcessInfo.processInfo.physicalMemory / (1024 * 1024))
        return max(512, Int(Double(physicalMb) * 0.45))
    }

    static func recommendedMaxRamMb() -> Int {
        let avail = availableMemoryMb()
        let isTrollStore = mcsoa_is_trollstore()
        // Reserve headroom for iOS runtime + NodeMobile + WKWebView
        let headroomMb = isTrollStore ? 420 : 520
        let ceilingMb = isTrollStore ? 6144 : 2048
        let usable = max(512, avail - headroomMb)
        return min(ceilingMb, usable)
    }
}
