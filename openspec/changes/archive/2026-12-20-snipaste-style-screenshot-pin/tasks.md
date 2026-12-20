# Tasks

## 1. 后端多贴图基础设施与权限配置

- [x] 1.1 更新 `apps/tauri-app/src-tauri/capabilities/default.json`：将固定 `"popup"` 替换为 `"pin-*"` 窗口通配符，并补充 `core:window:allow-set-size`、`core:window:allow-set-position`、`core:window:allow-inner-size`、`core:window:allow-outer-position`、`core:window:allow-hide`、`core:window:allow-destroy` 权限；校验 JSON 格式正确且 `cargo check` 通过。
- [x] 1.2 在 `apps/tauri-app/src-tauri/Cargo.toml` 的 `[target.'cfg(target_os = "windows")'.dependencies]` 中添加轻量 `windows-sys` 依赖（仅开启 `Win32_Foundation`、`Win32_Graphics_Gdi`、`Win32_UI_WindowsAndMessaging`、`Win32_Graphics_Dwm`、`Win32_UI_HiDpi` 等必要 features），运行 `cargo check --manifest-path apps/tauri-app/src-tauri/Cargo.toml` 确认依赖解析与编译通过。
- [x] 1.3 新增 `apps/tauri-app/src-tauri/src/pin.rs` 实现 `PinManager` 与 `PinSession`：支持单调递增 `pin-<n>` 标识、按 `pin_id` 隔离裁剪缓存、单槽隐藏预热窗口复用（`pin:activate` 事件）、5 分钟闲置自动销毁定时器（代数校验防误杀）以及 `WindowEvent::Destroyed` 自动清理回调；编写 Rust 单元测试覆盖 ID 递增、会话增删、多贴图隔离与闲置回收代数判定，并运行 `cargo test` 验证通过。
- [x] 1.4 将 `AppState.last_crop` 替换为 `PinManager`，并重构多贴图 IPC 命令（`get_pin_image`、`present_pin_window`、`translate_screenshot(pin_id, target_lang)`、`resize_pin_window`、`set_pin_geometry`、`close_pin`、`close_all_pins`），移除旧单实例 `"popup"` 创建逻辑与无 `pin_id` 的旧命令；运行 `cargo check` 验证后端编译通过。

## 2. 跨平台 CaptureOverlay 截屏遮罩层

- [x] 2.1 创建 `apps/tauri-app/src-tauri/src/capture_overlay/mod.rs`，定义统一输出结构 `CaptureSelection`（物理原点 `anchor_x/anchor_y`、逻辑宽高 `logical_w/logical_h`、`scale_factor` 与 `CroppedCapture`）及 `run_capture_overlay(app, locale)` 分发入口，并预留未来 `macos.rs` 替换插槽；运行 `cargo check` 验证编译通过。
- [x] 2.2 实现 `apps/tauri-app/src-tauri/src/capture_overlay/windows.rs`：在独立原生线程运行 Win32 消息循环，使用 `BitBlt` 将光标所在显示器画面抓入内存 BGRA `DIBSection`（零整屏 JPEG 编码），用 RAII guard 管理所有 GDI 资源，禁用 DWM 缩放动画；用双缓冲 `memDC` 绘制暗色蒙层（无顶部提示条）、1:1 清晰选区、青蓝色精细边框、紧凑 `W × H` 标签与跟随光标的像素放大镜（靠近屏边自动翻转）；实现 `Esc`/右键/`<12px` 取消（不做整窗自动吸附），松手直接内存切片裁剪回传 `CaptureSelection`；编写纯函数单元测试验证选区几何规范化、最小阈值取消判定、放大镜防越界翻转与 DIB 裁剪逻辑，运行 `cargo test` 通过。
- [x] 2.3 实现 `apps/tauri-app/src-tauri/src/capture_overlay/webview.rs` 并优化 `apps/tauri-app/src/pages/capture/index.tsx`（macOS / Linux 回退）：移除不必要的整屏 RGBA 克隆与慢速编码开销、支持与贴图槽共享 5 分钟闲置回收的隐藏遮罩预热槽、移除顶部提示横幅，增加 Canvas 像素放大镜与青蓝色精细选框及紧凑 `W × H` 尺寸标签；运行前端类型检查与 `cargo check`（必要时通过 `#[cfg]` 保持跨平台语法干净）验证无报错。

## 3. 无边框多贴图前端与原生右键菜单

