package com.mcsoa.app

import android.content.Context
import java.io.File
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.security.SecureRandom

/**
 * Every app on a phone can reach 127.0.0.1. This secret, readable only by MCSOA, tells the backend
 * which requests come from MCSOA itself; it treats all others like requests from another device.
 */
object LocalSecret {
    const val ENV = "MCSOA_LOCAL_SECRET"
    private const val HEADER = "X-MCSOA-Local"
    private const val COOKIE = "mc_local"

    /** Created on first use. The lock is needed because the service runs in its own process. */
    @Synchronized
    fun get(context: Context): String =
        RandomAccessFile(File(context.filesDir, "local_secret"), "rw").use { file ->
            file.channel.lock().use {
                if (file.length() == 0L) {
                    val bytes = ByteArray(32).also { SecureRandom().nextBytes(it) }
                    file.writeBytes(bytes.joinToString("") { "%02x".format(it) })
                }
                file.seek(0)
                file.readLine()
            }
        }

    fun sign(context: Context, connection: HttpURLConnection) {
        connection.setRequestProperty(HEADER, get(context))
    }

    fun cookie(context: Context): String =
        "$COOKIE=${get(context)}; Path=/; HttpOnly; SameSite=Strict"
}
