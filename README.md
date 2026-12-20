<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/snaptrans-logo-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./assets/brand/snaptrans-logo-light.svg" />
  <img alt="SnapTrans" src="./assets/brand/snaptrans-logo-light.svg" height="44" />
</picture>

覆盖 **Windows / macOS / Linux / Android / iOS** 的高性能、低内存全场景翻译工具。核心逻辑由纯 Rust 实现，UI 基于 Tauri 2.0 + React 19，默认对接 Gemini Interactions API 流式翻译。

## 核心功能与进度

- [x] **词句流式翻译（Phase 0–1）**：支持多语种互译与 `Ctrl+Enter` / `Cmd+Enter` 快捷提交，基于 Gemini Interactions API SSE 实时输出
- [x] **词 / 句自动识别**：自动区分单词/短语（输出音标、词性释义与例句）与句子（自然译出正文），也可手动切换「智能 / 词典 / 句子」模式
- [x] **历史记录与生词本**：本地 SQLite 持久化存储，支持防抖搜索、星标收藏、回填重试与清空未收藏记录
- [x] **个性化设置**：本地保存 Gemini API Key、翻译风格（`gemini-4-hydrogen` / `gemini-3.5-flash-lite` / `gemini-4-neon`）、默认目标语言及浅色 / 深色 / 跟随系统主题
- [x] **桌面截图翻译（Phase 2）**：系统托盘低内存驻留（关窗销毁 WebView）、可自定义全局热键（默认 `Alt+S` / `Alt+Q`）、多屏高 DPI 比例裁剪、松手即译、模型无关段落级 `TranslatedBlock` 翻译（首版接入 Gemini），以及支持 100% 不透明边缘采色擦除 + 像素外扩吃残字 + 全局同级字号对齐 / 文本对照双视图与置顶的独立紧凑浮窗
- [x] **实时录音翻译（Phase 3）**：五端通用 Web Audio 16kHz PCM 采集、轻量 Canvas 实时声波、基于 Gemini 4 Live Translate WebSocket 的双语滚动字幕、默认关闭的可选 24kHz 译文语音播报与历史归档
- [x] **移动端划词翻译（Phase 4）**：`snaptrans-ffi`（UniFFI）直调纯 Rust 核心、SQLite WAL 并发共享、Android `ACTION_PROCESS_TEXT` 轻量透明浮窗（零 WebView）与 NDK 交叉编译脚本、iOS Share Extension SwiftUI 源码与 App Group 共享方案（待真机/模拟器联调验收）

## 技术栈

| 层级 | 选型 |
| :--- | :--- |
| 共享核心层 | Rust (`crates/snaptrans-core`)、`reqwest`（rustls）、`tokio`、`rusqlite`（bundled） |
| 跨端应用壳 | Tauri 2.0（已预留移动端入口 `mobile_entry_point`） |
| 前端 UI | React 19、TypeScript、Vite 6、Tailwind CSS v4、`lucide-react`、`sonner` |
| 状态管理 | Zustand |

## 目录结构

```text
SnapTrans/
├── Cargo.toml                        # Rust Workspace 根配置
├── scripts/
│   ├── build-android-ffi.ps1         # Android ARM64 .so 与 UniFFI Kotlin 绑定构建注入脚本
│   └── build-ios-ffi.sh              # macOS iOS .xcframework 与 Swift 绑定构建脚本
├── crates/
│   ├── snaptrans-core/               # 五端共享 Rust 核心库
│   │   └── src/
│   │       ├── error.rs              # 统一错误类型
│   │       ├── types.rs              # 领域类型、词/句判定与快捷键默认配置
│   │       ├── translator/           # Gemini Interactions API SSE 流式翻译
│   │       ├── screenshot/           # 模型无关 ScreenshotTranslator 与 Gemini 段落级策略
│   │       ├── voice/                # 实时语音翻译抽象与 Gemini 4 Live Translate WebSocket
│   │       └── storage/              # SQLite WAL 设置、历史与生词本存储
│   └── snaptrans-ffi/                # UniFFI 绑定层（导出给 Android Kotlin / iOS Swift）
└── apps/
    └── tauri-app/                    # Tauri 2.0 五端应用
        ├── mobile/
        │   ├── android/              # Android ACTION_PROCESS_TEXT 轻量透明浮窗源码
        │   └── ios/ShareExtension/   # iOS SwiftUI Share Extension 源码与 App Group 配置
        ├── vite.config.ts            # Vite 配置（开发端口 1425，@/ 别名）
        ├── src/
        │   ├── App.tsx               # 顶部导航与视图切换
        │   ├── main.tsx              # 多窗口入口（?view=main | capture | popup）
        │   ├── pages/
        │   │   ├── translate/        # 词句翻译主界面与 Hook
        │   │   ├── voice/            # 实时录音翻译、音频引擎与声波 Canvas
        │   │   ├── history/          # 历史记录与生词本界面与 Hook
        │   │   ├── capture/          # 全屏冻结遮罩框选页（松手即译）
        │   │   └── screenshot-popup/ # 独立紧凑结果浮窗与 Canvas 采色重绘
        │   ├── components/
        │   │   └── SettingsDialog/   # 设置弹窗（含全局快捷键录制）
        │   ├── services/             # Tauri invoke / Channel 封装
        │   ├── stores/               # 全局设置与主题 Store
        │   ├── constants/            # 语种、模型与模式配置
        │   └── types/                # 前端领域类型
        └── src-tauri/                # Tauri Rust 后端壳
            ├── tauri.conf.json       # 应用配置（devUrl: http://localhost:1425）
            ├── capabilities/         # 多窗口权限配置
            ├── icons/                # 应用图标
            └── src/                  # Tauri Commands、托盘快捷键（tray.rs）与截屏裁剪（capture.rs）
```

