# Design

## Context

SnapTrans 已完成词句流式翻译（Phase 0–1）与桌面截图翻译（Phase 2，已归档），共享核心 `crates/snaptrans-core` 已使用 `tokio`、`reqwest`（`rustls`）与 `rusqlite`（bundled）。动机与范围见 [proposal.md](proposal.md)，可验证行为契约见 `specs/realtime-voice-translate/spec.md`。

## Goals / Non-Goals

**Goals:**
- 在 `snaptrans-core` 建立模型无关的实时语音翻译抽象，首版通过 `tokio-tungstenite` 对接 `gemini-4-live-translate` `v1beta` Raw WebSocket。
- 通过前端 Web Audio API（`AudioWorklet`）实现五端通用的 16kHz PCM16 采集与 24kHz 可选同声播报，不引入原生音频驱动编译负担。
- 严格防止会话泄漏与 120s 空闲超时挂起，做到待机零后台音频与网络占用。

**Non-Goals:**
- 本次不实现 `sherpa-onnx` 离线推理、系统内录或说话人分离。
- 本次不实现移动端锁屏后台常驻录音。

## Decisions

### 1. 模型无关实时语音抽象（`crates/snaptrans-core/src/voice/`）
- **决策**：定义统一配置与事件流：
  - `VoiceTranslateConfig { target_lang: String, voice_name: Option<String> }`
  - `VoiceTranslateEvent`（`#[serde(tag = "type", rename_all = "camelCase")]`）：
    - `Connected`
    - `InputTranscript { text: String }`
    - `OutputTranscript { text: String }`
    - `OutputAudio { pcm_base64: String, sample_rate: u32 }`
    - `TurnComplete`
    - `Interrupted`
    - `Error { message: String }`
    - `Closed { reason: String }`
  - `VoiceCommand`：`AudioChunk(Vec<u8>)`、`AudioStreamEnd`、`Stop`
  - `VoiceSessionHandle`：持有 `tokio::sync::mpsc::Sender<VoiceCommand>` 与 `abort` 语义的关闭方法，外部无需感知 WebSocket 协议细节。
- **理由**：后续接入阿里云 FunASR / Deepgram / `sherpa-onnx` 时只需实现另一条生产者向同一 `VoiceTranslateEvent` 通道推送事件，UI 零改动。

### 2. Gemini Live Translate Raw WebSocket 协议（`voice/gemini_live.rs`）
- **决策**：使用 `tokio-tungstenite = { version = "0.24", features = ["rustls-tls-webpki-roots"] }`（零 OpenSSL 依赖，兼容 Win/Mac/Linux/Android/iOS）：
  - 连接地址：`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent`
  - 鉴权请求头：`x-goog-api-key: <api_key>`
  - 连接成功后首帧发送 `setup` JSON：
    ```json
    {
      "setup": {
        "model": "models/gemini-4-live-translate",
        "generationConfig": {
          "responseModalities": ["AUDIO"],
          "translationConfig": {
            "targetLanguageCode": "<lang>",
            "echoTargetLanguage": false
          }
        },
        "inputAudioTranscription": {},
        "outputAudioTranscription": {}
      }
    }
    ```
  - 音频上行：将收到的 16kHz PCM16 字节（每次约 100ms / 3200 bytes）编码为 base64 后发送：
    `{ "realtimeInput": { "audio": { "data": "<b64>", "mimeType": "audio/pcm;rate=16000" } } }`
  - 停止时发送 `{ "realtimeInput": { "audioStreamEnd": true } }`，短暂 flush 后主动关闭 WebSocket，避免触及 120s 空闲超时计费。
  - 服务端消息解析（提取纯函数 `parse_server_message(raw: &str) -> Vec<VoiceTranslateEvent>`）：同时处理单个 `serverContent` 内可能并存的 `inputTranscription`、`outputTranscription`、`modelTurn.parts[].inlineData`、`turnComplete`、`interrupted` 以及顶层 `goAway` 信号。
- **备选方案与取舍**：
  - *前端直连 Gemini WebSocket*：会在 WebView 里暴露 API Key 且不利于以后复用 Rust `snaptrans-core` 和 `sherpa-onnx`；统一经 Rust 会话层转发更安全且五端一致。

### 3. 五端通用 Web Audio 采集与 24kHz 播放引擎
- **决策**：在 `src/pages/voice/audioEngine.ts` 封装两个独立轻量工具：
  - **采集器 `VoiceRecorder`**：
    - `navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })`；
    - 通过内联 Blob URL 注册 `AudioWorkletProcessor`（并在极少数不支持环境下回退 `ScriptProcessorNode`），按线性插值实时重采样至 **16kHz Int16 LE 单声道 PCM**，约每 `100ms`（1600 采样点 / 3200 字节）触发 `onChunk(Uint8Array)`；
    - 本地实时计算 RMS 音量写入 `onLevel(0..1)`，直接驱动 `<canvas>` 声波柱 `requestAnimationFrame`，**零 React 高频重渲染**。
  - **播报器 `PcmAudioPlayer`**：
    - 按需创建 `AudioContext({ sampleRate: 24000 })`，将收到的 base64 Int16 PCM 转为 Float32 `AudioBuffer` 并基于 `nextPlayTime` 队列无缝衔接播放；
    - 调用 `clear()` 时立即停止全部已排队的 `AudioBufferSourceNode` 并重置播放时钟。
- **传输优化**：前端通过 `invoke('push_voice_audio', { pcm: Array.from(chunk) })` 或直接传 `Uint8Array`（Tauri v2 原生支持二进制请求参数 `tauri::ipc::Request` / `Vec<u8>`）发往 Rust，减少序列化开销。

### 4. 单实例会话生命周期与数据归档
- **决策**：
  - `AppState` 维护 `active_voice: tokio::sync::Mutex<Option<VoiceSessionHandle>>`；
  - `start_voice_session` 启动前若已有活跃会话则先发送 `Stop` 并等待关闭释放；
  - `TranslateMode` 扩展 `Voice`（持久化值 `"voice"`），复用现有 `translate_history` 表；停止录音且产生有效字幕时，由后端/前端统一写入一条汇总历史记录并返回 `history_id` 供收藏。

## Risks / Trade-offs

- **[无耳机开启播报产生回声自激]** → 「播报译文」默认关闭，开启时附带轻量提示“建议佩戴耳机”。
- **[120s 空闲超时断开（WS 1008）]** → 停止/切页立即主动发 `audioStreamEnd` 并关闭连接；意外断开时向前端推送清晰中文原因并自动复位录音状态。
- **[语言代码映射差异]** → 在 `voice/mod.rs` 提供 `to_bcp47_lang` 映射（如 `"zh-CN" -> "zh"` 或 `"zh-CN"`、`"en" -> "en"`、`"ja" -> "ja"` 等），确保符合 Gemini Live Translate 支持列表。
- **[`tokio-tungstenite` 需与现有 `rustls` 版本兼容]** → 实施时确认 cargo dependency tree 编译通过，必要时使用 `rustls-tls-webpki-roots` 并检查 feature 对齐。
