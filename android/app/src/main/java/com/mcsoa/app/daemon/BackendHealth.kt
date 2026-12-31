package com.mcsoa.app.daemon

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** Blocking checks of the MCSOA web server on this device. */
object BackendHealth {

    /** The backend answers and runs the installed Core version. */
    fun isFresh(port: Int): Boolean = runCatching {
        val conn = open(port, 500)
        conn.responseCode == 200 &&
            !JSONObject(conn.inputStream.bufferedReader().readText()).optBoolean("stale", false)
    }.getOrDefault(false)

    /** Any backend answers, even an outdated one. */
    fun isUp(port: Int): Boolean =
        runCatching { open(port, 400).responseCode == 200 }.getOrDefault(false)

    /** Minecraft servers that are not stopped yet, or null when the backend is gone. */
    fun runningServers(port: Int): Int? = runCatching {
        val conn = open(port, 2000)
        if (conn.responseCode != 200) return null
        JSONObject(conn.inputStream.bufferedReader().readText()).optInt("runningServers", 0)
    }.getOrNull()

    private fun open(port: Int, timeoutMs: Int): HttpURLConnection {
        val conn = URL("http://127.0.0.1:$port/api/health").openConnection() as HttpURLConnection
        conn.connectTimeout = timeoutMs
        conn.readTimeout = timeoutMs
        return conn
    }
}