## 本地开发与调试

### 环境要求

- **Rust**（`rustc` / `cargo`，推荐 stable 最新版）
- **Node.js** 22+
- **pnpm**

### 1. 安装前端依赖

```powershell
cd apps/tauri-app
pnpm install
```

### 2. 启动桌面端调试

```powershell
cd apps/tauri-app
pnpm tauri dev
```

开发服务默认监听 `http://localhost:1425`（如需调整，请同步修改 [vite.config.ts](apps/tauri-app/vite.config.ts) 与 [tauri.conf.json](apps/tauri-app/src-tauri/tauri.conf.json)）。

启动后点击右上角 **设置** 图标，填入你的 **Gemini API Key** 即可开始流式翻译。密钥与历史记录仅保存在本机 SQLite 数据库中。

### 3. 运行核心库单元测试与类型检查

```powershell
# 在仓库根目录运行 Rust 核心单元测试
cargo test -p snaptrans-core

# 在 apps/tauri-app 目录检查 TypeScript 类型
pnpm exec tsc --noEmit
```

### 4. 构建移动端划词扩展（Android / iOS）

```powershell
# Android：初始化 Tauri Android 工程后，编译 ARM64 libsnaptrans_ffi.so 并自动注入 Kotlin 绑定与原生资产
cd apps/tauri-app
pnpm tauri android init
cd ../..
./scripts/build-android-ffi.ps1
# 也可使用 node scripts/inject-android-assets.mjs 幂等注入 ProcessTextActivity、MainActivity（Edge-to-Edge 安全区适配）以及 RECORD_AUDIO / MODIFY_AUDIO_SETTINGS 麦克风双权限声明
```

iOS 需在 macOS / Xcode 环境下执行 `./scripts/build-ios-ffi.sh` 生成 `SnapTransFFI.xcframework` 与 Swift 绑定，并将 `apps/tauri-app/mobile/ios/ShareExtension/` 作为 Share Extension Target 添加至 Xcode 工程（主 App 与扩展均开启 App Group `group.com.snaptrans.app`）。此外，构建 iOS 主 App 时需在主 App 的 `Info.plist` 中声明 `NSMicrophoneUsageDescription`（例如：`用于实时录音翻译时采集您的语音输入`），以确保 iOS 真机可正常弹出麦克风授权弹窗。

### 5. 自动更新与全平台发版

- **桌面端（Windows / macOS / Linux）**：基于 `tauri-plugin-updater` 读取 `releases/latest/download/latest.json`，校验 Ed25519 数字签名并在安装前自动停止活跃语音会话、注销全局快捷键与解除托盘驻留退出拦截。
- **Android**：读取静态清单 `releases/latest/download/android-latest.json`，流式下载 APK 并校验 SHA-256 摘要，校验通过后由本地插件 `crates/tauri-plugin-apk-installer`（`FileProvider` + `REQUEST_INSTALL_PACKAGES`）拉起系统安装器完成覆盖升级。
- **GitHub Actions Secrets**（位于仓库 `Settings -> Secrets and variables -> Actions`）：
  - `TAURI_SIGNING_PRIVATE_KEY`、`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
  - `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`
- **发版步骤**：
  1. 同步更新三处版本号：`Cargo.toml`（`[workspace.package].version`）、`apps/tauri-app/package.json`、`apps/tauri-app/src-tauri/tauri.conf.json`。
  2. 提交变更并推送匹配 tag（例如 `git tag v0.2.0 && git push origin v0.2.0`）。
  3. `.github/workflows/release.yml` 自动校验版本一致性，并行构建 Windows / macOS（arm64 & x64）/ Linux / Android ARM64 并上传至草稿 Release；全平台完成后原子切换为正式发布，同时产出 `latest.json` 与 `android-latest.json`。
