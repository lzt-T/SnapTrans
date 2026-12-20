# Design

## Context

SnapTrans 当前包含四层运行环境：
1. **WebView 前端**（`apps/tauri-app/src`，React 19 + TypeScript + Zustand）：单构建多窗口（`main` / `capture` / `popup`），通过 URL query 参数（如 `?view=popup&theme=dark`）路由根视图并避免主题首帧闪烁。
2. **Tauri 桌面原生层**（`apps/tauri-app/src-tauri`）：管理托盘 4 项菜单、动态更新菜单项、全局快捷键、多窗口创建、截图捕获与自动更新。
3. **Rust 核心与 FFI 层**（`crates/snaptrans-core`、`crates/snaptrans-ffi`）：共享 SQLite `app_settings`（WAL 模式），当前 `CoreError`、快捷键警告、截屏/语音/更新器与 FFI 错误均直接拼装简体中文字符串返回；且 `useScreenshotPopup.ts` 与 `ProcessTextActivity.kt` 依赖匹配 `"API Key"`/`"密钥"` 判断缺密钥状态。
4. **移动端原生扩展**（`apps/tauri-app/mobile/android`、`apps/tauri-app/mobile/ios/ShareExtension`）：通过 UniFFI 直调 Rust 核心并共享同一份 `snaptrans.db`，不加载 WebView。

设计约束：动机见 `proposal.md`，行为契约见 `specs/` 目录下的各规格文档。

## Goals / Non-Goals

**Goals:**
- 建立全端统一的语言模型、解析规则与持久化机制，保证切换语言后桌面端、WebView 多窗口、Rust 报错和移动端原生浮窗保持一致。
- Rust 侧错误与提示文案集中在一处本地化，直接供 WebView、桌面托盘、Android 与 iOS 复用，避免多端重复维护翻译表。
- 子窗口打开零首帧闪烁，已打开窗口即时同步，不引入额外全局状态复杂度。
- 架构预留扩展第三、第四种语种的能力（前端 `Select` 下拉 + `i18next` 资源映射、Rust 枚举分发）。

**Non-Goals:**
- 不修改 `crates/snaptrans-core/src/translator/mod.rs` 中的 LLM 系统提示词；译文与词典解析语言继续由 `targetLang` 控制。
- 不做 RTL 布局适配、不翻译 GitHub Releases 中的更新说明原文。
- 不在顶栏添加语言切换按钮。
- 暂不把 `CoreError` 重构成跨语言错误码体系（详见 Decision 3）。

## Decisions

### 1. 统一语言模型与解析规则

- **偏好取值**：`AppLanguage = "system" | "zh-CN" | "en"`（前端类型与 Rust/SQLite 字符串一致）。
- **有效语言解析**：`resolve_locale(pref: &str)`（及前端、Kotlin、Swift 同等函数）：
  - 当偏好为 `"zh-CN"` -> `zh-CN`；为 `"en"` -> `en`；
  - 当偏好为 `"system"` 或空/未知值 -> 读取系统语言标签，若忽略大小写以 `"zh"` 开头则解析为 `zh-CN`，否则一律回退为 `en`。
- **各端系统语言来源**：
  - Rust：`sys-locale` crate（`sys_locale::get_locale()`），跨 Windows/macOS/Linux/Android/iOS 可靠工作。
  - WebView：`navigator.languages[0] ?? navigator.language`。
  - Android：`Locale.getDefault().toLanguageTag()`。
  - iOS：`Locale.preferredLanguages.first`。
- **替代方案**：仅使用 `navigator.language` 同步给 Rust。否决原因：桌面端后台托盘常驻与移动端原生浮窗均可能在未打开 WebView 的情况下独立运行，Rust 核心必须能自行解析系统语言。

### 2. SQLite 存储与新用户默认目标语言推导

