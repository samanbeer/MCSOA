package com.mcsoa.app.daemon

import android.content.Context
import android.os.Build
import com.mcsoa.app.AppConfig
import com.mcsoa.app.LocalSecret
import com.topjohnwu.superuser.CallbackList
import com.topjohnwu.superuser.Shell
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Root Chroot Engine powered by libsu: runs MCSOA + Java at native Linux kernel speed. The mounts it
 * needs, and their removal, are in assets/root.sh, which also explains why they must never leak.
 */
class RootChrootEngine(
    private val context: Context,
    private val port: Int
) : RuntimeEngine {

    override val name: String = "Root Chroot"
    private val running = AtomicBoolean(false)
    private var dedicatedShell: Shell? = null

    override fun isAlive(): Boolean = running.get()

    override fun start(onLog: (String) -> Unit, onExit: (Int) -> Unit) {
        val rootfs = AppConfig.rootfsDir(context).absolutePath
        if (!File(rootfs, "bin/bash").exists() && !File(rootfs, "usr/bin/env").exists()) {
            onLog("[ERROR] Debian rootfs not found at $rootfs")
            onExit(1)
            return
        }

        // Verify root permission via libsu
        val mainShell = Shell.getShell()
        if (!mainShell.isRoot) {
            onLog("[ERROR] Root access was denied or su binary not available.")
            onExit(1)
            return
        }

        onLog("[ROOT] Applying Android power & network optimizations...")
        val optCommands = mutableListOf(
            "dumpsys deviceidle whitelist +${context.packageName} >/dev/null 2>&1 || true",
            "settings put global wifi_sleep_policy 2 >/dev/null 2>&1 || true",
            "cmd wifi force-low-latency-mode enabled >/dev/null 2>&1 || true"
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            optCommands.add("device_config put activity_manager max_phantom_processes 2147483647 >/dev/null 2>&1 || true")
        }
        Shell.cmd(*optCommands.toTypedArray()).exec()

        onLog("[ROOT] Launching MCSOA inside isolated native Debian chroot on port $port...")

        // Create a dedicated root shell so the long-running chroot doesn't block Shell.getShell()
        val chrootShell = Shell.Builder.create()
            .setFlags(Shell.FLAG_MOUNT_MASTER)
            .setTimeout(15)
            .build()
        dedicatedShell = chrootShell
        running.set(true)

        val logCallback = object : CallbackList<String>() {
            override fun onAddElement(line: String) {
                onLog(line)
            }
        }

        val launchCmd = """
            export ${LocalSecret.ENV}='${LocalSecret.get(context)}'
            exec /system/bin/sh '${installScript()}' run '$rootfs' '$port' '${context.packageName}'
        """.trimIndent()

        chrootShell.newJob()
            .add(launchCmd)
            .to(logCallback, logCallback)
            .submit { result ->
                running.set(false)
                onExit(result.code)
            }
    }

    /** Also needed when everything has ended by itself: mounts would otherwise stay behind. */
    override fun stop(onLog: (String) -> Unit) {
        onLog("[ROOT] Stopping and unmounting...")
        running.set(false)
        val result = Shell.cmd("/system/bin/sh '${installScript()}' clean '${context.packageName}'").exec()
        result.out.forEach(onLog)
        runCatching { dedicatedShell?.close() }
        dedicatedShell = null
        onLog(if (result.isSuccess) "[ROOT] Stopped and unmounted." else "[WARN] Cleaning up failed.")
    }

    private fun installScript(): String {
        val script = File(context.filesDir, "root.sh")
        context.assets.open("root.sh").use { source -> script.outputStream().use { source.copyTo(it) } }
        return script.absolutePath
    }
}
