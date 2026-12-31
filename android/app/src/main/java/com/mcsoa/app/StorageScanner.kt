package com.mcsoa.app

import android.content.Context
import android.os.StatFs
import android.system.Os
import android.system.OsConstants
import org.json.JSONObject
import java.io.File

/** Measures how much storage MCSOA uses. Walking the folders takes a while, so results are kept. */
class StorageScanner(private val context: Context) {

    @Volatile
    private var cached: JSONObject? = null

    @Volatile
    private var cachedAtMs: Long = 0L

    @Volatile
    private var running: Boolean = false

    /** The last result when it is recent enough to be shown without a new scan. */
    fun recentResult(): JSONObject? =
        cached?.takeIf { System.currentTimeMillis() - cachedAtMs < 60_000L }

    /** Blocking. Returns null when another scan is already running. */
    fun scan(): JSONObject? {
        synchronized(this) {
            if (running) return null
            running = true
        }
        try {
            val dataDir = File(AppConfig.mcsoaAppDir(context), "data")
            // Single pass over each part: rootfs without data/, data/ and the cache
            val rootfsBytes =
                dirSize(AppConfig.rootfsDir(context), excludePaths = setOf(dataDir.absolutePath))
            val dataBytes = dirSize(dataDir)
            val cacheBytes = dirSize(context.cacheDir)
            val result = describe(rootfsBytes + dataBytes + cacheBytes, rootfsBytes, cacheBytes, false)
            cached = result
            cachedAtMs = System.currentTimeMillis()
            return result
        } finally {
            running = false
        }
    }

    /** Instant answer: current free space with the sizes of the last scan, -1 where unknown. */
    fun quickResult(): JSONObject {
        val last = cached
        return describe(
            last?.optLong("mcsoaTotalBytes", -1L) ?: -1L,
            last?.optLong("rootfsBytes", -1L) ?: -1L,
            last?.optLong("cacheBytes", -1L) ?: -1L,
            last == null
        )
    }

    fun invalidate() {
        cached = null
        cachedAtMs = 0L
    }

    private fun describe(total: Long, rootfs: Long, cache: Long, scanning: Boolean): JSONObject {
        val statFs = StatFs(context.filesDir.absolutePath)
        return JSONObject().apply {
            put("systemTotalBytes", statFs.totalBytes)
            put("systemFreeBytes", statFs.availableBytes)
            put("mcsoaTotalBytes", total)
            put("rootfsBytes", rootfs)
            put("cacheBytes", cache)
            put("scanning", scanning)
        }
    }

    fun dirSize(root: File, excludePaths: Set<String> = emptySet()): Long {
        if (!root.exists()) return 0L
        var total = 0L
        val stack = ArrayDeque<File>()
        stack.add(root)
        val skipDirs = setOf("proc", "sys", "dev")
        val rootfsAbs = AppConfig.rootfsDir(context).absolutePath
        while (stack.isNotEmpty()) {
            val cur = stack.removeLast()
            val abs = cur.absolutePath
            if (abs in excludePaths) continue
            if (cur.parent == rootfsAbs && cur.name in skipDirs) continue
            val st = try {
                Os.lstat(abs)
            } catch (_: Exception) {
                continue
            }
            if (OsConstants.S_ISLNK(st.st_mode)) continue
            if (OsConstants.S_ISREG(st.st_mode)) {
                total += st.st_size
            } else if (OsConstants.S_ISDIR(st.st_mode)) {
                cur.listFiles()?.forEach { child -> stack.add(child) }
            }
        }
        return total
    }
}