- `crates/snaptrans-core/src/storage/mod.rs` 新增 `KEY_LANGUAGE = "language"`，`AppSettings` 新增字段 `language: String`（`#[serde(default = "default_language")]` 返回 `"system"`）。
- `Storage::get_settings()` 提供内部可注入系统语言标签的辅助方法 `get_settings_with_locale(system_tag: Option<&str>)`（便于单元测试确定性验证中英文系统推导，避免依赖宿主机 locale）：
  - 初始化 `settings.default_target_lang` 时标记 `has_saved_target_lang = false`；读取 `app_settings` 行后若存在 `default_target_lang` 则置 `true` 并采用保存值；
  - 若 `has_saved_target_lang == false`，则按 `system_tag` 推导：`zh*` -> `"zh-CN"`，其余 -> `"en"`。
- `save_settings` 原子写入 `KEY_LANGUAGE`（空白时归一化为 `"system"`）。
- **兼容性**：老库没有 `language` 行时读为 `"system"`；老库已有 `default_target_lang` 行时严格保留原值。

### 3. Rust 统一本地化模块 (`crates/snaptrans-core/src/i18n.rs`)

- **选择方案**：引入轻量 `sys-locale`，在 `snaptrans-core` 中新建 `i18n.rs`，定义：
  - `AppLocale { ZhCn, En }` 枚举及 `as_bcp47()`、`from_system_tag(tag)`、`resolve_locale(pref)`；
  - 按功能域组织的本地化文案函数或结构体（`error`、`translator`、`screenshot`、`voice`），覆盖 `CoreError`、HTTP/网络/解析/取消/会话断开等文案；
  - `src-tauri` 本地化辅助模块（如 `src-tauri/src/i18n.rs`），复用 `snaptrans_core::AppLocale`，集中维护托盘 4 项菜单、动态新版本项、窗口标题、快捷键冲突警告、截屏/权限指引与更新器错误文案；
  - `snaptrans-ffi` 在 `SnapTransClient` 调用路径读取 `settings.language` 解析出 `AppLocale` 后传给核心层并生成本地化 FFI 错误。
- **为什么不采用「错误码 + 四端各自翻译」**：
  - 现有 `snaptrans-core` / `src-tauri` 面向用户的错误与警告约 35–40 条，若改为错误码枚举并在 React、Kotlin、Swift 三处重复维护翻译表与插值逻辑，改动面和同步成本翻三倍；在 Rust 端按 `AppLocale` 直接产出文本，四端共享同一事实源且改动最小。
- **缺 API Key 解耦策略**：
  - **WebView (`useScreenshotPopup.ts` / `ScreenshotPopupPage`)**：依据 `useSettingsStore` 中 `settings.geminiApiKey.trim().length === 0`（或后端在返回错误时附带明确前缀/结构化标志，或直接由前端检查 `settings` 并在 `translate_screenshot` 返回可识别标记如 `CoreError::MissingApiKey` 对应的独立错误标识）判断缺密钥状态，不再用 `.includes('API Key') || .includes('密钥')`。
  - 具体推荐：`translate_screenshot` 与 `translate_stream` 在未配置密钥时除了返回本地化文本外，前端 `useScreenshotPopup.ts` 直接结合 `hasApiKey` 状态（从 `getSettings` 读取并同步）判定 `isMissingKey`；若需兜底，也可在 `snaptrans-core` 提供 `MISSING_API_KEY_CODE` 或让 `CoreError::MissingApiKey` 映射为稳定判定。Android `ProcessTextActivity.kt` 已有 `settings.hasApiKey` 字段，对 `onError` 场景由 `snaptrans-ffi` 直接在缺密钥分支设置状态/标记（或将 `on_error` 回调与 `settings.hasApiKey` 配合，不靠中文子串匹配）。最小改动做法：`useScreenshotPopup.ts` 直接依赖 `useSettingsStore` 的 `geminiApiKey` / `getSettings().geminiApiKey`，`ProcessTextActivity.kt` 对 `translateSelection` 回调前先判 `!settings.hasApiKey`（并让 `FfiError` / `onError` 仅在确实未配置时复查 `client.getSettings().hasApiKey`），彻底消除对错误字符串语言内容的耦合！

### 4. 桌面托盘刷新、窗口标题与多窗口同步

