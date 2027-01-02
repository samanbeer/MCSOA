package com.mcsoa.app.daemon

import android.content.Context
import android.os.Build
import com.mcsoa.app.AppConfig
import com.mcsoa.app.LocalSecret
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Non-Root PRoot Engine.
 * Relies on targetSdkVersion = 28 (allowing execution of binaries inside filesDir on Android 10+)
 * and bundled libproot.so / libproot-loader.so / libtalloc.so in nativeLibraryDir.
 */
class ProotEngine(
    private val context: Context,
    private val port: Int
) : RuntimeEngine {

    override val name: String = "Non-Root PRoot"
    private val running = AtomicBoolean(false)
    @Volatile
    private var process: Process? = null

    override fun isAlive(): Boolean = running.get() && process?.let { !hasEnded(it) } == true

    /** Like !isAlive, which Android 7 does not have yet. */
    private fun hasEnded(proc: Process): Boolean = try {
        proc.exitValue()
        true
    } catch (_: IllegalThreadStateException) {
        false
    }

    private fun kill(proc: Process) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            proc.destroyForcibly()
        } else {
            val pid = proc.javaClass.getDeclaredField("pid").apply { isAccessible = true }.getInt(proc)
            android.os.Process.killProcess(pid)
        }
    }

    override fun start(onLog: (String) -> Unit, onExit: (Int) -> Unit) {
        val nativeLibDir = context.applicationInfo.nativeLibraryDir
        val prootBin = File(nativeLibDir, "libproot.so")
        val loaderBin = File(nativeLibDir, "libproot-loader.so")
        val rootfs = AppConfig.rootfsDir(context)
        val tmpDir = AppConfig.prootTmpDir(context)

        if (!prootBin.exists()) {
            onLog("[ERROR] libproot.so not found in $nativeLibDir (unsupported CPU ABI?)")
            onExit(1)
            return
        }
        if (!File(rootfs, "bin/bash").exists() && !File(rootfs, "usr/bin/env").exists()) {
            onLog("[ERROR] Debian rootfs not found at ${rootfs.absolutePath}")
            onExit(1)
            return
        }

        // Ensure DNS resolution inside PRoot
        val resolv = File(rootfs, "etc/resolv.conf")
        resolv.parentFile?.mkdirs()
        resolv.writeText("nameserver 1.1.1.1\nnameserver 8.8.8.8\n")
        File(rootfs, "opt/mcsoa/start.sh").setExecutable(true, false)

        val cmd = listOf(
            prootBin.absolutePath,
            "--link2symlink",
            "-0",
            "-r", rootfs.absolutePath,
            "-b", "/dev",
            "-b", "/proc",
            "-b", "/sys",
            "-b", "${tmpDir.absolutePath}:/tmp",
            "-w", "/opt/mcsoa",
            "/usr/bin/env", "-i",
            "HOME=/root",
            "TERM=xterm-256color",
            "PORT=$port",
            "MCSOA_MOBILE=1",
            "${LocalSecret.ENV}=${LocalSecret.get(context)}",
            "PATH=/root/.bun/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
            "/bin/bash", "/opt/mcsoa/start.sh"
        )

        val pb = ProcessBuilder(cmd).apply {
            redirectErrorStream(true)
            directory(rootfs)
            environment().apply {
                put("PROOT_TMP_DIR", tmpDir.absolutePath)
                put("LD_LIBRARY_PATH", nativeLibDir)
                // Without seccomp, PRoot stops every program at every system call, which is far too slow
                // for old phones. Since Android 8 apps have a filter of their own that gets in the way.
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) put("PROOT_NO_SECCOMP", "1")
                if (loaderBin.exists()) {
                    put("PROOT_LOADER", loaderBin.absolutePath)
                }
            }
        }

        onLog("[PROOT] Launching MCSOA inside Debian PRoot on port $port...")
        try {
            val proc = pb.start()
            process = proc
            running.set(true)

            Thread({
                try {
                    BufferedReader(InputStreamReader(proc.inputStream)).use { reader ->
                        var line: String?
                        while (reader.readLine().also { line = it } != null) {
                            onLog(line!!)
                        }
                    }
                } catch (_: Exception) {
                } finally {
                    val code = try {
                        proc.waitFor()
                    } catch (_: InterruptedException) {
                        -1
                    }
                    running.set(false)
                    onExit(code)
                }
            }, "mcsoa-proot-io").start()
        } catch (e: Exception) {
            running.set(false)
            onLog("[ERROR] Failed to start PRoot: ${e.message}")
            onExit(1)
        }
    }

    override fun stop(onLog: (String) -> Unit) {
        onLog("[PROOT] Stopping PRoot process...")
        running.set(false)
        val proc = process ?: return
        try {
            proc.destroy()
            repeat(40) { if (!hasEnded(proc)) Thread.sleep(100) }
            if (!hasEnded(proc)) kill(proc)
        } catch (_: Exception) {
        } finally {
            process = null
            onLog("[PROOT] PRoot stopped.")
        }
    }
}
