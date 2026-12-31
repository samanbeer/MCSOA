package com.mcsoa.app.updater

import android.content.Context
import android.content.Intent
import androidx.core.content.FileProvider
import com.mcsoa.app.AppConfig
import com.mcsoa.app.BuildConfig
import com.mcsoa.app.ExecutionMode
import com.mcsoa.app.bootstrap.ArchiveExtractor
import com.topjohnwu.superuser.Shell
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

data class UpdateManifest(
    val coreVersion: String,
    val coreUrl: String,
    val coreSha256: String,
    val coreChangelog: String,
    val apkVersionCode: Int,
    val apkVersionName: String,
    val apkUrl: String,
    val apkSha256: String,
    val apkChangelog: String,
    val rootfsUrls: Map<String, String>,
    val bunUrls: Map<String, String>,
    val rootfsSha256: Map<String, String>,
    val bunSha256: Map<String, String>
)

data class UpdateCheckResult(
    val manifest: UpdateManifest,
    val coreUpdateAvailable: Boolean,
    val apkUpdateAvailable: Boolean,
    val runningServers: Int
)

object UpdateManager {

    /** The stable manifest. Users of the beta channel get its Core on top. */
    fun fetchManifest(context: Context): UpdateManifest {
        val json = fetchJson(BuildConfig.UPDATE_MANIFEST_URL)
        if (AppConfig.load(context).betaUpdates) {
            // The beta manifest only describes the Core. Without one, stable updates keep working.
            runCatching { fetchJson(BuildConfig.BETA_MANIFEST_URL) }.getOrNull()?.let { beta ->
                listOf("coreVersion", "coreUrl", "coreSha256", "coreChangelog")
                    .filter { beta.has(it) }
                    .forEach { json.put(it, beta.getString(it)) }
            }
        }

        return UpdateManifest(
            coreVersion = json.optString("coreVersion", "dev"),
            coreUrl = json.optString("coreUrl", ""),
            coreSha256 = json.optString("coreSha256", ""),
            coreChangelog = json.optString("coreChangelog", "Bug fixes and improvements."),
            apkVersionCode = json.optInt("apkVersionCode", BuildConfig.VERSION_CODE),
            apkVersionName = json.optString("apkVersionName", BuildConfig.VERSION_NAME),
            apkUrl = json.optString("apkUrl", ""),
            apkSha256 = json.optString("apkSha256", ""),
            apkChangelog = json.optString("apkChangelog", "Native Android shell optimizations."),
            rootfsUrls = stringMap(json, "rootfsUrls"),
            bunUrls = stringMap(json, "bunUrls"),
            rootfsSha256 = stringMap(json, "rootfsSha256"),
            bunSha256 = stringMap(json, "bunSha256")
        )
    }

    private fun fetchJson(url: String): JSONObject {
        val conn = openFollowRedirects("$url?t=${System.currentTimeMillis() / 1000}")
        return JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
    }

    private fun stringMap(json: JSONObject, key: String): Map<String, String> {
        val obj = json.optJSONObject(key) ?: return emptyMap()
        return obj.keys().asSequence().associateWith { obj.getString(it) }
    }

    /** Deletes the file and throws unless it matches the checksum. */
    fun verifySha256(file: File, expected: String, name: String) {
        if (expected.isBlank() || !sha256(file).equals(expected, ignoreCase = true)) {
            file.delete()
            throw IllegalStateException("Checksum verification failed for $name.")
        }
    }

    fun checkForUpdates(context: Context): UpdateCheckResult {
        val manifest = fetchManifest(context)
        val installedCore = AppConfig.readInstalledCoreVersion(context)
        val coreUpdate = manifest.coreUrl.isNotBlank() &&
            manifest.coreVersion != "dev" &&
            manifest.coreVersion != installedCore
        val apkUpdate = manifest.apkUrl.isNotBlank() &&
            manifest.apkVersionCode > BuildConfig.VERSION_CODE
        val runningServers = queryRunningServersCount(AppConfig.load(context).port)
        return UpdateCheckResult(
            manifest = manifest,
            coreUpdateAvailable = coreUpdate,
            apkUpdateAvailable = apkUpdate,
            runningServers = runningServers
        )
    }

    fun queryRunningServersCount(port: Int): Int {
        return try {
            val conn = URL("http://127.0.0.1:$port/api/health").openConnection() as HttpURLConnection
            conn.connectTimeout = 1500
            conn.readTimeout = 1500
            if (conn.responseCode != 200) return 0
            val json = JSONObject(conn.inputStream.bufferedReader().readText())
            json.optInt("runningServers", 0)
        } catch (_: Exception) {
            0
        }
    }

