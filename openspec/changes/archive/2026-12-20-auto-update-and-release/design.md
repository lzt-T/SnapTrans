# Design

## Context

动机与范围见 `proposal.md`。本设计受限于以下仓库现状与约束：

- **技术栈与版本**：根 `Cargo.toml`、`apps/tauri-app/package.json` 与 `apps/tauri-app/src-tauri/tauri.conf.json` 当前统一为 `0.1.0`，应用壳为 Tauri 2.0 + React 19 + Zustand。
- **桌面端退出拦截**：`apps/tauri-app/src-tauri/src/lib.rs` 在 `RunEvent::ExitRequested` 中通过 `AppState.is_quitting` 拦截非主动退出以维持托盘低内存驻留；且关闭主窗口会彻底销毁 WebView。
- **设置持久化**：`crates/snaptrans-core/src/storage/mod.rs` 使用 SQLite KV 表（`app_settings`），新增字段无需表结构迁移。
- **Android 工程现状**：`.gitignore` 忽略了 `apps/tauri-app/src-tauri/gen/`，Android 原生划词扩展源码存放在 `apps/tauri-app/mobile/android/`，通过 `scripts/build-android-ffi.ps1` 构建并注入。
- **图标与仓库现状**：`apps/tauri-app/src-tauri/icons/` 仅包含 `32x32.png`、`128x128.png`、`icon.ico`，缺少 macOS 打包必需的 `icon.icns`；远端仓库 `lzt-T/SnapTrans` 为 Public GitHub 仓库，Actions 已开启，Repository Secrets 当前为空。

## Goals / Non-Goals

**Goals:**

- 桌面端与 Android 共用同一套 Rust 更新状态机、IPC 命令、事件协议与前端 UI 交互，避免两端逻辑割裂。
- 发布源统一为 GitHub Releases（零运维成本），桌面端与 Android 资产在同一 Release 中原子发布。
- 更新过程具备强完整性校验（桌面端 Ed25519 数字签名，Android 端 SHA-256 摘要 + 固定 Release Keystore 签名）。
- 桌面端常驻后台关窗销毁 WebView 时仍能定时检查更新并在托盘菜单反映状态，且安装时不被 `ExitRequested` 拦截。

**Non-Goals:**

- 不实现 iOS 应用内自更新（遵循 App Store / TestFlight 分发机制）。
- 不实现后台静默下载、差分增量补丁（delta update）或断点续传。
- 不搭建自建 CDN、代理或私有更新服务器。

## Decisions

### 1. 双端底层分离、状态机与 IPC 统一

在 `apps/tauri-app/src-tauri/src/updater.rs` 中维护统一更新状态机（缓存于 `AppState`），由 Rust 端托管启动延迟检查（例如延迟 5 秒）与桌面端 24 小时后台定时任务，避免把检查生命周期绑在随时会被销毁重建的主窗口 `App.tsx` 上。

```text
Idle --> Checking --> UpToDate / Error
                  --> Available (未忽略新版本)
                       --> Downloading (推送 downloaded/total)
                       --> Installing
                             - Desktop: 停语音/解热键/置 is_quitting -> 安装并重启
                             - Android: SHA-256 校验 -> FileProvider 拉起系统安装器
```

- **统一 Commands**：`get_app_version`、`get_update_state`、`check_for_update(manual: bool)`、`download_and_install_update`、`ignore_update_version(version: String)`。
- **统一事件**：`update://state-changed`，推送序列化后的 `UpdateStateSnapshot`；主窗口重建挂载后立即调用 `get_update_state` 同步最新状态，防止错过托盘常驻期间触发的状态变更。
- **备选方案**：在前端用 `@tauri-apps/plugin-updater` 直接调更新逻辑。放弃原因：主窗口关闭即销毁 WebView，无法在托盘驻留期间执行 24 小时定时检查，也无法在桌面端与 Android 之间复用统一状态机。

### 2. 桌面端采用 `tauri-plugin-updater` + `tauri-plugin-process` 并统一退出清理

- 引入 `tauri-plugin-updater = "2"` 与 `tauri-plugin-process = "2"`（仅桌面 target 依赖）。
- 在 `tauri.conf.json` 开启 `bundle.createUpdaterArtifacts: true`，配置：
  - `plugins.updater.pubkey`（对应 Ed25519 公钥）。
  - `plugins.updater.endpoints: ["https://github.com/lzt-T/SnapTrans/releases/latest/download/latest.json"]`。
  - `plugins.updater.windows.installMode: "passive"`，提供轻量进度条且不打扰式向导。
