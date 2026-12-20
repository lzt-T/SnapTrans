# Design

## Context

动机与需求范围见 [proposal.md](./proposal.md) 及两份 delta specs（[screenshot-capture-and-translate](./specs/screenshot-capture-and-translate/spec.md)、[desktop-tray-and-hotkeys](./specs/desktop-tray-and-hotkeys/spec.md)）。

当前代码库中定位到的关键现状与瓶颈：
- **整屏编码瓶颈**（`apps/tauri-app/src-tauri/src/capture.rs:84`）：`XcapCapturer::capture_at_cursor` 在截屏后立刻对整张 2K/4K `RgbaImage` 执行 `clone()` 与 CPU JPEG 编码（`PREVIEW_JPEG_QUALITY = 80`），起手阶段耗时显著。
- **双次冷启动 WebView2**（`apps/tauri-app/src-tauri/src/lib.rs:309-419`）：每次触发截图新建 `"capture"` WebView 窗口，松手后再关闭旧 `"popup"` 并冷启动新建 `"popup"` WebView 窗口，起手与松手各出现一次明显停顿。
- **单实例缓存与尺寸错位**（`apps/tauri-app/src-tauri/src/lib.rs:53,392-393`）：`AppState.last_crop: Mutex<Option<CroppedCapture>>` 只保存一份裁剪图；`open_popup_window` 将物理像素 `crop_w/crop_h` 直接加留白后 clamp 到 `440x320`–`720x620` 作为逻辑窗口尺寸，并强行挂载常驻 36px 顶栏。
- **权限白名单硬编码**（`apps/tauri-app/src-tauri/capabilities/default.json`）：仅列出 `["main", "capture", "popup"]`，尚未放开 `"pin-*"` 多贴图窗口及调整位置/尺寸/显隐权限。

## Goals / Non-Goals

**Goals:**
- Windows 端实现约 15–30ms 的瞬时冻结框选（零整屏 JPEG 编码、零 WebView 冷启动、待机 0 MB 额外内存）。
- 保留「松手即译」主流程，松手后通过按需预热空槽在约 30ms 内于原选区精确逻辑位置/尺寸贴出 1:1 无边框贴图。
- 支持多张贴图并存、独立缓存与销毁自动回收，提供纯无边框原图态、直觉手势与不受窗口裁剪的原生右键菜单。
- macOS / Linux 保持全平台功能一致，通过优化版 WebView 遮罩 + 预热槽提速并预留原生 AppKit 替换边界。
- 长期后台待机（超过 5 分钟未截图）自动销毁预热槽，维持低内存驻留。

**Non-Goals:**
- 不引入选区后的二次确认工具条、8 向手柄微调或方向键微调（保留松手即译）。
- 不引入悬停窗口自动吸附及单击整窗翻译（防止误触将整窗画面发往大模型）。
- 本次不在 Windows 无实机环境下盲写 macOS AppKit / Linux Wayland 原生遮罩代码。
- 不实现剪贴板图片贴图翻译（`F3`）等新增入口（可后续独立演进）。

## Decisions

### Decision 1: 跨平台 `CaptureOverlay` 抽象与 Windows 原生 Win32 遮罩

