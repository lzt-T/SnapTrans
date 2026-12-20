import { create } from 'zustand';
import { applyLanguage } from '@/i18n';
import { getSettings, saveSettings } from '@/services/translateService';
import type { AppSettings, ThemeMode } from '@/types/translate';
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
  shortcutScreenshot: 'F2',
  shortcutToggleMain: 'Alt+Q',
  autoCheckUpdates: true,
  ignoredUpdateVersion: '',
};

interface SettingsState {
  settings: AppSettings;
  loaded: boolean;
  loadSettings: () => Promise<void>;
  updateSettings: (next: AppSettings) => Promise<string[]>;
}

/** 管理跨页面共享的应用设置与主题状态 */
export const useSettingsStore = create<SettingsState>((set) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,

  loadSettings: async () => {
    try {
      const loaded = await getSettings();
      applyTheme(loaded.theme);
      applyLanguage(loaded.language);
      set({ settings: loaded, loaded: true });
    } catch {
      applyTheme(DEFAULT_SETTINGS.theme);
      set({ loaded: true });
    }
  },

  updateSettings: async (next: AppSettings) => {
    const warnings = await saveSettings(next);
    applyTheme(next.theme);
    applyLanguage(next.language);
    set({ settings: next, loaded: true });
    return warnings;
  },
}));
