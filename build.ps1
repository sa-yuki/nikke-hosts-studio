# ---------------------------------------------------------------------------
# Build release artifacts for NIKKE Hosts Studio (Go + Wails):
#   release\nikke-hosts-studio.exe   Windows desktop app (single file, embedded UI)
#   release\nikke-hosts-studio.zip   exe + docs
#   release\SHA256SUMS.txt         checksums
#
# Requirements: Go 1.24+, Node.js 22+, Wails CLI v2 (installed automatically if missing)
# Usage: powershell -ExecutionPolicy Bypass -File build.ps1
# ---------------------------------------------------------------------------
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$outDir = Join-Path $root "release"
$stage = Join-Path $root "_stage"
$appName = "nikke-hosts-studio"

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

Write-Host "==> Go version" -ForegroundColor Cyan
& $go version
if ($LASTEXITCODE -ne 0) { throw "go version failed" }

Write-Host "==> Check Wails CLI" -ForegroundColor Cyan
$wails = Get-Command wails -ErrorAction SilentlyContinue
$goPathBin = Join-Path (& $go env GOPATH) "bin"
$wailsExe = Join-Path $goPathBin "wails.exe"
if (-not $wails) {
    if (-not (Test-Path $wailsExe)) {
        Write-Host "    wails not found, installing github.com/wailsapp/wails/v2/cmd/wails@v2.11.0 ..." -ForegroundColor Yellow
        & $go install github.com/wailsapp/wails/v2/cmd/wails@v2.11.0
        if ($LASTEXITCODE -ne 0) { throw "Failed to install Wails CLI" }
    }
    $env:PATH = "$goPathBin;$env:PATH"
} else {
    $wailsExe = $wails.Source
}

if (-not (Test-Path (Join-Path $root "assets\app.ico"))) { throw "assets\app.ico not found" }
New-Item -ItemType Directory -Force -Path (Join-Path $root "build\windows") | Out-Null
Copy-Item (Join-Path $root "assets\app.ico") (Join-Path $root "build\windows\icon.ico") -Force

Write-Host "==> Build frontend (Vite + Vue 3)" -ForegroundColor Cyan
$npm = Get-Command npm -ErrorAction SilentlyContinue
if (-not $npm) { throw "npm not found. Install Node.js 22+ and add it to PATH." }
Push-Location (Join-Path $root "frontend")
try {
    & $npm.Source ci
    if ($LASTEXITCODE -ne 0) { throw "npm ci failed" }
    & $npm.Source run typecheck
    if ($LASTEXITCODE -ne 0) { throw "frontend typecheck failed" }
    & $npm.Source run build
    if ($LASTEXITCODE -ne 0) { throw "frontend build failed" }
} finally {
    Pop-Location
}

Write-Host "==> Run Go unit tests" -ForegroundColor Cyan
& $go test ./...
if ($LASTEXITCODE -ne 0) { throw "Go tests failed" }

Write-Host "==> Build desktop app" -ForegroundColor Cyan
# Pass -s (skip frontend build) since we already ran npm ci + typecheck + build above
& $wailsExe build -platform windows/amd64 -clean -s
if ($LASTEXITCODE -ne 0) { throw "wails build failed" }
$built = Join-Path $root "build\bin\$appName.exe"
if (-not (Test-Path $built)) { throw "Missing build output: $built" }

Write-Host "==> Prepare release folder" -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$exeOut = Join-Path $outDir "nikke-hosts-studio.exe"
Copy-Item $built $exeOut -Force

if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $stage | Out-Null
Copy-Item $exeOut $stage -Force
Copy-Item (Join-Path $root "README.md") $stage -Force -ErrorAction SilentlyContinue

$zipPath = Join-Path $outDir "nikke-hosts-studio.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Compress-Archive -Path (Join-Path $stage "*") -DestinationPath $zipPath -CompressionLevel Optimal
if (-not (Test-Path $zipPath)) { throw "Failed to create zip" }
Remove-Item $stage -Recurse -Force

# SHA-256 checksums
$lines = @()
foreach ($f in @($exeOut, $zipPath)) {
    $hash = (Get-FileHash $f -Algorithm SHA256).Hash.ToLower()
    $lines += "$hash  $(Split-Path $f -Leaf)"
}
$lines | Set-Content (Join-Path $outDir "SHA256SUMS.txt") -Encoding ascii

Write-Host "==> Done" -ForegroundColor Green
Get-ChildItem $outDir | Select-Object Name, @{n = "MB"; e = { [math]::Round($_.Length / 1MB, 2) } } | Format-Table -AutoSize
