#ifndef MCSOA_Bridging_Header_h
#define MCSOA_Bridging_Header_h

#include "System/JITDetector.h"
#include "Bridge/JvmBridge.h"

// NodeMobile C entrypoint exported by NodeMobile.xcframework
#ifdef __cplusplus
extern "C" {
#endif
int node_start(int argc, char *argv[]);
#ifdef __cplusplus
}
#endif

#endif /* MCSOA_Bridging_Header_h */
