#ifndef MCSOA_JITDetector_h
#define MCSOA_JITDetector_h

#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif

/// Returns true if the current iOS process has CS_DEBUGGED (JIT enabled via TrollStore / StikDebug / AltJIT).
bool mcsoa_is_jit_enabled(void);

/// Returns true if the app bundle is installed inside a TrollStore container.
bool mcsoa_is_trollstore(void);

#ifdef __cplusplus
}
#endif

#endif /* MCSOA_JITDetector_h */
