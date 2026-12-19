# Proposal

## Why

SnapTrans 已完成词句流式翻译、桌面截图翻译与实时录音翻译。本变更补齐最后一项核心能力「手机选中字翻译」，通过独立轻量的 `snaptrans-ffi`（UniFFI）让 Android `ACTION_PROCESS_TEXT` 弹窗与 iOS Share Extension 直接调用纯 Rust 核心，不拉起 WebView，实现毫秒级弹出与极低内存占用（严守 iOS 120MB 扩展红线），并与主 App 无缝共享配置与历史库。

## What Changes

- **SQLite WAL 并发共享加固（`crates/snaptrans-core`）**：
  - 在 `Storage::open` 中开启 `PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;`，确保移动端主 App 与系统划词扩展并发读写同一份 `snaptrans.db` 不发生锁冲突。
- **统一原生 FFI 绑定层（`crates/snaptrans-ffi`）**：
  - 新增 Rust Workspace 成员 `crates/snaptrans-ffi`（基于 `uniffi` proc-macro）。
  - 导出线程安全的 `SnapTransClient`（支持词/句自动识别、流式回调翻译、共享设置读取、历史归档与生词本收藏）及绑定生成二进制 `uniffi-bindgen`。
- **Android 系统选词秒弹翻译（`apps/tauri-app/mobile/android/`）**：
  - 提供纯原生轻量 `ProcessTextActivity.kt`（零 WebView、无 Compose 大依赖），注册 `ACTION_PROCESS_TEXT`，设置 `excludeFromRecents="true"` 与独立 `taskAffinity=""` 实现不离开原 App 的底部圆角透明浮窗。
  - 支持流式显示译文、目标语种切换、一键复制、星标收藏、点击遮罩/返回键关闭，以及未填密钥时引导跳转主 App。
  - 提供幂等 NDK 交叉编译与注入脚本 `scripts/build-android-ffi.ps1`（生成 `.so` 与 Kotlin 绑定）。
- **iOS Share Extension 选中字卡片（跨平台源码交付，`apps/tauri-app/mobile/ios/`）**：
  - 提供 SwiftUI 轻量 `ShareViewController`、`ShareTranslateView`、`Info.plist` 与 App Group `group.com.snaptrans.app` 数据库共享路径设计（`src-tauri/src/lib.rs` 增加 iOS 端共享路径约定）。
  - 提供 macOS `.xcframework` 与 Swift 绑定构建脚本 `scripts/build-ios-ffi.sh`。

### Out of Scope

- Android 全局悬浮球 / 无障碍服务（`AccessibilityService`）监听。
- 在 Windows 本机直接编译与签名 iOS `.ipa`（受 Apple Xcode 限制，交付完整可编译源码与脚本供 macOS/CI 使用）。
- Google Play / App Store 上架签名证书与发布流水线。

## Capabilities

### New Capabilities
- `mobile-selection-translate`: 覆盖 `snaptrans-ffi` 原生流式桥接、Android `ACTION_PROCESS_TEXT` 轻量透明浮窗、iOS Share Extension 源码与 App Group 共享，以及主 App 与扩展之间的 WAL 安全数据共享。

### Modified Capabilities
- （无，既有桌面与实时语音 specs 行为不变。）

## Impact

- **Rust 核心层（`crates/snaptrans-core`）**：`Storage::open` 启用 WAL 与 `busy_timeout`。
- **新增 FFI crate（`crates/snaptrans-ffi`）**：加入根 `Cargo.toml` workspace members，引入 `uniffi` 导出 Kotlin/Swift 绑定。
- **Tauri 后端壳（`apps/tauri-app/src-tauri/src/lib.rs`）**：仅 iOS 编译目标下优先采用 App Group 目录存放 `snaptrans.db`。
- **移动端原生源码与脚本**：新增 `apps/tauri-app/mobile/android/`、`apps/tauri-app/mobile/ios/` 及 `scripts/build-android-ffi.ps1`、`scripts/build-ios-ffi.sh`。
