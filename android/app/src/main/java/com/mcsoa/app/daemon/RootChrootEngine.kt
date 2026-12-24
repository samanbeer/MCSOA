package com.mcsoa.app.daemon

import android.content.Context
import android.os.Build
import com.mcsoa.app.AppConfig
import com.topjohnwu.superuser.CallbackList
import com.topjohnwu.superuser.Shell
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Root Chroot Engine powered by libsu.
 * Mounts /proc, /sys, /dev, /dev/pts and self-bind-mounts rootfs (required for Java Files.getFileStore() / GeyserMC),
 * runs MCSOA + Java at native Linux kernel speed, and cleanly terminates + unmounts on stop.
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

        onLog("[ROOT] Mounting Debian chroot filesystems at $rootfs...")
        val mountScript = """
            set -e
            ROOTFS="$rootfs"
            mkdir -p "${'$'}ROOTFS/proc" "${'$'}ROOTFS/sys" "${'$'}ROOTFS/dev" "${'$'}ROOTFS/dev/pts" "${'$'}ROOTFS/tmp" "${'$'}ROOTFS/etc"
            chmod 1777 "${'$'}ROOTFS/tmp" || true
            # Self-bind mount ensures Java Files.getFileStore() and GeyserMC work cleanly inside chroot
            mountpoint -q "${'$'}ROOTFS"         || mount --bind "${'$'}ROOTFS" "${'$'}ROOTFS"
            mountpoint -q "${'$'}ROOTFS/proc"    || mount -t proc proc "${'$'}ROOTFS/proc"
            mountpoint -q "${'$'}ROOTFS/sys"     || mount -t sysfs sysfs "${'$'}ROOTFS/sys"
            mountpoint -q "${'$'}ROOTFS/dev"     || mount --bind /dev "${'$'}ROOTFS/dev"
            mountpoint -q "${'$'}ROOTFS/dev/pts" || mount --bind /dev/pts "${'$'}ROOTFS/dev/pts"
            printf "nameserver 1.1.1.1\nnameserver 8.8.8.8\n" > "${'$'}ROOTFS/etc/resolv.conf"
            chmod +x "${'$'}ROOTFS/opt/mcsoa/start.sh" 2>/dev/null || true
        """.trimIndent()

        val mountResult = Shell.cmd(mountScript).exec()
        if (!mountResult.isSuccess) {
            onLog("[ERROR] Failed to mount chroot: ${mountResult.err.joinToString("\n")}")
            onExit(1)
            return
        }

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

        val chrootCmd = """
            exec chroot "$rootfs" /usr/bin/env -i \
              HOME=/root \
              TERM=xterm-256color \
              PORT=$port \
              PATH=/root/.bun/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
              /bin/bash /opt/mcsoa/start.sh
        """.trimIndent()

        onLog("[ROOT] Launching MCSOA inside native Debian chroot on port $port...")
        chrootShell.newJob()
            .add(chrootCmd)
            .to(logCallback, logCallback)
            .submit { result ->
                running.set(false)
                onExit(result.code)
            }
    }

    override fun stop(onLog: (String) -> Unit) {
        val rootfs = AppConfig.rootfsDir(context).absolutePath
        onLog("[ROOT] Terminating chroot process tree and unmounting $rootfs...")
        running.set(false)

        val cleanupScript = """
            ROOTFS="$rootfs"
            # Kill every process whose root directory points to this chroot
            for p in /proc/[0-9]*; do
                pid=${'$'}{p#/proc/}
                rootlink=${'$'}(readlink "${'$'}p/root" 2>/dev/null || true)
                if [ "${'$'}rootlink" = "${'$'}ROOTFS" ]; then
                    kill -TERM "${'$'}pid" 2>/dev/null || true
                fi
            done
            sleep 2
            for p in /proc/[0-9]*; do
                pid=${'$'}{p#/proc/}
                rootlink=${'$'}(readlink "${'$'}p/root" 2>/dev/null || true)
                if [ "${'$'}rootlink" = "${'$'}ROOTFS" ]; then
                    kill -KILL "${'$'}pid" 2>/dev/null || true
                fi
            done
            # Unmount in reverse order (lazy fallback ensures no busy mount leaks)
            for mp in "${'$'}ROOTFS/dev/pts" "${'$'}ROOTFS/dev" "${'$'}ROOTFS/sys" "${'$'}ROOTFS/proc" "${'$'}ROOTFS"; do
                if mountpoint -q "${'$'}mp" 2>/dev/null; then
                    umount "${'$'}mp" 2>/dev/null || umount -l "${'$'}mp" 2>/dev/null || true
                fi
            done
        """.trimIndent()

        Shell.cmd(cleanupScript).exec()
        try {
            dedicatedShell?.close()
        } catch (_: Exception) {
        }
        dedicatedShell = null
        onLog("[ROOT] Chroot stopped and unmounted cleanly.")
    }
}
