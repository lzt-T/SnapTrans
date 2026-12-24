# Proposal

## Why

SnapTrans 目前仅在实时语音翻译场景提供音频播报，词句翻译、词典释义、历史与生词本、截图对照卡片以及移动端原生划词浮窗均为纯静音展示，用户在查词听读音、复习生词或核对外语长句发音时必须切出应用借助外部工具。补齐统一且轻量的全端朗读能力，并让用户在「系统语音」与「AI 语音（复用已有访问密钥）」之间自由选择，可以闭环查词与跨应用翻译的听觉体验，同时守住零成本开箱可用与低内存驻留原则。

## What Changes

- **新增双引擎朗读设置与持久化**：在本地 `app_settings` 中新增朗读引擎（`ttsEngine`：默认 `system` 系统语音，可选 `ai` AI 语音）与 AI 音色（`ttsVoice`：默认 `Kore`，提供 5 个精选内置音色，仅在选 AI 语音时在设置弹窗中露出）。坚持日常语言命名，不暴露底层模型代号或原始英文音色 ID。
- **确定默认与错误处理策略**：默认采用系统语音，确保未配置访问密钥时也能零费用离线即点即响、不静默消耗额度；选择 AI 语音但未配置访问密钥时引导前往设置填写密钥，AI 语音合成异常时明确展示本地化错误提示，不做静默降级至系统语音。
- **统一单路互斥播放控制**：全应用同一时刻最多只有一段文本处于合成或朗读状态；点击当前正在加载或播放的按钮立即停止；点击另一条朗读按钮立即打断前一条并开始新朗读；切换页面、关闭窗口/浮窗或开启实时语音录音时自动停止当前文字朗读。
- **覆盖四大核心朗读入口**：
  - **主翻译页**：原文区有内容时提供原文朗读；句子模式与纯文本回退态在译文顶栏提供译文朗读；词典模式不整段朗读含音标与词性标签的原始译文，而是在词头/音标行旁朗读原文词条，并在每条双语例句旁朗读例句原文。
  - **历史记录与生词本**：每条记录卡片提供直接朗读原文的按钮，支持独立播放态且不误触回填。
  - **桌面端截图贴图展开卡片**：纯 1:1 无边框贴图态继续保持零常驻按钮不变；展开为文本对照卡片后，每个段落块译文旁增加朗读按钮（与复制图标并排）。
  - **移动端零 WebView 原生划词扩展**：Android 选词/分享浮窗与 iOS Share Extension 根据共享设置提供原生朗读按钮（词典模式读原文词条，句子模式读译文并支持点按原文朗读原文），不引入 WebView。
- **核心与各端原生播放链路**：
  - `snaptrans-core` 新增模型无关的 TTS 抽象与 Gemini TTS 流式实现（输出 24kHz 16-bit LE 单声道 PCM）、WAV 封装辅助函数、轻量内存 LRU 缓存（避免重复点读重复扣费）以及专供系统语音 `auto` 语种场景的轻量语种检测。
  - 桌面端系统语音走轻量原生 TTS 桥接（避免 WebKitGTK 等嵌入式 WebView 的 `speechSynthesis` 不可用问题），AI 语音复用现有 `PcmAudioPlayer` 实时流式播报。
  - 移动端主界面与原生划词扩展通过 `snaptrans-ffi` 增量接口及原生桥接调用 `TextToSpeech` / `AVSpeechSynthesizer`（系统语音）或 WAV 播放（AI 语音）。
- **明确非目标（Out of Scope）**：
  - 本期不提供语速/音调调节滑块、翻译完成后自动朗读开关、自定义音色克隆/设计，以及离线本地神经网络语音包下载。
  - 截图贴图在纯 1:1 无边框贴图态不新增常驻朗读按钮，仅在展开后的文本对照卡片中提供朗读入口。
  - 不改变实时语音翻译现有双语流式播报链路（仅与其共享 `PcmAudioPlayer` 并在开始录音时互斥停止文字朗读）。

## Capabilities

### New Capabilities

- `text-to-speech`: 双引擎朗读设置与持久化（系统语音默认、AI 语音复用已有密钥与精选音色）、AI 语音流式合成与轻量内存 LRU 缓存、显式错误处理（不静默降级）、跨平台原生系统语音与自动语种检测、全局单路互斥播放控制，以及主翻译页（含词典拆读）与历史/生词本朗读入口。

### Modified Capabilities

- `mobile-selection-translate`: `FfiSettings` 增量导出 `tts_engine` 与 `tts_voice`，`SnapTransClient` 新增语音合成（WAV 输出）与语种检测接口；Android 选词/分享浮窗与 iOS Share Extension 新增朗读交互与退出资源释放。
- `screenshot-capture-and-translate`: 桌面端截图贴图展开后的文本对照卡片新增段落朗读能力，纯 1:1 无边框贴图态保持零常驻按钮。
- `internationalization`: WebView、Rust 核心/FFI 与移动端原生扩展新增朗读设置项、5 档精选音色日常名称、朗读按钮无障碍标签及错误提示的中英文双语本地化要求。

## Impact

- **受影响模块与文件**：
  - `crates/snaptrans-core`（`types.rs`、`storage/mod.rs`、`i18n.rs`、新增 `tts/` 模块：`mod.rs`、`gemini.rs`、`lang_detect.rs`、`cache.rs`）
  - `crates/snaptrans-ffi`（`lib.rs`：`FfiSettings` 增量字段与 `SnapTransClient` 新增 `synthesize_speech`、`detect_speech_language`）
  - `apps/tauri-app/src-tauri`（`lib.rs`、新增 `tts.rs`、桌面端 `AppState` 与退出/关窗清理、多窗口设置变更同步）
  - `apps/tauri-app/src`（抽离共用 `PcmAudioPlayer`、新增 `services/ttsService.ts` 与 `stores/useTtsStore.ts`、更新 `SettingsDialog`、`pages/translate`、`DictionaryResult`、`pages/history`、`pages/screenshot-pin`、`pages/voice` 互斥停播、`types/translate.ts`、`constants/languages.ts`、`utils/platform.ts`、`i18n/locales/zh-CN.ts` 与 `en.ts`）
  - `apps/tauri-app/mobile/android`（`MainActivity.kt` 扩展 `TextToSpeech` JS 桥接、`ProcessTextActivity.kt` 增加浮窗朗读与 WAV 播放）
  - `apps/tauri-app/mobile/ios/ShareExtension`（`ShareTranslateView.swift` 增加 `AVSpeechSynthesizer` 与 `AVAudioPlayer` 朗读支持）
- **新增依赖**：
  - 桌面端（`apps/tauri-app/src-tauri`）：轻量 Rust 系统 TTS crate `tts`（仅桌面端 target 依赖，封装 Windows WinRT/SAPI、macOS `AVSpeechSynthesizer`、Linux `speech-dispatcher`）。
  - 核心层与前端不引入额外重型运行时或音频解码依赖（复用现有 `reqwest`、`tokio`、`base64` 与 Web Audio `PcmAudioPlayer`）。
- **兼容性**：
  - **非破坏性设置扩展**：SQLite `app_settings` 按键值对读取，老用户缺少 `tts_engine` / `tts_voice` 时自动回退 `system` / `Kore`，不影响现有数据与配置。
  - **FFI 接口增量**：`FfiSettings` 新增 `tts_engine`、`tts_voice` 字段，`SnapTransClient` 新增语音合成与语种检测方法；实施后需重新生成 UniFFI Kotlin/Swift 绑定。
