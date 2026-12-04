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
