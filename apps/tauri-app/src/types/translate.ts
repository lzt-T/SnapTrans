/** 翻译模式：自动识别、词典释义、整句翻译、截图翻译或实时语音翻译 */
export type TranslateMode = 'auto' | 'word' | 'sentence' | 'screenshot' | 'voice';

/** 界面语言偏好 */
export type AppLanguage = 'system' | 'zh-CN' | 'en';

/** 主题偏好 */
export type ThemeMode = 'system' | 'light' | 'dark';

/** 朗读引擎偏好：系统原生语音或 AI 语音（复用 Gemini Key） */
export type TtsEngine = 'system' | 'ai';

/** 精选 AI 朗读音色标识 */
export type TtsVoiceId = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Sulafat';

/** Rust 端通过 Tauri Channel 推送的 AI 语音流式事件 */
export type TtsStreamEvent =
  | { type: 'audioChunk'; pcm_base64: string; sample_rate: number }
  | { type: 'completed' }
  | { type: 'error'; code: string | null; message: string };

/** 翻译请求参数 */
export interface TranslateRequest {
  text: string;
  sourceLang: string;
  targetLang: string;
  mode: TranslateMode;
}

/** Rust 端通过 Tauri Channel 推送的流式事件 */
export type TranslateStreamEvent =
  | { type: 'started'; resolved_mode: TranslateMode }
  | { type: 'delta'; text: string }
  | { type: 'completed'; full_text: string; history_id: number; is_favorite?: boolean }
  | { type: 'error'; message: string };

/** 翻译历史与生词本记录 */
export interface HistoryRecord {
  id: number;
  sourceText: string;
  translatedText: string;
  sourceLang: string;
  targetLang: string;
  mode: TranslateMode;
  model: string;
  isFavorite: boolean;
  createdAt: string;
}

/** 应用设置 */
export interface AppSettings {
  geminiApiKey: string;
  geminiModel: string;
  defaultSourceLang: string;
  defaultTargetLang: string;
  theme: ThemeMode;
  language: AppLanguage;
  ttsEngine: TtsEngine;
  ttsVoice: TtsVoiceId;
  shortcutScreenshot: string;
  shortcutToggleMain: string;
  autoCheckUpdates: boolean;
  ignoredUpdateVersion: string;
}

/** 归一化矩形坐标（0–1000） */
export interface NormalizedRect {
  yMin: number;
  xMin: number;
  yMax: number;
  xMax: number;
}

/** 段落级截图翻译结果块 */
export interface TranslatedBlock {
  bbox: NormalizedRect | null;
  source: string;
  translation: string;
  lineCount: number;
  isHeading: boolean;
}

/** 截图翻译返回结果 */
export interface ScreenshotTranslateResult {
  blocks: TranslatedBlock[];
  model: string;
  historyId: number | null;
  isFavorite?: boolean;
}

/** 相对比例裁剪框（各分量 0–1） */
export interface CropRatio {
  rx: number;
  ry: number;
  rw: number;
  rh: number;
}

/** 实时语音翻译事件（来自 Rust 端 Tauri Channel） */
export type VoiceTranslateEvent =
  | { type: 'connected' }
  | { type: 'inputTranscript'; text: string }
  | { type: 'outputTranscript'; text: string }
  | { type: 'outputAudio'; pcm_base64: string; sample_rate: number }
  | { type: 'turnComplete' }
  | { type: 'interrupted' }
  | { type: 'error'; message: string }
  | { type: 'closed'; reason: string };

/** 单轮双语字幕条目 */
export interface VoiceTranscriptItem {
  id: number;
  source: string;
  translation: string;
  finalized: boolean;
}
