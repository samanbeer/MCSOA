package com.mcsoa.app.updater

import android.app.Activity
import android.view.View
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import com.mcsoa.app.AppConfig
import com.mcsoa.app.R
import com.mcsoa.app.daemon.BackendHealth
import com.mcsoa.app.daemon.DaemonState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Finds updates of the app and its Core, offers them and shows their installation. */
class UpdateController(
    private val activity: Activity,
    private val scope: CoroutineScope,
    private val host: Host
) {

    /** The parts of the main screen an update has to control. */
    interface Host {
        val daemonState: DaemonState

        /** Hides the dashboard, which is about to lose its backend. */
        fun leaveDashboard()
        fun startDaemon()
        fun stopDaemon()

        /** Starts the backend and opens the dashboard again. */
        fun startUpdated(port: Int)
        fun refreshDaemonStatus()
    }

    private val banner: LinearLayout = activity.findViewById(R.id.updateBanner)
    private val bannerText: TextView = activity.findViewById(R.id.updateBannerText)
    private val overlay: LinearLayout = activity.findViewById(R.id.updateOverlay)
    private val badgeText: TextView = activity.findViewById(R.id.tvUpdateBadge)
    private val titleText: TextView = activity.findViewById(R.id.tvUpdateTitle)
    private val statusText: TextView = activity.findViewById(R.id.tvUpdateStatus)
    private val percentText: TextView = activity.findViewById(R.id.tvUpdatePercent)
    private val progressBar: ProgressBar = activity.findViewById(R.id.updateProgressBar)

    private var pending: UpdateCheckResult? = null
    private var lastCheckMs: Long = 0L

    /** While true the backend is stopped on purpose and must not be reported as a problem. */
    var isApplyingCore: Boolean = false
        private set

    init {
        val openDialog = View.OnClickListener { pending?.let { showDialog(it) } }
        banner.setOnClickListener(openDialog)
        activity.findViewById<View>(R.id.updateBannerAction).setOnClickListener(openDialog)
    }

    fun check(force: Boolean = false) {
        val now = System.currentTimeMillis()
        if (!force && now - lastCheckMs < 60_000L) return
        lastCheckMs = now

        scope.launch {
            val found = withContext(Dispatchers.IO) {
                runCatching { UpdateManager.checkForUpdates(activity) }.getOrNull()
            } ?: return@launch

            if (!found.coreUpdateAvailable && !found.apkUpdateAvailable) {
                banner.visibility = View.GONE
                if (force) toast("MCSOA is up to date!", Toast.LENGTH_SHORT)
                return@launch
            }

            // Automatic checks respect "Skip version"; anything newer is offered again
            val cfg = AppConfig.load(activity)
            val m = found.manifest
            val result = found.copy(
                apkUpdateAvailable = found.apkUpdateAvailable &&
                    (force || m.apkVersionCode > cfg.skippedApkVersionCode),
                coreUpdateAvailable = found.coreUpdateAvailable &&
                    (force || m.coreVersion != cfg.skippedCoreVersion)
            )
            if (!result.apkUpdateAvailable && !result.coreUpdateAvailable) {
                banner.visibility = View.GONE
                return@launch
            }

            pending = result
            val label = when {
                result.apkUpdateAvailable && result.coreUpdateAvailable ->
                    "MCSOA Update v${m.apkVersionName} (App + Core) available"
                result.apkUpdateAvailable -> "New MCSOA App v${m.apkVersionName} available"
                else -> "MCSOA Core ${m.coreVersion} available"
            }
            banner.visibility = View.VISIBLE
            if (result.runningServers > 0) {
                // Never interrupt a running game: only the banner is shown
                bannerText.text = "$label (server online — tap for What's New)"
            } else {
                bannerText.text = label
                showDialog(result)
            }
        }
    }

    private fun showDialog(result: UpdateCheckResult) {
        val m = result.manifest
        val isApk = result.apkUpdateAvailable
        val isCore = result.coreUpdateAvailable

        val title = when {
            isApk && isCore -> "MCSOA Update v${m.apkVersionName}"
            isApk -> "App Update v${m.apkVersionName}"
            else -> "MCSOA Update (${m.coreVersion})"
        }
        val notes = when {
            isApk && isCore ->
                "App v${m.apkVersionName}:\n${m.apkChangelog}\n\nCore (${m.coreVersion}):\n${m.coreChangelog}"
            isApk -> m.apkChangelog
            else -> m.coreChangelog
        }
        val footer = if (result.runningServers > 0) {
            "\n\n⚠ ${result.runningServers} Minecraft server(s) are currently running. Updating will safely save and restart them."
        } else {
            "\n\nYour worlds, plugins, and server data are preserved."
        }

        AlertDialog.Builder(activity)
            .setTitle(title)
            .setMessage("What's New:\n$notes$footer")
            .setPositiveButton("Update") { _, _ ->
                if (isCore) installCore(result) else installApk(result)
            }
            .setNeutralButton("Skip version") { _, _ ->
                val cfg = AppConfig.load(activity)
                AppConfig.save(
                    activity,
                    cfg.copy(
                        skippedApkVersionCode =
                            if (isApk) m.apkVersionCode else cfg.skippedApkVersionCode,
                        skippedCoreVersion = if (isCore) m.coreVersion else cfg.skippedCoreVersion
                    )
                )
                banner.visibility = View.GONE
                pending = null
            }
            .setNegativeButton("Later", null)
            .show()
    }

    /** Installs the Core and, when there is one, the app update after it. */
    private fun installCore(result: UpdateCheckResult) {
        val withApk = result.apkUpdateAvailable
        val badge = if (withApk) "STEP 1 OF 2 • CORE" else "MCSOA CORE UPDATE"
        val title =
            if (withApk) "Updating to v${result.manifest.apkVersionName}" else "Updating MCSOA"
        isApplyingCore = true
        host.leaveDashboard()
        banner.visibility = View.GONE
        showProgress(badge, title, "Saving worlds and stopping servers...", 2)

        scope.launch {
            try {
                val port = AppConfig.load(activity).port
                waitUntilStopped(port)

                // The Core goes first, so the new app starts directly with it
                withContext(Dispatchers.IO) {
                    UpdateManager.applyCoreUpdate(activity, result.manifest) { pct, msg ->
                        postProgress(badge, title, msg, if (withApk) pct * 45 / 100 else pct)
                    }
                }
                // Without root, Android shows its own installer and takes over from here
                val appIsReady = !withApk || withContext(Dispatchers.IO) {
                    UpdateManager.downloadAndInstallApk(activity, result.manifest) { pct, msg ->
                        postProgress("STEP 2 OF 2 • APP", title, msg, 45 + pct * 55 / 100)
                    }
                }

                pending = null
                finishUpdate()
                if (appIsReady) host.startUpdated(port)
            } catch (e: Exception) {
                finishUpdate()
                toast("Update failed: ${e.message}")
                host.startDaemon()
            }
        }
    }

    private fun installApk(result: UpdateCheckResult) {
        val badge = "MCSOA APP UPDATE"
        val title = "Updating to v${result.manifest.apkVersionName}"
        banner.visibility = View.GONE
        showProgress(badge, title, "Downloading MCSOA APK...", 5)
        scope.launch {
            try {
                withContext(Dispatchers.IO) {
                    UpdateManager.downloadAndInstallApk(activity, result.manifest) { pct, msg ->
                        postProgress(badge, title, msg, pct)
                    }
                }
                finishUpdate()
            } catch (e: Exception) {
                finishUpdate()
                toast("APK update failed: ${e.message}")
                host.refreshDaemonStatus()
            }
        }
    }

    private suspend fun waitUntilStopped(port: Int) {
        val initiallyUp = withContext(Dispatchers.IO) { BackendHealth.isUp(port) }
        if (!initiallyUp && host.daemonState == DaemonState.STOPPED) return

        host.stopDaemon()
        // Longer than the service itself waits for worlds to be saved. Files are never replaced
        // under a backend that is still running.
        repeat(STOP_TIMEOUT_MS / 250) {
            delay(250)
            if (host.daemonState == DaemonState.STOPPED) return
            if (!withContext(Dispatchers.IO) { BackendHealth.isUp(port) }) return
        }
        throw IllegalStateException("MCSOA did not stop in time. Stop your servers and try again.")
    }

    private fun finishUpdate() {
        isApplyingCore = false
        overlay.visibility = View.GONE
    }

    private fun postProgress(badge: String, title: String, status: String, percent: Int) {
        activity.runOnUiThread { showProgress(badge, title, status, percent) }
    }

    private fun showProgress(badge: String, title: String, status: String, percent: Int) {
        val clamped = percent.coerceIn(0, 100)
        overlay.visibility = View.VISIBLE
        badgeText.text = badge
        titleText.text = title
        statusText.text = status
        percentText.text = "$clamped%"
        progressBar.isIndeterminate = false
        progressBar.progress = clamped
    }

    private companion object {
        const val STOP_TIMEOUT_MS = 90_000
    }

    private fun toast(text: String, length: Int = Toast.LENGTH_LONG) {
        Toast.makeText(activity, text, length).show()
    }
}
