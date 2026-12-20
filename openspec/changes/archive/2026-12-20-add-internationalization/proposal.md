# Proposal

## Why

SnapTrans 目前已完成桌面端与移动端核心链路（词句翻译、截图翻译、实时语音、系统托盘、自动更新与移动端原生划词扩展），但全部界面文案、系统托盘菜单、错误提示与原生扩展仍硬编码为简体中文，限制了非中文用户的使用体验。现在建立统一的全端国际化能力，可让桌面端、WebView 多窗口、Rust 核心与移动端原生划词扩展形成一致的多语言体验，并为后续扩展更多语种打下基础。

## What Changes

- **新增统一语言偏好与解析规则**：支持 `system`（跟随系统）、`zh-CN`（简体中文）与 `en`（English）；非中文系统回退至 `en`，并预留后续扩展更多语种的结构。在 SQLite `app_settings` 表新增 `language` 设置项（默认 `system`）。
- **新用户默认目标语言自适应**：当数据库尚未保存 `default_target_lang` 记录时，根据系统语言自动推导默认目标语言（中文系统为 `zh-CN`，非中文系统为 `en`）；已有配置的老用户不受影响。
- **WebView 前端三窗口国际化**：在 `apps/tauri-app/src` 引入 `i18next` 与 `react-i18next`，全量抽离 `main`、`capture`、`popup` 三个窗口的界面文案、语言名称、翻译模式标签、模型风格说明、toast 提示、`<html lang>` 属性，以及收藏导出的 Markdown / CSV 表头与元数据；子窗口通过 URL `?lang=` 预传语言以避免首帧闪烁，已打开窗口通过 Tauri 事件 `settings:language-changed` 即时同步切换。
- **设置弹窗交互**：在 `SettingsDialog` 中紧邻「外观」新增「界面语言」下拉选择框（复用现有 `Select` 组件），点「保存」后统一生效并联动刷新托盘与其他已打开窗口；顶栏不新增语言切换按钮。
- **桌面原生层与 Rust 核心/FFI 统一本地化**：在 `snaptrans-core` 中引入 `sys-locale` 并建立统一的轻量 `i18n` 模块（`AppLocale`），由一处维护并供 WebView、桌面托盘、Android 与 iOS 共用。覆盖托盘 4 项菜单与动态新版本文案、窗口标题、`CoreError`、快捷键冲突提示、截屏权限提示、语音会话状态/错误、更新器错误及 `snaptrans-ffi` 错误提示。同时解耦前端（`useScreenshotPopup.ts`）与 Android（`ProcessTextActivity.kt`）中依赖中文子串判断缺 API Key 的逻辑。
- **移动端原生扩展多语言支持**：`FfiSettings` 新增 `language` 字段；Android `ProcessTextActivity.kt` 与 iOS `ShareTranslateView.swift` 根据共享设置中的 `language` 渲染浮窗界面与语言名称；Android `AndroidManifest.process-text.snippet.xml` 入口标签改为 `@string/snaptrans_process_text_label`，补充默认英文与中文 `strings.xml` 并扩展 `scripts/inject-android-assets.mjs` 与 `scripts/build-android-ffi.ps1` 幂等注入；iOS `ShareExtension` 补充 `en.lproj/InfoPlist.strings` 与 `zh-Hans.lproj/InfoPlist.strings` 本地化 `CFBundleDisplayName`。
- **明确非目标（Out of Scope）**：
  - LLM 翻译与词典系统提示词（Prompt）仍由目标语言 `targetLang` 驱动，不随界面语言改变。
  - 暂不包含 RTL（从右到左）布局适配、翻译第三方 Release Notes，或本期以外的额外语种译稿。

## Capabilities

### New Capabilities

- `internationalization`: 全端界面语言偏好持久化与系统语言解析、设置弹窗切换与多窗口同步、WebView 全界面与导出内容本地化、Rust 核心/FFI 与桌面原生文案统一本地化，以及移动端原生扩展多语言支持。

### Modified Capabilities

- `desktop-tray-and-hotkeys`: 系统托盘菜单 4 项文案及动态新版本提示需按当前有效界面语言展示，并在保存新语言设置后即时刷新。
- `mobile-selection-translate`: Android 选词/分享浮窗提示与报错改为按当前有效界面语言展示，系统菜单入口标签随系统语言本地化，主 App 与原生扩展新增共享 `language` 设置。
- `auto-update`: 手动检查更新失败等面向用户的提示文案改为按当前有效界面语言返回。
- `screenshot-capture-and-translate`: 跨平台截屏权限缺失或受限的错误提示与排查指引改为按当前有效界面语言展示。

## Impact

- **受影响模块与文件**：
  - `crates/snaptrans-core`（新增 `i18n.rs`、`AppSettings.language`、`Storage` 读写与新用户默认目标语言推导、`CoreError` 与各子模块错误文案本地化）
  - `crates/snaptrans-ffi`（`FfiSettings` 新增 `language` 字段、`SnapTransClient` 错误文案本地化）
  - `apps/tauri-app/src-tauri`（托盘 4 项菜单引用持有与刷新、窗口标题、`?lang=` 预传、`settings:language-changed` 事件广播、`capture.rs`/`updater.rs`/`lib.rs`/`tray.rs` 文案本地化）
  - `apps/tauri-app/src`（`i18n/` 目录、`index.html`/`main.tsx`、`stores/useSettingsStore.ts`、`constants/languages.ts`、`App.tsx`、各弹窗与页面组件、`pages/history/utils.ts` 导出、`pages/screenshot-popup/useScreenshotPopup.ts` 缺密钥判断解耦）
  - `apps/tauri-app/mobile/android`（`ProcessTextActivity.kt`、`AndroidManifest.process-text.snippet.xml`、`src/main/res/values/strings.xml`、`src/main/res/values-zh/strings.xml`）
  - `apps/tauri-app/mobile/ios/ShareExtension`（`ShareTranslateView.swift`、`en.lproj/InfoPlist.strings`、`zh-Hans.lproj/InfoPlist.strings`）
  - `scripts/inject-android-assets.mjs` 与 `scripts/build-android-ffi.ps1`（幂等注入多语言字符串资源）
- **新增依赖**：
  - 前端（`apps/tauri-app`）：`i18next`、`react-i18next`
  - Rust（`crates/snaptrans-core`）：`sys-locale`
- **兼容性**：
  - **非破坏性扩展**：SQLite `app_settings` 以键值方式读取，缺少 `language` 时默认回退为 `system`；老用户已保存的 `default_target_lang` 不受影响。
  - **FFI 接口增量**：`FfiSettings` 新增 `language: String` 字段，实施后需重新生成 UniFFI Kotlin/Swift 绑定。
