# Tasks

## 1. 签名密钥准备、GitHub Secrets 与全平台图标

- [x] 1.1 生成 Tauri Ed25519 签名密钥对与 Android Release Keystore，备份私钥至本机安全目录（如 `~/.snaptrans-keys/`）并确认不写入仓库；验证 `git status` 无任何私钥或 keystore 文件
- [x] 1.2 通过 `ego-browser` 在 `lzt-T/SnapTrans` 仓库配置 Secrets（`TAURI_SIGNING_PRIVATE_KEY`、`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`、`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`），并在 GitHub 设置页面核对 6 项均已存在
- [x] 1.3 补齐 `apps/tauri-app/src-tauri/icons/` 下的标准多平台图标（含 `icon.icns`、`128x128@2x.png` 等）并更新 `apps/tauri-app/src-tauri/tauri.conf.json` 的 `bundle.icon`，验证目标图标文件存在且配置路径有效

## 2. 核心设置存储扩展

- [x] 2.1 在 `crates/snaptrans-core/src/types.rs` 的 `AppSettings` 中新增 `auto_check_updates: bool`（默认 `true`）与 `ignored_update_version: String`（默认 `""`），并在 `crates/snaptrans-core/src/storage/mod.rs` 补充对应 SQLite KV 键读写
- [x] 2.2 更新并补充 `crates/snaptrans-core/src/storage/mod.rs` 单元测试覆盖默认兜底与新字段往返持久化，运行 `cargo test -p snaptrans-core` 验证全部通过

## 3. 本地 Android APK 安装插件

- [x] 3.1 新增本地 Tauri 2 Android 插件 `crates/tauri-plugin-apk-installer`（含 `Cargo.toml`、`src/lib.rs`、`android/` Gradle 工程、`AndroidManifest.xml` 声明 `REQUEST_INSTALL_PACKAGES` 与 `FileProvider`、`res/xml/apk_provider_paths.xml`）并加入根 `Cargo.toml` workspace
- [x] 3.2 实现 Kotlin 侧 `ApkInstallerPlugin`：校验 Android 8.0+ `canRequestPackageInstalls()`（未授权时跳转 `ACTION_MANAGE_UNKNOWN_APP_SOURCES` 并返回待授权状态），已授权时通过 `FileProvider` 拉起 `Intent.ACTION_VIEW` 安装指定路径 APK；验证插件 `cargo check -p tauri-plugin-apk-installer` 通过

## 4. 后端统一更新引擎与托盘联动

- [x] 4.1 在 `apps/tauri-app/src-tauri/Cargo.toml` 添加桌面端 `tauri-plugin-updater` / `tauri-plugin-process` 及 Android 端 `sha2` / `hex` / `semver` / `tauri-plugin-apk-installer` 依赖，并在 `tauri.conf.json` 与 `capabilities/default.json` 配置 `createUpdaterArtifacts`、`pubkey`、`endpoints`、`installMode: "passive"` 及必要权限
- [x] 4.2 实现 `apps/tauri-app/src-tauri/src/updater.rs` 统一更新状态机（`Idle` / `Checking` / `UpToDate` / `Available` / `Downloading` / `Installing` / `Error`）、`update://state-changed` 事件推送、semver 比较与 `android-latest.json` 解析、流式下载及 SHA-256 校验，并编写单测验证版本比较、忽略逻辑与摘要校验（损坏包删除并拒绝安装）
- [x] 4.3 抽取 `prepare_for_quit(app)` 公共清理函数（停止 `active_voice`、注销全局快捷键、置 `is_quitting = true`）并在 `tray.rs` 与桌面端更新安装前统一调用；在 `updater.rs` 启动应用后延迟静默检查，并在桌面端后台驻留期间每 24 小时定时静默检查
- [x] 4.4 在 `apps/tauri-app/src-tauri/src/lib.rs` 注册更新插件与统一 Commands（`get_app_version`、`get_update_state`、`check_for_update`、`download_and_install_update`、`ignore_update_version`）；在 `tray.rs` 新增「检查更新」菜单项并在状态变更时动态切换为「发现新版本 vX.Y.Z」，点击后唤起主窗口并通知前端展示更新弹窗或发起手动检查；运行桌面端 `cargo check -p snaptrans-app` 与 `cargo test -p snaptrans-app` 验证通过

## 5. 前端更新提醒与设置页交互

- [x] 5.1 新增 `apps/tauri-app/src/types/update.ts`、`apps/tauri-app/src/services/updateService.ts` 与 `apps/tauri-app/src/stores/useUpdateStore.ts`（监听 `update://state-changed`、初始化拉取 `get_update_state`、响应托盘打开更新弹窗事件）
- [x] 5.2 新增 `apps/tauri-app/src/components/UpdateDialog/index.tsx`（展示版本号、发布说明、下载/校验进度条及「立即更新」「暂不更新」「忽略此版本」「重试」操作），并在 `apps/tauri-app/src/App.tsx` 顶栏接入轻量化更新提示入口（不自动弹窗打断用户）
- [x] 5.3 在 `apps/tauri-app/src/components/SettingsDialog/index.tsx` 新增「软件更新」区域（当前版本号、自动检查更新开关、「检查更新」按钮与状态反馈）；运行 `pnpm exec tsc --noEmit` 与 `pnpm build`（在 `apps/tauri-app` 目录）验证类型与构建通过

## 6. 全平台 GitHub Actions 自动签名发版流水线与文档

- [x] 6.1 新增跨平台 Android CI 注入脚本（如 `scripts/inject-android-assets.sh` 或 Node/Python 脚本），支持在 Linux runner 中幂等注入 `libsnaptrans_ffi.so`、UniFFI Kotlin 绑定、`ProcessTextActivity`、`styles` 并合并 `AndroidManifest.process-text.snippet.xml`，验证脚本语法检查无误且幂等
- [x] 6.2 新增 `.github/workflows/release.yml`：包含前置版本号一致性校验 Job（tag 与 `Cargo.toml` / `package.json` / `tauri.conf.json`）、桌面端全平台矩阵（Windows x64 / macOS arm64 & x64 / Linux x64 via `tauri-action` 上传 draft Release）、Android ARM64 构建签名与 `android-latest.json` 生成上传 Job，以及最终将 draft Release 切换为正式 Published Release 的原子发布 Job
- [x] 6.3 在 `README.md` 补充更新机制说明、签名 Secrets 清单与标准发版步骤（同步三处版本号并推送 `v*` tag），核对命令与文件名与实际一致

## 7. 集成验证与发版冒烟

- [x] 7.1 运行全量本地检查（`cargo test -p snaptrans-core`、`cargo test -p snaptrans-app`、`apps/tauri-app` 下 `pnpm exec tsc --noEmit` 与 `pnpm build`），确认无编译错误、类型错误与测试失败
- [x] 7.2 验证 `.github/workflows/release.yml` YAML 语法与字段完整性；推送首个测试/正式 tag（如 `v0.1.1` 或 `v0.2.0`）后通过 `ego-browser` 或 GitHub Actions 页面确认全平台 job 成功且同一 Release 同时产出桌面安装包、签名、`latest.json`、签名 APK 与 `android-latest.json`
- [ ] 7.3 在桌面端验证启动/手动检查更新、忽略版本、托盘菜单动态文案与下载安装后正常退出重启；在 Android 真机或模拟器验证检查更新、SHA-256 校验、未知来源权限引导及拉起系统安装器覆盖安装
