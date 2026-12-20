# Design

## Context

现状与问题动机见 [proposal.md](./proposal.md)（Why 章节）。本设计面向以下既定约束：

- **Android 工程由 CI 动态生成**：仓库不提交 `apps/tauri-app/src-tauri/gen/android/`，CI（`.github/workflows/release.yml`）每次执行 `tauri android init --ci` 后调用 `scripts/inject-android-assets.mjs` 注入原生文件、清单片段与签名配置。因此所有 Android 原生权限与 `MainActivity` 定制必须放在 `apps/tauri-app/mobile/android/` 或通过 `scripts/inject-android-assets.mjs` 幂等注入。
- **Tauri 2 / Wry 权限链路**：`wry-0.58.2` 的 `RustWebChromeClient.kt` 在收到 `RESOURCE_AUDIO_CAPTURE` 时，同时向 Android 系统请求 `android.permission.RECORD_AUDIO` 与 `android.permission.MODIFY_AUDIO_SETTINGS`，而 `WryActivity.kt` 使用 `isGranted.values.all { it }` 校验结果。缺少任一权限都会导致 `request.deny()`。
- **Android 15/16 Edge-to-Edge**：CI 构建目标为 `platforms;android-36`，系统强制启用 Edge-to-Edge，仅靠 CSS `env(safe-area-inset-*)` 在部分 Android WebView 版本上可能返回 `0px`。
- **桌面端最小窗口宽度**：`apps/tauri-app/src-tauri/tauri.conf.json` 中主窗口 `minWidth` 为 `380`，导航优化可同时解决桌面端最窄窗口挤压问题。

## Goals / Non-Goals

**Goals:**
- 修复 Android 真机点击语音录音时静默拒权问题，使系统正常弹出运行时麦克风权限弹窗。
- 消除手机窄屏（360px–393px）与桌面端最小宽度（380px）下的导航折行、按钮挤出与页面级横向滚动。
- 解决 Android 15/16 Edge-to-Edge 与 iOS 安全区遮挡顶部导航栏/底部录音浮岛的问题，且状态栏底色随深浅色主题匹配。
- 在 Android/iOS 上按运行平台隐藏不可用的桌面专属「截图翻译」按钮，桌面端保持可用。
- 确保语音页底部录音控制浮岛在 360px 及以下窄屏下自适应不溢出。

**Non-Goals:**
- 不将顶部导航改为底部 Tab 栏或顶部双行栏。
- 不重构翻译页、历史页或设置弹窗的业务交互。
- 不修改 Rust 实时语音翻译协议、数据库 schema 或引入新的第三方 npm/Cargo 依赖。
- 本次不执行 iOS 打包 CI，仅补齐 `viewport-fit=cover`、`env(safe-area-inset-*)` 与 `NSMicrophoneUsageDescription` 打包规范说明。

## Decisions

### 1. 采用窄屏顶部单行精简，而非底部 Tab 栏
- **决策**：在 `< sm`（`< 640px`）视口下隐藏 `SnapTrans` 品牌文字仅保留 `S` 图标，三枚 Tab 按钮增加 `whitespace-nowrap` 与紧凑内边距（如 `px-2.5`、`gap-1`），更新徽章在窄屏下采用紧凑样式；移动端隐藏桌面专属「截图翻译」按钮。
- **宽度估算**：`16(左) + 32(S) + ~186(三Tab) + 36(设置) + 16(右) ≈ 286px`，在 360px 屏下仍留约 74px 余量；桌面端 380px 窄窗保留截图翻译按钮后约 `326px < 380px`。
- **备选方案与取舍**：
  - *底部 Tab 栏*：会与语音页底部录音浮岛形成双层底栏，单手点击录音易误触切走页面导致语音会话中断；翻译页弹起软键盘时还需额外处理底栏顶起问题。
  - *顶部双行栏*：叠加状态栏安全区后头部占用超过 120px 高度，压缩翻译双卡片和双语字幕的有效展示区。

### 2. Android 清单幂等注入双权限与可选麦克风特性
- **决策**：在 `scripts/inject-android-assets.mjs` 中新增 `ensureAudioPermissions(manifestPath)`，在 `<manifest>` 根元素内（`<application` 之前）幂等插入：
  ```xml
  <uses-permission android:name="android.permission.RECORD_AUDIO" />
  <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
  <uses-feature android:name="android.hardware.microphone" android:required="false" />
  ```
  逐条检测属性名是否已存在，已存在则跳过，保证重复运行完全幂等。
- **原因**：`wry` `RustWebChromeClient.kt` 同时请求 `RECORD_AUDIO` 与 `MODIFY_AUDIO_SETTINGS`，且 `WryActivity.kt` 用 `isGranted.values.all { it }` 校验；若只补 `RECORD_AUDIO` 而漏掉 `MODIFY_AUDIO_SETTINGS`，仍会被静默拒绝。`android.hardware.microphone` 设为 `required="false"` 可避免无麦克风设备无法安装应用。
- **iOS 说明**：后续接入 iOS 主 App 构建时，需在主 App `Info.plist` 中同步添加 `NSMicrophoneUsageDescription` 中文用途说明（`ProcessText`/ShareExtension 不涉及录音，仅主 App 需要）。

