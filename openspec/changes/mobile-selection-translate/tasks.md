# Tasks

## 1. SQLite WAL 加固与 `snaptrans-ffi` 原生绑定层

- [x] 1.1 在 `crates/snaptrans-core/src/storage/mod.rs` 的 `Storage::open` 中启用 `PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;`，编写并发文件库单测并验证 `cargo test -p snaptrans-core` 通过
- [x] 1.2 在根 `Cargo.toml` 新增 workspace 成员 `crates/snaptrans-ffi`，创建 `Cargo.toml`（`uniffi = "0.28"`）与 `src/bin/uniffi_bindgen.rs`，定义线程安全 `SnapTransClient`、`FfiStreamCallback`、`FfiSettings`、`FfiError` 并编写单元测试（验证词/句模式自动识别、共享 DB 读写与收藏切换），`cargo test -p snaptrans-ffi` 通过
- [x] 1.3 使用 `uniffi-bindgen` 验证成功生成 Kotlin 与 Swift 绑定代码文件

## 2. Android 系统选词菜单浮窗与交叉编译脚本

- [x] 2.1 在 `apps/tauri-app/mobile/android/` 创建 `ProcessTextActivity.kt`（纯原生轻量透明底部圆角浮窗，支持流式译文、目标语种切换、一键复制、星标收藏、未填密钥跳转主 App 设置）、透明主题 `res/values/styles.xml` 与 `AndroidManifest.process-text.snippet.xml`（`ACTION_PROCESS_TEXT`、`excludeFromRecents="true"`、`taskAffinity=""`）
- [x] 2.2 创建 `scripts/build-android-ffi.ps1`（自动定位本机 NDK `27.1.12297006`，编译 `aarch64-linux-android` `libsnaptrans_ffi.so`，生成 Kotlin 绑定并在 `gen/android` 存在时幂等注入）
- [x] 2.3 使用本机 NDK 实测运行 `scripts/build-android-ffi.ps1`，确认 `libsnaptrans_ffi.so` 与 Kotlin 绑定文件成功产出且无编译错误

## 3. iOS Share Extension 源码与 App Group 共享适配

- [x] 3.1 在 `apps/tauri-app/src-tauri/src/lib.rs` 增加 `#[cfg(target_os = "ios")]` App Group（`group.com.snaptrans.app`）共享路径解析与说明
- [x] 3.2 在 `apps/tauri-app/mobile/ios/ShareExtension/` 创建 `ShareViewController.swift`、`ShareTranslateView.swift`、`Info.plist`、`SnapTransShareExtension.entitlements`，以及 macOS `.xcframework` 构建脚本 `scripts/build-ios-ffi.sh`

## 4. 集成验证与文档同步

- [x] 4.1 运行 `cargo test --workspace --no-fail-fast`、`cargo check --workspace` 与 `pnpm exec tsc --noEmit`，确认全部单测通过且零报错
- [ ] 4.2 移动端真机/模拟器联调（由用户执行 `pnpm tauri android init` + `pnpm tauri android dev`）：实测选中文字点击「SnapTrans 翻译」秒弹流式译文、收藏同步到主 App 生词本与设置共享
- [x] 4.3 更新根目录 `README.md` 进度清单、目录结构与移动端构建说明

## Workflow follow-up

- 验证通过后运行 `openspec archive mobile-selection-translate` 同步 delta spec 至 `openspec/specs/` 并归档变更。
