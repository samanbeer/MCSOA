#include "JvmBridge.h"

#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

typedef int (*JLI_Launch_func)(
    int argc, char **argv,
    int jargc, const char **jargv,
    int appclassc, const char **appclassv,
    const char *fullversion,
    const char *dotversion,
    const char *pname,
    const char *lname,
    int javaargs,
    int cpwildcard,
    int javaw,
    int ergo
);

static atomic_bool g_jvm_running = false;
static mcsoa_jvm_log_cb g_log_cb = NULL;
static mcsoa_jvm_exit_cb g_exit_cb = NULL;

static int g_stdin_write_fd = -1;
static int g_stdout_read_fd = -1;
static int g_saved_stdout = -1;
static int g_saved_stderr = -1;
static int g_saved_stdin = -1;

typedef struct {
    char *java_home;
    char *cwd;
    int argc;
    char **argv;
} JvmLaunchArgs;

void mcsoa_jvm_set_callbacks(mcsoa_jvm_log_cb log_cb, mcsoa_jvm_exit_cb exit_cb) {
    g_log_cb = log_cb;
    g_exit_cb = exit_cb;
}

bool mcsoa_jvm_is_running(void) {
    return atomic_load(&g_jvm_running);
}

bool mcsoa_jvm_send_command(const char *command) {
    if (!atomic_load(&g_jvm_running) || g_stdin_write_fd < 0 || !command) {
        return false;
    }
    size_t len = strlen(command);
    ssize_t written = write(g_stdin_write_fd, command, len);
    if (len == 0 || command[len - 1] != '\n') {
        const char nl = '\n';
        (void)write(g_stdin_write_fd, &nl, 1);
    }
    return written >= 0;
}

static void *stdout_reader_thread(void *arg) {
    (void)arg;
    char buf[4096];
    char line[8192];
    size_t line_len = 0;

    while (g_stdout_read_fd >= 0) {
        ssize_t n = read(g_stdout_read_fd, buf, sizeof(buf));
        if (n <= 0) break;
        for (ssize_t i = 0; i < n; i++) {
            char c = buf[i];
            if (c == '\r') continue;
            if (c == '\n' || line_len >= sizeof(line) - 1) {
                line[line_len] = '\0';
                if (line_len > 0 && g_log_cb) {
                    g_log_cb("stdout", line);
                }
                line_len = 0;
            } else {
                line[line_len++] = c;
            }
        }
    }
    if (line_len > 0 && g_log_cb) {
        line[line_len] = '\0';
        g_log_cb("stdout", line);
    }
    return NULL;
}

static void restore_stdio(void) {
    if (g_saved_stdout >= 0) {
        dup2(g_saved_stdout, STDOUT_FILENO);
        close(g_saved_stdout);
        g_saved_stdout = -1;
    }
    if (g_saved_stderr >= 0) {
        dup2(g_saved_stderr, STDERR_FILENO);
        close(g_saved_stderr);
        g_saved_stderr = -1;
    }
    if (g_saved_stdin >= 0) {
        dup2(g_saved_stdin, STDIN_FILENO);
        close(g_saved_stdin);
        g_saved_stdin = -1;
    }
    if (g_stdin_write_fd >= 0) {
        close(g_stdin_write_fd);
        g_stdin_write_fd = -1;
    }
    if (g_stdout_read_fd >= 0) {
        close(g_stdout_read_fd);
        g_stdout_read_fd = -1;
    }
}

