package com.mcsoa.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.mcsoa.app.bootstrap.RootfsInstaller
import com.mcsoa.app.daemon.DaemonContract
import com.mcsoa.app.daemon.DaemonState
import com.mcsoa.app.daemon.McsoaDaemonService
import com.mcsoa.app.updater.UpdateCheckResult
import com.mcsoa.app.updater.UpdateManager
import com.topjohnwu.superuser.Shell
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Main UI Process (`com.mcsoa.app`).
 * Keeps ONLY the UI shell + WebView. Destroys WebView whenever the activity goes to background
 * (onStop) to immediately release ~150-300 MB of Chromium RAM for the Minecraft server running in `:daemon`.
 */
class MainActivity : AppCompatActivity() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    private lateinit var webViewContainer: FrameLayout
    private lateinit var overlayContainer: ScrollView
    private lateinit var setupPanel: LinearLayout
    private lateinit var statusPanel: LinearLayout
    private lateinit var progressBar: ProgressBar
    private lateinit var tvStatus: TextView
    private lateinit var tvRootStatus: TextView
    private lateinit var tvPpkHint: TextView
    private lateinit var rgMode: RadioGroup
    private lateinit var rbRootChroot: RadioButton
    private lateinit var rbProot: RadioButton
    private lateinit var btnInstallAndStart: Button
    private lateinit var btnRetryStart: Button
    private lateinit var btnViewLogs: Button
    private lateinit var btnNativeSettings: ImageButton
    private lateinit var updateBanner: LinearLayout
    private lateinit var updateBannerText: TextView
    private lateinit var updateBannerAction: TextView

    private var webView: WebView? = null
    private var lastLoadedUrl: String? = null
    private var currentDaemonState: DaemonState = DaemonState.STOPPED
    private var currentLanUrl: String = ""
    private var pendingUpdate: UpdateCheckResult? = null
    private var lastUpdateCheckMs: Long = 0L

    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private val filePickerLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val uris = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
            fileChooserCallback?.onReceiveValue(uris)
            fileChooserCallback = null
        }

    private val notifPermLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { /* best effort */ }

    private val daemonReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != DaemonContract.BROADCAST_STATE) return
            val stateName = intent.getStringExtra(DaemonContract.EXTRA_STATE) ?: return
            val state = runCatching { DaemonState.valueOf(stateName) }.getOrDefault(DaemonState.STOPPED)
            val msg = intent.getStringExtra(DaemonContract.EXTRA_MESSAGE) ?: ""
            val localUrl = intent.getStringExtra(DaemonContract.EXTRA_URL) ?: "http://127.0.0.1:3000/server"
            currentLanUrl = intent.getStringExtra(DaemonContract.EXTRA_LAN_URL) ?: localUrl
            onDaemonStateChanged(state, msg, localUrl)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        bindViews()
        setupBackNavigation()
        requestNotificationPermissionIfNeeded()

        val config = AppConfig.load(this)
        if (!config.bootstrapped) {
            showFirstRunSetup()
        } else {
            ensureBatteryOptimizationExempt()
            showLoadingOverlay("Connecting to MCSOA daemon...", indeterminate = true)
            startDaemonService()
        }
    }

    override fun onStart() {
        super.onStart()
        val filter = IntentFilter(DaemonContract.BROADCAST_STATE)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(daemonReceiver, filter, RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            registerReceiver(daemonReceiver, filter)
        }

        val config = AppConfig.load(this)
        if (config.bootstrapped) {
            queryDaemonStatus()
            checkForUpdatesIfNeeded()
        }
    }

    override fun onStop() {
        super.onStop()
        try {
            unregisterReceiver(daemonReceiver)
        } catch (_: Exception) {
        }
        // Release Chromium WebView memory immediately when UI goes to background!
        destroyWebViewToFreeRam()
    }

    override fun onDestroy() {
        destroyWebViewToFreeRam()
        scope.cancel()
        super.onDestroy()
    }

    private fun bindViews() {
        webViewContainer = findViewById(R.id.webViewContainer)
        overlayContainer = findViewById(R.id.overlayContainer)
        setupPanel = findViewById(R.id.setupPanel)
        statusPanel = findViewById(R.id.statusPanel)
        progressBar = findViewById(R.id.progressBar)
        tvStatus = findViewById(R.id.tvStatus)
        tvRootStatus = findViewById(R.id.tvRootStatus)
        tvPpkHint = findViewById(R.id.tvPpkHint)
        rgMode = findViewById(R.id.rgMode)
        rbRootChroot = findViewById(R.id.rbRootChroot)
        rbProot = findViewById(R.id.rbProot)
        btnInstallAndStart = findViewById(R.id.btnInstallAndStart)
        btnRetryStart = findViewById(R.id.btnRetryStart)
        btnViewLogs = findViewById(R.id.btnViewLogs)
        btnNativeSettings = findViewById(R.id.btnNativeSettings)
        updateBanner = findViewById(R.id.updateBanner)
        updateBannerText = findViewById(R.id.updateBannerText)
        updateBannerAction = findViewById(R.id.updateBannerAction)

        btnRetryStart.setOnClickListener {
            showLoadingOverlay("Starting MCSOA daemon...", indeterminate = true)
            startDaemonService()
        }
        btnViewLogs.setOnClickListener { showLogsDialog() }
        btnNativeSettings.setOnClickListener { showNativeSettingsDialog() }

        val openUpdateDialog = View.OnClickListener {
            pendingUpdate?.let { showUpdateDialog(it) }
        }
        updateBanner.setOnClickListener(openUpdateDialog)
        updateBannerAction.setOnClickListener(openUpdateDialog)

        rgMode.setOnCheckedChangeListener { _, checkedId ->
            tvPpkHint.visibility =
                if (checkedId == R.id.rbProot && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    View.VISIBLE
                } else {
                    View.GONE
                }
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val wv = webView
                if (wv != null && wv.canGoBack()) {
                    wv.goBack()
                } else {
                    // Move task to back instead of killing daemon
                    moveTaskToBack(true)
                }
            }
        })
    }

    private fun showFirstRunSetup() {
        overlayContainer.visibility = View.VISIBLE
        webViewContainer.visibility = View.GONE
        btnNativeSettings.visibility = View.GONE
        setupPanel.visibility = View.VISIBLE
        statusPanel.visibility = View.GONE

        scope.launch {
            val hasRoot = withContext(Dispatchers.IO) {
                runCatching { Shell.getShell().isRoot }.getOrDefault(false)
            }
            if (hasRoot) {
                tvRootStatus.text = "Root detected — Root Chroot recommended for native kernel speed."
                rbRootChroot.isChecked = true
            } else {
                tvRootStatus.text = "No root detected — Non-Root PRoot will be used."
                rbRootChroot.isEnabled = false
                rbProot.isChecked = true
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    tvPpkHint.visibility = View.VISIBLE
                }
            }
        }

        btnInstallAndStart.setOnClickListener {
            val chosenMode = if (rbRootChroot.isChecked) ExecutionMode.ROOT_CHROOT else ExecutionMode.PROOT
            setupPanel.visibility = View.GONE
            showLoadingOverlay("Preparing automatic Debian & MCSOA setup...", indeterminate = false)
            progressBar.progress = 0

            scope.launch {
                try {
                    withContext(Dispatchers.IO) {
                        RootfsInstaller.installAll(this@MainActivity, chosenMode) { pct, msg ->
                            runOnUiThread {
                                progressBar.isIndeterminate = false
                                progressBar.progress = pct
                                tvStatus.text = msg
                            }
                        }
                    }
                    ensureBatteryOptimizationExempt()
                    showLoadingOverlay("Launching MCSOA daemon...", indeterminate = true)
                    startDaemonService()
                } catch (e: Exception) {
                    progressBar.isIndeterminate = false
                    tvStatus.text = "Setup failed: ${e.message}"
                    setupPanel.visibility = View.VISIBLE
                    btnInstallAndStart.text = "Retry Setup"
                }
            }
        }
    }

    private fun onDaemonStateChanged(state: DaemonState, message: String, localUrl: String) {
        currentDaemonState = state
        when (state) {
            DaemonState.RUNNING -> {
                overlayContainer.visibility = View.GONE
                webViewContainer.visibility = View.VISIBLE
                btnNativeSettings.visibility = View.VISIBLE
                attachWebViewIfNeeded(lastLoadedUrl ?: localUrl)
            }
            DaemonState.STARTING, DaemonState.STOPPING -> {
                showLoadingOverlay(message.ifBlank { "Starting MCSOA..." }, indeterminate = true)
            }
            DaemonState.STOPPED -> {
                destroyWebViewToFreeRam()
                showLoadingOverlay("MCSOA daemon is stopped.", indeterminate = false)
                btnRetryStart.visibility = View.VISIBLE
            }
            DaemonState.ERROR -> {
                destroyWebViewToFreeRam()
                showLoadingOverlay(message.ifBlank { "Daemon error — check logs." }, indeterminate = false)
                btnRetryStart.visibility = View.VISIBLE
            }
        }
    }

    private fun showLoadingOverlay(message: String, indeterminate: Boolean) {
        overlayContainer.visibility = View.VISIBLE
        webViewContainer.visibility = View.GONE
        statusPanel.visibility = View.VISIBLE
        progressBar.isIndeterminate = indeterminate
        tvStatus.text = message
        btnRetryStart.visibility = View.GONE
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun attachWebViewIfNeeded(url: String) {
        if (webView != null) return
        val wv = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(0xFF1E2024.toInt())
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                allowFileAccess = true
                mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
                cacheMode = WebSettings.LOAD_DEFAULT
                mediaPlaybackRequiresUserGesture = false
            }
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val uri = request?.url ?: return false
                    // Keep localhost inside WebView; open external links (e.g. Minecraft EULA, GitHub) in browser
                    return if (uri.host == "127.0.0.1" || uri.host == "localhost") {
                        false
                    } else {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                        true
                    }
                }

                override fun onPageFinished(view: WebView?, loadedUrl: String?) {
                    if (loadedUrl != null && loadedUrl.startsWith("http://127.0.0.1")) {
                        lastLoadedUrl = loadedUrl
                    }
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    fileChooserCallback?.onReceiveValue(null)
                    fileChooserCallback = filePathCallback
                    return try {
                        val intent = fileChooserParams?.createIntent()
                            ?: Intent(Intent.ACTION_GET_CONTENT).apply { type = "*/*" }
                        filePickerLauncher.launch(intent)
                        true
                    } catch (_: Exception) {
                        fileChooserCallback = null
                        false
                    }
                }
            }
            setDownloadListener { dlUrl, _, contentDisposition, mimeType, _ ->
                try {
                    val req = DownloadManager.Request(Uri.parse(dlUrl)).apply {
                        setMimeType(mimeType)
                        setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                        setDestinationInExternalPublicDir(
                            Environment.DIRECTORY_DOWNLOADS,
                            android.webkit.URLUtil.guessFileName(dlUrl, contentDisposition, mimeType)
                        )
                    }
                    val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                    dm.enqueue(req)
                    Toast.makeText(this@MainActivity, "Download started...", Toast.LENGTH_SHORT).show()
                } catch (e: Exception) {
                    Toast.makeText(this@MainActivity, "Download failed: ${e.message}", Toast.LENGTH_SHORT).show()
                }
            }
        }
        webViewContainer.removeAllViews()
        webViewContainer.addView(wv)
        webView = wv
        wv.loadUrl(url)
    }

    private fun destroyWebViewToFreeRam() {
        val wv = webView ?: return
        lastLoadedUrl = wv.url ?: lastLoadedUrl
        webView = null
        try {
            webViewContainer.removeAllViews()
            wv.stopLoading()
            wv.loadUrl("about:blank")
            wv.clearHistory()
            wv.removeAllViews()
            wv.destroy()
        } catch (_: Exception) {
        }
    }

    private fun checkForUpdatesIfNeeded(force: Boolean = false) {
        val now = System.currentTimeMillis()
        if (!force && now - lastUpdateCheckMs < 60_000L) return
        lastUpdateCheckMs = now

        scope.launch {
            val result = withContext(Dispatchers.IO) {
                runCatching { UpdateManager.checkForUpdates(this@MainActivity) }.getOrNull()
            } ?: return@launch

            if (!result.coreUpdateAvailable && !result.apkUpdateAvailable) {
                updateBanner.visibility = View.GONE
                if (force) {
                    Toast.makeText(this@MainActivity, "MCSOA is up to date!", Toast.LENGTH_SHORT).show()
                }
                return@launch
            }

            pendingUpdate = result
            val label = when {
                result.apkUpdateAvailable -> "New MCSOA App v${result.manifest.apkVersionName} available"
                else -> "MCSOA Core ${result.manifest.coreVersion} available"
            }

            if (result.runningServers > 0) {
                // NEVER kick players mid-game: show non-intrusive banner with What's New
                updateBannerText.text = "$label (server online — tap for What's New)"
                updateBanner.visibility = View.VISIBLE
            } else {
                updateBanner.visibility = View.VISIBLE
                updateBannerText.text = label
                showUpdateDialog(result)
            }
        }
    }

    private fun showUpdateDialog(result: UpdateCheckResult) {
        val m = result.manifest
        val isApk = result.apkUpdateAvailable
        val title = if (isApk) {
            "App Update v${m.apkVersionName}"
        } else {
            "MCSOA Update (${m.coreVersion})"
        }
        val notes = if (isApk) m.apkChangelog else m.coreChangelog
        val serverWarn = if (result.runningServers > 0) {
            "\n\n⚠ ${result.runningServers} Minecraft server(s) are currently running. Updating will safely save and restart them."
        } else {
            "\n\nYour worlds, plugins, and server data are preserved."
        }

        val actionLabel = when {
            isApk -> "Download & Install APK"
            result.runningServers > 0 -> "Restart & Update"
            else -> "Update Now"
        }

        AlertDialog.Builder(this)
            .setTitle(title)
            .setMessage("What's New:\n$notes$serverWarn")
            .setPositiveButton(actionLabel) { _, _ ->
                if (isApk) {
                    performApkUpdate(result)
                } else {
                    performCoreOtaUpdate(result)
                }
            }
            .setNegativeButton("Later", null)
            .show()
    }

    private fun performCoreOtaUpdate(result: UpdateCheckResult) {
        updateBanner.visibility = View.GONE
        destroyWebViewToFreeRam()
        showLoadingOverlay("Stopping MCSOA daemon for update...", indeterminate = false)

        scope.launch {
            try {
                stopDaemonService()
                // Wait briefly for graceful MC server shutdown & unmount
                delay(2500)
                withContext(Dispatchers.IO) {
                    UpdateManager.applyCoreUpdate(this@MainActivity, result.manifest) { pct, msg ->
                        runOnUiThread {
                            progressBar.isIndeterminate = false
                            progressBar.progress = pct
                            tvStatus.text = msg
                        }
                    }
                }
                pendingUpdate = null
                showLoadingOverlay("Restarting MCSOA...", indeterminate = true)
                startDaemonService()
            } catch (e: Exception) {
                Toast.makeText(this@MainActivity, "Update failed: ${e.message}", Toast.LENGTH_LONG).show()
                startDaemonService()
            }
        }
    }

    private fun performApkUpdate(result: UpdateCheckResult) {
        showLoadingOverlay("Downloading MCSOA APK...", indeterminate = false)
        scope.launch {
            try {
                withContext(Dispatchers.IO) {
                    UpdateManager.downloadAndInstallApk(this@MainActivity, result.manifest) { pct, msg ->
                        runOnUiThread {
                            progressBar.isIndeterminate = false
                            progressBar.progress = pct
                            tvStatus.text = msg
                        }
                    }
                }
            } catch (e: Exception) {
                Toast.makeText(this@MainActivity, "APK update failed: ${e.message}", Toast.LENGTH_LONG).show()
                queryDaemonStatus()
            }
        }
    }

    private fun showNativeSettingsDialog() {
        val config = AppConfig.load(this)
        val coreVer = AppConfig.readInstalledCoreVersion(this)
        val items = arrayOf(
            "Mode: ${config.mode.label} (Switch)",
            "Check for Updates (Core: $coreVer • APK: ${BuildConfig.VERSION_NAME})",
            "Battery Optimization Exemption",
            "View Daemon Logs",
            "Restart Daemon",
            "Stop Daemon & Exit"
        )
        AlertDialog.Builder(this)
            .setTitle("MCSOA App Settings")
            .setItems(items) { _, which ->
                when (which) {
                    0 -> toggleExecutionMode()
                    1 -> checkForUpdatesIfNeeded(force = true)
                    2 -> ensureBatteryOptimizationExempt(forcePrompt = true)
                    3 -> showLogsDialog()
                    4 -> restartDaemonService()
                    5 -> {
                        stopDaemonService()
                        finish()
                    }
                }
            }
            .setNegativeButton("Close", null)
            .show()
    }

    private fun toggleExecutionMode() {
        val config = AppConfig.load(this)
        val nextMode = if (config.mode == ExecutionMode.ROOT_CHROOT) {
            ExecutionMode.PROOT
        } else {
            ExecutionMode.ROOT_CHROOT
        }
        AlertDialog.Builder(this)
            .setTitle("Switch Execution Mode")
            .setMessage("Switch to ${nextMode.label}? The daemon will restart.")
            .setPositiveButton("Switch & Restart") { _, _ ->
                AppConfig.save(this, config.copy(mode = nextMode))
                restartDaemonService()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun showLogsDialog() {
        val logFile = AppConfig.daemonLogFile(this)
        val text = if (logFile.exists()) {
            logFile.readLines().takeLast(120).joinToString("\n").ifBlank { "(No logs yet)" }
        } else {
            "(No daemon logs yet)"
        }
        AlertDialog.Builder(this)
            .setTitle("MCSOA Daemon Logs")
            .setMessage(text)
            .setPositiveButton("Close", null)
            .show()
    }

    private fun startDaemonService() {
        val intent = Intent(this, McsoaDaemonService::class.java).apply {
            action = DaemonContract.ACTION_START
        }
        ContextCompat.startForegroundService(this, intent)
    }

    private fun stopDaemonService() {
        val intent = Intent(this, McsoaDaemonService::class.java).apply {
            action = DaemonContract.ACTION_STOP
        }
        startService(intent)
    }

    private fun restartDaemonService() {
        val intent = Intent(this, McsoaDaemonService::class.java).apply {
            action = DaemonContract.ACTION_RESTART
        }
        ContextCompat.startForegroundService(this, intent)
    }

    private fun queryDaemonStatus() {
        val intent = Intent(this, McsoaDaemonService::class.java).apply {
            action = DaemonContract.ACTION_QUERY_STATUS
        }
        runCatching { startService(intent) }
    }

    @SuppressLint("BatteryLife")
    private fun ensureBatteryOptimizationExempt(forcePrompt: Boolean = false) {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (pm.isIgnoringBatteryOptimizations(packageName)) {
            if (forcePrompt) {
                Toast.makeText(this, "Already exempt from battery optimization.", Toast.LENGTH_SHORT).show()
            }
            return
        }
        runCatching {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:$packageName")
            }
            startActivity(intent)
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }
}
