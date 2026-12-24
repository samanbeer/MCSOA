import Foundation
import zlib

enum TarGzError: Error, LocalizedError {
    case unreadableArchive
    case decompressionFailed(Int32)
    case invalidTarHeader

    var errorDescription: String? {
        switch self {
        case .unreadableArchive: return "Failed to read .tar.gz archive"
        case .decompressionFailed(let code): return "gzip decompression failed (zlib code \(code))"
        case .invalidTarHeader: return "Corrupt TAR archive header"
        }
    }
}

/// Pure Swift + system libz `.tar.gz` extractor.
/// Preserves existing `data/` directory inside destination so worlds and configs are never overwritten.
final class TarGzExtractor {
    static func extract(archiveURL: URL, to destinationURL: URL, preservePrefixes: [String] = ["data/", "./data/"]) throws {
        let compressed = try Data(contentsOf: archiveURL)
        guard !compressed.isEmpty else { throw TarGzError.unreadableArchive }

        let tarData = try gunzip(compressed)
        try unpackTar(tarData, to: destinationURL, preservePrefixes: preservePrefixes)
    }

    private static func gunzip(_ data: Data) throws -> Data {
        var stream = z_stream()
        var status = inflateInit2_(&stream, 16 + MAX_WBITS, ZLIB_VERSION, Int32(MemoryLayout<z_stream>.size))
        guard status == Z_OK else { throw TarGzError.decompressionFailed(status) }
        defer { inflateEnd(&stream) }

        var output = Data()
        let chunkSize = 64 * 1024
        var buffer = [UInt8](repeating: 0, count: chunkSize)

        try data.withUnsafeBytes { (rawPtr: UnsafeRawBufferPointer) in
            guard let base = rawPtr.bindMemory(to: Bytef.self).baseAddress else { return }
            stream.next_in = UnsafeMutablePointer(mutating: base)
            stream.avail_in = uInt(data.count)

            while true {
                let outCount: Int = buffer.withUnsafeMutableBufferPointer { bufPtr in
                    stream.next_out = bufPtr.baseAddress
                    stream.avail_out = uInt(chunkSize)
                    status = inflate(&stream, Z_NO_FLUSH)
                    return chunkSize - Int(stream.avail_out)
                }
                if outCount > 0 {
                    output.append(buffer, count: outCount)
                }
                if status == Z_STREAM_END {
                    break
                }
                if status != Z_OK {
                    throw TarGzError.decompressionFailed(status)
                }
            }
        }
        return output
    }

    private static func unpackTar(_ tar: Data, to destinationURL: URL, preservePrefixes: [String]) throws {
        let fm = FileManager.default
        try fm.createDirectory(at: destinationURL, withIntermediateDirectories: true)

        var offset = 0
        let total = tar.count
        var longPathOverride: String?

        while offset + 512 <= total {
            let header = tar.subdata(in: offset..<(offset + 512))
            offset += 512

            // Two consecutive zero blocks mark end-of-archive
            if header.allSatisfy({ $0 == 0 }) {
                break
            }

            let rawName = readString(header, offset: 0, length: 100)
            let prefix = readString(header, offset: 345, length: 155)
            let typeFlag = header[156]
            let sizeStr = readString(header, offset: 124, length: 12).trimmingCharacters(in: .whitespacesAndNewlines)
            let fileSize = Int(sizeStr, radix: 8) ?? 0

            let paddedSize = ((fileSize + 511) / 512) * 512
            guard offset + fileSize <= total else {
                throw TarGzError.invalidTarHeader
            }

            // GNU LongLink ('L')
            if typeFlag == UInt8(ascii: "L") {
                let pathBytes = tar.subdata(in: offset..<(offset + fileSize))
                longPathOverride = String(data: pathBytes, encoding: .utf8)?
                    .trimmingCharacters(in: CharacterSet(charactersIn: "\0\r\n"))
                offset += paddedSize
                continue
            }

            var relPath = longPathOverride ?? (prefix.isEmpty ? rawName : "\(prefix)/\(rawName)")
            longPathOverride = nil

            while relPath.hasPrefix("./") {
                relPath.removeFirst(2)
            }
            while relPath.hasPrefix("/") {
                relPath.removeFirst()
            }

            if relPath.isEmpty || relPath.contains("..") {
                offset += paddedSize
                continue
            }

            if preservePrefixes.contains(where: { relPath.hasPrefix($0) || relPath == $0.trimmingCharacters(in: CharacterSet(charactersIn: "/")) }) {
                offset += paddedSize
                continue
            }

            let targetURL = destinationURL.appendingPathComponent(relPath)

            if typeFlag == UInt8(ascii: "5") || relPath.hasSuffix("/") {
                try fm.createDirectory(at: targetURL, withIntermediateDirectories: true)
            } else if typeFlag == 0 || typeFlag == UInt8(ascii: "0") {
                try fm.createDirectory(at: targetURL.deletingLastPathComponent(), withIntermediateDirectories: true)
                let content = tar.subdata(in: offset..<(offset + fileSize))
                try content.write(to: targetURL, options: .atomic)
            }

            offset += paddedSize
        }
    }

    private static func readString(_ data: Data, offset: Int, length: Int) -> String {
        let slice = data.subdata(in: offset..<min(data.count, offset + length))
        if let zeroIdx = slice.firstIndex(of: 0) {
            return String(data: slice.prefix(upTo: zeroIdx), encoding: .utf8) ?? ""
        }
        return String(data: slice, encoding: .utf8) ?? ""
    }
}
