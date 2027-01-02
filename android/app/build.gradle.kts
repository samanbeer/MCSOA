import java.io.FileInputStream
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val appVersionCode = (System.getenv("APK_VERSION_CODE") ?: "1").toInt()
val appVersionName = System.getenv("APK_VERSION_NAME") ?: "0.1.0-beta"

android {
    namespace = "com.mcsoa.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.mcsoa.app"
        minSdk = 24
        // targetSdk 28 is intentional: Android 10+ W^X blocks executing binaries
        // from app dataDir (needed for non-root proot Debian rootfs / Bun / Java).
        @Suppress("ExpiredTargetSdkVersion")
        targetSdk = 28
        versionCode = appVersionCode
        versionName = appVersionName

        ndk {
            abiFilters += listOf("arm64-v8a", "x86_64", "armeabi-v7a")
        }

        buildConfigField(
            "String",
            "UPDATE_MANIFEST_URL",
            "\"https://github.com/samanbeer/MCSOA/releases/download/core-latest/update-manifest.json\""
        )
        buildConfigField(
            "String",
            "BETA_MANIFEST_URL",
            "\"https://github.com/samanbeer/MCSOA/releases/download/core-beta/update-manifest.json\""
        )
        buildConfigField(
            "String",
            "GITHUB_REPO",
            "\"samanbeer/MCSOA\""
        )
    }

    signingConfigs {
        create("release") {
            val keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (!keystorePath.isNullOrBlank() && file(keystorePath).exists()) {
                storeFile = file(keystorePath)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD") ?: ""
                keyAlias = System.getenv("ANDROID_KEY_ALIAS") ?: ""
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD") ?: ""
            } else {
                // Fallback to debug signing so CI builds are always installable
                initWith(getByName("debug"))
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            isDebuggable = true
        }
    }

    packaging {
        jniLibs {
            // Ensure libproot.so / libtalloc.so / libproot-loader.so are always extracted
            // to nativeLibraryDir with +x permissions on every Android version.
            useLegacyPackaging = true
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
        // commons-compress uses java.nio.file, which Android 7 does not have
        isCoreLibraryDesugaringEnabled = true
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = true
    }

    lint {
        // Calls that old versions of Android do not have crash the app there
        checkOnly += "NewApi"
        abortOnError = true
    }
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs_nio:2.1.4")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")

    // Root shell management (Magisk / KernelSU / APatch)
    implementation("com.github.topjohnwu.libsu:core:6.0.0")

    // Pure-Java/Kotlin tar.gz & tar.xz extraction for rootfs and Core OTA
    implementation("org.apache.commons:commons-compress:1.27.1")
    implementation("org.tukaani:xz:1.10")
}
