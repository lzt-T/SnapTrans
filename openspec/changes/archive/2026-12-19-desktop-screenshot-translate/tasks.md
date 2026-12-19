# Tasks

## 1. 核心库模型无关抽象与 Gemini 策略（`crates/snaptrans-core`）

- [x] 1.1 在 `src/types.rs` 扩展 `TranslateMode::Screenshot`（存储值 `"screenshot"`）并在 `AppSettings` 增加 `shortcut_screenshot`（默认 `"Alt+S"`）与 `shortcut_toggle_main`（默认 `"Alt+Q"`）；同步更新 `src/storage/mod.rs` 的读写逻辑与单元测试，验证 `cargo test -p snaptrans-core` 通过
- [x] 1.2 新建 `src/screenshot/mod.rs`，定义 `NormalizedRect`、`TranslatedBlock`、`ScreenshotTranslateRequest`、`ScreenshotTranslateResult` 与 `ScreenshotTranslator` trait（含 `clamp`/有效性校验与空块过滤纯函数），编写单元测试验证边界裁剪与无效框过滤
- [x] 1.3 新建 `src/screenshot/gemini.rs`，实现基于 Gemini Interactions API `response_format` JSON Schema 的段落级 `box_2d` 定位与整段翻译（复用共享 `reqwest::Client`），编写响应解析单元测试验证多行自然段解析、无文字空数组与越界坐标修正，`cargo test -p snaptrans-core` 全部通过

## 2. Tauri 后端托盘、全局快捷键与低内存驻留（`apps/tauri-app/src-tauri`）

- [x] 2.1 在 `Cargo.toml` 为 `tauri` 启用 `tray-icon` 特性并添加 `tauri-plugin-global-shortcut`、`xcap`、`image`、`base64` 依赖；更新 `capabilities/default.json` 覆盖 `main`/`capture`/`popup` 窗口及置顶/关闭权限，确认 `cargo check --workspace` 可拉取并解析依赖
- [x] 2.2 新建 `src/tray.rs` 实现系统托盘图标与菜单（「打开主窗口」「截图翻译」「退出」）、全局快捷键动态注册/注销（冲突时不崩溃并返回错误提示），以及 `RunEvent::ExitRequested` 拦截实现关闭窗口销毁 WebView 仅保留托盘驻留，显式「退出」才终止进程
- [x] 2.3 新建 `src/capture.rs` 定义 `ScreenCapturer` trait 及基于 `xcap` 的默认实现（捕获鼠标所在显示器原始 `RgbaImage`、压缩 JPEG q=80 预览字节、按相对比例 `(rx, ry, rw, rh)` 裁剪无损图并在长边 > 2048px 时等比缩放编码 JPEG q=85），确保取消与裁剪后立即 `.take()` 释放缓存
- [x] 2.4 在 `src/lib.rs` 集成 `AppState`（`pending_capture`、`last_crop`、`is_quitting`）、按需创建/销毁 `capture` 与 `popup` 窗口逻辑，并暴露 `get_capture_preview`（`ipc::Response` 二进制）、`commit_capture_crop`、`cancel_capture`、`get_popup_image`、`translate_screenshot` 与快捷键保存重注册命令，验证 `cargo check --workspace` 零报错

## 3. 前端多视图、遮罩框选与结果浮窗（`apps/tauri-app/src`）

- [x] 3.1 扩展 `src/types/translate.ts`、`src/constants/languages.ts`（增加 `screenshot` 模式文案）与 `src/services/translateService.ts`（封装截图预览二进制获取、比例裁剪、取消与截图翻译 IPC），并在 `src/main.tsx` 按 `?view=main | capture | popup` 分发根视图，确认 `pnpm exec tsc --noEmit` 通过
- [x] 3.2 新建 `src/pages/capture/index.tsx` 全屏冻结遮罩框选页：加载二进制 Blob 预览（卸载时 `revokeObjectURL`）、半透明暗色蒙层挖空选区、实时尺寸显示、松手即译（按相对比例提交）、`Esc` 与右键取消
- [x] 3.3 新建 `src/pages/screenshot-popup/renderBlocks.ts` 纯函数模块实现 Canvas 边缘 2px 采样中位色擦除、WCAG 亮度自适应文字色与框内二分最大字号中文折行重排，并在无 `bbox` 时优雅返回降级标志
- [x] 3.4 新建 `src/pages/screenshot-popup/index.tsx` 与 `useScreenshotPopup.ts` 独立紧凑浮窗：支持原图加载态、Pin 置顶开关、「原图贴字 / 文本对照」双视图切换（无 `bbox` 自动降级）、悬停/点击单段复制、全量复制、空文字与未填 Key 提示、星标收藏生词本，确认 `pnpm exec tsc --noEmit` 通过
- [x] 3.5 在 `src/components/SettingsDialog/index.tsx` 增加截图翻译与呼出主窗口快捷键配置项（含冲突错误提示），并在 `src/pages/history/index.tsx` 验证 `screenshot` 记录正常显示「截图」标签并支持搜索、复制与收藏

## 4. 集成验证与文档同步

- [x] 4.1 运行 `cargo test --workspace`、`cargo check --workspace` 与 `pnpm exec tsc --noEmit`，确认全部单测通过且前后端零编译/类型错误
- [x] 4.2 桌面端启动联调（由用户执行 `pnpm tauri dev`）：实测 `Alt+S` 框选松手即译（含混合 DPI 屏）、多行英文合段贴字重绘、切换文本对照、Pin 置顶、关闭所有窗口后托盘后台低内存驻留（观察任务管理器内存占用）以及历史/生词本同步
- [x] 4.3 更新根目录 `README.md` 进度清单，勾选已完成的桌面截图翻译特性

## Workflow follow-up

- 验证通过后运行 `openspec archive desktop-screenshot-translate` 同步 delta specs 至 `openspec/specs/` 并归档变更。
