# Proposal

## Why

Android 真机（含 HarmonyOS NEXT 的出境易/卓易通兼容容器）点击「SnapTrans 翻译」时出现闪退且无翻译结果，经排查存在以下问题：

- Tauri 2 Android Release 模板默认启用 R8 优化（`optimization { enable = true }` 并自动加载 `**/*.pro`），但 `scripts/inject-android-assets.mjs` 与 `scripts/build-android-ffi.ps1` 注入 JNA 与 UniFFI Kotlin 绑定时未携带任何 ProGuard/R8 保留规则，导致 Release APK 中 `com.sun.jna.**` 与 `uniffi.snaptrans_ffi.**` 的反射符号/结构被裁剪或混淆，`SnapTransClient(dbPath)` 运行时抛出 `java.lang.Error`（如 `UnsatisfiedLinkError` / `NoSuchFieldError`）。
- `ProcessTextActivity.kt` 仅捕获 `Exception` 而未捕获 `Error`（`Throwable`），底层加载异常会直接杀死进程，用户无法看到任何错误提示。
- `AndroidManifest.process-text.snippet.xml` 设置了 `android:taskAffinity=""`，在 HarmonyOS 容器及部分定制 ROM 中会触发跨 Task 窗口切换，不仅闪出黑框切走原应用，崩溃后还会直接掉回桌面。
- 仅注册 `ACTION_PROCESS_TEXT` 无法覆盖微信、电子书阅读器及部分定制浏览器等接管选词菜单但支持系统分享（`ACTION_SEND`）的应用。
- 浮窗顶部目标语言下拉框（`Spinner`）在加载 `settings.defaultTargetLang` 后未同步选中项，始终停留在默认首项「简体中文」。

## What Changes

- 新增 `apps/tauri-app/mobile/android/proguard-snaptrans-ffi.pro`，为 Release R8/ProGuard 保留 JNA 与 UniFFI 所需的类、结构、回调、注解与 `native` 方法；同步更新 `scripts/inject-android-assets.mjs` 与 `scripts/build-android-ffi.ps1`，在注入资产时幂等复制该规则文件至 `gen/android/app/`。
- 更新 `apps/tauri-app/mobile/android/AndroidManifest.process-text.snippet.xml`，移除 `android:taskAffinity=""` 以避免跨 Task 切换黑窗，并在同一浮窗 `Activity` 上新增 `android.intent.action.SEND`（`text/plain`）`<intent-filter>`。
- 更新 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/ProcessTextActivity.kt`：
  - 兼容提取 `ACTION_PROCESS_TEXT`（`EXTRA_PROCESS_TEXT`）与 `ACTION_SEND`（`EXTRA_TEXT`）传入的文本。
  - 在 `onCreate` 关键路径、FFI 初始化与流式翻译调用处改用 `Throwable` 兜底捕获，于浮窗内展示可读中文报错信息而非静默闪退。
  - 加载共享设置后将顶部语言 `Spinner` 同步至 `settings.defaultTargetLang`，并避免触发重复翻译请求。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `mobile-selection-translate`: 扩展 Android 系统浮窗触发入口（增加 `ACTION_SEND` 系统分享）、移除空 `taskAffinity` 以保持同栈透明覆盖、补充默认目标语言下拉框同步与 `Throwable` 可读报错兜底，并新增 Android Release R8/ProGuard 保留 UniFFI 与 JNA 反射符号的要求。

## Impact

- **受影响文件**：
  - `apps/tauri-app/mobile/android/proguard-snaptrans-ffi.pro`（新增）
  - `apps/tauri-app/mobile/android/AndroidManifest.process-text.snippet.xml`
  - `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/ProcessTextActivity.kt`
  - `scripts/inject-android-assets.mjs`
  - `scripts/build-android-ffi.ps1`
- **兼容性与边界**：不改动 Rust `snaptrans-ffi` ABI、桌面端逻辑及 iOS Share Extension。
