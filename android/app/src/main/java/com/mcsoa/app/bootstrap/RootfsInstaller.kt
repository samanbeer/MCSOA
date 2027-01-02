package com.mcsoa.app.bootstrap

import android.content.Context
import android.os.Build
import com.mcsoa.app.AppConfig
import com.mcsoa.app.ExecutionMode
import com.mcsoa.app.updater.UpdateManager
import java.io.File

/**
 * Automatic first-run setup for both Root (chroot) and Non-Root (proot).
 * Downloads minimal Debian rootfs, Bun runtime, and prebuilt MCSOA Core bundle
 * matching the device's CPU ABI (arm64-v8a, x86_64 or armeabi-v7a).
 * Bun does not exist for 32-bit phones; their rootfs brings Node.js, which start.sh uses instead.
 */
object RootfsInstaller {

    private const val FALLBACK_ROOTFS_ARM64 =
        "https://github.com/samanbeer/MCSOA/releases/download/rootfs-v1/debian-rootfs-arm64.tar.gz"
    private const val FALLBACK_ROOTFS_X64 =
        "https://github.com/samanbeer/MCSOA/releases/download/rootfs-v1/debian-rootfs-x86_64.tar.gz"
    private const val FALLBACK_ROOTFS_ARM32 =
        "https://github.com/samanbeer/MCSOA/releases/download/rootfs-v1/debian-rootfs-armv7.tar.gz"
    private const val FALLBACK_BUN_ARM64 =
        "https://github.com/oven-sh/bun/releases/latest/download/bun-linux-aarch64.zip"
    private const val FALLBACK_BUN_X64 =
        "https://github.com/oven-sh/bun/releases/latest/download/bun-linux-x64.zip"

    fun detectPrimaryAbi(): String {
        val abis = Build.SUPPORTED_ABIS
        return when {
            abis.contains("arm64-v8a") -> "arm64-v8a"
            abis.contains("x86_64") -> "x86_64"
            abis.contains("armeabi-v7a") -> "armeabi-v7a"
            else -> throw UnsupportedOperationException(
                "Unsupported CPU architecture (${abis.joinToString()}). MCSOA requires arm64-v8a, x86_64 or armeabi-v7a."
            )
        }
    }

    fun installAll(
        context: Context,
        mode: ExecutionMode,
        onProgress: (Int, String) -> Unit
    ) {
        val abi = detectPrimaryAbi()
        val rootfsDir = AppConfig.rootfsDir(context)
        val cacheDir = File(context.cacheDir, "bootstrap").apply { mkdirs() }

        onProgress(2, "Fetching release manifest ($abi)...")
        val manifest = UpdateManager.fetchManifest(context)

        val rootfsUrl = manifest.rootfsUrls[abi] ?: when (abi) {
            "arm64-v8a" -> FALLBACK_ROOTFS_ARM64
            "x86_64" -> FALLBACK_ROOTFS_X64
            "armeabi-v7a" -> FALLBACK_ROOTFS_ARM32
            else -> error("Unsupported ABI: $abi")
        }
        val bunUrl = manifest.bunUrls[abi] ?: when (abi) {
            "arm64-v8a" -> FALLBACK_BUN_ARM64
            "x86_64" -> FALLBACK_BUN_X64
            else -> null
        }

        // 1. Download & extract Debian rootfs (skip if already extracted)
        val bashExists = File(rootfsDir, "bin/bash").exists() || File(rootfsDir, "usr/bin/bash").exists()
        if (!bashExists) {
            val rootfsArchive = File(cacheDir, "debian-rootfs.tar.gz")
            onProgress(5, "Downloading minimal Debian Linux ($abi)...")
            UpdateManager.downloadFile(rootfsUrl, rootfsArchive) { pct ->
                onProgress(5 + (pct * 0.35).toInt(), "Downloading Debian rootfs ($pct%)...")
            }

            // Manifests published before checksums were added do not have one yet
            manifest.rootfsSha256[abi]?.let {
                UpdateManager.verifySha256(rootfsArchive, it, "Debian rootfs")
            }

            onProgress(42, "Extracting Debian rootfs...")
            rootfsDir.mkdirs()
            ArchiveExtractor.extractTar(rootfsArchive, rootfsDir)
            rootfsArchive.delete()
        } else {
            onProgress(45, "Debian rootfs already present, skipping...")
        }

        // Ensure standard Linux directories & DNS exist
        listOf("proc", "sys", "dev", "dev/pts", "tmp", "root/.bun/bin", "opt/mcsoa/data", "etc").forEach {
            File(rootfsDir, it).mkdirs()
        }
        File(rootfsDir, "etc/resolv.conf").writeText("nameserver 1.1.1.1\nnameserver 8.8.8.8\n")

        // 2. Download & install Bun runtime
        val bunBin = File(rootfsDir, "root/.bun/bin/bun")
        if (bunUrl != null && !bunBin.exists()) {
            val bunZip = File(cacheDir, "bun.zip")
            onProgress(55, "Downloading Bun runtime ($abi)...")
            UpdateManager.downloadFile(bunUrl, bunZip) { pct ->
                onProgress(55 + (pct * 0.18).toInt(), "Downloading Bun runtime ($pct%)...")
            }
            manifest.bunSha256[abi]?.let {
                UpdateManager.verifySha256(bunZip, it, "Bun runtime")
            }
            onProgress(74, "Installing Bun binary...")
            val extracted = ArchiveExtractor.extractSingleBinaryFromZip(bunZip, "bun", bunBin)
            bunZip.delete()
            if (!extracted) {
                throw IllegalStateException("Failed to extract 'bun' binary from release archive.")
            }
        }

        // 3. Download & extract prebuilt MCSOA Core bundle
        onProgress(78, "Downloading MCSOA Core ${manifest.coreVersion}...")
        UpdateManager.applyCoreUpdate(context, manifest) { pct, msg ->
            onProgress(78 + (pct * 0.20).toInt(), msg)
        }

        // 4. Save finalized config
        val current = AppConfig.load(context)
        AppConfig.save(
            context,
            current.copy(
                mode = mode,
                bootstrapped = true,
                rootfsVersion = "debian-bookworm-v1"
            )
        )
        onProgress(100, "Setup complete! Starting MCSOA...")
    }
}
