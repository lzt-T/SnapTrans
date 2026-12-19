# Proposal

## Why

SnapTrans 已完成词句流式翻译（Phase 0–1）与桌面截图翻译（Phase 2），下一步补齐「实时录音翻译」核心能力，让用户在桌面端与移动端均可一键开启麦克风采集、观看低延迟双语滚动字幕，并按需开启同声语音播报，同时保持待机零音频/网络占用与模型无关的可扩展架构。

## What Changes

- **模型无关的实时语音翻译抽象（`snaptrans-core`）**：
  - 新增 `voice` 模块，定义 `VoiceTranslateConfig`、`VoiceTranslateEvent` 实时事件流与会话控制句柄。
  - 首版实现 `GeminiLiveTranslator`，通过 WebSocket（`tokio-tungstenite` + `rustls`）对接 `gemini-4-live-translate` `v1beta` `BidiGenerateContent` 接口，输入 16kHz PCM16 音频并实时输出原文转写、译文转写与可选 24kHz 译文语音。
  - 扩展 `TranslateMode::Voice`（持久化值 `"voice"`），复用现有 SQLite `translate_history` 表。
- **Tauri 后端全双工会话管理（`src-tauri`）**：
  - 新增单实例活跃语音会话管理（启动新会话前自动关闭旧会话，杜绝并发泄漏与 120 秒空闲超时挂起）。
  - 暴露启动会话、二进制 PCM 音频帧推流、停止会话（发送 `audioStreamEnd` 并优雅关闭上游 WebSocket）命令，通过 Tauri `Channel` 实时回传字幕与音频事件。
- **前端「语音」主导航页（`apps/tauri-app/src`）**：
  - 顶部主导航新增「语音」标签（翻译 / 语音 / 记录）。
  - 基于 Web Audio API（`AudioWorklet` + 回声消除/降噪）实现五端通用的 16kHz 16-bit LE 单声道 PCM 采集与轻量 Canvas 实时声波柱（不触发 React 高频重渲染）。
  - 按对话轮次自动滚动展示双语字幕（区分说话中状态与已完成句），默认关闭且可随时切换的 24kHz 同声语音播报队列。
  - 停止录音后自动将有效字幕汇总写入历史记录并支持复制与生词本收藏；历史页自动显示「语音」标签。

### Out of Scope

- 本地离线语音识别模型（`sherpa-onnx`）推理与模型包管理。
- 桌面系统内录（Loopback 音频捕获，用于会议/视频无麦克风字幕）。
- 多说话人分离（Diarization）与声纹识别。
- 移动端锁屏后台常驻录音。

## Capabilities

### New Capabilities
- `realtime-voice-translate`: 覆盖跨端麦克风 16kHz PCM 采集与声波可视化、低延迟双语实时字幕、可选同声语音播报、优雅收尾防泄漏以及会话历史归档。

### Modified Capabilities
- （无，既有 `desktop-tray-and-hotkeys` 与 `screenshot-capture-and-translate` 行为不变。）

## Impact

- **Rust 核心层（`crates/snaptrans-core`）**：新增 `tokio-tungstenite`（`rustls-tls-webpki-roots`）与 `base64` 依赖；新增 `src/voice/` 模块与解析单元测试；`TranslateMode` 新增 `Voice`。
- **Tauri 2 后端壳（`apps/tauri-app/src-tauri`）**：`AppState` 增加单实例 `active_voice` 句柄；新增 `start_voice_session`、`push_voice_audio`、`stop_voice_session` 命令。
- **前端 UI（`apps/tauri-app/src`）**：新增 `src/pages/voice/`（Web Audio 采集/播报引擎、Canvas 声波、双语字幕页与 Hook）；更新 `App.tsx` 主导航与 `constants/languages.ts` 模式标签。
- **数据存储**：复用现有 SQLite `translate_history` 表，无需表结构迁移。
