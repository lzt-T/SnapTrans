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

    # 同步磁贴与悬浮球矢量图标
    $DrawableSrc = Join-Path $RepoRoot "apps\tauri-app\mobile\android\src\main\res\drawable"
    if (Test-Path $DrawableSrc) {
        $DrawableDest = Join-Path $GenAndroidRes "drawable"
        New-Item -ItemType Directory -Force -Path $DrawableDest | Out-Null
        Copy-Item -Recurse -Force (Join-Path $DrawableSrc "*") $DrawableDest
        Write-Host "[SnapTrans] 已同步磁贴与悬浮球矢量图标至 res/drawable/" -ForegroundColor Green
    }

    # 幂等合并 AndroidManifest.xml 组件（activity / service）与权限声明
    $ManifestPath = Join-Path $GenAndroidMain "AndroidManifest.xml"
    $SnippetPath = Join-Path $RepoRoot "apps\tauri-app\mobile\android\AndroidManifest.process-text.snippet.xml"
    if ((Test-Path $ManifestPath) -and (Test-Path $SnippetPath)) {
        $Manifest = Get-Content -Path $ManifestPath -Raw -Encoding UTF8
        $SnippetRaw = Get-Content -Path $SnippetPath -Raw -Encoding UTF8
        $SnippetClean = [regex]::Replace($SnippetRaw, "<!--[\s\S]*?-->", "").Trim()

        $ComponentMatches = [regex]::Matches($SnippetClean, "<(activity|service)\b[^>]*>[\s\S]*?</\1>")
        $MissingBlocks = @()
        $AddedNames = @()
        $UpdatedNames = @()
        foreach ($m in $ComponentMatches) {
            $Tag = $m.Groups[1].Value
            $Block = $m.Value.Trim()
            $NameMatch = [regex]::Match($Block, 'android:name="([^"]+)"')
            if (-not $NameMatch.Success) { continue }
            $CompName = $NameMatch.Groups[1].Value
            $Indented = ($Block -split "`r?`n" | ForEach-Object {
                if ($_.Trim()) { "        $_" } else { "" }
            }) -join "`n"
            $EscapedName = [regex]::Escape($CompName)
            $ExistingPattern = "[ \t]*<$Tag\b[^>]*\bandroid:name=`"$EscapedName`"[^>]*(?:/>|>[\s\S]*?</$Tag>)"
            $ExistingMatch = [regex]::Match($Manifest, $ExistingPattern)
            if ($ExistingMatch.Success) {
                $NormExisting = [regex]::Replace($ExistingMatch.Value, "\s+", " ").Trim()
                $NormTarget = [regex]::Replace($Block, "\s+", " ").Trim()
                if ($NormExisting -ne $NormTarget) {
                    $Manifest = $Manifest.Substring(0, $ExistingMatch.Index) + $Indented + $Manifest.Substring($ExistingMatch.Index + $ExistingMatch.Length)
                    $UpdatedNames += $CompName
                }
            } else {
                $MissingBlocks += $Indented
                $AddedNames += $CompName
            }
        }
        if ($MissingBlocks.Count -gt 0) {
            $ClosingIdx = $Manifest.LastIndexOf("</application>")
            if ($ClosingIdx -eq -1) {
                throw "未在 $ManifestPath 中找到 </application>"
            }
            $InsertComponents = ($MissingBlocks -join "`n`n") + "`n    "
            $Manifest = $Manifest.Substring(0, $ClosingIdx) + $InsertComponents + $Manifest.Substring($ClosingIdx)
        }
        if ($UpdatedNames.Count -gt 0) {
            Write-Host "[SnapTrans] 已就地更新 AndroidManifest.xml 组件：$($UpdatedNames -join ', ')" -ForegroundColor Green
        }
        if ($AddedNames.Count -gt 0) {
            Write-Host "[SnapTrans] 已向 AndroidManifest.xml 新增组件：$($AddedNames -join ', ')" -ForegroundColor Green
        }
        if ($UpdatedNames.Count -eq 0 -and $AddedNames.Count -eq 0) {
            Write-Host "[SnapTrans] AndroidManifest.xml 全部原生组件均已是最新，跳过合并" -ForegroundColor DarkGray
        }

        $PermissionEntries = @(
            @{ Marker = 'android.permission.RECORD_AUDIO'; Xml = '    <uses-permission android:name="android.permission.RECORD_AUDIO" />' },
            @{ Marker = 'android.permission.MODIFY_AUDIO_SETTINGS'; Xml = '    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />' },
            @{ Marker = 'android.hardware.microphone'; Xml = '    <uses-feature android:name="android.hardware.microphone" android:required="false" />' },
            @{ Marker = 'android.permission.SYSTEM_ALERT_WINDOW'; Xml = '    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />' },
            @{ Marker = 'android.permission.FOREGROUND_SERVICE"'; Xml = '    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />' },
            @{ Marker = 'android.permission.FOREGROUND_SERVICE_SPECIAL_USE'; Xml = '    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE" />' },
            @{ Marker = 'android.permission.POST_NOTIFICATIONS'; Xml = '    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />' }
        )
        $MissingPerms = @($PermissionEntries | Where-Object { -not $Manifest.Contains($_.Marker) })
        if ($MissingPerms.Count -gt 0) {
            $AppTagMatch = [regex]::Match($Manifest, "(?m)^[ \t]*<application\b")
            if (-not $AppTagMatch.Success) {
                throw "未在 $ManifestPath 中找到 <application 标签"
            }
            $PermBlock = (($MissingPerms | ForEach-Object { $_.Xml }) -join "`n") + "`n`n"
            $Manifest = $Manifest.Substring(0, $AppTagMatch.Index) + $PermBlock + $Manifest.Substring($AppTagMatch.Index)
            Write-Host "[SnapTrans] 已向 AndroidManifest.xml 注入 $($MissingPerms.Count) 项权限/特性声明" -ForegroundColor Green
        } else {
            Write-Host "[SnapTrans] AndroidManifest.xml 已包含全部权限与特性声明，跳过注入" -ForegroundColor DarkGray
        }

        if (-not $Manifest.Contains("android.intent.action.TTS_SERVICE")) {
            $TtsIntent = "        <intent>`n            <action android:name=`"android.intent.action.TTS_SERVICE`" />`n        </intent>"
            $QueriesCloseIdx = $Manifest.LastIndexOf("</queries>")
            if ($QueriesCloseIdx -ne -1) {
                $Manifest = $Manifest.Substring(0, $QueriesCloseIdx) + $TtsIntent + "`n    " + $Manifest.Substring($QueriesCloseIdx)
            } else {
                $AppTagMatch2 = [regex]::Match($Manifest, "(?m)^[ \t]*<application\b")
                if (-not $AppTagMatch2.Success) {
                    throw "未在 $ManifestPath 中找到 <application 标签"
                }
                $QueriesBlock = "    <queries>`n" + $TtsIntent + "`n    </queries>`n`n"
                $Manifest = $Manifest.Substring(0, $AppTagMatch2.Index) + $QueriesBlock + $Manifest.Substring($AppTagMatch2.Index)
            }
            Write-Host "[SnapTrans] 已向 AndroidManifest.xml 注入 TTS_SERVICE <queries> 声明" -ForegroundColor Green
        } else {
            Write-Host "[SnapTrans] AndroidManifest.xml 已包含 TTS_SERVICE <queries> 声明，跳过注入" -ForegroundColor DarkGray
        }

        [System.IO.File]::WriteAllText($ManifestPath, $Manifest, (New-Object System.Text.UTF8Encoding($false)))
    }

    Write-Host "[SnapTrans] 已同步至 gen/android。" -ForegroundColor Green
} else {
    Write-Host "[SnapTrans] 提示：尚未检测到 gen/android，请先执行 'cd apps/tauri-app && pnpm tauri android init' 后重跑本脚本。" -ForegroundColor Yellow
}
