# Tasks

## 1. 核心库实时语音抽象与 Gemini Live 协议（`crates/snaptrans-core`）

- [ ] 1.1 在 `src/types.rs` 扩展 `TranslateMode::Voice`（存储值 `"voice"`）并在 `src/translator/mod.rs` 补全分支，同步在 `src/storage/mod.rs` 单测中覆盖 `Voice` 模式持久化，验证 `cargo test -p snaptrans-core` 通过
- [ ] 1.2 在 `Cargo.toml` 添加 `tokio-tungstenite`（`rustls-tls-webpki-roots`）依赖，新建 `src/voice/mod.rs` 定义 `VoiceTranslateConfig`、`VoiceTranslateEvent`、`VoiceCommand`、`VoiceSessionHandle` 与语言代码映射函数 `to_live_language_code`
- [ ] 1.3 新建 `src/voice/gemini_live.rs`，实现基于 `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent` 的 `GeminiLiveTranslator`（首帧 `setup`、16kHz PCM base64 上行、`audioStreamEnd` 与优雅关连），以及纯函数 `parse_server_message` 单元测试（覆盖双语转写并存、音频提取、`turnComplete`、`interrupted`、`goAway`），验证 `cargo test -p snaptrans-core` 全部通过

## 2. Tauri 后端单实例语音会话管理（`apps/tauri-app/src-tauri`）

- [ ] 2.1 在 `src/lib.rs` 为 `AppState` 增加单实例 `active_voice: tokio::sync::Mutex<Option<VoiceSessionHandle>>`，实现 `start_voice_session`（先关旧会话再建新会话，通过 Tauri `Channel<VoiceTranslateEvent>` 回传）、`push_voice_audio`（接收二进制 PCM 字节）、`stop_voice_session`（发 `AudioStreamEnd` 并优雅关闭）及 `save_voice_history`（归档为 `voice` 模式并返回 `history_id`），验证 `cargo check --workspace` 通过

## 3. 前端「语音」页面、音频引擎与历史适配（`apps/tauri-app/src`）

- [ ] 3.1 扩展 `src/types/translate.ts`（`TranslateMode` 增加 `'voice'` 及 `VoiceTranslateEvent` / `VoiceTranscriptItem`）、`src/constants/languages.ts`（增加 `voice: '语音'`）与 `src/services/translateService.ts`（封装语音会话 IPC），确认 `pnpm exec tsc --noEmit` 通过
- [ ] 3.2 新建 `src/pages/voice/audioEngine.ts`，实现五端通用的 `VoiceRecorder`（Web Audio `AudioWorklet` + 回声消除/降噪，16kHz Int16 LE 单声道 PCM ~100ms 分块输出 + 实时 RMS 音量回调）与 `PcmAudioPlayer`（24kHz PCM 队列播放 + `clear()` 立即打断静音）
- [ ] 3.3 新建 `src/pages/voice/WaveformCanvas.tsx` 轻量 Canvas 实时声波柱组件（直接读取 ref 音量值渲染 60fps，零 React 高频重渲染）
- [ ] 3.4 新建 `src/pages/voice/useVoiceTranslate.ts` 与 `src/pages/voice/index.tsx`：实现目标语言选择、默认关闭的「播报译文」开关、大号圆形录音/停止按钮、实时声波、按轮次自动滚动的双语字幕流、未填 Key / 麦克风权限拒绝 / 连接断开可恢复提示、复制全部、星标收藏、以及切页/卸载自动停止释放资源，并在 `src/App.tsx` 主导航加入「语音」标签，验证 `pnpm exec tsc --noEmit` 通过

## 4. 集成验证与文档同步

- [ ] 4.1 运行 `cargo test --workspace`、`cargo check --workspace` 与 `pnpm exec tsc --noEmit`，确认全部单测通过且零编译/类型错误
- [ ] 4.2 桌面端启动联调（由用户执行 `pnpm tauri dev`）：实测麦克风录音实时双语字幕、开启/关闭译文语音播报（含打断清空）、停止归档到历史记录「语音」标签及收藏、切页停止释放麦克风
- [ ] 4.3 更新根目录 `README.md` 进度清单与目录结构

## Workflow follow-up

- 验证通过后运行 `openspec archive realtime-voice-translate` 同步 delta spec 至 `openspec/specs/` 并归档变更。