在 `apps/tauri-app/src-tauri/src/capture_overlay/` 下拆分平台实现：
- **`mod.rs`**：定义统一输出结构 `CaptureSelection { anchor_x: i32, anchor_y: i32, phys_w: u32, phys_h: u32, logical_w: f64, logical_h: f64, scale_factor: f64, crop: CroppedCapture }` 与统一入口 `start_capture_overlay(app)`。
- **`windows.rs`**（仅 `target_os = "windows"`）：引入轻量 Win32 绑定 `windows-sys`（置于 `[target.'cfg(target_os = "windows")'.dependencies]`，按需启用最小 feature 集合：`Win32_Foundation`、`Win32_Graphics_Gdi`、`Win32_UI_WindowsAndMessaging`、`Win32_Graphics_Dwm`、`Win32_UI_HiDpi` 等）。
  - 在独立原生线程运行 Win32 消息循环，绝不阻塞 Tauri 主线程或 Tokio 运行时。
  - 通过 `GetSystemMetrics(SM_X/Y/CX/CYVIRTUALSCREEN)` 获取完整虚拟桌面矩形，并用 `EnumDisplayMonitors` 记录每块显示器的相对物理边界与独立 DPI `scale_factor`；通过 `BitBlt(..., SRCCOPY | CAPTUREBLT)` 一次性将整个虚拟桌面抓取到内存 BGRA `DIBSection`（无 RGBA 转换与整屏 JPEG 编码）。
  - 创建无边框置顶工具窗并用 `SetWindowPos(HWND_TOPMOST, ...)` 精确覆盖整块虚拟桌面，调用 `DwmSetWindowAttribute(DWMWA_TRANSITIONS_FORCEDISABLED)` 禁用系统缩放动画，拦截 `WM_DPICHANGED` 防止跨 DPI 移动时系统自动缩放遮罩窗。
  - 鼠标事件统一使用 `GetCursorPos` 换算为相对虚拟桌面原点坐标；双缓冲 `memDC` 绘制暗色蒙层（无顶部提示横幅）、选区内 1:1 清晰原图、精细青蓝色边框（`#00A2FF`）、按所在屏边界翻转的紧凑 `W × H` 标签以及限制在光标当前显示器边界内的像素放大镜。
  - `Esc`、鼠标右键或拖拽宽高 `< 12` 逻辑像素立即关闭窗口、释放位图并返回取消；松手时直接从内存 DIB 切片裁剪，回传含物理锚点与物理/逻辑双尺寸的 `CaptureSelection`（贴图落位与复用预热槽时双重应用物理位置/尺寸抵消 Windows `WM_DPICHANGED` 自动重缩放）。
  - 明确不包含 `EnumWindows` / UIA 窗口吸附逻辑。
- **`webview.rs`**（macOS / Linux）：复用并优化 `CapturePage`：
  - 移除整屏 `raw_image.clone()` 与不必要的重复编码，加速预览图传输；
  - 可选保留最多 1 个隐藏预热遮罩槽（与贴图槽共享同一 5 分钟闲置回收机制）；
  - 前端 `CapturePage` 移除顶部提示横幅，增加跟随光标的 Canvas 像素放大镜与简洁青蓝色选框 + 紧凑 `W × H` 尺寸标签；
  - 模块边界预留未来接入 `macos.rs`（`NSPanel` + `CoreGraphics`）的替换插槽。

**备选方案与取舍**：
- *全平台仅用预热 WebView 遮罩*：代码单一，但 Windows WebView2 冷启/内存成本更高，且难以达到 Snipaste 级 15–30ms 冻结与零额外待机内存；故否决。
- *现在同时编写 macOS AppKit 原生遮罩*：当前开发环境为 Windows，无法编译与实机校验 Retina/权限行为，风险过高；故先留 `macos.rs` 扩展边界，使用优化版 WebView 兜底。

### Decision 2: `PinManager` 多贴图状态机与不可变标签预热空槽

新增 `apps/tauri-app/src-tauri/src/pin.rs`（替代 `AppState.last_crop`）：
- **状态结构**：
  - `pins: HashMap<String, PinSession>`：按 `pin_id`（即窗口标签 `pin-<n>`）隔离保存 `CroppedCapture`、初始逻辑几何 `(logical_w, logical_h)`、`scale_factor` 及当前置顶/收藏/视图状态元数据。
  - `next_id: AtomicU64`：单调递增生成不可重复的 `pin-1`, `pin-2`, ...
  - `warm_slot_label: Option<String>`：当前后台隐藏的预热空贴图窗口标签。
  - `idle_reclaim_gen: u64`（配合 Tokio 任务 + 取消令牌/代数校验）：每次截图完成或创建预热槽时重置 5 分钟倒计时；超时后若无新活动，自动销毁 `warm_slot_label`（及非 Windows 的预热遮罩槽），待机内存回归低位。
- **预热复用流程**（因 Tauri 2 窗口标签不可变，直接以 `pin-slot-<n>` / `pin-<n>` 命名）：
  1. 首次完成框选且无预热槽时，直接创建 `pin-<n>` 并立即展示；随后异步预热下一个隐藏窗口 `pin-<n+1>` 加载 `index.html?view=pin&warm=1&lang=...`（隐藏态待命，不占用任务栏）。
  2. 后续框选松手时，直接取出 `warm_slot_label`：先写入 `PinSession`，调用 `set_position`（物理或逻辑对齐目标显示器）/ `set_size(LogicalSize(logical_w, logical_h))` / `set_always_on_top(true)`，通过 `emit_to(label, "pin:activate", ActivatePayload)` 通知前端加载对应 `pinId` 图像并启动翻译；前端双 rAF 解码提交后调用 `show_pin_window(pin_id)` 展示并聚焦，同时后台补齐下一个预热槽。
