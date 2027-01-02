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
import android.webkit.CookieManager
import android.webkit.PermissionRequest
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
import androidx.lifecycle.Lifecycle
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.mcsoa.app.bootstrap.RootfsInstaller
import com.mcsoa.app.daemon.BackendHealth
import com.mcsoa.app.daemon.DaemonContract
import com.mcsoa.app.daemon.DaemonState
import com.mcsoa.app.daemon.McsoaDaemonService
import com.mcsoa.app.ui.MinecraftSplashView
import com.mcsoa.app.ui.startAnimatedDeviceCheck
import com.mcsoa.app.updater.UpdateController
import com.topjohnwu.superuser.Shell
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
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
    private lateinit var tvErrorLog: TextView
    private lateinit var tvRootStatus: TextView
    private lateinit var tvPpkHint: TextView
    private lateinit var rgMode: RadioGroup
    private lateinit var rbRootChroot: RadioButton
    private lateinit var rbProot: RadioButton
    private lateinit var btnInstallAndStart: Button
    private lateinit var btnRetryStart: Button
    private lateinit var btnViewLogs: Button
    private lateinit var btnNativeSettings: ImageButton
    private lateinit var mcSplashView: MinecraftSplashView
    private lateinit var firstRunInstallOverlay: LinearLayout
    private lateinit var tvFirstRunStep: TextView
    private lateinit var tvFirstRunPercent: TextView
    private lateinit var firstRunProgressBar: ProgressBar

    private var webView: WebView? = null
    /** The page in the WebView has finished loading. */
    private var panelReady = false
    private var lastLoadedUrl: String? = null
    private var healthWatchJob: Job? = null
    private var currentDaemonState: DaemonState = DaemonState.STOPPED

    private lateinit var updates: UpdateController
    private val storageScanner by lazy { StorageScanner(this) }

    private val updateHost = object : UpdateController.Host {
        override val daemonState: DaemonState get() = currentDaemonState

        override fun leaveDashboard() {
            healthWatchJob?.cancel()
            mcSplashView.hideImmediately()
            destroyWebViewToFreeRam()
        }

        override fun startDaemon() = startDaemonService()
        override fun stopDaemon() = stopDaemonService()

        override fun startUpdated(port: Int) {
            mcSplashView.startLoadingLoop("Starting updated MCSOA...")
            startDaemonService()
            startHealthWatcher(port, lastLoadedUrl ?: "http://127.0.0.1:$port/server")
        }

        override fun refreshDaemonStatus() = queryDaemonStatus()
    }

    private val bridgeActions = object : McsoaAndroidBridge.Actions {
        override fun askForNotifications() = requestNotificationPermissionIfNeeded()
        override fun askForBatteryExemption() = ensureBatteryOptimizationExempt(forcePrompt = true)
        override fun verifyRoot() = verifyRootBeforeAction(
            onGranted = {
                Toast.makeText(this@MainActivity, "Root access verified.", Toast.LENGTH_SHORT).show()
            },
            onFallbackToProot = {}
        )

        override fun switchExecutionMode() = toggleExecutionMode()
        override fun checkForUpdates() = updates.check(force = true)
        override fun showLogs() = showLogsDialog()
        override fun restart() = restartDaemonService()
        override fun stop() {
            stopDaemonService()
            finish()
        }

        override fun runScript(script: String) {
            webView?.evaluateJavascript(script, null)
        }

        override fun clearWebCache() {
            runCatching { webView?.clearCache(true) }
        }
    }

    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private val filePickerLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val uris = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
            fileChooserCallback?.onReceiveValue(uris)
            fileChooserCallback = null
        }

    private var cameraRequest: PermissionRequest? = null
    private val cameraPermLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            answerCameraRequest(granted)
        }

    private fun answerCameraRequest(granted: Boolean) {
        val request = cameraRequest ?: return
        cameraRequest = null
        runCatching {
            if (granted) request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else request.deny()
        }
    }

    private val notifPermLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { /* best effort */ }

    private val daemonReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != DaemonContract.BROADCAST_STATE) return
            val stateName = intent.getStringExtra(DaemonContract.EXTRA_STATE) ?: return
            val state = runCatching { DaemonState.valueOf(stateName) }.getOrDefault(DaemonState.STOPPED)
            val msg = intent.getStringExtra(DaemonContract.EXTRA_MESSAGE) ?: ""
            onDaemonStateChanged(state, msg)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        bindViews()
        updates = UpdateController(this, scope, updateHost)
        setupBackNavigation()
        requestNotificationPermissionIfNeeded()

        val config = AppConfig.load(this)
        if (!config.bootstrapped) {
            showFirstRunSetup()
        } else {
            ensureBatteryOptimizationExempt()
        }
    }

    override fun onStart() {
        super.onStart()
        val filter = IntentFilter(DaemonContract.BROADCAST_STATE)
        // On older versions this guards the receiver with a permission only MCSOA holds
        ContextCompat.registerReceiver(
            this,
            daemonReceiver,
            filter,
            ContextCompat.RECEIVER_NOT_EXPORTED
        )

        val config = AppConfig.load(this)
        if (config.bootstrapped && !updates.isApplyingCore) {
            openMainMenuOrStart(config)
            updates.check()
        }
    }

    override fun onStop() {
        super.onStop()
        healthWatchJob?.cancel()
        healthWatchJob = null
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
        tvErrorLog = findViewById(R.id.tvErrorLog)
        tvRootStatus = findViewById(R.id.tvRootStatus)
        tvPpkHint = findViewById(R.id.tvPpkHint)
        rgMode = findViewById(R.id.rgMode)
        rbRootChroot = findViewById(R.id.rbRootChroot)
        rbProot = findViewById(R.id.rbProot)
        btnInstallAndStart = findViewById(R.id.btnInstallAndStart)
        btnRetryStart = findViewById(R.id.btnRetryStart)
        btnViewLogs = findViewById(R.id.btnViewLogs)
        btnNativeSettings = findViewById(R.id.btnNativeSettings)
        mcSplashView = findViewById(R.id.mcSplashView)
        firstRunInstallOverlay = findViewById(R.id.firstRunInstallOverlay)
        tvFirstRunStep = findViewById(R.id.tvFirstRunStep)
        tvFirstRunPercent = findViewById(R.id.tvFirstRunPercent)
        firstRunProgressBar = findViewById(R.id.firstRunProgressBar)

        btnRetryStart.setOnClickListener {
            overlayContainer.visibility = View.GONE
            mcSplashView.startLoadingLoop("Starting MCSOA...")
            startDaemonService()
            val cfg = AppConfig.load(this)
            startHealthWatcher(cfg.port, lastLoadedUrl ?: "http://127.0.0.1:${cfg.port}/server")
        }
        btnViewLogs.setOnClickListener { showLogsDialog() }
        btnNativeSettings.setOnClickListener { showNativeSettingsDialog() }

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
        mcSplashView.hideImmediately()
        firstRunInstallOverlay.visibility = View.GONE
        overlayContainer.visibility = View.VISIBLE
        webViewContainer.visibility = View.GONE
        btnNativeSettings.visibility = View.GONE
        setupPanel.visibility = View.VISIBLE
        statusPanel.visibility = View.GONE

        // Default to Non-Root (works on every phone); Root stays greyed out until root permission is detected
        rbProot.isChecked = true
        rbRootChroot.isEnabled = false
        rbRootChroot.alpha = 0.45f
        rbRootChroot.text = "Root Mode (Checking root permission...)"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            tvPpkHint.visibility = View.VISIBLE
        }

        // Probe root availability silently in background and unlock Root option only if granted
        scope.launch {
            val hasRoot = requestAndVerifyRoot()
            if (hasRoot) {
                rbRootChroot.isEnabled = true
                rbRootChroot.alpha = 1.0f
                rbRootChroot.text = "Root Mode (Root detected — Advanced users)"
            } else {
                rbRootChroot.isEnabled = false
                rbRootChroot.alpha = 0.45f
                rbRootChroot.text = "Root Mode (Unavailable — requires root permission in Magisk / KernelSU)"
            }
        }

        btnInstallAndStart.setOnClickListener {
            val chosenMode = if (rbRootChroot.isChecked && rbRootChroot.isEnabled) {
                ExecutionMode.ROOT_CHROOT
            } else {
                ExecutionMode.PROOT
            }
            if (chosenMode == ExecutionMode.ROOT_CHROOT) {
                verifyRootBeforeAction(
                    onGranted = { beginFirstRunInstall(ExecutionMode.ROOT_CHROOT) },
                    onFallbackToProot = {
                        rbProot.isChecked = true
                        beginFirstRunInstall(ExecutionMode.PROOT)
                    }
                )
            } else {
                beginFirstRunInstall(ExecutionMode.PROOT)
            }
        }
    }

    private fun humanizeInstallMessage(raw: String): String {
        return when {
            raw.contains("rootfs", ignoreCase = true) -> "Setting up server engine (1/3)..."
            raw.contains("bun", ignoreCase = true) -> "Installing fast server runtime (2/3)..."
            raw.contains("core", ignoreCase = true) || raw.contains("mcsoa", ignoreCase = true) ->
                "Installing MCSOA dashboard (3/3)..."
            else -> raw
        }
    }

    private fun beginFirstRunInstall(chosenMode: ExecutionMode) {
        setupPanel.visibility = View.GONE
        overlayContainer.visibility = View.GONE
        firstRunInstallOverlay.visibility = View.VISIBLE
        firstRunProgressBar.isIndeterminate = false
        firstRunProgressBar.progress = 0
        tvFirstRunPercent.text = "0%"
        tvFirstRunStep.text = "Preparing MCSOA setup..."
        startAnimatedDeviceCheck(this, scope)

        scope.launch {
            try {
                withContext(Dispatchers.IO) {
                    RootfsInstaller.installAll(this@MainActivity, chosenMode) { pct, msg ->
                        runOnUiThread {
                            firstRunProgressBar.isIndeterminate = false
                            firstRunProgressBar.progress = pct.coerceIn(0, 100)
                            tvFirstRunPercent.text = "${pct.coerceIn(0, 100)}%"
                            tvFirstRunStep.text = humanizeInstallMessage(msg)
                        }
                    }
                }
                firstRunInstallOverlay.visibility = View.GONE
                ensureBatteryOptimizationExempt()
                val cfg = AppConfig.load(this@MainActivity)
                mcSplashView.startLoadingLoop("Starting MCSOA...")
                startDaemonService()
                startHealthWatcher(cfg.port, "http://127.0.0.1:${cfg.port}/server")
            } catch (e: Exception) {
                firstRunInstallOverlay.visibility = View.GONE
                overlayContainer.visibility = View.VISIBLE
                showLoadingOverlay("Setup failed: ${e.message}", indeterminate = false)
                setupPanel.visibility = View.VISIBLE
                btnInstallAndStart.text = "Retry Setup"
            }
        }
    }

    private suspend fun requestAndVerifyRoot(): Boolean = withContext(Dispatchers.IO) {
        runCatching {
            val freshShell = Shell.Builder.create()
                .setFlags(Shell.FLAG_MOUNT_MASTER)
                .setTimeout(10)
                .build()
            val granted = freshShell.isRoot
            runCatching { freshShell.close() }
            granted
        }.getOrDefault(false)
    }

    private fun verifyRootBeforeAction(
        onGranted: () -> Unit,
        onFallbackToProot: () -> Unit
    ) {
        // Fast path: if Magisk / KernelSU / libsu already granted root to this app, proceed immediately
        if (Shell.isAppGrantedRoot() == true) {
            onGranted()
            return
        }
        val config = AppConfig.load(this)
        if (config.bootstrapped) {
            overlayContainer.visibility = View.GONE
            mcSplashView.startLoadingLoop("Requesting root (su) permission...")
        } else {
            showLoadingOverlay("Requesting root (su) permission...", indeterminate = true)
        }
        scope.launch {
            val granted = requestAndVerifyRoot()
            if (granted) {
                onGranted()
            } else {
                mcSplashView.hideImmediately()
                showRootRequiredDialog(
                    onRetry = { verifyRootBeforeAction(onGranted, onFallbackToProot) },
                    onFallbackToProot = onFallbackToProot
                )
            }
        }
    }

    private fun showRootRequiredDialog(
        onRetry: () -> Unit,
        onFallbackToProot: () -> Unit
    ) {
        AlertDialog.Builder(this)
            .setTitle("Root Access Required")
            .setMessage(
                "MCSOA could not obtain root (su) permission.\n\n" +
                    "• KernelSU / APatch: Open your root manager, grant Superuser access to MCSOA, then tap Retry.\n" +
                    "• Magisk: Tap Grant on the Superuser prompt.\n\n" +
                    "Or switch to Non-Root PRoot mode (works without root)."
            )
            .setCancelable(false)
            .setPositiveButton("Retry Root Check") { _, _ -> onRetry() }
            .setNegativeButton("Use Non-Root PRoot") { _, _ -> onFallbackToProot() }
            .show()
    }

    private fun startHealthWatcher(port: Int, targetUrl: String) {
        healthWatchJob?.cancel()
        healthWatchJob = scope.launch {
            repeat(120) {
                delay(400)
                if (updates.isApplyingCore || currentDaemonState == DaemonState.ERROR || currentDaemonState == DaemonState.STOPPED) {
                    return@launch
                }
                val healthy = withContext(Dispatchers.IO) { BackendHealth.isFresh(port) }
                if (healthy) {
                    currentDaemonState = DaemonState.RUNNING
                    overlayContainer.visibility = View.GONE
                    webViewContainer.visibility = View.VISIBLE
                    btnNativeSettings.visibility = View.GONE
                    attachWebViewIfNeeded(lastLoadedUrl ?: targetUrl)
                    return@launch
                }
            }
        }
    }

    private fun openMainMenuOrStart(config: McsoaConfig) {
        val localUrl = lastLoadedUrl ?: "http://127.0.0.1:${config.port}/server"
        overlayContainer.visibility = View.GONE
        mcSplashView.startLoadingLoop("Starting MCSOA...")

        scope.launch {
            val alreadyUp = withContext(Dispatchers.IO) { BackendHealth.isFresh(config.port) }
            if (alreadyUp) {
                // Backend is already up & current: attach WebView behind splash and adopt service silently
                overlayContainer.visibility = View.GONE
                webViewContainer.visibility = View.VISIBLE
                btnNativeSettings.visibility = View.GONE
                attachWebViewIfNeeded(localUrl)
                val intent = Intent(this@MainActivity, McsoaDaemonService::class.java).apply {
                    action = DaemonContract.ACTION_START
                }
                ContextCompat.startForegroundService(this@MainActivity, intent)
            } else {
                startDaemonService()
                startHealthWatcher(config.port, localUrl)
            }
        }
    }

    private fun onDaemonStateChanged(state: DaemonState, message: String) {
        currentDaemonState = state
        if (updates.isApplyingCore && (state == DaemonState.STOPPING || state == DaemonState.STOPPED)) {
            return
        }
        when (state) {
            DaemonState.RUNNING -> {
                healthWatchJob?.cancel()
                overlayContainer.visibility = View.GONE
                webViewContainer.visibility = View.VISIBLE
                btnNativeSettings.visibility = View.GONE
                attachWebViewIfNeeded(lastLoadedUrl ?: "${panelOrigin()}/server")
            }
            DaemonState.STARTING, DaemonState.STOPPING -> {
                if (webView == null || mcSplashView.visibility == View.VISIBLE) {
                    overlayContainer.visibility = View.GONE
                    mcSplashView.startLoadingLoop(message.ifBlank { "Starting MCSOA..." })
                    mcSplashView.updateStatus(message.ifBlank { "Starting MCSOA..." })
                }
            }
            DaemonState.STOPPED -> {
                healthWatchJob?.cancel()
                mcSplashView.hideImmediately()
                destroyWebViewToFreeRam()
                showLoadingOverlay("MCSOA is stopped.", indeterminate = false)
                btnRetryStart.visibility = View.VISIBLE
            }
            DaemonState.ERROR -> {
                healthWatchJob?.cancel()
                mcSplashView.hideImmediately()
                destroyWebViewToFreeRam()
                showErrorOverlay(message.ifBlank { "Could not start MCSOA." })
            }
        }
    }

    private fun showLoadingOverlay(message: String, indeterminate: Boolean) {
        overlayContainer.visibility = View.VISIBLE
        webViewContainer.visibility = View.GONE
        statusPanel.visibility = View.VISIBLE
        progressBar.visibility = View.VISIBLE
        progressBar.isIndeterminate = indeterminate
        tvStatus.text = message
        tvErrorLog.visibility = View.GONE
        btnRetryStart.visibility = View.GONE
        btnViewLogs.visibility = View.GONE
    }

    private fun showErrorOverlay(message: String) {
        overlayContainer.visibility = View.VISIBLE
        webViewContainer.visibility = View.GONE
        statusPanel.visibility = View.VISIBLE
        progressBar.visibility = View.GONE
        tvStatus.text = "Error: $message"
        val logFile = AppConfig.daemonLogFile(this)
        val tail = if (logFile.exists()) {
            logFile.readLines().takeLast(20).joinToString("\n").ifBlank { "(No log output)" }
        } else {
            "(No log output)"
        }
        tvErrorLog.text = tail
        tvErrorLog.visibility = View.VISIBLE
        btnRetryStart.visibility = View.VISIBLE
        btnViewLogs.visibility = View.VISIBLE
        btnNativeSettings.visibility = View.VISIBLE
    }

    private fun panelOrigin(): String = "http://127.0.0.1:${AppConfig.load(this).port}"

    /** Exact match: another app may run its own server on a different port of this phone. */
    private fun isPanel(uri: Uri): Boolean =
        uri.scheme == "http" && "http://${uri.host}:${uri.port}" == panelOrigin()

    @SuppressLint("SetJavaScriptEnabled")
    private fun attachWebViewIfNeeded(url: String) {
        if (!isPanel(Uri.parse(url))) return
        // Hidden in the meantime, for example by a locked screen. onStart comes back here.
        if (!lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) return
        if (webView != null) {
            // The page does not report again that it is ready, and the splash would wait forever
            if (panelReady) mcSplashView.finishAndDismiss()
            return
        }
        CookieManager.getInstance().setCookie(panelOrigin(), LocalSecret.cookie(this))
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
                allowFileAccess = false
                cacheMode = WebSettings.LOAD_DEFAULT
                mediaPlaybackRequiresUserGesture = false
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
                useWideViewPort = false
                loadWithOverviewMode = false
            }
            isHorizontalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            addJavascriptInterface(
                McsoaAndroidBridge(this@MainActivity, scope, storageScanner, bridgeActions),
                "McsoaAndroid"
            )
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val uri = request?.url ?: return false
                    // Only the panel stays inside; other links (e.g. Minecraft EULA, GitHub) open in the browser
                    return if (isPanel(uri)) {
                        false
                    } else {
                        runCatching { startActivity(Intent(Intent.ACTION_VIEW, uri)) }.onFailure {
                            Toast.makeText(this@MainActivity, "No app can open this link.", Toast.LENGTH_SHORT).show()
                        }
                        true
                    }
                }

                override fun onPageFinished(view: WebView?, loadedUrl: String?) {
                    if (loadedUrl != null && isPanel(Uri.parse(loadedUrl))) {
                        lastLoadedUrl = loadedUrl
                        panelReady = true
                        mcSplashView.finishAndDismiss()
                    }
                }
            }
            webChromeClient = object : WebChromeClient() {
                // The panel scans the QR code of another device. Nothing else gets the camera
                override fun onPermissionRequest(request: PermissionRequest) {
                    val wantsCamera = request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)
                    if (!wantsCamera || !isPanel(request.origin)) {
                        request.deny()
                        return
                    }
                    cameraRequest?.deny()
                    cameraRequest = request
                    val allowed = ContextCompat.checkSelfPermission(
                        this@MainActivity, Manifest.permission.CAMERA
                    ) == PackageManager.PERMISSION_GRANTED
                    if (allowed) answerCameraRequest(true) else cameraPermLauncher.launch(Manifest.permission.CAMERA)
                }

                override fun onPermissionRequestCanceled(request: PermissionRequest) {
                    if (cameraRequest === request) cameraRequest = null
                }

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
                        // The download runs outside the WebView and needs its login
                        CookieManager.getInstance().getCookie(dlUrl)?.let { addRequestHeader("Cookie", it) }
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
        wv.url?.takeIf { isPanel(Uri.parse(it)) }?.let { lastLoadedUrl = it }
        webView = null
        panelReady = false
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

    private fun showNativeSettingsDialog() {
        val config = AppConfig.load(this)
        val coreVer = AppConfig.readInstalledCoreVersion(this)
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        val batteryExempt = pm.isIgnoringBatteryOptimizations(packageName)

        val dialog = BottomSheetDialog(this)
        val view = layoutInflater.inflate(R.layout.dialog_settings, null)
        dialog.setContentView(view)

        view.findViewById<TextView>(R.id.tvSettingsVersions).text =
            "App v${BuildConfig.VERSION_NAME}  •  Core $coreVer"
        view.findViewById<TextView>(R.id.tvSettingsModeValue).text = config.mode.label

        val tvBatteryStatus = view.findViewById<TextView>(R.id.tvSettingsBatteryStatus)
        val tvBatteryBadge = view.findViewById<TextView>(R.id.tvSettingsBatteryBadge)
        if (batteryExempt) {
            tvBatteryStatus.text = "Unrestricted background hosting active"
            tvBatteryBadge.text = "Allowed"
            tvBatteryBadge.setTextColor(0xFF4ADE80.toInt())
            tvBatteryBadge.setBackgroundColor(0xFF1E3A2F.toInt())
        } else {
            tvBatteryStatus.text = "Tap to prevent Android from sleeping your server"
            tvBatteryBadge.text = "Enable"
            tvBatteryBadge.setTextColor(0xFFFBBF24.toInt())
            tvBatteryBadge.setBackgroundColor(0xFF3F2E14.toInt())
        }

        view.findViewById<View>(R.id.btnCloseSettings).setOnClickListener {
            dialog.dismiss()
        }
        view.findViewById<View>(R.id.rowSwitchMode).setOnClickListener {
            dialog.dismiss()
            toggleExecutionMode()
        }
        view.findViewById<View>(R.id.rowBattery).setOnClickListener {
            dialog.dismiss()
            ensureBatteryOptimizationExempt(forcePrompt = true)
        }
        view.findViewById<View>(R.id.btnSettingsCheckUpdate).setOnClickListener {
            dialog.dismiss()
            updates.check(force = true)
        }
        view.findViewById<View>(R.id.btnSettingsLogs).setOnClickListener {
            dialog.dismiss()
            showLogsDialog()
        }
        view.findViewById<View>(R.id.btnSettingsRestart).setOnClickListener {
            dialog.dismiss()
            restartDaemonService()
        }
        view.findViewById<View>(R.id.btnSettingsStop).setOnClickListener {
            dialog.dismiss()
            stopDaemonService()
            finish()
        }

        dialog.show()
    }

    private fun toggleExecutionMode() {
        val config = AppConfig.load(this)
        val nextMode = if (config.mode == ExecutionMode.ROOT_CHROOT) {
            ExecutionMode.PROOT
        } else {
            ExecutionMode.ROOT_CHROOT
        }
        val extraNote = if (nextMode == ExecutionMode.ROOT_CHROOT) {
            "\n\nAdvanced users only: requires root permission granted in Magisk / KernelSU."
        } else {
            ""
        }
        AlertDialog.Builder(this)
            .setTitle("Switch Execution Mode")
            .setMessage("Switch to ${nextMode.label}? MCSOA will restart.$extraNote")
            .setPositiveButton("Switch & Restart") { _, _ ->
                if (nextMode == ExecutionMode.ROOT_CHROOT) {
                    verifyRootBeforeAction(
                        onGranted = {
                            AppConfig.save(this, config.copy(mode = ExecutionMode.ROOT_CHROOT))
                            launchDaemonIntent(DaemonContract.ACTION_RESTART)
                        },
                        onFallbackToProot = {
                            AppConfig.save(this, config.copy(mode = ExecutionMode.PROOT))
                            queryDaemonStatus()
                        }
                    )
                } else {
                    AppConfig.save(this, config.copy(mode = ExecutionMode.PROOT))
                    launchDaemonIntent(DaemonContract.ACTION_RESTART)
                }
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
            .setTitle("MCSOA Logs")
            .setMessage(text)
            .setPositiveButton("Close", null)
            .show()
    }

    private fun startDaemonService() {
        val config = AppConfig.load(this)
        if (config.mode == ExecutionMode.ROOT_CHROOT) {
            verifyRootBeforeAction(
                onGranted = { launchDaemonIntent(DaemonContract.ACTION_START) },
                onFallbackToProot = {
                    AppConfig.save(this, config.copy(mode = ExecutionMode.PROOT))
                    launchDaemonIntent(DaemonContract.ACTION_START)
                }
            )
        } else {
            launchDaemonIntent(DaemonContract.ACTION_START)
        }
    }

    private fun stopDaemonService() {
        val intent = Intent(this, McsoaDaemonService::class.java).apply {
            action = DaemonContract.ACTION_STOP
        }
        startService(intent)
    }

    private fun restartDaemonService() {
        val config = AppConfig.load(this)
        destroyWebViewToFreeRam()
        overlayContainer.visibility = View.GONE
        mcSplashView.startLoadingLoop("Restarting MCSOA...")

        val doRestart = {
            launchDaemonIntent(DaemonContract.ACTION_RESTART)
        }

        if (config.mode == ExecutionMode.ROOT_CHROOT) {
            verifyRootBeforeAction(
                onGranted = doRestart,
                onFallbackToProot = {
                    AppConfig.save(this, config.copy(mode = ExecutionMode.PROOT))
                    doRestart()
                }
            )
        } else {
            doRestart()
        }
    }

    private fun launchDaemonIntent(actionName: String) {
        if (webView == null && mcSplashView.visibility != View.VISIBLE) {
            overlayContainer.visibility = View.GONE
            mcSplashView.startLoadingLoop(
                if (actionName == DaemonContract.ACTION_RESTART) "Restarting MCSOA..." else "Starting MCSOA..."
            )
        }
        val intent = Intent(this, McsoaDaemonService::class.java).apply {
            action = actionName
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
