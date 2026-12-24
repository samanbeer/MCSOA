#include "JITDetector.h"

#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>
#include <mach-o/dyld.h>
#include <sys/stat.h>

#define CS_OPS_STATUS 0
#define CS_DEBUGGED   0x10000000

extern int csops(pid_t pid, unsigned int ops, void *useraddr, size_t usersize);

bool mcsoa_is_jit_enabled(void) {
    uint32_t flags = 0;
    if (csops(getpid(), CS_OPS_STATUS, &flags, sizeof(flags)) == 0) {
        return (flags & CS_DEBUGGED) != 0;
    }
    return false;
}

bool mcsoa_is_trollstore(void) {
    char execPath[1024];
    uint32_t size = sizeof(execPath);
    if (_NSGetExecutablePath(execPath, &size) != 0) {
        return false;
    }
    // TrollStore places a `_TrollStore` marker file in the app's parent container
    char *lastSlash = strrchr(execPath, '/');
    if (!lastSlash) return false;
    *lastSlash = '\0';
    lastSlash = strrchr(execPath, '/');
    if (!lastSlash) return false;
    *lastSlash = '\0';

    char markerPath[1056];
    snprintf(markerPath, sizeof(markerPath), "%s/_TrollStore", execPath);
    struct stat st;
    return stat(markerPath, &st) == 0;
}
