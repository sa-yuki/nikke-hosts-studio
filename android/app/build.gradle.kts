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
        versionCode = 2
        versionName = "1.1.0-test.1"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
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

// 把仓库 frontend/ 原样拷进 APK assets/frontend/，保持 WebView 与浏览器预览共用同一份界面代码。
val syncFrontendAssets by tasks.registering(Copy::class) {
    from(rootProject.file("../frontend")) {
        into("frontend")
        exclude("package.json")
    }
    into(layout.buildDirectory.dir("generated/frontendAssets"))
}

tasks.named("preBuild") {
    dependsOn(syncFrontendAssets)
}

dependencies {
    // 由 scripts/build-android.ps1 通过 gomobile bind 生成（-javapkg=com.sayuki.nikkehosts）
    implementation(files("libs/nikkeengine.aar"))
}
