package com.mcsoa.app.ui

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.os.Build
import android.os.StatFs
import android.view.View
import android.widget.TextView
import com.mcsoa.app.R
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Fills in and animates the "Phone Check" shown during the first installation. */
fun startAnimatedDeviceCheck(activity: Activity, scope: CoroutineScope) {
    val am = activity.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    val memInfo = ActivityManager.MemoryInfo()
    am.getMemoryInfo(memInfo)
    val totalRamGb = memInfo.totalMem.toDouble() / (1024.0 * 1024.0 * 1024.0)
    val cpuCores = Runtime.getRuntime().availableProcessors()
    val abi = Build.SUPPORTED_ABIS.firstOrNull() ?: "arm64"
    val statFs = StatFs(activity.filesDir.absolutePath)
    val freeGb = statFs.availableBytes.toDouble() / (1024.0 * 1024.0 * 1024.0)
    val deviceName = "${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL}"

    val tvHeader = activity.findViewById<TextView>(R.id.tvDeviceCheckHeader)
    val tvModel = activity.findViewById<TextView>(R.id.tvDeviceModel)
    val rowRam = activity.findViewById<View>(R.id.rowCheckRam)
    val rowCpu = activity.findViewById<View>(R.id.rowCheckCpu)
    val rowStorage = activity.findViewById<View>(R.id.rowCheckStorage)
    val rowAndroid = activity.findViewById<View>(R.id.rowCheckAndroid)
    val cardVerdict = activity.findViewById<View>(R.id.cardDeviceVerdict)

    tvHeader.text = "Analyzing your phone..."
    tvModel.text = deviceName

    activity.findViewById<TextView>(R.id.tvCheckRamVal).text = String.format("%.1f GB RAM", totalRamGb)
    val ramBadge = activity.findViewById<TextView>(R.id.tvCheckRamBadge)
    if (totalRamGb >= 5.5) {
        ramBadge.text = "Great"
        ramBadge.setTextColor(0xFF4ADE80.toInt())
    } else if (totalRamGb >= 3.5) {
        ramBadge.text = "Good"
        ramBadge.setTextColor(0xFF4ADE80.toInt())
    } else {
        ramBadge.text = "Low RAM"
        ramBadge.setTextColor(0xFFFBBF24.toInt())
    }

    activity.findViewById<TextView>(R.id.tvCheckCpuVal).text = "$cpuCores CPU cores ($abi)"
    activity.findViewById<TextView>(R.id.tvCheckCpuBadge).text = if (cpuCores >= 6) "Fast" else "OK"

    activity.findViewById<TextView>(R.id.tvCheckStorageVal).text = String.format("%.1f GB free", freeGb)
    val stBadge = activity.findViewById<TextView>(R.id.tvCheckStorageBadge)
    if (freeGb >= 2.0) {
        stBadge.text = "Plenty"
        stBadge.setTextColor(0xFF4ADE80.toInt())
    } else {
        stBadge.text = "Low space"
        stBadge.setTextColor(0xFFF87171.toInt())
    }

    activity.findViewById<TextView>(R.id.tvCheckAndroidVal).text = "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})"

    val playersTier = when {
        totalRamGb >= 7.5 && cpuCores >= 8 -> "Ideal for 10–20 players"
        totalRamGb >= 5.5 -> "Ideal for 5–10 players"
        totalRamGb >= 3.5 -> "Ideal for 2–5 players"
        else -> "Best for 1–3 players"
    }
    activity.findViewById<TextView>(R.id.tvVerdictTitle).text = "✓ Your phone is ready! ($playersTier)"
    activity.findViewById<TextView>(R.id.tvVerdictDetail).text =
        "Pro Tip: Choose Paper when creating your server — it's faster than Vanilla and gives the smoothest 20 TPS experience on this phone."

    val rows = listOf(rowRam, rowCpu, rowStorage, rowAndroid, cardVerdict)
    rows.forEach { v ->
        v.alpha = 0f
        v.translationY = 24f
    }

    scope.launch {
        for (v in rows) {
            delay(420)
            v.animate().alpha(1f).translationY(0f).setDuration(320).start()
        }
        tvHeader.text = "Phone Check Complete ✓"
    }
}
