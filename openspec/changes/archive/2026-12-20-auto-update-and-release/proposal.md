# Proposal

## Why

SnapTrans 当前版本为 `0.1.0`，尚无应用内更新检测与自动化发布流水线，桌面端（Windows / macOS / Linux）与 Android 用户无法及时获取新版本与问题修复。仓库 `lzt-T/SnapTrans` 为 Public GitHub 仓库，适合借助 GitHub Releases 与 GitHub Actions 建立零服务器运维的全平台自动签名构建、分发与更新机制。

## What Changes

- 新增跨端应用内自动检查更新与安装能力：
  - 桌面端接入 Tauri 官方 `tauri-plugin-updater` 与 `tauri-plugin-process`，支持 Ed25519 签名校验、下载进度展示与安装后自动重启。
  - Android 端通过纯 Rust 拉取静态清单 `android-latest.json`、流式下载 APK 并校验 SHA-256，再通过轻量本地 Tauri Android 插件使用 `FileProvider` 与 `REQUEST_INSTALL_PACKAGES` 权限拉起系统安装器完成原地覆盖安装。
- 采用「启动静默检查 + 轻量提醒 + 用户确认后下载安装」交互流程（方案 A）：
  - 启动后延迟静默检查；桌面端托盘后台驻留时每 24 小时定时静默检查；设置页与桌面托盘提供手动检查入口。
  - 自动检查网络失败时静默忽略，手动检查失败时返回清晰中文错误提示。
  - 发现未被忽略的新版本时在主窗口顶部与托盘菜单轻提示，用户确认「立即更新」后才下载安装；支持「忽略此版本」与「开启/关闭自动检查更新」。
- 桌面端更新安装前统一执行安全退出清理（停止活跃语音会话、注销全局快捷键、置 `is_quitting = true`），防止低内存托盘驻留逻辑拦截安装器退出。
- 新增 GitHub Actions 全平台自动签名构建与发布流水线（`v*` tag 与手动触发）：
  - 桌面端通过 `tauri-apps/tauri-action` 构建 Windows（`x86_64`）、macOS（`aarch64` / `x86_64`）、Linux（`x86_64`）安装包与签名，并产出统一 `latest.json`。
  - Android 端在 `ubuntu-latest` 初始化 Tauri Android 工程、交叉编译 `libsnaptrans_ffi.so` 并注入划词扩展与安装插件、使用固定 Release Keystore 签名 APK，并生成含 `sha256` 的 `android-latest.json`。
  - 所有产物先上传至 draft Release，全平台构建完成后原子切换为正式 Release，确保用户不会拉取到半成品版本。
- 补齐全平台打包所需标准应用图标（`icon.icns`、`128x128@2x.png` 等）并配置 GitHub Repository Secrets（Tauri Ed25519 密钥对与 Android Release Keystore，私钥不入库）。

## Capabilities

### New Capabilities

- `auto-update`: 覆盖桌面端（Windows / macOS / Linux）与 Android 端的统一更新检查、状态机、下载进度、签名/哈希校验、安装流程以及全平台 GitHub Actions 自动签名构建与统一 Release 分发。

### Modified Capabilities

- `desktop-tray-and-hotkeys`: 系统托盘菜单新增「检查更新」入口，后台检测到未忽略的新版本时动态更新为「发现新版本 vX.Y.Z」，并支持更新安装前释放热键与允许正常退出而不被驻留逻辑拦截。

## Impact

- **核心库**：`crates/snaptrans-core`（`AppSettings` 与 SQLite KV 存储新增 `auto_check_updates`、`ignored_update_version` 字段及单元测试）。
- **原生插件**：新增本地轻量 Tauri 2 Android 插件 `crates/tauri-plugin-apk-installer`（声明 `REQUEST_INSTALL_PACKAGES` 与 `FileProvider` 并暴露安装指令）。
- **Tauri 后端与配置**：`apps/tauri-app/src-tauri`（新增 `updater.rs`、调整 `lib.rs` 与 `tray.rs`、更新 `Cargo.toml` / `tauri.conf.json` / `capabilities/default.json`、补齐 `icons/`）。
- **前端 UI**：`apps/tauri-app/src`（新增更新类型、服务、Zustand Store 与更新弹窗，在 `App.tsx` 与 `SettingsDialog` 中接入提醒与检查入口）。
- **CI / 发布与文档**：新增 `.github/workflows/release.yml`、跨平台 Android CI 资产注入脚本，更新 `README.md` 发版说明，并在 GitHub `lzt-T/SnapTrans` 配置签名 Secrets。
- **不在本次范围**：iOS 应用内自更新（iOS 遵循 App Store / TestFlight 分发机制）。