- 新增 `prepare_for_quit(app)` 公共清理函数（供托盘「退出」与更新安装共用）：
  1. 停止 `active_voice` 活跃会话（非阻塞或带超时优雅停止）；
  2. 注销全局快捷键 `app.global_shortcut().unregister_all()`；
  3. 置 `state.is_quitting.store(true, Ordering::SeqCst)`；
  4. 安装完成后调用 `app.restart()`（Windows 下安装器接管退出并自动重拉）。
- **备选方案**：手工用 `reqwest` 下载桌面安装包并拉起子进程。放弃原因：失去 Tauri 官方维护的 Ed25519 验签、多平台安装包类型识别（NSIS / MSI / AppImage / DMG / .app.tar.gz）与 `tauri-action` 开箱即用清单生成能力。

### 3. Android 端采用静态 `android-latest.json` + 本地轻量 APK 安装插件

- **静态清单 Schema**（上传至 `releases/latest/download/android-latest.json`）：
  ```json
  {
    "version": "0.2.0",
    "notes": "本次更新说明",
    "pub_date": "2026-12-20T00:00:00Z",
    "url": "https://github.com/lzt-T/SnapTrans/releases/download/v0.2.0/SnapTrans-0.2.0-arm64.apk",
    "sha256": "<lowercase hex sha256>"
  }
  ```
- **理由**：直接请求 GitHub REST API `/releases/latest` 会受未认证 IP 60 次/小时限流影响；静态 Release 资产走下载域名且无 API 限流，与桌面端 `latest.json` 保持对称。
- **下载与校验**：Rust 端复用 `AppState.http_client` 流式写入 `app_cache_dir/updates/SnapTrans-<version>.apk`，下载过程中计算 `sha2::Sha256` 并节流推送下载进度；若 `hex` 摘要与清单不符，立即删除文件、拒绝安装并切至 `Error` 状态。
- **原生安装桥接**：新增本地 Tauri 2 Android 插件 `crates/tauri-plugin-apk-installer`（Kotlin + Gradle），由插件自身声明 `REQUEST_INSTALL_PACKAGES` 权限与 `androidx.core.content.FileProvider`（配置 `cache-path` 指向 `updates/`），通过 Gradle 自动合并进 `gen/android` 的 Manifest，暴露 `install_apk(path)` 给 Rust 调用：
  - Android 8.0+ 若 `!packageManager.canRequestPackageInstalls()`，打开 `Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES` 引导用户授权并返回明确状态码，UI 提示授权后再次点击安装。
  - 已授权时通过 `FileProvider.getUriForFile(...)` 构造 `content://` URI 并启动 `Intent.ACTION_VIEW`（MIME `application/vnd.android.package-archive`，`FLAG_GRANT_READ_URI_PERMISSION | FLAG_ACTIVITY_NEW_TASK`）。
- **备选方案**：在 `scripts/` 中手写脚本往 `gen/android/AndroidManifest.xml` 硬塞 `FileProvider` 并用 JNI 直接调用 Java。放弃原因：易受 Tauri Android 模板变更破坏且调试成本高；本地 Tauri Android 插件符合 Tauri 2 官方扩展约定，Manifest 与 `provider_paths.xml` 自动合并且可复用。

### 4. 设置持久化复用 SQLite KV 表

- 在 `crates/snaptrans-core/src/types.rs` 的 `AppSettings` 新增：
  - `auto_check_updates: bool`（`#[serde(default = "default_auto_check_updates")]`，默认 `true`）；
  - `ignored_update_version: String`（`#[serde(default)]`，默认 `""`）。
- 在 `crates/snaptrans-core/src/storage/mod.rs` 新增对应 KV 键名读写（`auto_check_updates`、`ignored_update_version`），保持零数据库表迁移与老配置向后兼容。

### 5. 前端 UI 交互与托盘联动

