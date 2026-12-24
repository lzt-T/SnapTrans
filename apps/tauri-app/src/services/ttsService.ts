import { Channel, invoke } from '@tauri-apps/api/core';
import type { TtsStreamEvent, TtsVoiceId } from '@/types/translate';

/** 桌面端系统语音播报结束事件名（与 Rust `src-tauri/src/tts.rs` 对齐） */
export const EVENT_TTS_SYSTEM_FINISHED = 'tts:system-finished';
/** 朗读设置跨窗口同步事件名 */
export const EVENT_SETTINGS_TTS_CHANGED = 'settings:tts-changed';

/** Android 原生系统 TTS 完成自定义 DOM 事件名 */
export const EVENT_ANDROID_TTS_DONE = 'snaptrans-android-tts-done';

export interface TtsSettingsChangedPayload {
  ttsEngine: string;
  ttsVoice: string;
}

export interface SystemTtsFinishedPayload {
  sessionId: number;
}

/** 发起 AI 语音流式合成，通过 Tauri Channel 推送 24kHz PCM 音频块 */
export async function streamAiTts(
  text: string,
  voice: TtsVoiceId,
  onEvent: (event: TtsStreamEvent) => void,
): Promise<void> {
  const channel = new Channel<TtsStreamEvent>();
  channel.onmessage = onEvent;
  await invoke('tts_speak_ai_stream', {
    text,
    voice,
    onEvent: channel,
  });
}

/** 调用桌面端原生系统语音朗读 */
export function speakDesktopSystemTts(
  text: string,
  langHint: string,
  sessionId: number,
): Promise<void> {
  return invoke('tts_speak_system', {
    text,
    langHint,
    sessionId,
  });
}

/** 停止后端全部在途朗读（AI 流式合成与桌面系统语音） */
export function stopBackendTts(): Promise<void> {
  return invoke('tts_stop');
}

/** 复用 Rust 核心轻量语种检测，将 `auto` 转为有效 BCP-47 语种标签 */
export function detectSpeechLanguage(text: string, langHint: string): Promise<string> {
  return invoke<string>('detect_speech_language', {
    text,
    langHint,
  });
}
