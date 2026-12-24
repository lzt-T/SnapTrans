# Design

## Context

SnapTrans 当前架构为五端共享纯 Rust 核心（`snaptrans-core` / `snaptrans-ffi`）+ Tauri 2.0 React 19 多视图界面（`?view=main | capture | popup`）+ 零 WebView 原生划词扩展（Android `ProcessTextActivity.kt`、iOS `ShareTranslateView.swift`）。

现有代码中可复用的基础条件：
- `apps/tauri-app/src/pages/voice/audioEngine.ts` 已实现 `PcmAudioPlayer`（支持 24kHz 16-bit LE 单声道 PCM base64 队列无缝衔接播放与瞬时打断清空）。
- `crates/snaptrans-core/src/translator/gemini.rs` 已使用 `v1beta/interactions?alt=sse` 与 `Api-Revision: 2026-05-20`，可直接复用同一套 SSE 解析思路接入 Gemini TTS。
- `apps/tauri-app/mobile/android/src/main/java/com/snaptrans/app/MainActivity.kt` 已注入 `SnapTransAndroid` JS 桥接，可直接扩展系统 TTS 方法。
- `apps/tauri-app/src-tauri/src/lib.rs` 已维护 `EVENT_SETTINGS_LANGUAGE_CHANGED` 多窗口同步模式与 `prepare_for_quit` 退出清理入口。

产品动机与范围边界见 [proposal.md](./proposal.md)，行为契约见 `specs/` 下各规格文件。

## Goals / Non-Goals

**Goals:**
- 在不增加后台常驻内存、不破坏桌面端关窗销毁 WebView 与移动端零 WebView 划词的前提下，打通五端一致的文字朗读链路。
- 朗读方式支持 `system`（默认）与 `ai`（复用已有 Gemini Key），接口层保持模型无关抽象以利后续扩展更多 TTS 引擎。
- 复用现有 `PcmAudioPlayer` 实现 AI 语音流式低延迟播报，并用轻量内存 LRU 缓存避免重复点读重复扣费。
- 建立全局单路互斥播放状态机，保证界面、窗口关闭与实时语音录音间零串音。

**Non-Goals:**
- 本期不支持语速/音调调节、自动朗读开关、自定义音色克隆/设计或离线神经网络语音模型下载。
- 不在纯 1:1 截图贴图态新增常驻按钮，仅在展开后的文本对照卡片中提供朗读入口。
- 不在无明确要求时自动降级 AI 语音为系统语音（失败需显式提示）。

## Decisions

### 1. 整体分层与跨五端数据流

```text
+-----------------------------------------------------------------------+
|                       UI / 原生入口层                                 |
|  主翻译页(词典拆读) | 历史/生词本 | 截图贴图展开卡片 | Android/iOS 划词 |
+------------------------------------+----------------------------------+
                                     |
                     全局单路互斥播放控制器 (useTtsStore)
                 activeId / status(idle|loading|playing) / stop()
                                     |
                        读取设置: ttsEngine / ttsVoice
                       /                              \
                      v                                v
          [system: 原生系统语音]            [ai: AI 语音 (Gemini Key)]
          - auto 轻量语种检测               - snaptrans-core/tts/gemini.rs
            (中/日/韩/英/法/德/西)            v1beta/interactions?alt=sse
          - 桌面: Rust `tts` crate            24kHz PCM16 流 + 内存 LRU 缓存
          - Android: TextToSpeech           - WebView: PcmAudioPlayer 流式播报
          - iOS: AVSpeechSynthesizer        - Android/iOS 划词: WAV 字节原生播报
```

- **理由**：将 AI 语音合成、缓存、WAV 封装和语种检测全部沉淀在 `snaptrans-core`，既让桌面/移动端 WebView 享受流式首字播报，又让零 WebView 原生划词扩展通过 `snaptrans-ffi` 一行复用同一套逻辑。
- **备选方案**：在前端用 JS 调 TTS API 并在原生端另写一套 HTTP 客户端——已排除，会造成协议与缓存逻辑双份维护且违背共享核心原则。

### 2. 数据模型与持久化扩展（向后兼容）

