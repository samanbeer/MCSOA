package com.mcsoa.app.bootstrap

import android.system.Os
import org.apache.commons.compress.archivers.tar.TarArchiveEntry
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import org.apache.commons.compress.compressors.gzip.GzipCompressorInputStream
import org.apache.commons.compress.compressors.xz.XZCompressorInputStream
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.util.zip.ZipInputStream

/**
 * Extracts .tar.gz, .tar.xz, and .zip archives preserving POSIX symlinks, hardlinks, and mode bits.
 */
object ArchiveExtractor {

    fun extractTar(
        archiveFile: File,
        destDir: File,
        preservePaths: Set<String> = emptySet(),
        onProgress: ((Long) -> Unit)? = null
    ) {
        destDir.mkdirs()
        val destCanonical = destDir.canonicalPath

        FileInputStream(archiveFile).use { fis ->
            val bis = BufferedInputStream(fis, 64 * 1024)
            val compressed: InputStream = when {
                archiveFile.name.endsWith(".xz", ignoreCase = true) -> XZCompressorInputStream(bis)
                archiveFile.name.endsWith(".gz", ignoreCase = true) ||
                    archiveFile.name.endsWith(".tgz", ignoreCase = true) -> GzipCompressorInputStream(bis)
                else -> bis
            }

            TarArchiveInputStream(compressed).use { tis ->
                var entry: TarArchiveEntry?
                val buffer = ByteArray(64 * 1024)
                var extractedBytes = 0L

                while (tis.nextEntry.also { entry = it } != null) {
                    val e = entry!!
                    val cleanName = e.name.removePrefix("./").removePrefix("/")
                    if (cleanName.isBlank()) continue

                    // Skip protected paths (e.g. "data/" during Core OTA updates)
                    if (preservePaths.any { cleanName == it || cleanName.startsWith("$it/") }) {
                        continue
                    }

                    val outFile = File(destDir, cleanName)
                    if (!outFile.canonicalPath.startsWith(destCanonical)) {
                        // Guard against zip-slip / tar-slip
                        continue
                    }

                    when {
                        e.isDirectory -> {
                            outFile.mkdirs()
                            applyMode(outFile, e.mode)
                        }
                        e.isSymbolicLink -> {
                            outFile.parentFile?.mkdirs()
                            if (outFile.exists() || isSymlink(outFile)) outFile.delete()
                            try {
                                Os.symlink(e.linkName, outFile.absolutePath)
                            } catch (_: Exception) {
                            }
                        }
                        e.isLink -> {
                            outFile.parentFile?.mkdirs()
                            val linkTarget = File(destDir, e.linkName.removePrefix("./").removePrefix("/"))
                            if (outFile.exists()) outFile.delete()
                            try {
                                Os.link(linkTarget.absolutePath, outFile.absolutePath)
                            } catch (_: Exception) {
                                // Fallback: copy if hardlink not permitted
                                if (linkTarget.exists()) {
                                    linkTarget.copyTo(outFile, overwrite = true)
                                }
                            }
                        }
                        e.isFile -> {
                            outFile.parentFile?.mkdirs()
                            if (outFile.exists() || isSymlink(outFile)) outFile.delete()
                            FileOutputStream(outFile).use { fos ->
                                var read: Int
                                while (tis.read(buffer).also { read = it } != -1) {
                                    fos.write(buffer, 0, read)
                                    extractedBytes += read
                                }
                            }
                            applyMode(outFile, e.mode)
                            onProgress?.invoke(extractedBytes)
                        }
                    }
                }
            }
        }
    }

    /**
     * Extracts a single named binary (e.g. "bun") from a Bun release zip archive.
     */
    fun extractSingleBinaryFromZip(zipFile: File, binaryName: String, targetFile: File): Boolean {
        targetFile.parentFile?.mkdirs()
        ZipInputStream(BufferedInputStream(FileInputStream(zipFile))).use { zis ->
            var entry = zis.nextEntry
            val buffer = ByteArray(64 * 1024)
            while (entry != null) {
                val baseName = File(entry.name).name
                if (!entry.isDirectory && baseName == binaryName) {
                    FileOutputStream(targetFile).use { fos ->
                        var read: Int
                        while (zis.read(buffer).also { read = it } != -1) {
                            fos.write(buffer, 0, read)
                        }
                    }
                    targetFile.setExecutable(true, false)
                    applyMode(targetFile, 0b111_101_101) // 0755
                    return true
                }
                entry = zis.nextEntry
            }
        }
        return false
    }

    private fun applyMode(file: File, mode: Int) {
        if (mode <= 0) return
        try {
            Os.chmod(file.absolutePath, mode and 0b111_111_111)
        } catch (_: Exception) {
            if ((mode and 0b001_000_000) != 0) {
                file.setExecutable(true, false)
            }
        }
    }

    private fun isSymlink(file: File): Boolean {
        return try {
            val lstat = Os.lstat(file.absolutePath)
            (lstat.st_mode and 0xF000) == 0xA000
        } catch (_: Exception) {
            false
        }
    }
}
