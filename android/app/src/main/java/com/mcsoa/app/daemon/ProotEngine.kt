package com.mcsoa.app.daemon

import android.content.Context
import android.os.Build
import android.os.SystemClock
import com.mcsoa.app.AppConfig
import com.mcsoa.app.LocalSecret
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.util.concurrent.TimeUnit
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
    @Volatile
    private var stopped = false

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
        val rootfs = AppConfig.rootfsDir(context)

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

        stopped = false
        launch(fastModeWorks(onLog), onLog, onExit)
    }

    private fun proot(fast: Boolean, options: List<String>, command: List<String>): ProcessBuilder {
        val nativeLibDir = context.applicationInfo.nativeLibraryDir
        val loaderBin = File(nativeLibDir, "libproot-loader.so")
        val rootfs = AppConfig.rootfsDir(context)
        val tmpDir = AppConfig.prootTmpDir(context)
        val cmd = listOf(File(nativeLibDir, "libproot.so").absolutePath) + options + listOf(
            "--link2symlink",
            "-0",
            "-r", rootfs.absolutePath,
            "-b", "/dev",
            "-b", "/proc",
            "-b", "/sys",
            "-b", "${tmpDir.absolutePath}:/tmp",
            "/usr/bin/env", "-i",
            "HOME=/root",
            "TERM=xterm-256color",
            "PATH=/root/.bun/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
        ) + command
        return ProcessBuilder(cmd).apply {
            redirectErrorStream(true)
            directory(rootfs)
            environment().apply {
                put("PROOT_TMP_DIR", tmpDir.absolutePath)
                put("LD_LIBRARY_PATH", nativeLibDir)
                if (!fast) put("PROOT_NO_SECCOMP", "1")
                if (loaderBin.exists()) put("PROOT_LOADER", loaderBin.absolutePath)
            }
        }
    }

    /**
     * With seccomp, PRoot stops programs only at the system calls it has to change, without it at
     * every one, which makes Java start half as fast and Pumpkin several times slower. Since Android 8 apps have a seccomp filter
     * of their own, and on some phones the two do not get along. So it is tried once with the things
     * MCSOA needs, and again after an update of the app or of Android.
     */
    private fun fastModeWorks(onLog: (String) -> Unit): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true
        val prootBin = File(context.applicationInfo.nativeLibraryDir, "libproot.so")
        val key = "${Build.FINGERPRINT} ${prootBin.length()} ${prootBin.lastModified()}"
        val saved = File(context.filesDir, "proot-fast-mode")
        runCatching { saved.readLines() }.getOrNull()?.let {
            if (it.size == 2 && it[0] == key) return it[1] == "yes"
        }

        val output = File(context.cacheDir, "proot-fast-mode.log")
        val works = runCatching {
            val proc = proot(
                fast = true,
                options = listOf("--kill-on-exit", "-w", "/tmp"),
                command = listOf("/bin/bash", "-c", "exec \"\$(command -v bun || command -v node)\" -e '$FAST_MODE_TEST'")
            ).redirectOutput(output).start()
            if (!proc.waitFor(20, TimeUnit.SECONDS)) {
                proc.destroy()
                if (!proc.waitFor(2, TimeUnit.SECONDS)) proc.destroyForcibly()
            }
            output.readText().contains("fast-mode-works")
        }.getOrDefault(false)
        if (!works) {
            onLog("[PROOT] The fast mode does not work on this phone: " +
                runCatching { output.readText().takeLast(300).trim() }.getOrDefault("no output"))
        }
        output.delete()
        runCatching { saved.writeText("$key\n${if (works) "yes" else "no"}\n") }
        return works
    }

    private fun launch(fast: Boolean, onLog: (String) -> Unit, onExit: (Int) -> Unit) {
        val pb = proot(
            fast,
            options = listOf("-w", "/opt/mcsoa"),
            command = listOf(
                "PORT=$port",
                "MCSOA_MOBILE=1",
                "${LocalSecret.ENV}=${LocalSecret.get(context)}",
                "/bin/bash", "/opt/mcsoa/start.sh"
            )
        )
        val startedAt = SystemClock.elapsedRealtime()

        onLog("[PROOT] Launching MCSOA inside Debian PRoot on port $port (${if (fast) "fast" else "compatible"} mode)...")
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
                    val early = SystemClock.elapsedRealtime() - startedAt < 20_000
                    if (fast && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && code != 0 && early && !stopped) {
                        onLog("[PROOT] Ended with code $code, trying again in the compatible mode...")
                        launch(fast = false, onLog, onExit)
                    } else {
                        onExit(code)
                    }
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
        stopped = true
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

    private companion object {
        /** Files, links, another program, and a connection. No single quotes, it is passed to bash in them. */
        const val FAST_MODE_TEST = """
            const fs = require("fs"), http = require("http"), { execFileSync } = require("child_process");
            const dir = fs.mkdtempSync("/tmp/fast-");
            fs.writeFileSync(dir + "/a", "ok");
            fs.linkSync(dir + "/a", dir + "/b");
            fs.renameSync(dir + "/b", dir + "/c");
            const text = execFileSync("/bin/cat", [dir + "/c"]).toString();
            fs.rmSync(dir, { recursive: true });
            const server = http.createServer((req, res) => res.end(text));
            server.listen(0, "127.0.0.1", async () => {
              const res = await fetch("http://127.0.0.1:" + server.address().port);
              if ((await res.text()) === "ok") console.log("fast-mode-works");
              process.exit(0);
            });
        """
    }
}