### 3. Android 原生 `WindowInsets` + iOS CSS Safe Area 双轨避让
- **决策**：
  - **Android**：新增 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/MainActivity.kt`（包名 `com.snaptrans.app`，继承 `TauriActivity`）。在 `onCreate` 中调用 `enableEdgeToEdge()`，给 `findViewById<View>(android.R.id.content)` 挂载 `ViewCompat.setOnApplyWindowInsetsListener`，提取 `WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()`（默认不盲目叠加 `ime()` 以避免与 WebView `adjustResize` 双倍顶起，真机实测若需要再补充）并设置为根容器 `padding`；同时依据当前 `uiMode` 浅色/深色配置设置根容器背景色（浅色 `#FAFAFA` / 深色 `#09090B`，与 Tailwind `stone-50` / `zinc-950` 视觉一致），确保系统状态栏和底部导航条区域底色融合自然。
  - 复用 `scripts/inject-android-assets.mjs` 现有的 `copyDirRecursive(javaSrcDir, javaDir)` 逻辑，自动将 `MainActivity.kt` 覆盖写入 `gen/android/app/src/main/java/com/snaptrans/app/MainActivity.kt`。
  - **iOS / 通用 WebView**：在 `apps/tauri-app/index.html` 的 viewport meta 中追加 `viewport-fit=cover`，并在 `apps/tauri-app/src/index.css` 为根布局容器预留 `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)` / `env(safe-area-inset-left)` / `env(safe-area-inset-right)` 兜底边距（Android 原生已消费并应用 insets 时 CSS 端为 `0px`，不会出现双倍留白；iOS WKWebView 由 CSS 生效）。
- **备选方案与取舍**：
  - *仅用 CSS `env(safe-area-inset-*)`*：在部分 Android WebView 版本返回 `0px`，无法可靠解决 `android-36` 强制 Edge-to-Edge 压字问题。

### 4. 同步前端平台识别
- **决策**：新增 `apps/tauri-app/src/utils/platform.ts`，导出 `isMobilePlatform(): boolean`，基于 `navigator.userAgent`（匹配 `Android` / `iPhone` / `iPad` / `iPod` 及 `Macintosh` + `maxTouchPoints > 1` 的 iPadOS 场景）同步返回布尔值。在 `App.tsx` 中用该结果控制「截图翻译」按钮渲染。
- **原因**：同步判断无首帧异步闪烁（若走 Rust `invoke` 异步获取平台，初始渲染会出现按钮先显示再消失的跳动），且不增加额外 Tauri 命令和依赖。

### 5. 全局防横向溢出与语音浮岛自适应
- **决策**：
  - 在 `apps/tauri-app/src/index.css` 中为 `html, body, #root` 设置 `overflow-x: hidden`，并在 `App.tsx` 根容器补充 `overflow-x-hidden`。
  - 在 `apps/tauri-app/src/pages/voice/index.tsx` 中将底部录音浮岛外层容器调整为 `w-full max-w-sm`（或 `max-w-full`）并适当收窄水平内边距与间距（例如 `px-4 sm:px-5`、`gap-3 sm:gap-4`），`WaveformCanvas.tsx` 将固定宽度 `w-40 sm:w-52` 改为 `min-w-0 flex-1 sm:w-52 sm:flex-none`。
- **注意**：`overflow-x: hidden` 仅作防抖动兜底，真实修复依赖顶部导航与浮岛的自适应宽度，确保任何按钮不被裁切。

## Risks / Trade-offs

- **[Risk] `MainActivity.kt` 覆写与 Tauri CLI 模板升级冲突** → 保持 `MainActivity.kt` 极简（仅覆写 `onCreate` 并调用 `super.onCreate`），与 `TauriActivity` 生命周期解耦；升级 Tauri CLI 后若生成模板变化，核对包名与基类即可。
- **[Risk] `WindowInsets` 的 `ime()` 与 WebView `adjustResize` 叠加导致双倍键盘顶起** → 初始实现仅应用 `systemBars() or displayCutout()`，在真机验证软键盘弹出时的翻译页输入体验后再决定是否需要调整。
- **[Risk] 依赖校验**：`MainActivity.kt` 使用 `androidx.activity.enableEdgeToEdge`、`androidx.core.view.ViewCompat` 与 `androidx.core.view.WindowInsetsCompat` → 需确认 `tauri android init` 生成的 `app/build.gradle.kts` 已包含对应 AndroidX 依赖；若版本较旧缺少 `enableEdgeToEdge`，可通过 `WindowCompat.setDecorFitsSystemWindows(window, false)` 兼容或在 `inject-android-assets.mjs` 中幂等补充依赖。
- **[Risk] `inject-android-assets.mjs` 改动影响 CI APK 构建** → 实现阶段对临时模拟目录重复执行两次权限注入逻辑，校验生成的 XML 合法性且无重复节点。
- **[Risk] Android 主题切换后原生状态栏/底栏底色未实时同步** → 应用内支持手动切换浅色/深色主题（不跟随系统时）可能出现系统栏底色与 WebView 不一致；可在验证阶段评估是否需要后续增强，本次先按系统 `uiMode` 匹配默认背景色并保持实现简洁。
