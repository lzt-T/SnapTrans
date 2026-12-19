import type { ThemeMode, TranslateMode } from '@/types/translate';

/** 语言选项定义 */
export interface LanguageOption {
  code: string;
  label: string;
}

/** 支持的源语言列表（含自动检测） */
export const SOURCE_LANGUAGES: LanguageOption[] = [
  { code: 'auto', label: '自动检测' },
  { code: 'zh-CN', label: '简体中文' },
  { code: 'en', label: '英语' },
  { code: 'ja', label: '日语' },
  { code: 'ko', label: '韩语' },
  { code: 'fr', label: '法语' },
  { code: 'de', label: '德语' },
  { code: 'es', label: '西班牙语' },
];

/** 支持的目标语言列表 */
export const TARGET_LANGUAGES: LanguageOption[] = SOURCE_LANGUAGES.filter(
  (lang) => lang.code !== 'auto',
);

/** 语言代码到展示名称的映射表 */
export const LANGUAGE_LABEL_MAP: Record<string, string> = Object.fromEntries(
  SOURCE_LANGUAGES.map((item) => [item.code, item.label]),
);

/** 翻译模式文案映射表 */
export const MODE_LABEL_MAP: Record<TranslateMode, string> = {
  auto: '智能',
  word: '词典',
  sentence: '句子',
  screenshot: '截图',
  voice: '语音',
};

/** 翻译模式切换选项 */
export const TRANSLATE_MODES: Array<{ value: TranslateMode; label: string }> = [
  { value: 'auto', label: '智能' },
  { value: 'word', label: '词典' },
  { value: 'sentence', label: '句子' },
];

/** 推荐的 Gemini 模型选项 */
export interface GeminiModelOption {
  id: string;
  name: string;
  description: string;
}

export const GEMINI_MODELS: GeminiModelOption[] = [
  {
    id: 'gemini-4-hydrogen',
    name: '均衡首选',
    description: '译文自然准确，兼顾响应速度与日常成本',
  },
  {
    id: 'gemini-3.5-flash-lite',
    name: '极速轻量',
    description: '出词飞快，适合高频查词与短句翻译',
  },
  {
    id: 'gemini-4-neon',
    name: '深度精译',
    description: '语境理解更细腻，适合长难句与专业表达',
  },
];

/** 外观主题选项 */
export const THEME_OPTIONS: Array<{ value: ThemeMode; label: string }> = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];
