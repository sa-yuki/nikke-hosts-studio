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
        versionCode = System.getenv("APP_VERSION_CODE")?.toIntOrNull() ?: 11
        versionName = System.getenv("APP_VERSION_NAME")?.takeIf { it.isNotBlank() } ?: "1.5.0"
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

    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("generated/frontendAssets"))
}

// 使用 Sync 避免增量构建残留旧哈希 Vite 产物，同时排除桌面端专属的 index.html 与 main-* chunk。
val syncFrontendAssets by tasks.registering(Sync::class) {
    val distDir = rootProject.file("../frontend/dist")
    doFirst {
        if (!distDir.resolve("mobile.html").isFile) {
            throw GradleException("Missing frontend/dist/mobile.html. Run `npm --prefix frontend run build` first.")
        }
    }
    from(distDir) {
        into("frontend")
        exclude(
            ".gitkeep",
            "index.html",
            "assets/main-*.js",
            "assets/main-*.css",
            "assets/demo-mock-*.js",
            "assets/vendor-qrcode-*.js",
            "assets/NetworkWorkspace-*.js",
            "assets/RulesHostsWorkspace-*.js",
            "assets/DiagnosticsWorkspace-*.js",
            "assets/SettingsWorkspace-*.js",
            "assets/ScanConfigDrawer-*.js",
        )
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