- `crates/snaptrans-core/src/types.rs`：
  - 新增常量：`DEFAULT_TTS_ENGINE = "system"`、`DEFAULT_TTS_VOICE = "Kore"`、`SUPPORTED_TTS_VOICES = ["Kore", "Zephyr", "Puck", "Charon", "Sulafat"]`。
  - `AppSettings` 新增：
    - `#[serde(default = "default_tts_engine")] pub tts_engine: String`
    - `#[serde(default = "default_tts_voice")] pub tts_voice: String`
  - 新增模型无关类型：`TtsEngine`（`System` | `Ai`）、`TtsRequest`、`TtsStreamEvent`（`AudioChunk { pcm_base64: String, sample_rate: u32 }` | `Completed` | `Error { code: Option<String>, message: String }`）。
  - 缺省 API Key 的错误标识通过显式枚举/错误码（如 `code: "missing_api_key"`）与展示文案解耦，符合 `internationalization` 规格要求，不依赖匹配中文子串。
- `crates/snaptrans-core/src/storage/mod.rs`：
  - 在 `app_settings` 键值表中读写 `tts_engine` 与 `tts_voice`，老数据库缺失时自动回退默认值；未知值在读取或解析时规范化回默认。

### 3. Gemini 3.8 TTS 流式协议与模型无关抽象

- `crates/snaptrans-core/src/tts/mod.rs`：
  - 定义 `TtsSynthesizer` trait（提供流式推送回调的异步 `synthesize_stream` 方法），默认实现 `GeminiTtsSynthesizer`。
  - 提供 `DEFAULT_TTS_MODEL = "gemini-3.8-flash-lite-tts"`（支持全部 7 种应用语种，低延迟与低成本；底层代号仅存在于核心层常量，不暴露到 UI）。
  - 提供 `pcm24k_to_wav(pcm: &[u8]) -> Vec<u8>`：拼接标准 44 字节 RIFF/WAVE 头（1 声道、24000Hz、16-bit LE PCM），供原生端零额外依赖播放。
- `crates/snaptrans-core/src/tts/gemini.rs`：
  - 端点：`https://generativelanguage.googleapis.com/v1beta/interactions?alt=sse`，携带 `x-goog-api-key`、`Accept: text/event-stream`、`Api-Revision: 2026-05-20`。
  - 请求体结构（按 Gemini 3.8 TTS 文档）：
    ```json
    {
      "model": "gemini-3.8-flash-lite-tts",
      "input": [{
        "type": "user_input",
        "content": [{ "type": "text", "text": "<trimmed_text>" }]
      }],
      "response_format": {
        "type": "audio",
        "mime_type": "audio/l16",
        "sample_rate": 24000
      },
      "generation_config": {
        "speech_config": [{ "voice": "<validated_voice>" }]
      },
      "store": false,
      "stream": true
    }
    ```
  - 解析 SSE 行时处理 `step.delta`（或对应 `delta.type == "audio"` 且含 base64 `data` 字段的事件），边解码边累积用于缓存并实时触发 `on_chunk`。
- **为什么选 `gemini-3.8-flash-lite-tts` 而非 `gemini-3.8-flash-tts`**：朗读场景以高频短词、例句和段落为主，Flash-Lite TTS 已覆盖中、英、日、韩、法、德、西全部 7 种语种，响应更快且成本更低，契合日常工具定位。
- **为什么不做静默降级**：用户主动选择 AI 语音后若悄悄切回系统语音，容易让人误判 AI 语音质量不稳定或以为配置未生效；显式报错并提示检查密钥/网络更透明可控。

### 4. 轻量内存 LRU 缓存

- `crates/snaptrans-core/src/tts/cache.rs`：
  - 使用标准库 `VecDeque` + `HashMap`（或轻量有序容器，无需新引入 crate）实现线程安全 LRU 缓存。
  - 键：`(voice.to_string(), normalize_cache_text(text))`（去除首尾空白并折叠连续空格）。
  - 双重上限：**最多 24 条**且**总字节数上限 8 MB**（约 2.8 分钟的 24kHz PCM16 音频）；超限时按 LRU 淘汰最旧条目；单条音频若超过上限（例如超长文本）则直接流式播放而不入缓存。
  - 命中缓存时：流式命令直接按合理块大小一次性推送或直接返回 PCM 给播放器即时发声；FFI `synthesize_speech` 直接封装 WAV 返回。

### 5. 系统语音原生桥接与轻量语种检测