- **生命周期清理**：
  - 为每个贴图窗口绑定 `WindowEvent::Destroyed` 钩子：从 `PinManager.pins` 移除会话并释放 JPEG/base64 内存，刷新托盘「关闭全部贴图 (N)」文案与启用状态。
  - 托盘「关闭全部贴图」命令遍历所有活跃 `pin_id` 调用 `close()`，同时「退出」流程额外关闭隐藏预热槽。
- **权限配置**：更新 `apps/tauri-app/src-tauri/capabilities/default.json`，将 `"popup"` 替换为 `"pin-*"`，并补充 `core:window:allow-set-size`、`core:window:allow-set-position`、`core:window:allow-inner-size`、`core:window:allow-outer-position`、`core:window:allow-hide`、`core:window:allow-destroy` 等必要权限。
- **IPC 契约调整**：所有贴图命令统一接收 `pin_id: String`：
  - `get_pin_image(pin_id)`
  - `present_pin_window(pin_id)`
  - `translate_screenshot(pin_id, target_lang)`
  - `resize_pin_window(pin_id, width, height)` / `set_pin_geometry(pin_id, x, y, width, height)`
  - `show_pin_context_menu(pin_id, hit_block_index, snapshot)`
  - `close_pin(pin_id)` / `close_all_pins()`

**备选方案与取舍**：
- *继续单实例窗口覆盖*：直接违背多贴图诉求；故否决。
- *无预热槽每次松手新建 WebView*：Windows WebView2 每次创建约 200–400ms，松手卡顿明显；而单槽预热配合 5 分钟闲置回收兼顾了 <30ms 手感与低待机内存。
- *常驻多槽预热池*：多占内存却无明显边际收益（一次截图仅消费 1 槽，异步补槽即可）；故严格限定最多 1 个预热槽。

### Decision 3: 纯无边框原图态、手势分工与原生右键菜单

- **去掉单击段落复制，避免手势冲突**：左键点击复制与「拖拽移动 / 双击关闭」天然互斥（若要兼容必须引入双击等待延迟导致手感发粘）。因此采用以下零延迟手势分配：
  - 左键按下移动 → 立即调用 `getCurrentWindow().startDragging()` 拖拽贴图；
  - 双击 / `Esc` / 中键 → 立即关闭本贴图；
  - 鼠标滚轮 → 按比例缩放贴图窗口（`0.5x–3.0x`，以贴图中心或左上角锚定并限制在显示器边界内，调用 `resize_pin_window` 同步窗口尺寸）；
  - `Ctrl + 滚轮` → 调节前端根节点透明度（`0.3–1.0`，避免在透明 WebView2 上调用 Win32 `WS_EX_LAYERED` 引发渲染黑边或合成伪影）；
  - 按住 `Space` → 临时偷看原图，松开恢复译文 Canvas；
  - `Ctrl + C` → 复制全部译文并给出轻量提示。
- **原图态零常驻 UI**：
  - 窗口配置为 `decorations(false)`、`transparent(true)`、`resizable(false)`、`skip_taskbar(true)`、`shadow(true)`、`always_on_top(true)`，无固定最小尺寸（仅设极小安全底线如 `24x24` 避免系统拒绝创建）。
  - 加载中直接铺满 1:1 原图并叠一层极轻的银白扫描光带，不弹出文字胶囊遮挡小截图；翻译完成原地淡入贴字 Canvas。
- **原生操作系统右键菜单**：
  - 前端右键时计算光标相对图片是否命中某条译文段落的归一化 `bbox`（得到 `hitBlockIndex: number | null`），连同当前视图状态（`viewMode`、`peekingOriginal`、`isPinned`、`isFavorite`、`canUseOverlay`、`hasTranslation`、`targetLang`）调用 Rust `show_pin_context_menu`。
  - Rust 使用 Tauri 原生 `Menu` + `Submenu` + `CheckMenuItem` + `window.popup_menu(&menu)` 弹出系统菜单，天然突破小贴图窗口边界不裁切。
  - 菜单动作中直接涉及窗口管理的（`close_pin`、`close_all_pins`、`toggle_topmost`）可在 Rust 侧直接执行；涉及前端状态/剪贴板/翻译的（`copy_block`、`copy_all`、`toggle_peek`、`switch_view`、`change_lang`、`toggle_favorite`）通过 `emit_to(label, "pin:menu-action", action)` 回传目标贴图执行。