- `AppState`（桌面端）将原本仅保存 `tray_update_item` 扩展为 `TrayMenuItems { open_main, screenshot, check_update, quit }`，同时记录当前是否有可更新版本（可从 `state.updater.get_snapshot()` 读取）。
- 新增 `tray::refresh_tray_labels(app, locale)`：在启动 `setup_tray` 和 `save_settings` 后调用，原地调用 `MenuItem::set_text` 刷新 4 个菜单项文案（更新项根据是否存在未忽略新版本渲染「发现新版本 vX.Y.Z」或英文对应文本）。
- 窗口标题：
  - `open_or_focus_main_window`、`start_screenshot_capture`、`open_popup_window` 创建窗口时按当前 `AppLocale` 设置 `.title(...)`（如 `SnapTrans 框选截图` / `SnapTrans Capture`、`SnapTrans 截图翻译` / `SnapTrans Screenshot Translate`）；
  - `save_settings` 时若 `main` / `popup` 窗口存在，可同步更新其标题。
- 多窗口首帧防闪烁与即时同步：
  - `open_popup_window` 与 `start_screenshot_capture` 构造 URL 时拼入 `?view=popup&theme={theme}&lang={resolved_locale}` 与 `?view=capture&lang={resolved_locale}`；
  - `save_settings` 保存成功后通过 `app.emit("settings:language-changed", resolved_locale)` 广播有效语言（及原始偏好）；
  - 前端 `main.tsx` 在渲染前同步初始化 `i18next`（优先读取 URL `?lang=`，无则读取 `navigator.language` 推导）并设置 `document.documentElement.lang`；`useSettingsStore` 在 `loadSettings` / `updateSettings` 时调用 `applyLanguage(settings.language)` 并订阅 `settings:language-changed` 事件，使已打开的 `popup` / `capture` 实时切换。

### 5. WebView 前端 `i18next` 架构

- 目录结构（放在 `apps/tauri-app/src/i18n/`）：
  - `index.ts`：导出 `i18n`、`AppLanguage`、`ResolvedLocale`、`resolveLocale`、`applyLanguage`、`getCurrentLocale`；
  - `locales/zh-CN.ts`：简体中文全量词典（作为类型基准与默认源）；
  - `locales/en.ts`：英文全量词典（通过 TypeScript `satisfies typeof zhCN` 约束键名完整一致，防止漏翻）；
  - `i18next.d.ts`：可选模块类型增强，使 `t(...)` 获得键名自动补全与类型检查。
- 命名空间/顶层分组：`common`、`nav`、`translate`、`voice`、`history`、`capture`、`popup`、`settings`、`update`、`languages`、`modes`、`models`、`export`。
- `constants/languages.ts`：保留 `code` 列表（`SOURCE_LANGUAGES` / `TARGET_LANGUAGES` / `GEMINI_MODELS` / `THEME_OPTIONS` / `TRANSLATE_MODES`）及顺序，展示文案改为通过 `t('languages.zh-CN')`、`t('modes.word')`、`t('models.balanced.name')`、`t('settings.theme.system')` 获取（可提供返回本地化列表的 helper 函数或直接导出 code 常量供组件/导出函数使用）。
- `SettingsDialog`：在「外观」上方或紧邻处新增「界面语言」`Select`，选项为 `system`（跟随系统）、`zh-CN`（简体中文）、`en`（English，语言自名固定展示以便跨语种识别），遵循草稿态、点「保存」后提交。
- `pages/history/utils.ts`：`formatFavoritesMarkdown` 与 `formatFavoritesCsv` 通过 `i18n.t(...)` 读取标题、统计、表头、模式与语言名称，确保导出内容随当前界面语言变化。
- 补充 `<html lang>` 同步：`index.html` 内联脚本在首帧根据 `?lang=` 或 `navigator.language` 设置 `document.documentElement.lang`（并保持与 `applyLanguage` 一致）。

### 6. 移动端原生扩展国际化

- **`crates/snaptrans-ffi`**：
  - `FfiSettings` 新增 `pub language: String`；
  - `SnapTransClient::translate_selection` 与构造/切换方法按 `settings.language` 解析出的 `AppLocale` 生成错误文案。
  - 注意：`snaptrans-ffi` 的 `FfiError` 当前仍为 `Message { detail: String }`，避免破坏已有错误捕获方式。
