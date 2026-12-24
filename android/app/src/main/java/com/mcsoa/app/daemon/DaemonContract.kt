package com.mcsoa.app.daemon

enum class DaemonState {
    STOPPED,
    STARTING,
    RUNNING,
    STOPPING,
    ERROR
}

object DaemonContract {
    const val ACTION_START = "com.mcsoa.app.action.START_DAEMON"
    const val ACTION_STOP = "com.mcsoa.app.action.STOP_DAEMON"
    const val ACTION_RESTART = "com.mcsoa.app.action.RESTART_DAEMON"
    const val ACTION_QUERY_STATUS = "com.mcsoa.app.action.QUERY_STATUS"

    const val BROADCAST_STATE = "com.mcsoa.app.broadcast.DAEMON_STATE"
    const val EXTRA_STATE = "extra_state"
    const val EXTRA_MESSAGE = "extra_message"
    const val EXTRA_MODE = "extra_mode"
    const val EXTRA_URL = "extra_url"
    const val EXTRA_LAN_URL = "extra_lan_url"
}