- [x] 3.1 在 `apps/tauri-app/src-tauri/src/pin.rs` 实现 `show_pin_context_menu(pin_id, hit_block_index, snapshot)` 命令，使用 Tauri 原生 `Menu` / `Submenu` / `CheckMenuItem` 与 `window.popup_menu(&menu)` 弹出不受小贴图裁切的系统菜单，直接处理窗口类动作（置顶、关闭贴图、关闭全部贴图）并通过 `emit_to(label, "pin:menu-action", action)` 将其余动作派发给目标贴图；运行 `cargo check` 验证通过。
- [x] 3.2 新增/重构无边框贴图页面（如 `apps/tauri-app/src/pages/screenshot-pin/`，并在 `apps/tauri-app/src/main.tsx` 注册 `?view=pin` 入口，清理废弃的单实例 `?view=popup` 引用）与 `apps/tauri-app/src/services/translateService.ts` 的 `pinId` 化调用：支持 `warm=1` 待命态与 `pin:activate` 激活重置、1:1 纯无边框原图态、加载中轻量扫描微光、完成后原地淡入贴字 Canvas；确认前端类型检查通过。
- [x] 3.3 实现无边框贴图手势、右键命中与自适应展开逻辑：左键拖动超过阈值（如 3px）立即触发 `startDragging()`、双击/`Esc`/中键关闭本贴图、滚轮调用 `resize_pin_window` 在 `50%–300%` 等比缩放、`Ctrl+滚轮` 在 `30%–100%` 调节根节点透明度、按住 `Space` 偷看原图、`Ctrl+C` 复制全部译文；右键命中译文 `bbox` 传入 `hitBlockIndex`；进入文本对照/无坐标自动降级/错误/无文字态前保存 `overlayGeometry` 并平滑展开为带极简顶栏的可读卡片（钳制在当前显示器工作区内），切回原图贴字视图时精确恢复原 1:1 位置、尺寸与缩放；确认 `pnpm exec tsc --noEmit` 通过。

## 4. 托盘计数、国际化与集成回归验证

- [x] 4.1 更新 `apps/tauri-app/src-tauri/src/tray.rs`：在「截图翻译」与「检查更新」之间新增动态 `close_all_pins` 菜单项，按活跃贴图数量实时更新文案（`关闭全部贴图 (N)` / `Close All Pins (N)`）及启用/禁用态，点击时关闭全部贴图并释放缓存，退出流程同步关闭隐藏预热槽，且 `refresh_tray_labels` 同步刷新该项文案与状态；运行 `cargo test` 与 `cargo check` 验证通过。
- [x] 4.2 更新 `apps/tauri-app/src-tauri/src/i18n.rs` 与 `apps/tauri-app/src/i18n/locales/`（`zh-CN`、`en`），补齐托盘「关闭全部贴图」项、全部原生右键菜单项及贴图提示文案的双语词条，确保所有活跃贴图与预热槽响应 `EVENT_SETTINGS_LANGUAGE_CHANGED`；运行相关 i18n 单元测试与 `pnpm exec tsc --noEmit` 验证通过。
- [x] 4.3 执行完整构建检查（`cargo test --manifest-path apps/tauri-app/src-tauri/Cargo.toml`、`cargo check`、前端类型检查与构建命令）确认零错误。
- [ ] 4.4 在 Windows 实机执行端到端验证清单并记录结果：
  - 按 `Alt+S` 唤起原生遮罩无明显顿挫，无顶部提示横幅，放大镜清晰且靠边自动翻转；
  - 单击（`<12px`）、`Esc` 或右键正常取消且不发请求；
  - 拖拽松手后约 30ms 内在原选区 1:1 逻辑位置贴出（分别测试 100% / 125% / 150% DPI 与双屏）；
  - 连续截图创建 3 张以上并发贴图，关闭单张不影响其余贴图，托盘计数同步且「关闭全部贴图 (N)」一键清空；
  - 逐项验证拖拽、双击关闭、中键关闭、`Esc` 关闭、滚轮缩放、`Ctrl+滚轮` 透明度、按住 `Space` 偷看原图、`Ctrl+C` 复制全部；
  - 小尺寸贴图上右键弹出原生菜单不被裁剪，命中段落时出现「复制此段译文」，切换文本对照展开与切回恢复 1:1 几何精确无漂移；
  - 切换界面语言为 English 并保存后，托盘菜单、右键菜单与展开卡片文案全部即时刷新；
  - 静置超过闲置阈值（可用调试短阈值验证）后隐藏预热槽被自动销毁。

## Workflow follow-up

- 实现并完成全部验证后，执行 `openspec-archive-change` 同步 delta specs 至主规格并归档本变更。
