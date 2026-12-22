plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val buildNumber = (project.findProperty("versionCode") as String?)?.toIntOrNull() ?: 1

android {
    namespace = "ru.diabetdiary"
    compileSdk = 34

    defaultConfig {
        applicationId = "ru.diabetdiary"
        minSdk = 29
        targetSdk = 34
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86", "x86_64") }
        versionCode = buildNumber
        versionName = "1." + buildNumber
    }
    signingConfigs {
        create("shared") {
            storeFile = rootProject.file("diabet.keystore")
            storePassword = "diabet-shared"
            keyAlias = "diabet"
            keyPassword = "diabet-shared"
        }
    }
    buildTypes {
        getByName("debug") {
            signingConfig = signingConfigs.getByName("shared")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

// Offline Russian recognition, no additional remote speech service.
dependencies {
    implementation("com.alphacephei:vosk-android:0.3.47@aar")
    implementation("net.java.dev.jna:jna:5.13.0@aar")
}