- **Android**：
  - `ProcessTextActivity.kt`：内置轻量化 `PopupStrings` 对象（`zh-CN` / `en` 两套映射，含状态徽标、按钮、错误提示、语言下拉名称），在读取 `FfiSettings` 时按 `settings.language`（`system` 时读取 `Locale.getDefault()`）选择并刷新全部控件文本与 `Spinner` 适配器；在 `initAndTranslate` 尚未读到设置前先用系统语言初始化默认文案，避免启动瞬间显示错误语种；缺密钥错误分支直接复查 `settings.hasApiKey` 而非匹配中文子串。
  - 系统菜单标签：`apps/tauri-app/mobile/android/src/main/res/values/strings.xml`（默认英文：`SnapTrans Translate`）与 `values-zh/strings.xml`（中文：`SnapTrans 翻译`），定义 `snaptrans_process_text_label`；`AndroidManifest.process-text.snippet.xml` 改为 `android:label="@string/snaptrans_process_text_label"`。
  - 构建注入脚本同步扩展 `scripts/inject-android-assets.mjs` 与 `scripts/build-android-ffi.ps1`，幂等复制到 `gen/android/app/src/main/res/values/strings-snaptrans.xml` 与 `values-zh/strings-snaptrans.xml`（避免覆盖 Tauri 生成的同名 `strings.xml`）。
- **iOS**：
  - `ShareTranslateView.swift`：内置轻量化 `ShareStrings` 结构（`zh-CN` / `en`），启动时先用 `Locale.preferredLanguages.first` 初始化，读取 `FfiSettings` 后按 `settings.language` 同步刷新 UI 文案与语言 Picker 标签。
  - 新增 `apps/tauri-app/mobile/ios/ShareExtension/en.lproj/InfoPlist.strings` 与 `zh-Hans.lproj/InfoPlist.strings` 本地化 `CFBundleDisplayName`（`SnapTrans Translate` / `SnapTrans 翻译`）。

## Risks / Trade-offs

- **[Risk] Rust/前端/移动端三处维护本地化文案可能出现语义偏差** → Mitigation：前端 `en.ts` 用 `typeof zhCN` 静态类型校验防漏键；Rust 端集中于 `snaptrans-core/src/i18n.rs` 和 `src-tauri/src/i18n.rs` 供四端共用；移动端原生浮窗仅有约 15 条独立 UI 短语，改动频率极低。
- **[Risk] `save_settings` 后老版本 `popup` 窗口若正处于截图展示中，语言切换时局部状态文案未刷新** → Mitigation：监听 `settings:language-changed` 触发 `i18n.changeLanguage(...)` 会自动重渲染所有使用 `useTranslation()` 的组件；错误提示等若来自已返回的后端字符串，下次操作即按新语言返回。
- **[Risk] Android CI 注入时与 Tauri 默认生成的 `res/values/strings.xml` 冲突** → Mitigation：复制时重命名为 `strings-snaptrans.xml`（与现有 `styles-snaptrans-popup.xml` 命名约定完全一致），仅定义独立资源键 `snaptrans_process_text_label`。
- **[Risk] `FfiSettings` 新增字段后若移动端未同步重新生成 UniFFI 绑定会导致编译失败** → Mitigation：在 `tasks.md` 明确列为独立验证步骤，实施时提示/执行 `uniffi-bindgen` 重新生成 Kotlin/Swift 绑定。
- **[Risk] 依赖 `sys-locale` 在某些最小化 Linux 环境返回 `None`** → Mitigation：`resolve_locale` 在 `None` 或未知标签时确定性回退至 `AppLocale::En`。

## Migration Plan

1. 本次变更纯属增量扩展，无需数据库迁移脚本（`app_settings` 为 KV 表，缺少 `language` 行时读取端自动默认 `system`）。
2. 老用户已有 `default_target_lang` 行保持不变；新用户首次打开自动按系统语言推导。
3. 如需回滚：回退代码提交即可，SQLite 中多出的 `language` 键会被旧版本 `Storage::get_settings()` 的 `_ => {}` 分支安全忽略。
