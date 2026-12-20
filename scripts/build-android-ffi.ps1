# 构建 Android ARM64 libsnaptrans_ffi.so 与 UniFFI Kotlin 绑定，并在 gen/android 存在时幂等注入
$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

# 1. 自动定位 Android NDK
$NdkHome = $env:NDK_HOME
if (-not $NdkHome -or -not (Test-Path $NdkHome)) {
    $AndroidHome = $env:ANDROID_HOME
    if (-not $AndroidHome) {
        throw "未找到 ANDROID_HOME 或 NDK_HOME 环境变量，请先配置 Android SDK/NDK。"
    }
    $NdkRoot = Join-Path $AndroidHome "ndk"
    $Latest = Get-ChildItem $NdkRoot -Directory | Sort-Object Name -Descending | Select-Object -First 1
    if (-not $Latest) {
        throw "在 $NdkRoot 下未找到已安装的 NDK 版本。"
    }
    $NdkHome = $Latest.FullName
}

$ToolchainBin = Join-Path $NdkHome "toolchains\llvm\prebuilt\windows-x86_64\bin"
$Linker = Join-Path $ToolchainBin "aarch64-linux-android24-clang.cmd"
if (-not (Test-Path $Linker)) {
    $Linker = Join-Path $ToolchainBin "aarch64-linux-android21-clang.cmd"
}
if (-not (Test-Path $Linker)) {
    throw "未找到 aarch64-linux-android clang 链接器：$Linker"
}

Write-Host "[SnapTrans] 使用 NDK: $NdkHome" -ForegroundColor Cyan
Write-Host "[SnapTrans] 链接器: $Linker" -ForegroundColor Cyan

# 2. 设置交叉编译环境变量（供 ring / libsqlite3-sys / cargo linker 使用）
$env:CC_aarch64_linux_android = $Linker
$env:AR_aarch64_linux_android = Join-Path $ToolchainBin "llvm-ar.exe"
$env:CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER = $Linker

# 3. 编译 Android ARM64 动态库
cargo build -p snaptrans-ffi --lib --target aarch64-linux-android --release

$SoPath = Join-Path $RepoRoot "target\aarch64-linux-android\release\libsnaptrans_ffi.so"
if (-not (Test-Path $SoPath)) {
    throw "未找到构建产物：$SoPath"
}

# 4. 使用宿主机 uniffi-bindgen 生成 Kotlin 绑定
$KotlinOut = Join-Path $RepoRoot "target\uniffi-bindings\kotlin"
New-Item -ItemType Directory -Force -Path $KotlinOut | Out-Null

cargo run -p snaptrans-ffi --features bindgen --bin uniffi-bindgen -- generate `
    --library $SoPath `
    --language kotlin `
    --out-dir $KotlinOut

Write-Host "[SnapTrans] 已产出 SO: $SoPath" -ForegroundColor Green
Write-Host "[SnapTrans] 已生成 Kotlin 绑定目录: $KotlinOut" -ForegroundColor Green

# 5. 若 Tauri 已初始化 gen/android，幂等注入 .so、Kotlin 绑定、划词 Activity 源码与 ProGuard 规则
$GenAndroidApp = Join-Path $RepoRoot "apps\tauri-app\src-tauri\gen\android\app"
$GenAndroidMain = Join-Path $GenAndroidApp "src\main"
if (Test-Path $GenAndroidMain) {
    $JniDir = Join-Path $GenAndroidMain "jniLibs\arm64-v8a"
    $JavaDir = Join-Path $GenAndroidMain "java"
    $ResDir = Join-Path $GenAndroidMain "res\values"
    $ResZhDir = Join-Path $GenAndroidMain "res\values-zh"
    New-Item -ItemType Directory -Force -Path $JniDir, $JavaDir, $ResDir, $ResZhDir | Out-Null

    Copy-Item -Force $SoPath (Join-Path $JniDir "libsnaptrans_ffi.so")
    Copy-Item -Recurse -Force (Join-Path $KotlinOut "*") $JavaDir
    Copy-Item -Recurse -Force (Join-Path $RepoRoot "apps\tauri-app\mobile\android\src\main\java\*") $JavaDir
    Copy-Item -Force (Join-Path $RepoRoot "apps\tauri-app\mobile\android\src\main\res\values\styles.xml") (Join-Path $ResDir "styles-snaptrans-popup.xml")

    $StringsEnSrc = Join-Path $RepoRoot "apps\tauri-app\mobile\android\src\main\res\values\strings.xml"
    if (Test-Path $StringsEnSrc) {
        Copy-Item -Force $StringsEnSrc (Join-Path $ResDir "strings-snaptrans.xml")
    }
    $StringsZhSrc = Join-Path $RepoRoot "apps\tauri-app\mobile\android\src\main\res\values-zh\strings.xml"
    if (Test-Path $StringsZhSrc) {
        Copy-Item -Force $StringsZhSrc (Join-Path $ResZhDir "strings-snaptrans.xml")
    }

    $ProguardSrc = Join-Path $RepoRoot "apps\tauri-app\mobile\android\proguard-snaptrans-ffi.pro"
    if (Test-Path $ProguardSrc) {
        Copy-Item -Force $ProguardSrc (Join-Path $GenAndroidApp "proguard-snaptrans-ffi.pro")
        Write-Host "[SnapTrans] 已同步 proguard-snaptrans-ffi.pro" -ForegroundColor Green
    }

    # 同步 Android 应用图标资源并清理 tauri android init 遗留的默认矢量图标
    $IconsAndroidSrc = Join-Path $RepoRoot "apps\tauri-app\src-tauri\icons\android"
    $GenAndroidRes = Join-Path $GenAndroidMain "res"
    if (Test-Path $IconsAndroidSrc) {
        Copy-Item -Recurse -Force (Join-Path $IconsAndroidSrc "*") $GenAndroidRes
        foreach ($legacy in @(
            (Join-Path $GenAndroidRes "drawable\ic_launcher_background.xml"),
            (Join-Path $GenAndroidRes "drawable-v24\ic_launcher_foreground.xml")
        )) {
            if (Test-Path $legacy) { Remove-Item -Force $legacy }
        }
        Write-Host "[SnapTrans] 已同步 Android 应用图标资源至 res/" -ForegroundColor Green
    }

    Write-Host "[SnapTrans] 已同步至 gen/android。请确认已将 AndroidManifest.process-text.snippet.xml 合并进 AndroidManifest.xml。" -ForegroundColor Green
} else {
    Write-Host "[SnapTrans] 提示：尚未检测到 gen/android，请先执行 'cd apps/tauri-app && pnpm tauri android init' 后重跑本脚本。" -ForegroundColor Yellow
}
