# ---------------------------------------------------------------------------
# Build Debug APK for NIKKE Hosts Studio Android shell (WebView + gomobile).
# Steps: gomobile bind ./mobile -> android\app\libs\nikkeengine.aar -> gradle assembleDebug
#
# Requirements:
#   - Go 1.24+
#   - Node.js 22+
#   - JDK 17+ and Gradle 8.9+ (or Android Studio with a Gradle wrapper)
#   - Android SDK: platform android-35, build-tools
#   - Android NDK (r26+), env ANDROID_NDK_HOME; SDK via ANDROID_HOME / ANDROID_SDK_ROOT
#   - gomobile CLI (auto-installed to GOPATH\bin when missing)
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts\build-android.ps1
# Output:
#   android\app\build\outputs\apk\debug\app-debug.apk
# ---------------------------------------------------------------------------
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent

function Find-Go {
    $cmd = Get-Command go -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    foreach ($cand in @("C:\Program Files\Go\bin\go.exe", "D:\develop\go\bin\go.exe")) {
        if (Test-Path $cand) { return $cand }
    }
    throw "Go not found. Install Go 1.24+ and add it to PATH."
}

$go = Find-Go
$goBin = Split-Path $go -Parent
$env:PATH = "$goBin;$env:PATH"
$mobileVersion = "v0.0.0-20250520180527-a1d90793fc63"

$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } elseif ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT } else { "" }
if (-not $sdk -or -not (Test-Path $sdk)) {
    throw "Android SDK not found: set ANDROID_HOME (needs platforms/android-35 and build-tools)."
}
if (-not $env:ANDROID_NDK_HOME -or -not (Test-Path $env:ANDROID_NDK_HOME)) {
    throw "Android NDK not found: set ANDROID_NDK_HOME (NDK r26+)."
}

Write-Host "==> Check gomobile CLI" -ForegroundColor Cyan
$goPath = & $go env GOPATH
$binDir = Join-Path $goPath "bin"
$gomobile = Join-Path $binDir "gomobile.exe"
$gobind = Join-Path $binDir "gobind.exe"
if (-not (Test-Path $gomobile) -or -not (Test-Path $gobind)) {
    Write-Host "    gomobile/gobind not found, installing golang.org/x/mobile/cmd/{gomobile,gobind}@$mobileVersion ..." -ForegroundColor Yellow
    & $go install golang.org/x/mobile/cmd/gomobile@$mobileVersion
    if ($LASTEXITCODE -ne 0) { throw "go install gomobile failed" }
    & $go install golang.org/x/mobile/cmd/gobind@$mobileVersion
    if ($LASTEXITCODE -ne 0) { throw "go install gobind failed" }
    $env:PATH = "$binDir;$env:PATH"
    & $gomobile init
    if ($LASTEXITCODE -ne 0) { throw "gomobile init failed" }
} else {
    $env:PATH = "$binDir;$env:PATH"
}

Write-Host "==> gomobile bind ./mobile -> android\app\libs\nikkeengine.aar" -ForegroundColor Cyan
$libs = Join-Path $root "android\app\libs"
New-Item -ItemType Directory -Force -Path $libs | Out-Null
$prevCgoLdflags = $env:CGO_LDFLAGS
Push-Location $root
try {
    # 兼容 Android 15+ 16KB 页大小内核设备，显式要求 ELF LOAD 段按 16KB 对齐
    $env:CGO_LDFLAGS = if ($prevCgoLdflags) { "$prevCgoLdflags -Wl,-z,max-page-size=16384" } else { "-Wl,-z,max-page-size=16384" }
    & $gomobile bind -target=android/arm64 -androidapi 26 -trimpath `
        '-ldflags=-extldflags=-Wl,-z,max-page-size=16384' `
        -javapkg=com.sayuki.nikkehosts `
        -o "android\app\libs\nikkeengine.aar" ./mobile
    if ($LASTEXITCODE -ne 0) {
        throw "gomobile bind failed. If it asks for golang.org/x/mobile in go.mod, run: go get -tool golang.org/x/mobile/cmd/gobind"
    }
} finally {
    $env:CGO_LDFLAGS = $prevCgoLdflags
    Pop-Location
}

Write-Host "==> Build frontend (Vite + Vue 3)" -ForegroundColor Cyan
$npm = Get-Command npm -ErrorAction SilentlyContinue
if (-not $npm) { throw "npm not found. Install Node.js 22+ and add it to PATH." }
Push-Location (Join-Path $root "frontend")
try {
    & $npm.Source ci
    if ($LASTEXITCODE -ne 0) { throw "npm ci failed" }
    & $npm.Source run build
    if ($LASTEXITCODE -ne 0) { throw "frontend build failed" }
} finally {
    Pop-Location
}

Write-Host "==> gradle assembleDebug" -ForegroundColor Cyan
$androidDir = Join-Path $root "android"
$gradle = Get-Command gradle -ErrorAction SilentlyContinue
Push-Location $androidDir
try {
    if ($gradle) {
        & $gradle.Source assembleDebug
    } elseif (Test-Path (Join-Path $androidDir "gradlew.bat")) {
        & (Join-Path $androidDir "gradlew.bat") assembleDebug
    } else {
        throw "Gradle not found. Install Gradle 8.9+ or open android/ in Android Studio (it provides a wrapper) and run assembleDebug."
    }
    if ($LASTEXITCODE -ne 0) { throw "gradle assembleDebug failed" }
} finally {
    Pop-Location
}

Write-Host "==> Done: android\app\build\outputs\apk\debug\app-debug.apk" -ForegroundColor Green
