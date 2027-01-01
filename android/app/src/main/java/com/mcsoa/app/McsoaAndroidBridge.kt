package com.mcsoa.app

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.widget.Toast
import androidx.core.content.ContextCompat
import com.topjohnwu.superuser.Shell
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File

/**
 * `window.McsoaAndroid` in the dashboard. The WebView calls these methods on its own thread, so
 * everything that touches the UI is posted to the main thread.
 */
class McsoaAndroidBridge(
    private val activity: Activity,
    private val scope: CoroutineScope,
    private val storage: StorageScanner,
    private val actions: Actions
) {

    /** What the dashboard can ask of the app. Always called on the main thread. */
    interface Actions {
        fun askForNotifications()
        fun askForBatteryExemption()
        fun verifyRoot()
        fun switchExecutionMode()
        fun checkForUpdates()
        fun showLogs()
        fun restart()
        fun stop()
        fun runScript(script: String)
        fun clearWebCache()
    }

    @JavascriptInterface
    fun isAndroidApp(): Boolean = true

    @JavascriptInterface
    fun getAppInfoJson(): String {
        val cfg = AppConfig.load(activity)
        val pm = activity.getSystemService(Context.POWER_SERVICE) as PowerManager
        val isRootMode = cfg.mode == ExecutionMode.ROOT_CHROOT
        val permissions = JSONObject().apply {
            put("notifications", hasNotificationPermission())
            put("batteryOptimization", pm.isIgnoringBatteryOptimizations(activity.packageName))
            put(
                "installUnknownApps",
                Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
                    activity.packageManager.canRequestPackageInstalls()
            )
            put(
                "rootAccess",
                isRootMode && runCatching { Shell.getShell().isRoot }.getOrDefault(false)
            )
        }
        return JSONObject().apply {
            put("appVersion", BuildConfig.VERSION_NAME)
            put("appVersionCode", BuildConfig.VERSION_CODE)
            put("coreVersion", AppConfig.readInstalledCoreVersion(activity))
            put("mode", cfg.mode.id)
            put("modeLabel", cfg.mode.label)
            put("isRootMode", isRootMode)
            put("permissions", permissions)
            put("storage", storage.quickResult())
        }.toString()
    }

    @JavascriptInterface
    fun getBetaUpdates(): Boolean = AppConfig.load(activity).betaUpdates

    @JavascriptInterface
    fun setBetaUpdates(enabled: Boolean) {
        AppConfig.save(activity, AppConfig.load(activity).copy(betaUpdates = enabled))
    }

    @JavascriptInterface
    fun requestStorageScan(force: Boolean) {
        val recent = if (force) null else storage.recentResult()
        if (recent != null) {
            sendStorage(recent)
            return
        }
        scope.launch(Dispatchers.IO) {
            storage.scan()?.let { sendStorage(it) }
        }
    }

    private fun sendStorage(result: JSONObject) {
        activity.runOnUiThread {
            actions.runScript("window.__mcsoaOnStorageReady && window.__mcsoaOnStorageReady($result)")
        }
    }

    private fun hasNotificationPermission(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(
                activity,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED

    @JavascriptInterface
    fun requestPermission(type: String) {
        activity.runOnUiThread {
            when (type) {
                "notifications" -> requestNotifications()
                "battery" -> actions.askForBatteryExemption()
                "install_unknown" -> {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        openSettings(
                            Intent(
                                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:${activity.packageName}")
                            )
                        )
                    }
                }
                "root" -> actions.verifyRoot()
            }
        }
    }

    private fun requestNotifications() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            openSettings(
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
            )
        } else if (hasNotificationPermission()) {
            Toast.makeText(activity, "Notifications are already enabled.", Toast.LENGTH_SHORT).show()
        } else {
            actions.askForNotifications()
        }
    }

    private fun openSettings(intent: Intent) {
        runCatching { activity.startActivity(intent) }
    }

    @JavascriptInterface
    fun switchExecutionMode() = activity.runOnUiThread { actions.switchExecutionMode() }

    @JavascriptInterface
    fun checkForUpdates() = activity.runOnUiThread { actions.checkForUpdates() }

    @JavascriptInterface
    fun showAppLogs() = activity.runOnUiThread { actions.showLogs() }

    @JavascriptInterface
    fun restartMcsoa() = activity.runOnUiThread { actions.restart() }

    @JavascriptInterface
    fun stopMcsoa() = activity.runOnUiThread { actions.stop() }

    @JavascriptInterface
    fun isPowerSaveMode(): Boolean =
        (activity.getSystemService(Context.POWER_SERVICE) as PowerManager).isPowerSaveMode

    @JavascriptInterface
    fun openAppList() = activity.runOnUiThread {
        openSettings(Intent(Settings.ACTION_MANAGE_APPLICATIONS_SETTINGS))
    }

    @JavascriptInterface
    fun clearAndroidCache(): String {
        val cacheDir = activity.cacheDir
        val before = storage.dirSize(cacheDir)
        cacheDir.listFiles()?.forEach { f ->
            if (f.name == "proot_tmp") {
                // May be in use: only remove files older than 5 minutes
                val cutoff = System.currentTimeMillis() - 5 * 60_000L
                f.listFiles()?.forEach { tmp: File ->
                    if (tmp.lastModified() < cutoff) tmp.deleteRecursively()
                }
            } else {
                f.deleteRecursively()
            }
        }
        activity.runOnUiThread { actions.clearWebCache() }
        val freed = (before - storage.dirSize(cacheDir)).coerceAtLeast(0L)
        storage.invalidate()
        return JSONObject().apply {
            put("ok", true)
            put("freedBytes", freed)
        }.toString()
    }
}
