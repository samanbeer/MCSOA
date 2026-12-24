package com.mcsoa.app.daemon

interface RuntimeEngine {
    val name: String
    fun start(onLog: (String) -> Unit, onExit: (Int) -> Unit)
    fun stop(onLog: (String) -> Unit)
    fun isAlive(): Boolean
}