- **前端状态层**：新增 `types/update.ts`、`services/updateService.ts`、`stores/useUpdateStore.ts`（监听 `update://state-changed` 事件并在初始化时拉取 `get_update_state`）。
- **主窗口轻提示**（`App.tsx`）：遵循极简 C 端体验，仅在存在未忽略新版本（或下载/安装进行中）时在顶部导航显示轻量化更新胶囊/角标，点击打开 `UpdateDialog`；不自动弹出模态框打断用户。
- **更新详情弹窗**（`components/UpdateDialog/index.tsx`）：展示新版本号、发布说明、下载/校验进度条，提供「立即更新」「暂不更新」「忽略此版本」按钮，错误态提供「重试」。界面文案统一面向用户日常语言，不暴露 Ed25519、SHA-256、FileProvider 等内部术语。
- **设置弹窗**（`components/SettingsDialog/index.tsx`）：新增「软件更新」区域，展示当前版本号、自动检查更新开关与「检查更新」按钮（支持检查中 loading 状态）。
- **托盘联动**（`tray.rs`）：保留既有菜单项并新增 `MENU_CHECK_UPDATE`（「检查更新」）；`updater.rs` 在状态变化时调用 `tray::update_menu_status` 动态更新该菜单项为「发现新版本 vX.Y.Z」或恢复「检查更新」。点击该菜单项时打开/聚焦主窗口，并通过事件通知前端打开更新弹窗或立即发起一次手动检查。

### 6. GitHub Actions 全平台发布流水线（`.github/workflows/release.yml`）

- **触发方式**：`push.tags: ['v*']` 与 `workflow_dispatch`。
- **Job 1: `verify-version`（前置校验）**：
  - 读取触发标签（去掉 `v` 前缀），校验与根 `Cargo.toml`、`apps/tauri-app/package.json`、`apps/tauri-app/src-tauri/tauri.conf.json` 中的版本号完全一致，不一致直接失败中止。
- **Job 2: `build-desktop`（矩阵并行构建）**：
  - 平台矩阵：`windows-latest`（`x86_64-pc-windows-msvc`）、`macos-latest`（`aarch64-apple-darwin`）、`macos-latest`（`x86_64-apple-darwin`）、`ubuntu-22.04`（`x86_64-unknown-linux-gnu`）。
  - 使用 `tauri-apps/tauri-action` 配合 `TAURI_SIGNING_PRIVATE_KEY` 与 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` 构建签名安装包，先上传至 **draft Release** 并合并生成统一 `latest.json`。
- **Job 3: `build-android`（`ubuntu-latest`）**：
  - 安装 JDK 17+、Android SDK/NDK、Rust `aarch64-linux-android` target、Node/pnpm。
  - 执行 `pnpm tauri android init` 生成 `gen/android`。
  - 交叉编译 `snaptrans-ffi` ARM64 动态库并生成 UniFFI Kotlin 绑定，通过跨平台脚本（`scripts/inject-android-assets.sh` 或 Node/Python 脚本）幂等注入 `.so`、Kotlin 绑定、`ProcessTextActivity`、`styles` 并合并 `AndroidManifest.process-text.snippet.xml`。
  - 从 Secrets（`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`）还原 Release Keystore 并配置 Gradle release signing，执行 `pnpm tauri android build --apk --target aarch64`。
  - 重命名 APK 为 `SnapTrans-<version>-arm64.apk`，计算 SHA-256 生成 `android-latest.json`，将两者上传至同一个 draft Release。
- **Job 4: `publish-release`（依赖 Job 2 & Job 3）**：
  - 通过 GitHub CLI / API 将 draft Release 切换为正式 Published Release，保证全平台安装包与双端清单同时对外可见。

## Risks / Trade-offs

- **[macOS 未公证拦截]** → 仓库当前无 Apple Developer 证书，macOS 构建产物暂未签名/公证，首次打开需手动绕过 Gatekeeper。后续补齐 `APPLE_*` Secrets 即可无缝开启。
- **[Android Release Keystore 丢失风险]** → Android 强制校验签名一致才能覆盖升级，丢失 Keystore 将导致老用户无法原地更新。缓解措施：实施时生成 Keystore 后同时备份到本机安全目录（如 `~/.snaptrans-keys/`）并妥善记录密码，严禁提交到仓库。
- **[国内网络访问 GitHub Releases 超时/波动]** → 自动检查采用静默失败策略不打扰用户；手动检查与下载设定合理超时并给出可重试中文错误提示。
- **[GitHub Actions 并发写 draft Release 冲突]** → `tauri-action` 更新 `latest.json` 时可能出现矩阵并发覆盖，需在 workflow 中确认使用支持并发聚合的 `tauri-action` 最新机制，必要时将 `latest.json` 汇总放到 `publish-release` 统一生成或按单 job 上传。
- **[多端图标缺失导致 macOS 打包失败]** → 实施初期先由现有高质量源图或矢量脚本生成完整标准图标集（含 `icon.icns`、`128x128@2x.png` 等），并在 `tauri.conf.json` 的 `bundle.icon` 中引用。
