/** 翻译模式：自动识别、词典释义或整句翻译 */
export type TranslateMode = 'auto' | 'word' | 'sentence';

/** 主题偏好 */
export type ThemeMode = 'system' | 'light' | 'dark';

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
  | { type: 'completed'; full_text: string; history_id: number }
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
}
