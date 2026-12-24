#ifndef MCSOA_JvmBridge_h
#define MCSOA_JvmBridge_h

#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef void (*mcsoa_jvm_log_cb)(const char *stream, const char *line);
typedef void (*mcsoa_jvm_exit_cb)(int exit_code);

/// Registers callbacks invoked whenever the in-process JVM prints a line or exits.
void mcsoa_jvm_set_callbacks(mcsoa_jvm_log_cb log_cb, mcsoa_jvm_exit_cb exit_cb);

/// Starts the bundled ARM64 iOS OpenJDK JVM inside the current process via `dlopen` + `JLI_Launch`.
/// Returns 0 on launch success, negative error code on failure.
int mcsoa_jvm_start(const char *java_home, const char *cwd, int argc, const char *const *argv);

/// Writes a command line (e.g. "stop\n" or "list\n") to the running JVM's redirected stdin pipe.
bool mcsoa_jvm_send_command(const char *command);

/// Returns true if an in-process JVM is currently active.
bool mcsoa_jvm_is_running(void);

#ifdef __cplusplus
}
#endif

#endif /* MCSOA_JvmBridge_h */
