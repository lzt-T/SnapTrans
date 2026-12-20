# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

面向大众的日常跨语言效率用户，覆盖日常办公、学习、影音字幕观看以及手机端跨应用即时查词等高频跨语言场景。

## Product Purpose

SnapTrans 是一款覆盖 Windows / macOS / Linux / Android / iOS 的高性能、低内存全场景翻译工具，旨在消除用户在阅读文档、看屏/看图、听外语或跨应用阅读时的即时语言障碍。产品的成功体现为：任意场景下随叫随到、低打扰、秒级返回自然易懂的译文，同时后台驻留近乎无感。

## Positioning

- **极致轻量与低内存驻留**：五端共享纯 Rust 核心（`snaptrans-core` / `snaptrans-ffi`）；桌面端关窗即销毁 WebView 仅托盘驻留，移动端划词走零 WebView 原生轻量浮窗/扩展直调 Rust 核心。
- **纯工具导向与自然表达**：坚持面向大众用户的日常语言表达，隐藏底层模型代号与技术参数，降低普通用户使用门槛。
- **面向演进解耦**：核心翻译与截图模块已做模型无关抽象，当前默认 Gemini 与简体中文界面，为后续多翻译引擎切换与界面多语言（i18n）预留扩展空间。

## Operating Context

- **桌面端主界面与多窗口（Tauri 2.0 + React 19，单构建多视图 `?view=main | capture | popup`）**：包含词句翻译、实时语音、历史与生词本三个主视图，以及全局设置与更新弹窗；系统托盘低内存驻留，支持自定义全局热键（默认 `Alt+S` / `Alt+Q`）拉起全屏冻结遮罩框选截图、松手即译，并在独立紧凑浮窗中提供原图边缘采色擦除重绘与文本对照双视图及置顶。
- **实时语音翻译（五端通用）**：Web Audio 16kHz PCM 采集、轻量实时声波反馈、双语滚动字幕、默认关闭的可选 24kHz 译文语音播报与历史归档。
- **移动端划词扩展**：Android `ACTION_PROCESS_TEXT` 透明轻量浮窗（零 WebView）与 iOS SwiftUI Share Extension（通过 App Group `group.com.snaptrans.app` 共享配置与本地记录）；移动端主 App 复用 Tauri WebView 界面并适配安全区。
- **词句识别与本地沉淀**：支持多语种互译，自动区分单词/短语（输出音标、词性释义与例句）与句子（自然译文），也可手动切换「智能 / 词典 / 句子」模式；所有历史与星标生词本通过本地 SQLite WAL 持久化并支持搜索、回填与清理。

## Capabilities and Constraints

- **已实现核心能力**：词句流式翻译（当前默认对接 Gemini Interactions API SSE）、词/句自动识别与手动模式、本地 SQLite 历史与生词本、桌面全局热键多屏高 DPI 截图翻译（段落级 `TranslatedBlock` 擦除重绘与文本对照浮窗）、实时录音双语字幕（当前默认对接 Gemini 4 Live Translate WebSocket）、Android 划词浮窗与 iOS Share Extension 源码、桌面签名自动更新与 Android APK 校验安装更新。
- **当前支持语种与风格**：界面当前为简体中文（`zh-CN`），支持简体中文、英语、日语、韩语、法语、德语、西班牙语互译；提供「均衡首选 / 极速轻量 / 深度精译」三档日常化翻译风格与浅色 / 深色 / 跟随系统主题。
- **必须长期守住的约束**：
  - 保持 Rust 共享核心 + 桌面关窗销毁 WebView + 移动端零 WebView 划词入口的低内存与轻量特性；
  - 界面所有可见文案坚持日常业务用语，不直接暴露底层技术参数、原始模型标识或内部数据结构命名；
  - 布局与文案架构需兼容未来界面多语言（i18n，如不同语种文案长度伸缩）及多翻译引擎配置扩展。
- **明确待定事项（Undecided）**：
  - 当前版本采用本机配置 Gemini API Key（BYOK）且密钥与历史仅存本机 SQLite；未来是否引入账号体系、云端同步或商业化订阅制尚未决定。
  - 后续多翻译引擎的具体供应商清单及 i18n 首批支持界面语言尚未决定。
  - iOS Share Extension 真机/模拟器联调验收与移动应用商店分发策略尚未决定。

## Brand Commitments

- **产品名称**：SnapTrans（MIT 开源协议，仓库 `lzt-T/SnapTrans`）。
- **表达风格**：纯工具导向、克制自然，以大众日常语言传达功能、状态与选项（如使用「均衡首选 / 极速轻量 / 深度精译」而非底层模型代号）。
- **现有品牌资产**：全平台应用图标集已位于 `apps/tauri-app/src-tauri/icons/`（含桌面 `.ico` / `.icns` / PNG 与 Android / iOS 图标）。

## Evidence on Hand

- **已有真实资产与依据**：项目文档（`README.md`）、功能规格文档（`openspec/specs/`）、可运行的跨端应用与核心库源码（`apps/tauri-app/`、`crates/`）、全平台图标资产（`apps/tauri-app/src-tauri/icons/`）及自动化发布流水线（`.github/workflows/release.yml`）。
- **明确缺失（严禁虚构）**：目前尚无真实用户证言（testimonials）、客户案例/Logo、第三方媒体报道、公开性能基准对比数据、商业定价方案或应用商店下载量/评分数据，未来任何页面与文案均不得编造。

## Product Principles

1. **随叫随到，退场无感**：任何场景下以最少步骤与极低内存完成翻译，不打断用户当前任务流。
2. **用日常语言做纯工具**：把模型差异、技术细节留在底层，用大众一眼能懂的表达呈现功能与反馈。
3. **各端顺手，核心统一**：桌面热键浮窗、实时语音字幕与移动端零 WebView 划词各自贴合场景习惯，共享同一套 Rust 核心与本地记忆。
4. **面向扩展留出余量**：文案结构、设置项与布局默认考虑多语言长度变化与多翻译引擎演进，不将当前默认配置写死成长期边界。
