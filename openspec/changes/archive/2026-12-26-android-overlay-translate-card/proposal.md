# Proposal

## Why

在 `v0.4.0` 中，Android 贴边悬浮球（`FloatingBubbleService`）通过 `FLAG_ACTIVITY_NEW_TASK` + `launchMode="singleInstance"` + 独立 `taskAffinity` 启动透明 `ClipboardPopupActivity`。真机排查表明根因非常明确：同一台手机在浏览器内通过 `ACTION_PROCESS_TEXT` 同任务栈拉起 `ProcessTextActivity` 时透明透底正常、无黑背景；但从悬浮球跨任务栈启动 `ClipboardPopupActivity` 时，严格定制 ROM 会将其视为一次正式的跨应用切换——在状态栏显示 `◀ X`、暂停原应用，并将翻译卡片背后替换为纯黑背景（即使在平板或较宽松系统上仍保持透明）。由于悬浮球已持有 `SYSTEM_ALERT_WINDOW` 权限，改为通过 `WindowManager`（`TYPE_APPLICATION_OVERLAY`）原地渲染翻译卡片，并辅以“获焦悬浮窗直读 + 极短隐形代理兜底读剪贴板”的混合策略，即可彻底消除黑屏与切应用问题，同时兼容 Android 14/15 及严格 ROM 的剪贴板隐私限制。

## What Changes

- **抽取可复用的原生卡片控制器（`TranslatePopupController.kt`）**：将现有 `ProcessTextActivity.kt` 中约 1,400 行的卡片视图构建、UniFFI 流式翻译、`DictionaryParser` 分层词典排版、双引擎朗读（系统 `TextToSpeech` + Gemini AI WAV `MediaPlayer`）、生词收藏、复制译文、未配置密钥引导以及主题/多语言同步逻辑抽离为独立控制器，供 Activity 宿主与 `WindowManager` Overlay 宿主共同复用同一套实现。
- **使用卡片内自绘语言下拉层替代原生 `Spinner`**：将顶部目标语言切换改为在浮窗自身根容器内渲染的轻量下拉菜单，彻底移除对 Activity window token 的依赖（避免在 `Service` 悬浮窗内展开下拉列表抛出 `WindowManager$BadTokenException`），并统一极简墨白深浅色视觉。
- **悬浮球升级为 `WindowManager` 原地悬浮卡片 + 混合剪贴板读取**：
  - 点击悬浮球后，`FloatingBubbleService` 挂载可获焦的 `TYPE_APPLICATION_OVERLAY` 容器，优先在 `onWindowFocusChanged(true)` 时直接尝试读取 `ClipboardManager.primaryClip`（系统放行时实现 0 次 Activity 跳转）；
  - 若直读返回空或 `null`（剪贴板确实为空，或被 Android 14/15 / 严格 ROM 静默拦截），则立即拉起 1×1px、无遮罩、无切换动画的隐形 `ClipboardProxyActivity`，在获焦后一次性读取剪贴板、回传结果给 `FloatingBubbleService` 并即刻 `finish()`（约 30ms），确保原应用始终停留在前台画面中，再在 `WindowManager` 悬浮窗内展示翻译卡片；
  - 卡片展示期间暂时隐藏悬浮球；支持点击外部遮罩、右上角 `✕` 与系统返回键（`KEYCODE_BACK`）关闭；仅在 Overlay 宿主下关闭 `TextView.setTextIsSelectable`（规避无 Activity token 长按选词条异常，保留一键复制译文按钮）；关闭或服务 `onDestroy()` 时彻底清理悬浮视图与 TTS / 播放器 / 线程资源。
- **加固零权限「译剪贴板」磁贴（`ClipboardTranslateTileService`）与 `ClipboardPopupActivity`**：
  - `ClipboardTranslateTileService` 在悬浮球未运行时保持零权限、零后台常驻，继续拉起加固后的 `ClipboardPopupActivity`；若 `FloatingBubbleService` 已在运行且具备悬浮窗权限，则可经由 `ClipboardProxyActivity` 在合法收起通知栏并完成剪贴板读取后直接交由运行中的悬浮球服务以 Overlay 卡片展示；
  - 加固 `ClipboardPopupActivity`：保持独立 `taskAffinity="com.snaptrans.app.clipboard_popup"`，将 `launchMode` 从 `singleInstance` 调整为 `singleTask`，并在主题与代码层面补齐 `windowDisablePreview=true`、`colorBackgroundCacheHint=@null` 与 `window.setFormat(PixelFormat.TRANSLUCENT)`。
- **Manifest 片段、主题样式与双端注入脚本幂等升级**：
  - 在 `AndroidManifest.process-text.snippet.xml` 与 `styles.xml` 中新增 `ClipboardProxyActivity`、`Theme.SnapTrans.ClipboardProxy`，并更新 `ClipboardPopupActivity` 配置；
  - 升级 `scripts/inject-android-assets.mjs` 与 `scripts/build-android-ffi.ps1` 的 Manifest 合并逻辑：不仅补充缺失组件，还在已有组件（如 `ClipboardPopupActivity`）属性发生变化时按 `android:name` 幂等就地更新对应 `<activity|service>` 块，避免因已存在同名声明而漏更。
- **明确非目标（Out of Scope）**：
  - 不改动 Rust 核心（`snaptrans-core` / `snaptrans-ffi`）、SQLite 表结构、前端 TypeScript/React 代码、iOS 或桌面端；
  - 不新增任何 Android 权限（仍不引入 `AccessibilityService` 或 `MediaProjection`）。

## Capabilities

### New Capabilities

（无新建顶级能力，全部增量归入既有移动端划词翻译规格。）

### Modified Capabilities

- `mobile-selection-translate`: 扩展剪贴板浮窗共享控制器与自绘语言选择器、悬浮球 `WindowManager` 原地叠加卡片与混合剪贴板读取、`ClipboardTranslateTileService` 在悬浮球运行态下的代理联动与零权限兜底加固，以及双端注入脚本对已存在 Manifest 组件块的幂等就地更新要求。

## Impact

- **Android 原生代码（`apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/`）**：
  - 新增：`TranslatePopupController.kt`、`ClipboardProxyActivity.kt`
  - 重构/修改：`ProcessTextActivity.kt`、`ClipboardPopupActivity.kt`、`FloatingBubbleService.kt`、`ClipboardTranslateTileService.kt`
- **Android 资源与清单片段（`apps/tauri-app/mobile/android/`）**：
  - 修改：`AndroidManifest.process-text.snippet.xml`、`src/main/res/values/styles.xml`
- **构建与注入脚本（`scripts/`）**：
  - 修改：`scripts/inject-android-assets.mjs`、`scripts/build-android-ffi.ps1`
- **兼容性与依赖**：
  - 零新增第三方依赖、零新增系统权限、零 Rust/FFI/数据库/前端变更；既有 `ACTION_PROCESS_TEXT` 与 `ACTION_SEND` 入口行为完全保持兼容。