- **语种检测（`crates/snaptrans-core/src/tts/lang_detect.rs`）**：
  - 当传入 `lang_hint` 明确为 `zh-CN`、`en`、`ja`、`ko`、`fr`、`de`、`es` 时直接返回对应 BCP-47 标签。
  - 为 `auto` 或空时执行轻量规则检测（零外部 NLP 依赖）：
    1. 含平假名/片假名 -> `ja`
    2. 含谚文 -> `ko`
    3. 含汉字 -> `zh-CN`
    4. 含法/德/西典型字符（如 `ß`/`ä`/`ö`/`ü` -> `de`、`ñ`/`¿`/`¡` -> `es`、`ç`/`œ`/`ê`/`à`/`é` 结合高频词权重）-> 对应语种
    5. 其余默认兜底 -> `en`
- **桌面端（`apps/tauri-app/src-tauri/src/tts.rs`）**：
  - 引入轻量 `tts` crate（仅 `cfg(not(any(target_os = "android", target_os = "ios")))`），在专用线程或受互斥保护的控制器中管理 `Tts` 实例（避免跨线程 `Send` 问题，尤其 Windows COM/WinRT STA 与 Linux speech-dispatcher），提供 `tts_speak_system(text, lang)` 与 `tts_stop_system()`。
  - 播放完成状态：系统 TTS 后台回调或轮询 `is_speaking` 后通过 Tauri 事件通知前端复位（前端同时保留超时/取消安全兜底）。
  - AI 语音通过 `tokio::sync::watch` 或 `CancellationToken`（`tokio::sync::Notify` / `AtomicBool` + `AbortHandle`）保存于 `AppState`，调用 `tts_stop()` 或发起新请求时立即中止旧 HTTP 流。
  - 关窗销毁主 WebView、关闭贴图浮窗或退出应用时（`prepare_for_quit`）调用统一停播。
- **备选方案**：直接使用前端 `window.speechSynthesis`——已排除，Linux WebKitGTK 与部分 Android WebView 上普遍静音或语音列表为空。
- **Android 端**：
  - 主 App（`MainActivity.kt`）：在 `SnapTransAndroidBridge` 扩展 `speakSystemText(text, lang)`、`stopSystemSpeech()`、`isSystemSpeaking()`（或在完成时 `evaluateJavascript` 通知前端）。`TextToSpeech` 懒初始化，仅在用户首次点击朗读时创建，保持冷启动零开销；`onDestroy` 调用 `shutdown()`。
  - 划词浮窗（`ProcessTextActivity.kt`）：系统语音直接复用 `TextToSpeech`；AI 语音在现有后台 `Executors` 线程池调 `SnapTransClient.synthesizeSpeech(text)`，将返回 WAV 写入 `cacheDir` 临时文件并用 `MediaPlayer` 播放（或直接 `AudioTrack` 播放去掉 44 字节头后的 PCM），结束/替换/销毁时立即释放临时文件与播放器。
- **iOS 端**：
  - `ShareTranslateView.swift`：系统语音使用 `AVSpeechSynthesizer` + `AVSpeechUtterance`（设置 `voice = AVSpeechSynthesisVoice(language: bcp47)`）；AI 语音后台调用 `synthesizeSpeech` 并使用 `AVAudioPlayer(data:)` 内存直播 WAV（不落盘）。在 `onDisappear` 与关闭回调中调用停播并释放对象。
  - 主 App WebView（iOS）：优先提供原生 `AVSpeechSynthesizer` 兜底或在 `window.speechSynthesis` 可用且 `isIosPlatform()` 时调用（因 iOS WKWebView 内建 `speechSynthesis` 基于系统 `AVSpeechSynthesizer`，若实机验证静音键/后台限制需补原生 WKScriptMessageHandler，已在 Risks 中记录）。

### 6. 前端播放器复用、状态机与 UI 落位

- **抽离共用播放器**：将 `PcmAudioPlayer` 从 `apps/tauri-app/src/pages/voice/audioEngine.ts` 抽离至 `apps/tauri-app/src/utils/pcmAudioPlayer.ts`，`voice` 与 `tts` 共用同一份实现（并补充可选的 `onIdle` 回调，在最后一个缓冲节点播放结束时通知 store 将状态从 `playing` 切回 `idle`）。
- **全局单路互斥状态（`apps/tauri-app/src/stores/useTtsStore.ts`）**：
  - 状态：`activeId: string | null`、`status: 'idle' | 'loading' | 'playing'`。
  - 操作：`toggleSpeak(id, text, langHint)`、`stop()`。
  - 内部维护递增 `sessionSeq`：每次 `stop()` 或发起新请求递增序号，丢弃所有过期异步回调，彻底杜绝并发乱序与旧流串音。
  - 互斥联动：
    - `App.tsx` 导航页切换时调用 `useTtsStore.getState().stop()`。
    - `useVoiceTranslate.ts` 开始录音前调用 `useTtsStore.getState().stop()`。
    - `useScreenshotPin.ts` 关闭贴图前若 `activeId` 属于该贴图则调用 `stop()`。
    - 窗口 `beforeunload` / `visibilitychange` 触发安全停播。
