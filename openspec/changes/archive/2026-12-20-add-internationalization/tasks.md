# Tasks

## 1. Rust 核心层与存储 (`crates/snaptrans-core`)

- [x] 1.1 在 `crates/snaptrans-core/Cargo.toml` 添加 `sys-locale` 依赖，并新建 `crates/snaptrans-core/src/i18n.rs`（导出 `AppLocale`、`resolve_locale`、`detect_system_locale`、`default_target_lang_for_system` 及统一错误/提示文案函数），在 `lib.rs` 导出；通过 `cargo check -p snaptrans-core` 且单元测试验证 `zh-*` -> `ZhCn`、非中文/空/未知 -> `En` 的解析规则。
- [x] 1.2 在 `crates/snaptrans-core/src/types.rs` 与 `src/storage/mod.rs` 新增 `AppSettings.language`（默认 `"system"`）与 `KEY_LANGUAGE = "language"`；实现 `get_settings_with_locale(system_tag)` 仅在缺少 `default_target_lang` 记录时按系统语言推导默认目标语言，并保留老库已有值；补充单元测试覆盖新用户中/英系统推导、老库无 `language` 兼容及 `language` 读写往返，通过 `cargo test -p snaptrans-core storage::tests`。
- [x] 1.3 更新 `crates/snaptrans-core/src/error.rs`、`src/translator/gemini.rs`、`src/screenshot/gemini.rs` 与 `src/voice/gemini_live.rs`，支持按 `AppLocale` 返回本地化错误、断开原因与到期提示，保持 `translator/mod.rs` 中 LLM 系统提示词不变；通过 `cargo test -p snaptrans-core` 确认全部核心单测通过。

## 2. Tauri 桌面与后端 (`apps/tauri-app/src-tauri`)

- [x] 2.1 新建 `apps/tauri-app/src-tauri/src/i18n.rs` 集中维护托盘 4 项菜单、动态新版本项、窗口标题、快捷键冲突警告、截屏/权限提示与更新器错误的中英文文案（复用 `snaptrans_core::AppLocale`）；验证 `cargo check --manifest-path apps/tauri-app/src-tauri/Cargo.toml` 编译通过。
- [x] 2.2 更新 `apps/tauri-app/src-tauri/src/tray.rs` 与 `src/lib.rs`，在 `AppState` 保存托盘 4 个 `MenuItem` 引用（`TrayMenuItems`），实现 `tray::refresh_tray_labels(app, locale)` 并在 `setup_tray` 与 `save_settings` 后刷新菜单项文案与动态更新项；验证启动与保存语言后托盘 4 项及新版本提示项可同步更新。
- [x] 2.3 更新 `apps/tauri-app/src-tauri/src/lib.rs`、`src/capture.rs` 与 `src/updater.rs`：窗口创建时按当前 `AppLocale` 设置标题并在 `capture`/`popup` URL 中预传 `?lang=<locale>`；`save_settings` 保存后同步更新已打开的 `main`/`popup` 窗口标题并广播 `settings:language-changed` 事件；替换全部面向用户的硬编码中文错误与警告为 `i18n` 函数调用；通过 `cargo test --manifest-path apps/tauri-app/src-tauri/Cargo.toml`（若有单测）或 `cargo check --manifest-path apps/tauri-app/src-tauri/Cargo.toml` 验证无编译错误。

## 3. UniFFI 绑定层 (`crates/snaptrans-ffi`)

- [x] 3.1 在 `crates/snaptrans-ffi/src/lib.rs` 中为 `FfiSettings` 新增 `pub language: String`，并使 `SnapTransClient` 各方法基于 `settings.language` 解析出的 `AppLocale` 输出本地化错误提示；补充/更新单元测试验证 `FfiSettings.language` 默认值、写入后读取与英文/中文缺密钥报错文案，通过 `cargo test -p snaptrans-ffi`。

## 4. WebView 前端国际化基础设施 (`apps/tauri-app/src`)

- [x] 4.1 在 `apps/tauri-app` 使用 `pnpm` 安装 `i18next` 与 `react-i18next`；确认 `apps/tauri-app/package.json` 与 `pnpm-lock.yaml` 仅新增这两个依赖且无无关变更。
- [x] 4.2 创建 `apps/tauri-app/src/i18n/`（`index.ts`、`locales/zh-CN.ts`、`locales/en.ts`、`i18next.d.ts`），按 `common`、`nav`、`translate`、`voice`、`history`、`capture`、`popup`、`settings`、`update`、`languages`、`modes`、`models`、`export` 分组编写完整中英文词典，并使用 `satisfies typeof zhCN` 保证双语键名完全一致；通过 TypeScript 类型检查（`npx tsc --noEmit` 或等价命令）确认零缺失键错误。
- [x] 4.3 更新 `apps/tauri-app/index.html`、`src/main.tsx`、`src/types/translate.ts`、`src/stores/useSettingsStore.ts` 与 `src/constants/languages.ts`：首帧优先读取 URL `?lang=` 初始化语言并同步 `<html lang>`；`AppSettings` 新增 `language` 字段（默认 `'system'`）；`useSettingsStore` 在 `loadSettings` / `updateSettings` 时应用语言并订阅 `settings:language-changed` 事件同步已打开窗口；语言、模式、模型风格、主题标签改为通过 i18n 读取；通过 TypeScript 类型检查。