- **文本对照与异常态自适应展开**：
  - 进入文本对照视图、无坐标自动降级、报错或未识别文字前，记录当前原图态几何 `overlayGeometry = { x, y, width, height, zoom }`；
  - 展开至可读卡片尺寸（如 `width = max(360, currentW)`、`height = clamp(contentOrDefault, 220, 600)`，并按当前显示器工作区夹紧防溢出屏幕），渲染极简顶栏（返回贴图、目标语言、复制、收藏、关闭）；
  - 从文本对照切回原图贴字视图时，精确恢复 `overlayGeometry`。

### Decision 4: 托盘计数与多窗口国际化同步

- `apps/tauri-app/src-tauri/src/tray.rs` 新增 `close_all_pins` 菜单项（位于「截图翻译」与「检查更新」之间）：
  - `active_count == 0` 时设为禁用（`set_enabled(false)`），文案为「关闭全部贴图」/ `Close All Pins`；
  - `active_count > 0` 时设为启用，文案为「关闭全部贴图 (N)」/ `Close All Pins (N)`；
  - `refresh_tray_labels` 同时刷新该项文案与启用状态。
- `apps/tauri-app/src-tauri/src/i18n.rs` 与 `apps/tauri-app/src/i18n/locales/` 新增所有托盘与原生右键菜单的 `zh-CN` / `en` 词条。
- 全部活跃贴图及预热槽继续监听 `EVENT_SETTINGS_LANGUAGE_CHANGED`；当用户在设置中保存新语言后，下次弹出右键菜单即时采用新语言，展开的文本对照卡片亦无延迟切换。

## Risks / Trade-offs

- **[多屏混合 DPI 坐标偏移]** → Windows 原生遮罩统一以物理像素抓取与绘制，回传给 `PinManager` 时同时携带显示器原点 `monitor_x/monitor_y`（物理坐标）、`scale_factor` 与选区相对逻辑宽高；创建/定位贴图窗时显式使用 `PhysicalPosition` 定位、`LogicalSize` 设尺寸，避免跨 DPI 屏幕贴偏或缩放失真。
- **[Win32 消息循环阻塞或异常退出泄漏 GDI 资源]** → 原生遮罩运行在独立线程，所有 `HDC`、`HBITMAP`、`HBRUSH`、`HPEN`、`HFONT` 使用 RAII guard（`Drop`）保证在取消/异常路径 100% 释放，不依赖手动分支清理。
- **[预热空槽在复用前残留旧状态]** → 预热槽仅在收到 `pin:activate` 时绑定新 `pinId` 并重置 React 状态；一旦激活即从 `warm_slot_label` 移除成为正式一次性贴图，关闭即销毁，绝不二次回收复用旧贴图，彻底杜绝状态污染。
- **[透明无边框窗口在 Windows 上拖拽与双击冲突]** → Tauri 的 `startDragging()` 仅在左键 `mousedown` 后实际移动超过阈值（如 3px）或原生拖拽触发时执行，避免拦截 `dblclick`；实现阶段需在 Windows 实机重点验证拖拽与双击关闭的手感。
- **[`Ctrl+滚轮` 调透明度在极低值下导致难以找回贴图]** → 透明度下限钳制在 `30%`，保证贴图始终肉眼可见、可交互并可右键或双击关闭。
- **[无 Mac/Linux 实机验证]** → `webview.rs` 与前端 Canvas 放大镜保持纯跨平台实现并用 `#[cfg]` 隔离 Windows 专属代码，后续需在 macOS/Linux 上做一次实机回归。

## Migration Plan

1. 按 `tasks.md` 分阶段实现：后端 `PinManager` 与权限 → 平台 `CaptureOverlay`（Windows 原生 + WebView 回退）→ 前端无边框多贴图与原生右键菜单 → 托盘计数、i18n 与测试验证。
2. 迁移期清理旧单实例 `"popup"` 路由、无 `pinId` 的旧 IPC 与 `AppState.last_crop`，确保不留双轨冗余。
3. 回滚策略：因不涉及数据库结构变更或外部公开 API，若出现严重平台回归，可直接通过 Git 回退本次变更分支即可完全恢复旧版单浮窗行为。
