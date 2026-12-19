# SnapTrans

覆盖 **Windows / macOS / Linux / Android / iOS** 的高性能、低内存全场景翻译工具。核心逻辑由纯 Rust 实现，UI 基于 Tauri 2.0 + React 19，默认对接 Gemini Interactions API 流式翻译。

## 核心功能与进度

- [x] **词句流式翻译（Phase 0–1）**：支持多语种互译与 `Ctrl+Enter` / `Cmd+Enter` 快捷提交，基于 Gemini Interactions API SSE 实时输出
- [x] **词 / 句自动识别**：自动区分单词/短语（输出音标、词性释义与例句）与句子（自然译出正文），也可手动切换「智能 / 词典 / 句子」模式
- [x] **历史记录与生词本**：本地 SQLite 持久化存储，支持防抖搜索、星标收藏、回填重试与清空未收藏记录
- [x] **个性化设置**：本地保存 Gemini API Key、翻译风格（`gemini-4-hydrogen` / `gemini-3.5-flash-lite` / `gemini-4-neon`）、默认目标语言及浅色 / 深色 / 跟随系统主题
- [ ] **桌面截图翻译（Phase 2）**：全局热键、托盘低内存驻留、框选截屏与多模态一步识译
- [ ] **实时录音翻译（Phase 3）**：16kHz PCM 流式采集、实时声波与双语滚动字幕
- [ ] **移动端划词翻译（Phase 4）**：Android `ACTION_PROCESS_TEXT` 弹窗与 iOS Share Extension（通过 UniFFI 直调 Rust 核心）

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
├── crates/
│   └── snaptrans-core/               # 五端共享 Rust 核心库
│       └── src/
│           ├── error.rs              # 统一错误类型
│           ├── types.rs              # 领域类型与词/句自动判定
│           ├── translator/           # Gemini Interactions API SSE 流式翻译
│           └── storage/              # SQLite 设置、历史与生词本存储
└── apps/
    └── tauri-app/                    # Tauri 2.0 五端应用
        ├── vite.config.ts            # Vite 配置（开发端口 1425，@/ 别名）
        ├── src/
        │   ├── App.tsx               # 顶部导航与视图切换
        │   ├── pages/
        │   │   ├── translate/        # 词句翻译主界面与 Hook
        │   │   └── history/          # 历史记录与生词本界面与 Hook
        │   ├── components/
        │   │   └── SettingsDialog/   # 设置弹窗
        │   ├── services/             # Tauri invoke / Channel 封装
        │   ├── stores/               # 全局设置与主题 Store
        │   ├── constants/            # 语种、模型与模式配置
        │   └── types/                # 前端领域类型
        └── src-tauri/                # Tauri Rust 后端壳
            ├── tauri.conf.json       # 应用配置（devUrl: http://localhost:1425）
            ├── capabilities/         # 窗口权限配置
            ├── icons/                # 应用图标
            └── src/                  # Tauri Commands 与运行时入口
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
