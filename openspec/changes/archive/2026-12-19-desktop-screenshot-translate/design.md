# Design

## Context

SnapTrans 已落地纯 Rust 共享核心（`crates/snaptrans-core`）与 Tauri 2.0 + React 19 + Tailwind v4 桌面/移动应用壳（`apps/tauri-app`），当前已接通 Gemini Interactions API SSE 流式文本翻译与 SQLite 本地存储（`translate_history` / `app_settings`）。

动机与范围见 [proposal.md](proposal.md)，可验证行为契约见 `specs/desktop-tray-and-hotkeys/spec.md` 与 `specs/screenshot-capture-and-translate/spec.md`。

## Goals / Non-Goals

**Goals:**
- 桌面端后台驻留时彻底销毁 WebView，仅保留 Rust 主进程守候系统托盘与全局快捷键（待机目标 ~15–25MB）。
- 免疫多屏与混合 DPI 缩放的精准裁剪，预览帧零 base64 膨胀传输。
- 在核心层建立模型无关的 `ScreenshotTranslator` 与 `TranslatedBlock` 抽象，首版通过 Gemini 实现段落级 `box_2d` 定位与整段翻译。
- 结果浮窗支持仿有道式的边缘采色擦除、对比度自适应与框内二分字号重排，并在无 `bbox` 时平滑降级。

**Non-Goals:**
- 本次不引入本地 OCR 引擎或第三方模型实现（仅通过 trait 预留扩展点）。
- 本次不实现 Linux Wayland Portal 交互式截屏（通过 `ScreenCapturer` trait 隔离并给出提示）。

## Decisions

### 1. 模型无关的截图翻译抽象与段落级 `TranslatedBlock`
- **决策**：在 `crates/snaptrans-core/src/screenshot/` 下定义：
  - `NormalizedRect { y_min, x_min, y_max, x_max }`（`0.0..=1000.0` 归一化坐标，带 `clamp` 与有效性校验）。
  - `TranslatedBlock { bbox: Option<NormalizedRect>, source: String, translation: String }`。
  - `ScreenshotTranslateRequest { image_jpeg_base64, source_lang, target_lang }` 与 `ScreenshotTranslateResult { blocks: Vec<TranslatedBlock>, model: String }`。
  - `ScreenshotTranslator` trait（异步返回 `Result<Vec<TranslatedBlock>, CoreError>`）。
- **Gemini 首版策略**：复用 `AppState.http_client` 调用 `https://generativelanguage.googleapis.com/v1beta/interactions`（非流式结构化输出），通过 `response_format` JSON Schema 约束返回 `{ "blocks": [{ "box_2d": [ymin, xmin, ymax, xmax], "source": "...", "translation": "..." }] }`，并在 `system_instruction` 中明确要求**按视觉自然段合并多行文字**，不要按行拆分。
- **备选方案与取舍**：
  - *纯文本流式标记 `[SOURCE]/[TRANSLATION]`*：虽可流式但无法原位贴字。
  - *系统原生 OCR + 聚类 + 纯文本 MT*：虽像素级精准但 Windows OCR 强依赖本地语言包且三端桥接成本高，留作后续策略 B 扩展。

### 2. 零膨胀预览传输与免疫 DPI 缩放的比例裁剪
- **决策**：
  - 在 `apps/tauri-app/src-tauri/src/capture.rs` 定义 `ScreenCapturer` trait，首版提供基于 `xcap` 的默认实现，捕获鼠标所在显示器原始 `RgbaImage` 并暂存于 `AppState.pending_capture: Mutex<Option<PendingCapture>>`。
  - 前端遮罩窗通过 Tauri `ipc::Response` 直接获取 Rust 压缩后的预览 JPEG 字节（质量 80），以 `Blob + URL.createObjectURL` 渲染并在卸载时释放 URL，避免 4K base64 膨胀 33% 导致的序列化卡顿。
  - 前端框选松手时提交相对比例 `(rx, ry, rw, rh) ∈ [0, 1]`（校验最小逻辑尺寸如 `>= 12px`），Rust 立即 `.take()` 释放整屏缓存，按比例裁剪原始无损 `RgbaImage`；裁剪图长边超过 `2048px` 时等比缩小，编码为 JPEG（质量 85）供前端预览与 Gemini 请求共用。