static void *jvm_worker_thread(void *arg) {
    JvmLaunchArgs *launch = (JvmLaunchArgs *)arg;
    int exit_code = -1;

    char libjli_path[1024];
    snprintf(libjli_path, sizeof(libjli_path), "%s/lib/libjli.dylib", launch->java_home);

    void *handle = dlopen(libjli_path, RTLD_LAZY | RTLD_GLOBAL);
    if (!handle) {
        if (g_log_cb) {
            char msg[1200];
            snprintf(msg, sizeof(msg), "Failed to load iOS OpenJDK (%s): %s", libjli_path, dlerror());
            g_log_cb("stderr", msg);
        }
        goto cleanup;
    }

    JLI_Launch_func jli_launch = (JLI_Launch_func)dlsym(handle, "JLI_Launch");
    if (!jli_launch) {
        if (g_log_cb) {
            g_log_cb("stderr", "JLI_Launch symbol not found in libjli.dylib");
        }
        goto cleanup;
    }

    if (launch->cwd && launch->cwd[0] != '\0') {
        (void)chdir(launch->cwd);
    }

    setenv("JAVA_HOME", launch->java_home, 1);

    // Build argv with "java" as argv[0]
    int full_argc = launch->argc + 1;
    char **full_argv = (char **)calloc((size_t)full_argc + 1, sizeof(char *));
    full_argv[0] = strdup("java");
    for (int i = 0; i < launch->argc; i++) {
        full_argv[i + 1] = launch->argv[i];
    }

    exit_code = jli_launch(
        full_argc, full_argv,
        0, NULL,
        0, NULL,
        "21",
        "21",
        "java",
        "java",
        0,
        0,
        0,
        0
    );

    free(full_argv[0]);
    free(full_argv);

cleanup:
    restore_stdio();
    atomic_store(&g_jvm_running, false);

    if (g_exit_cb) {
        g_exit_cb(exit_code);
    }

    free(launch->java_home);
    free(launch->cwd);
    for (int i = 0; i < launch->argc; i++) {
        free(launch->argv[i]);
    }
    free(launch->argv);
    free(launch);
    return NULL;
}

int mcsoa_jvm_start(const char *java_home, const char *cwd, int argc, const char *const *argv) {
    bool expected = false;
    if (!atomic_compare_exchange_strong(&g_jvm_running, &expected, true)) {
        return -1; // A JVM is already running in this iOS process
    }

    int out_pipe[2] = {-1, -1};
    int in_pipe[2] = {-1, -1};
    if (pipe(out_pipe) != 0 || pipe(in_pipe) != 0) {
        atomic_store(&g_jvm_running, false);
        return -2;
    }

    g_saved_stdout = dup(STDOUT_FILENO);
    g_saved_stderr = dup(STDERR_FILENO);
    g_saved_stdin = dup(STDIN_FILENO);

    dup2(out_pipe[1], STDOUT_FILENO);
    dup2(out_pipe[1], STDERR_FILENO);
    close(out_pipe[1]);
    g_stdout_read_fd = out_pipe[0];

    dup2(in_pipe[0], STDIN_FILENO);
    close(in_pipe[0]);
    g_stdin_write_fd = in_pipe[1];

    JvmLaunchArgs *launch = (JvmLaunchArgs *)calloc(1, sizeof(JvmLaunchArgs));
    launch->java_home = strdup(java_home ? java_home : "");
    launch->cwd = strdup(cwd ? cwd : "");
    launch->argc = argc;
    launch->argv = (char **)calloc((size_t)argc, sizeof(char *));
    for (int i = 0; i < argc; i++) {
        launch->argv[i] = strdup(argv[i] ? argv[i] : "");
    }

    pthread_t reader_tid;
    pthread_create(&reader_tid, NULL, stdout_reader_thread, NULL);
    pthread_detach(reader_tid);

    pthread_t worker_tid;
    pthread_attr_t attr;
    pthread_attr_init(&attr);
    pthread_attr_setstacksize(&attr, 8 * 1024 * 1024);
    int rc = pthread_create(&worker_tid, &attr, jvm_worker_thread, launch);
    pthread_attr_destroy(&attr);
    if (rc != 0) {
        restore_stdio();
        atomic_store(&g_jvm_running, false);
        return -3;
    }
    pthread_detach(worker_tid);
    return 0;
}