- **4 大入口精确落位**：
  1. `TranslatePage`（原文底栏/顶栏操作位提供原文朗读按钮；右顶栏在非词典态提供译文朗读按钮；`DictionaryResult` 词典态在词头/音标行旁提供原文词条朗读按钮，并在每条 `ex` 行旁提供 `ex.source` 朗读按钮）。
  2. `HistoryPage`（每条卡片右侧操作组新增朗读图标，默认读 `item.sourceText`，与复制/删除/收藏并排，`stopPropagation()`）。
  3. `ScreenshotPinPage`（仅展开态每段译文旁在复制按钮旁新增朗读图标；纯 1:1 贴图态零改动）。
  4. `SettingsDialog`（新增「朗读语音」区块：朗读方式下拉 `system` / `ai`；选 `ai` 时展开「音色」下拉与缺密钥轻量提示）。
- **多窗口设置同步**：`save_settings` 后复用现有广播模式发出 `settings:tts-changed` 事件（含 `{ ttsEngine, ttsVoice }`），使已打开的贴图浮窗无需重开即可实时使用最新朗读配置。
- **音色与 UI 文案**：在 `apps/tauri-app/src/constants/languages.ts`（或相邻常量模块）定义 `TTS_ENGINE_CODES` 与 `TTS_VOICE_IDS`，通过 `i18next` 词典映射为中英文日常名称。

## Risks / Trade-offs

- **[Linux 桌面系统语音依赖差异]** → Linux 发行版可能未安装或未启动 `speech-dispatcher` 服务，导致 `tts` crate 初始化失败。缓解：按需懒初始化桌面 TTS 控制器，失败时返回本地化可读错误提示（建议检查系统语音服务或切换 AI 语音），不阻塞应用启动与翻译主流程。
- **[Windows `tts` crate 线程亲和性]** → Windows WinRT/SAPI 部分接口依赖消息泵或单线程上下文。缓解：桌面端 `tts.rs` 在独立后台线程持有 `tts::Tts` 实例并通过 `mpsc` 命令通道驱动播放与停止，避免主线程卡顿与 `Send` 约束冲突。
- **[AI 语音流式 SSE 事件细节差异]** → Gemini Interactions API SSE 返回的音频 chunk 可能在 `step.delta`（`delta.type == "audio"`）中出现不同字段层级或非预期错误结构。缓解：编写单元测试覆盖真实样本 JSON 与异常 payload，并在实现期先核验当前 `v1beta/interactions?alt=sse` 返回结构再联调播放。
- **[内存缓存占用]** → 连续朗读大量长段落可能推高常驻内存。缓解：严格限制缓存最多 24 条且总 PCM 字节不超过 8 MB（超出单条上限跳过缓存），桌面关窗时保留轻量缓存但退出进程即释放。
- **[Android `MediaPlayer` 播放短音频与临时文件清理]** → 部分 Android 版本对极短 WAV 的 `MediaPlayer` 准备有轻微开销且需防文件泄漏。缓解：使用固定单一缓存文件名 `snaptrans_tts_last.wav` 覆写播放（或直接 `AudioTrack` 播放去头 PCM），播放结束或销毁时释放并清理。
- **[iOS WKWebView `speechSynthesis` 受静音开关影响]** → iOS 主 App 内 WebView 若依赖 `speechSynthesis`，在实机拨动静音键时可能无声。缓解：在 `tasks.md` 预留 iOS 真机验收项，必要时通过 `AVAudioSession.playback` 类别配置与原生消息桥接补齐。
- **[FFI 签名变更]** → `FfiSettings` 新增两个字段属于签名增量变更。缓解：按项目现有脚本重新生成 UniFFI Kotlin/Swift 绑定，并同步更新 `ProcessTextActivity.kt` 与 `ShareTranslateView.swift`。

## Migration Plan

- **向后兼容**：SQLite `app_settings` 按键值对读取，老用户无需执行数据库迁移；缺失 `tts_engine` / `tts_voice` 时自动以 `system` / `Kore` 运行。
- **回滚策略**：如需临时回退，仅需移除前端朗读入口或将默认引擎保持为 `system`，不破坏已有翻译记录与设置数据。