## 5. WebView 页面与组件全量迁移

- [x] 5.1 迁移 `src/App.tsx` 与 `src/components/UpdateDialog/index.tsx` 中全部硬编码文案、aria-label、title 与 toast 提示至 `useTranslation()`；检查无残留面向用户的硬编码中文字符串且类型检查通过。
- [x] 5.2 迁移 `src/components/SettingsDialog/index.tsx` 全部文案至 `useTranslation()`，并在「外观」附近新增「界面语言」下拉选择框（复用 `Select`，选项为跟随系统、`简体中文`、`English`），保持草稿态并在点「保存」后统一提交生效；验证取消不改语言、保存后当前窗口生效。
- [x] 5.3 迁移 `src/pages/translate/`（含 `DictionaryResult`）、`src/pages/voice/` 与 `src/pages/history/`（含 `pages/history/utils.ts` 的 Markdown 与 CSV 导出标题、统计、表头、模式与语言名）全部文案至 i18n；验证中/英文环境下导出内容分别输出对应语种标签。
- [x] 5.4 迁移 `src/pages/capture/index.tsx`、`src/pages/screenshot-popup/index.tsx` 与 `src/pages/screenshot-popup/useScreenshotPopup.ts` 全部文案至 i18n，并将 `isMissingKey` 判定改为基于已配置 API Key 状态（不再依赖 `.includes('API Key') || .includes('密钥')`）；验证 `apps/tauri-app` 下 `tsc --noEmit` 与 Vite 构建通过。

## 6. 移动端原生扩展与构建脚本

- [x] 6.1 更新 `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/ProcessTextActivity.kt`：内置轻量化双语文案映射，启动时先按系统语言初始化默认文案，读取 `FfiSettings.language` 后刷新全部控件文本与语言下拉列表，并解耦缺密钥错误分支（不再匹配中文子串）；通过语法与逻辑核对确认所有用户可见字符串已纳入双语映射。
- [x] 6.2 新增 `apps/tauri-app/mobile/android/src/main/res/values/strings.xml`（英文默认 `SnapTrans Translate`）与 `values-zh/strings.xml`（中文 `SnapTrans 翻译`），将 `AndroidManifest.process-text.snippet.xml` 的 `android:label` 改为 `@string/snaptrans_process_text_label`；更新 `scripts/inject-android-assets.mjs` 与 `scripts/build-android-ffi.ps1`，幂等复制为 `res/values/strings-snaptrans.xml` 与 `res/values-zh/strings-snaptrans.xml`；检查两个脚本均具备幂等逻辑且连续执行不覆盖主 `strings.xml`。
- [x] 6.3 更新 `apps/tauri-app/mobile/ios/ShareExtension/ShareTranslateView.swift` 支持按 `FfiSettings.language`（未加载前按 `Locale.preferredLanguages.first`）渲染双语文案与语言 Picker；新增 `en.lproj/InfoPlist.strings` 与 `zh-Hans.lproj/InfoPlist.strings` 本地化 `CFBundleDisplayName`；检查文件编码与 `.strings` 语法正确。

## 7. 集成验证与回归检查

- [x] 7.1 运行 `cargo test --workspace`（或分别运行 `cargo test -p snaptrans-core`、`cargo test -p snaptrans-ffi` 及 `src-tauri` 检查）与前端 `tsc --noEmit` / 构建检查，确认全栈编译与单元测试全部通过，且无残留未替换的面向用户硬编码中文。
- [x] 7.2 按端到端清单核对：首次启动跟随系统（中文/英文）及默认目标语言推导、老用户保留 `defaultTargetLang`、设置弹窗改语言点取消不生效、点保存后主窗口/已开 `popup`/托盘 4 项及新版本项即时同步、新开 `popup` 无首帧闪烁、中文/英文下缺 API Key 引导与报错展示、英文 UI + 目标中文翻译互不干扰、收藏导出 Markdown/CSV 语言一致；同时按需说明 UniFFI Kotlin/Swift 绑定重新生成指令（若当前机器未安装 Android NDK / Xcode 则明确记录待 CI 验证项）。
