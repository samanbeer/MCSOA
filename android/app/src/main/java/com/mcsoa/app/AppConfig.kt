package com.mcsoa.app

import android.content.Context
import org.json.JSONObject
import java.io.File

enum class ExecutionMode(val id: String, val label: String) {
    ROOT_CHROOT("root_chroot", "Root Chroot (Native Speed)"),
    PROOT("proot", "Non-Root PRoot");

    companion object {
        fun fromId(id: String?): ExecutionMode =
            entries.firstOrNull { it.id == id } ?: PROOT
    }
}

data class McsoaConfig(
    val mode: ExecutionMode = ExecutionMode.PROOT,
    val port: Int = 3000,
    val bootstrapped: Boolean = false,
    val rootfsVersion: String = "",
    val skippedCoreVersion: String = "",
    val skippedApkVersionCode: Int = 0,
    val betaUpdates: Boolean = false
)

/**
 * Cross-process safe JSON config stored in filesDir (SharedPreferences is not multi-process safe).
 */
object AppConfig {
    private const val FILE_NAME = "mcsoa_config.json"

    fun rootfsDir(context: Context): File = File(context.filesDir, "rootfs")
    fun mcsoaAppDir(context: Context): File = File(rootfsDir(context), "opt/mcsoa")
    fun daemonLogFile(context: Context): File = File(context.filesDir, "daemon.log")
    fun prootTmpDir(context: Context): File = File(context.cacheDir, "proot_tmp").apply { mkdirs() }

    fun load(context: Context): McsoaConfig {
        val file = File(context.filesDir, FILE_NAME)
        if (!file.exists()) return McsoaConfig()
        return try {
            val json = JSONObject(file.readText())
            McsoaConfig(
                mode = ExecutionMode.fromId(json.optString("mode", ExecutionMode.PROOT.id)),
                port = json.optInt("port", 3000),
                bootstrapped = json.optBoolean("bootstrapped", false),
                rootfsVersion = json.optString("rootfsVersion", ""),
                skippedCoreVersion = json.optString("skippedCoreVersion", ""),
                skippedApkVersionCode = json.optInt("skippedApkVersionCode", 0),
                betaUpdates = json.optBoolean("betaUpdates", false)
            )
        } catch (_: Exception) {
            McsoaConfig()
        }
    }

    fun save(context: Context, config: McsoaConfig) {
        val json = JSONObject().apply {
            put("mode", config.mode.id)
            put("port", config.port)
            put("bootstrapped", config.bootstrapped)
            put("rootfsVersion", config.rootfsVersion)
            put("skippedCoreVersion", config.skippedCoreVersion)
            put("skippedApkVersionCode", config.skippedApkVersionCode)
            put("betaUpdates", config.betaUpdates)
        }
        val target = File(context.filesDir, FILE_NAME)
        val tmp = File(context.filesDir, "$FILE_NAME.tmp")
        tmp.writeText(json.toString(2))
        tmp.renameTo(target)
    }

    fun readInstalledCoreVersion(context: Context): String {
        val versionFile = File(mcsoaAppDir(context), "version.json")
        if (!versionFile.exists()) return "none"
        return try {
            JSONObject(versionFile.readText()).optString("coreVersion", "none")
        } catch (_: Exception) {
            "none"
        }
    }
}