    /**
     * Downloads and extracts mcsoa-core.tar.gz into /opt/mcsoa while strictly preserving data/.
     * Caller should stop the daemon before calling this, then restart it afterwards.
     */
    fun applyCoreUpdate(
        context: Context,
        manifest: UpdateManifest,
        onProgress: (Int, String) -> Unit
    ) {
        val cacheDir = File(context.cacheDir, "updates").apply { mkdirs() }
        val bundleFile = File(cacheDir, "mcsoa-core.tar.gz")

        onProgress(10, "Downloading MCSOA Core ${manifest.coreVersion}...")
        downloadFile(manifest.coreUrl, bundleFile) { pct ->
            onProgress(10 + (pct * 0.55).toInt(), "Downloading MCSOA Core ($pct%)...")
        }

        onProgress(70, "Verifying SHA-256 checksum...")
        verifySha256(bundleFile, manifest.coreSha256, "MCSOA Core")

        onProgress(80, "Installing update (preserving server worlds & data)...")
        val mcsoaDir = AppConfig.mcsoaAppDir(context)
        mcsoaDir.mkdirs()

        // Clean old build outputs so removed files don't linger, but NEVER touch data/
        File(mcsoaDir, "frontend/dist").deleteRecursively()
        File(mcsoaDir, "backend/dist").deleteRecursively()

        ArchiveExtractor.extractTar(
            archiveFile = bundleFile,
            destDir = mcsoaDir,
            preservePaths = setOf("data")
        )
        File(mcsoaDir, "start.sh").setExecutable(true, false)
        bundleFile.delete()

        onProgress(100, "Core updated to ${manifest.coreVersion}!")
    }

    /**
     * Downloads native APK update and triggers installation.
     * On Root devices, supports silent `pm install -r` or falls back to standard Android installer.
     */
    fun downloadAndInstallApk(
        context: Context,
        manifest: UpdateManifest,
        onProgress: (Int, String) -> Unit
    ): Boolean {
        val cacheDir = File(context.cacheDir, "updates").apply { mkdirs() }
        val apkFile = File(cacheDir, "mcsoa-update.apk")

        onProgress(5, "Downloading MCSOA APK v${manifest.apkVersionName}...")
        downloadFile(manifest.apkUrl, apkFile) { pct ->
            onProgress(5 + (pct * 0.85).toInt(), "Downloading APK ($pct%)...")
        }

        onProgress(92, "Verifying APK checksum...")
        verifySha256(apkFile, manifest.apkSha256, "the APK")

        val config = AppConfig.load(context)
        if (config.mode == ExecutionMode.ROOT_CHROOT && Shell.getShell().isRoot) {
            onProgress(96, "Installing APK via root...")
            val res = Shell.cmd("pm install -r \"${apkFile.absolutePath}\"").exec()
            if (res.isSuccess) {
                onProgress(100, "APK installed!")
                return true
            }
        }

        // Standard Android package installer intent via FileProvider
        onProgress(100, "Opening Android installer...")
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", apkFile)
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(intent)
        return false
    }

    fun downloadFile(urlStr: String, target: File, onPercent: ((Int) -> Unit)? = null) {
        val conn = openFollowRedirects(urlStr)
        val total = conn.contentLengthLong
        target.parentFile?.mkdirs()
        val tmp = File(target.parentFile, "${target.name}.part")
        BufferedInputStream(conn.inputStream, 64 * 1024).use { input ->
            FileOutputStream(tmp).use { output ->
                val buf = ByteArray(64 * 1024)
                var downloaded = 0L
                var lastPct = -1
                var read: Int
                while (input.read(buf).also { read = it } != -1) {
                    output.write(buf, 0, read)
                    downloaded += read
                    if (total > 0) {
                        val pct = ((downloaded * 100) / total).toInt().coerceIn(0, 100)
                        if (pct != lastPct) {
                            lastPct = pct
                            onPercent?.invoke(pct)
                        }
                    }
                }
            }
        }
        if (target.exists()) target.delete()
        tmp.renameTo(target)
    }

    private fun openFollowRedirects(urlStr: String): HttpURLConnection {
        var currentUrl = urlStr
        repeat(8) {
            val conn = URL(currentUrl).openConnection() as HttpURLConnection
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 15_000
            conn.readTimeout = 60_000
            conn.setRequestProperty("User-Agent", "MCSOA-Android/${BuildConfig.VERSION_NAME}")
            val code = conn.responseCode
            if (code in 300..399) {
                val location = conn.getHeaderField("Location")
                    ?: throw IllegalStateException("Redirect without Location header from $currentUrl")
                currentUrl = URL(URL(currentUrl), location).toString()
                conn.disconnect()
            } else if (code in 200..299) {
                return conn
            } else {
                throw IllegalStateException("HTTP $code downloading $currentUrl")
            }
        }
        throw IllegalStateException("Too many redirects for $urlStr")
    }

    private fun sha256(file: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { fis ->
            val buf = ByteArray(64 * 1024)
            var read: Int
            while (fis.read(buf).also { read = it } != -1) {
                md.update(buf, 0, read)
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }
}
