# Design

## Context

SnapTrans 已完成词句流式翻译、桌面截图翻译与实时录音翻译。本机 Windows 环境已就绪 `ANDROID_HOME`、NDK `27.1.12297006`、Java 与 4 个 Android Rust targets，但无 Xcode 环境（iOS 仅交付完整可编译源码与 macOS 构建脚本）。

动机与范围见 [proposal.md](proposal.md)，行为契约见 `specs/mobile-selection-translate/spec.md`。

## Goals / Non-Goals

**Goals:**
- `snaptrans-core` 零 FFI 侵入，独立 `crates/snaptrans-ffi` 基于 `uniffi` 导出 Kotlin / Swift 绑定。
- Android 划词浮窗纯原生零 WebView、弹出 < 100ms、内存 ~15–25MB，且可在本机 NDK 交叉编译验证。
- 主 App 与划词扩展基于 SQLite WAL 并发共享同一份 `snaptrans.db`。
- iOS Share Extension 严守 120MB 内存红线，交付完整 SwiftUI 源码与构建脚本。

**Non-Goals:**
- 不实现 Android 全局悬浮球 / `AccessibilityService` 监听。
- 不在本机 Windows 环境中构建签名 iOS IPA。

## Decisions

### 1. 独立 `crates/snaptrans-ffi`（UniFFI proc-macro）
- **决策**：
  - 在 `Cargo.toml` workspace 新增 `crates/snaptrans-ffi`（`crate-type = ["cdylib", "staticlib", "lib"]`），仅依赖 `snaptrans-core`、`uniffi = { version = "0.28", features = ["cli"] }`、`tokio`、`reqwest`、`thiserror`。
  - 使用 `uniffi::setup_scaffolding!()` 与 `#[uniffi::export(callback_interface)]` 导出流式回调接口 `FfiStreamCallback`：
    - `on_started(resolved_mode: String)`
    - `on_delta(text: String)`
    - `on_completed(full_text: String, history_id: i64)`
    - `on_error(message: String)`
  - 导出线程安全对象 `SnapTransClient`（内持 `Arc<Storage>`、`reqwest::Client` 与独立 `tokio::runtime::Runtime`）：
    - `new(db_path: String) -> Result<Self, FfiError>`
    - `get_settings() -> Result<FfiSettings, FfiError>`
    - `translate_selection(text: String, target_lang: Option<String>, callback: Box<dyn FfiStreamCallback>)`（内部 `block_on` 执行流式翻译并归档，调用方需在后台线程触发以免阻塞 UI）
    - `toggle_favorite(id: i64) -> Result<bool, FfiError>`
  - 提供 `src/bin/uniffi_bindgen.rs` 供脚本一键生成 Kotlin / Swift 绑定代码。

### 2. SQLite WAL 并发安全与共享路径约定
- **决策**：
  - 在 `snaptrans-core/src/storage/mod.rs` 的 `Storage::open` 中执行 `PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;`（仅文件库执行，内存测试库保持简洁）。
  - **Android**：同包名 `com.snaptrans.app` 下的 Tauri 主 App `app.path().app_data_dir()` 与 `ProcessTextActivity` 的 `context.filesDir` 均指向同一私有目录，共享 `snaptrans.db`。
  - **iOS**：在 `src-tauri/src/lib.rs` 中添加 `#[cfg(target_os = "ios")]` 约定优先使用 App Group 容器 `group.com.snaptrans.app/snaptrans.db`（与 Share Extension 一致，具体由原生层或容器 URL 传入）。

### 3. Android 轻量透明浮窗（零 WebView、零 Compose 大依赖）
- **决策**：
  - 全部源码托管在 `apps/tauri-app/mobile/android/`（纳入版本控制，不依赖被 `.gitignore` 忽略的 `gen/android`）：
    - `ProcessTextActivity.kt`：纯 Android SDK + Coroutines/单线程 `Executors`，透明主题底部圆角卡片，支持流式追加译文、`Spinner`/芯片切换目标语言、一键复制、星标收藏、点击外部遮罩或返回键关闭、未配 Key 时拉起主 App。
    - `res/values/styles.xml`：透明悬浮窗口主题（`windowIsTranslucent`、`backgroundDimEnabled`）。
    - `AndroidManifest.process-text.snippet.xml`：声明 `ACTION_PROCESS_TEXT`、`mimeType="text/plain"`、`excludeFromRecents="true"`、`taskAffinity=""`、`exported="true"`。
  - 提供 `scripts/build-android-ffi.ps1`：自动探测 `ANDROID_HOME\ndk\27.1.12297006`，编译 `arm64-v8a`（及可选 `x86_64` 模拟器）`libsnaptrans_ffi.so`，生成 Kotlin 绑定，并幂等同步至 `apps/tauri-app/src-tauri/gen/android`（若已初始化）。

### 4. iOS Share Extension 源码交付
- **决策**：
  - 在 `apps/tauri-app/mobile/ios/ShareExtension/` 提供：
    - `ShareViewController.swift`（提取 `UTType.plainText` 选中文本并承载轻量 SwiftUI 视图）；
    - `ShareTranslateView.swift`（直调 `SnapTransClient`，支持流式译文、复制、收藏、语种切换）；
    - `Info.plist`（配置 `NSExtensionActivationSupportsText`）；
    - `SnapTransShareExtension.entitlements`（声明 `group.com.snaptrans.app`）。
  - 提供 `scripts/build-ios-ffi.sh`：在 macOS 上交叉编译 `aarch64-apple-ios` / `aarch64-apple-ios-sim`，打 `.xcframework` 并生成 Swift 绑定。

## Risks / Trade-offs

- **[`uniffi 0.28` `cli` 特性在 Windows 构建耗时略长]** → 仅 `snaptrans-ffi` 的 bin target 依赖 `uniffi/cli`，库本身保持轻量；Android `.so` 编译加 `--lib` 避免编入 CLI。
- **[Android 侧尚未执行 `tauri android init`]** → 原生源码独立存放在 `apps/tauri-app/mobile/android/`，脚本检测到 `gen/android` 存在时自动注入，不存在时仅输出 `.so` 和 Kotlin 绑定并提示运行 `pnpm tauri android init`。
- **[Windows 无法本地编译 iOS `.xcframework`]** → 通过 `cargo test -p snaptrans-ffi`、`uniffi-bindgen` 生成 Swift 绑定文本检查语法完整性来验证。