- **理由**：彻底规避 Windows 125% / 150% / 200% 及多屏混合 DPI 下逻辑坐标与物理像素错位的问题。

### 3. 单前端构建多窗口复用
- **决策**：不拆多个 Vite 入口，复用 `apps/tauri-app/index.html`，在 `src/main.tsx` 解析 `URLSearchParams` 的 `view` 参数：
  - `?view=main`（或默认）：现有 `App` 主窗口；
  - `?view=capture`：`CaptureOverlay` 全屏无边框冻结遮罩窗；
  - `?view=popup`：`ScreenshotPopup` 独立紧凑结果浮窗（支持置顶 Pin）。
- **理由**：零额外构建配置，共享同一套 Tailwind v4 与主题机制。

### 4. 真低内存驻留生命周期
- **决策**：
  - 在 `src-tauri/Cargo.toml` 为 `tauri` 启用 `tray-icon` 特性并引入 `tauri-plugin-global-shortcut`。
  - 在 `AppState` 维护 `is_quitting: AtomicBool`；在 `app.run(|_handle, event| ...)` 中监听 `RunEvent::ExitRequested`，若 `!is_quitting` 则调用 `api.prevent_exit()`。
  - 托盘菜单包含「打开主窗口」「截图翻译」「退出」；仅「退出」置位 `is_quitting = true` 并调用 `app.exit(0)`。
  - 窗口关闭按钮直接触发窗口销毁，彻底回收 WebView2 渲染进程；再次触发快捷键/托盘时由 `WebviewWindowBuilder` 现建窗口。
- **备选方案与取舍**：`window.hide()` 虽唤起略快，但 WebView2 常驻会占用 50–80MB 内存，违背项目低内存定位。

### 5. 浮窗 Canvas 仿有道原图采色擦除与重排
- **决策**：独立纯函数模块 `src/pages/screenshot-popup/renderBlocks.ts`：
  1. 在原图上按 `bbox` 归一化坐标映射到真实像素框；
  2. 采样框外缘 `2px` 环带像素的 RGB 中位色填充圆角矩形擦除原字；
  3. 计算填充色相对亮度（WCAG luminance）自动选择深色（`#18181b`）或浅色（`#f4f4f5`）文字；
  4. 按中文字符宽度与英文单词边界折行，使用二分查找（如 `10px ~ 48px`）计算刚好塞进矩形内不溢出的最大字号；
  5. 同时在 Canvas 上方渲染轻量透明可交互热区，支持悬停高亮与点击复制单段译文。
- **降级规则**：若结果中没有任何块包含有效 `bbox`，浮窗自动以「文本对照」视图打开。

### 6. 数据模型与权限兼容
- **决策**：
  - `TranslateMode` 新增 `Screenshot`（持久化字符串 `"screenshot"`），复用 `translate_history` 表，无需 schema 迁移。
  - `AppSettings` 新增 `shortcut_screenshot: String`（默认 `"Alt+S"`）与 `shortcut_toggle_main: String`（默认 `"Alt+Q"`），沿用 `app_settings` KV 表。
  - `capabilities/default.json` 的 `windows` 扩展为 `["main", "capture", "popup"]`，并补充 `core:window:allow-set-always-on-top`、`core:window:allow-close` 与 `global-shortcut` 所需权限。

## Risks / Trade-offs

- **[结构化 JSON 无法逐字流式]** → 浮窗创建后立即展示裁剪原图与轻量呼吸加载态（通常 1.5–3s 返回整图），缓解等待感。
- **[macOS 屏幕录制权限 / Linux Wayland 限制]** → 在 `ScreenCapturer` 返回明确中文错误与系统设置引导，绝不 panic。
- **[全局快捷键与系统/其他工具冲突]** → 注册失败时仅记录并提示用户冲突，不中断启动和设置保存流程。
- **[Gemini `box_2d` 极少数场景返回轻微越界或重叠]** → 在 Rust 解析阶段将坐标 `clamp` 到 `[0, 1000]` 并过滤面积过小的无效框，同时保留「文本对照」视图兜底。
