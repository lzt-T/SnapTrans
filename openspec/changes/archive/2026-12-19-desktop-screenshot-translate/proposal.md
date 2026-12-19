# Proposal

## Why

SnapTrans 已完成词句流式翻译与本地历史/生词本（Phase 0–1），但桌面端高频场景下用户仍需手动复制粘贴到主窗口。本变更引入「桌面端系统托盘低内存驻留 + 全局快捷键框选截图翻译」，让用户按一下快捷键即可完成“松手即译、原图段落级贴字重绘”，同时通过模型无关的策略抽象保证后续可无缝切换其他视觉模型或「本地 OCR + 任意文本翻译引擎」。

## What Changes

- **系统托盘、全局快捷键与低内存驻留**：
  - 新增桌面端系统托盘图标与菜单（打开主窗口、截图翻译、退出）。
  - 注册全局快捷键（默认 `Alt+S` 截图翻译、`Alt+Q` 呼出主窗口），支持在设置弹窗中自定义并持久化。
  - 关闭最后一个窗口时拦截退出请求并销毁 WebView 释放内存，仅保留轻量 Rust 主进程驻留托盘（~15–25MB）；仅当用户显式点击托盘「退出」时才真正退出进程。
- **多屏与高 DPI 精准截屏及遮罩框选**：
  - 触发截图时自动捕获鼠标所在显示器并缓存原始像素，通过无边框全屏冻结遮罩展示预览。
  - 框选采用相对比例坐标裁剪原始无损图像，兼容 Windows 125%/150%/200% 等混合 DPI 缩放。
  - 交互采用「松手即译」，支持按 `Esc` 或鼠标右键立即取消并释放内存。
- **模型无关的截图翻译抽象与段落级合并翻译**：
  - 在 `snaptrans-core` 中新增 `ScreenshotTranslator` trait 与统一输出结构 `TranslatedBlock { bbox?, source, translation }`。
  - 首版实现 Gemini 多模态策略，按视觉自然段（而非逐行）返回归一化坐标 `box_2d`、合并后的原文与自然译文。
  - 预留 `ScreenCapturer` trait 以隔离平台截屏实现（Windows/macOS/Linux X11 与未来 Wayland Portal）。
- **独立紧凑结果浮窗与双视图重绘**：
  - 框选松手后立即销毁遮罩窗并在附近弹出紧凑结果浮窗，支持一键置顶（Pin）。
  - 有 `bbox` 时默认以 Canvas 执行「边缘采色擦除原字 + 自适应字号段落内重排」的原图贴字视图；无 `bbox` 时自动降级为纯文本对照视图。
  - 顶栏支持「原图贴字 / 文本对照」一键切换、单段复制、全量复制、加入生词本，并自动归档至现有 `translate_history`（模式标记为 `screenshot`）。

### Out of Scope

- 本地离线 OCR 引擎与「OCR + 纯文本模型」策略实现（本变更仅预留抽象接口）。
- 其他视觉模型（如 Qwen-VL、OpenAI 兼容视觉接口）的具体适配。
- Linux Wayland XDG Desktop Portal 的完整截屏交互（仅预留 `ScreenCapturer` 接口与错误提示）。
- 实时录音翻译与移动端划词翻译（将作为后续独立 OpenSpec changes 推进）。

## Capabilities

### New Capabilities
- `desktop-tray-and-hotkeys`: 管理桌面端系统托盘菜单、可配置全局快捷键，以及关闭窗口销毁 WebView 的后台低内存驻留生命周期。
- `screenshot-capture-and-translate`: 覆盖多屏高 DPI 截图捕获、全屏冻结框选、模型无关的段落级 `TranslatedBlock` 翻译、独立置顶浮窗、原图采色重绘与文本对照双视图，以及历史记录与生词本归档。

### Modified Capabilities
- （无，当前仓库尚未存在已归档的 specs。）

## Impact

- **Rust 核心层（`crates/snaptrans-core`）**：扩展 `TranslateMode::Screenshot` 与 `AppSettings` 快捷键字段；新增 `screenshot` 模块（`ScreenshotTranslator` trait、`TranslatedBlock`、Gemini 多模态段落级 JSON Schema 实现与单元测试）。
- **Tauri 2 后端壳（`apps/tauri-app/src-tauri`）**：启用 Tauri `tray-icon` 特性，新增 `tauri-plugin-global-shortcut`、`xcap`、`image`、`base64` 依赖；新增截屏缓存、二进制预览返回、比例裁剪命令与窗口按需创建/销毁生命周期；扩展 `capabilities/default.json` 覆盖新窗口权限。
- **前端 UI（`apps/tauri-app/src`）**：通过 `?view=main | ?view=capture | ?view=popup` 复用单套构建；新增全屏框选页、独立紧凑浮窗（含 Canvas 采色擦除与二分自适应字号重排）、设置弹窗快捷键配置以及历史页截图标签适配。
- **数据存储**：复用现有 SQLite `translate_history` 与 `app_settings` 表，无需破坏性表结构迁移。
