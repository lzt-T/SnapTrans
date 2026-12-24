import { create } from 'zustand';
import { applyLanguage } from '@/i18n';
import { getSettings, saveSettings } from '@/services/translateService';
import type { AppSettings, ThemeMode, TtsEngine, TtsVoiceId } from '@/types/translate';
import { TTS_VOICE_IDS } from '@/constants/languages';
import { syncNativeSystemBarTheme } from '@/utils/platform';

/** 将主题模式同步到根节点 class，驱动 Tailwind dark 变体 */
export function applyTheme(theme: ThemeMode): void {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const shouldUseDark = theme === 'dark' || (theme === 'system' && prefersDark);
  document.documentElement.classList.toggle('dark', shouldUseDark);
  syncNativeSystemBarTheme(shouldUseDark);
}

/** 全局默认设置 */
const DEFAULT_SETTINGS: AppSettings = {
  geminiApiKey: '',
  geminiModel: 'gemini-4-hydrogen',
  defaultSourceLang: 'auto',
  defaultTargetLang: 'zh-CN',
  theme: 'system',
  language: 'system',
  ttsEngine: 'system',
  ttsVoice: 'Kore',
  shortcutScreenshot: 'F2',
  shortcutToggleMain: 'Alt+Q',
  autoCheckUpdates: true,
  ignoredUpdateVersion: '',
};

/** 规范化朗读引擎偏好，防御旧数据缺省或异常值 */
export function normalizeTtsEngine(value?: string): TtsEngine {
  return value === 'ai' ? 'ai' : 'system';
}

/** 规范化 AI 朗读音色标识，防御旧数据缺省或异常值 */
export function normalizeTtsVoice(value?: string): TtsVoiceId {
  return TTS_VOICE_IDS.includes(value as TtsVoiceId) ? (value as TtsVoiceId) : 'Kore';
}

interface SettingsState {
  settings: AppSettings;
  loaded: boolean;
  loadSettings: () => Promise<void>;
  updateSettings: (next: AppSettings) => Promise<string[]>;
  patchTtsSettings: (ttsEngine: TtsEngine, ttsVoice: TtsVoiceId) => void;
}

/** 管理跨页面共享的应用设置与主题状态 */
export const useSettingsStore = create<SettingsState>((set) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,

  loadSettings: async () => {
    try {
      const raw = await getSettings();
      const loaded: AppSettings = {
        ...DEFAULT_SETTINGS,
        ...raw,
        ttsEngine: normalizeTtsEngine(raw.ttsEngine),
        ttsVoice: normalizeTtsVoice(raw.ttsVoice),
      };
      applyTheme(loaded.theme);
      applyLanguage(loaded.language);
      set({ settings: loaded, loaded: true });
    } catch {
      applyTheme(DEFAULT_SETTINGS.theme);
      set({ loaded: true });
    }
  },

  updateSettings: async (next: AppSettings) => {
    const normalized: AppSettings = {
      ...next,
      ttsEngine: normalizeTtsEngine(next.ttsEngine),
      ttsVoice: normalizeTtsVoice(next.ttsVoice),
    };
    const warnings = await saveSettings(normalized);
    applyTheme(normalized.theme);
    applyLanguage(normalized.language);
    set({ settings: normalized, loaded: true });
    return warnings;
  },

  patchTtsSettings: (ttsEngine: TtsEngine, ttsVoice: TtsVoiceId) => {
    set((state) => ({
      settings: {
        ...state.settings,
        ttsEngine: normalizeTtsEngine(ttsEngine),
        ttsVoice: normalizeTtsVoice(ttsVoice),
      },
    }));
  },
}));
