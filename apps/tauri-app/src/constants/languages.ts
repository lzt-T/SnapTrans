import i18n from '@/i18n';
import type {
  AppLanguage,
  ThemeMode,
  TranslateMode,
  TtsEngine,
  TtsVoiceId,
} from '@/types/translate';

/** 语言选项定义 */
export interface LanguageOption {
  code: string;
  label: string;
}

/** 支持的源语言代码（含自动检测） */
export const SOURCE_LANGUAGE_CODES = [
  'auto',
  'zh-CN',
  'en',
  'ja',
  'ko',
  'fr',
  'de',
  'es',
] as const;

export type SupportedLanguageCode = (typeof SOURCE_LANGUAGE_CODES)[number];

/** 支持的目标语言代码（不含自动检测） */
export const TARGET_LANGUAGE_CODES = SOURCE_LANGUAGE_CODES.filter(
  (code): code is Exclude<SupportedLanguageCode, 'auto'> => code !== 'auto',
);

/** 翻译模式切换顺序 */
export const TRANSLATE_MODE_CODES: TranslateMode[] = ['auto', 'word', 'sentence'];

/** 推荐的 Gemini 模型 ID 列表 */
export const GEMINI_MODEL_IDS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-4-neon',
] as const;

export type SupportedModelId = (typeof GEMINI_MODEL_IDS)[number];

/** 外观主题选项值 */
export const THEME_OPTION_CODES: ThemeMode[] = ['system', 'light', 'dark'];

/** 界面语言偏好选项值 */
export const LANGUAGE_PREFERENCE_CODES: AppLanguage[] = ['system', 'zh-CN', 'en'];

/** 朗读引擎选项值 */
export const TTS_ENGINE_CODES: TtsEngine[] = ['system', 'ai'];

/** 精选 AI 朗读音色 ID 列表 */
export const TTS_VOICE_IDS: readonly TtsVoiceId[] = [
  'Kore',
  'Zephyr',
  'Puck',
  'Charon',
  'Sulafat',
] as const;

/** 按当前界面语言解析语种展示名称 */
export function getLanguageLabel(code: string): string {
  const key = `languages.${code}`;
  return i18n.exists(key) ? i18n.t(key as `languages.${SupportedLanguageCode}`) : code;
}

/** 按当前界面语言获取源语言列表（含自动检测） */
export function getSourceLanguages(): LanguageOption[] {
  return SOURCE_LANGUAGE_CODES.map((code) => ({
    code,
    label: i18n.t(`languages.${code}`),
  }));
}

/** 按当前界面语言获取目标语言列表 */
export function getTargetLanguages(): LanguageOption[] {
  return TARGET_LANGUAGE_CODES.map((code) => ({
    code,
    label: i18n.t(`languages.${code}`),
  }));
}

/** 按当前界面语言解析翻译模式标签 */
export function getModeLabel(mode: TranslateMode): string {
  return i18n.t(`modes.${mode}`);
}

/** 按当前界面语言获取翻译模式切换选项 */
export function getTranslateModes(): Array<{ value: TranslateMode; label: string }> {
  return TRANSLATE_MODE_CODES.map((value) => ({
    value,
    label: i18n.t(`modes.${value}`),
  }));
}

/** 推荐的 Gemini 模型选项 */
export interface GeminiModelOption {
  id: SupportedModelId;
  name: string;
  description: string;
}

/** 按当前界面语言获取推荐 Gemini 模型列表 */
export function getGeminiModels(): GeminiModelOption[] {
  return GEMINI_MODEL_IDS.map((id) => ({
    id,
    name: i18n.t(`models.${id}.name`),
    description: i18n.t(`models.${id}.description`),
  }));
}

/** 按当前界面语言获取外观主题选项 */
export function getThemeOptions(): Array<{ value: ThemeMode; label: string }> {
  return THEME_OPTION_CODES.map((value) => ({
    value,
    label: i18n.t(`settings.themeOptions.${value}`),
  }));
}

/** 按当前界面语言获取界面语言偏好选项 */
export function getLanguagePreferenceOptions(): Array<{ value: AppLanguage; label: string }> {
  return LANGUAGE_PREFERENCE_CODES.map((value) => ({
    value,
    label: i18n.t(`settings.languageOptions.${value}`),
  }));
}

/** 按当前界面语言获取朗读方式选项 */
export function getTtsEngineOptions(): Array<{ value: TtsEngine; label: string }> {
  return TTS_ENGINE_CODES.map((value) => ({
    value,
    label: i18n.t(`tts.engines.${value}`),
  }));
}

/** 精选 AI 朗读音色选项 */
export interface TtsVoiceOption {
  id: TtsVoiceId;
  name: string;
  description: string;
}

/** 按当前界面语言获取精选 AI 朗读音色列表 */
export function getTtsVoiceOptions(): TtsVoiceOption[] {
  return TTS_VOICE_IDS.map((id) => ({
    id,
    name: i18n.t(`tts.voices.${id}.name`),
    description: i18n.t(`tts.voices.${id}.description`),
  }));
}
