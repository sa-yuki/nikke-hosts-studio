plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.sayuki.nikkehosts"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.sayuki.nikkehosts"
        minSdk = 26
        targetSdk = 35
        versionCode = System.getenv("APP_VERSION_CODE")?.toIntOrNull() ?: 14
        versionName = System.getenv("APP_VERSION_NAME")?.takeIf { it.isNotBlank() } ?: "1.5.3"
    }

    val keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")
    if (!keystorePath.isNullOrBlank() && file(keystorePath).isFile) {
        signingConfigs {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD") ?: ""
                keyAlias = System.getenv("ANDROID_KEY_ALIAS") ?: ""
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD") ?: storePassword
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
            signingConfigs.findByName("release")?.let { signingConfig = it }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        jniLibs {
            // Android 15+ 16KB 页大小设备要求未压缩且按页对齐的 .so 打包方式
            useLegacyPackaging = false
        }
    }

    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("generated/frontendAssets"))
}

// 使用 Sync 直接同步 Vite 基于 Rollup 依赖图生成的 frontend/dist-mobile，
// 避免手写 exclude 黑名单误删移动端静态依赖导致启动白屏。
val syncFrontendAssets by tasks.registering(Sync::class) {
    val distDir = rootProject.file("../frontend/dist-mobile")
    doFirst {
        if (!distDir.resolve("mobile.html").isFile) {
            throw GradleException("Missing frontend/dist-mobile/mobile.html. Run `npm --prefix frontend run build` first.")
        }
    }
    from(distDir) {
        into("frontend")
        exclude(".gitkeep")
    }
    into(layout.buildDirectory.dir("generated/frontendAssets"))
}

val checkEngineAar by tasks.registering {
    val aarFile = layout.projectDirectory.file("libs/nikkeengine.aar").asFile
    doLast {
        if (!aarFile.isFile) {
            throw GradleException(
                "Missing android/app/libs/nikkeengine.aar. Run `powershell -ExecutionPolicy Bypass -File scripts/build-android.ps1` or `gomobile bind` first.",
            )
        }
    }
}

tasks.named("preBuild") {
    dependsOn(checkEngineAar, syncFrontendAssets)
}

dependencies {
    // 由 scripts/build-android.ps1 通过 gomobile bind 生成（-javapkg=com.sayuki.nikkehosts）
    implementation(files("libs/nikkeengine.aar"))
}
