import { listen } from '@tauri-apps/api/event';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { en } from '@/i18n/locales/en';
import { zhCN } from '@/i18n/locales/zh-CN';

/** 界面语言偏好选项 */
export type AppLanguage = 'system' | 'zh-CN' | 'en';

/** 解析后的实际生效语言 */
export type ResolvedLocale = 'zh-CN' | 'en';

/** 后端广播的语言变更事件名称 */
export const EVENT_SETTINGS_LANGUAGE_CHANGED = 'settings:language-changed';

/** 按语言标签解析为有效语言：以 `zh` 开头（忽略大小写）归为简体中文，其余回退为英文 */
export function resolveLocaleFromTag(tag: string | null | undefined): ResolvedLocale {
  const raw = (tag ?? '').trim().toLowerCase();
  if (raw === 'zh' || raw.startsWith('zh-') || raw.startsWith('zh_')) {
    return 'zh-CN';
  }
  return 'en';
}

/** 读取浏览器/WebView 的系统语言标签 */
function detectSystemTag(): string {
  if (typeof navigator === 'undefined') return 'en';
  return navigator.languages?.[0] ?? navigator.language ?? 'en';
}

/** 将界面语言偏好（`system` / `zh-CN` / `en`）解析为实际生效语言 */
export function resolveLocale(pref: string | null | undefined): ResolvedLocale {
  const normalized = (pref ?? '').trim();
  if (normalized === 'zh-CN' || normalized === 'en') {
    return normalized;
  }
  return resolveLocaleFromTag(detectSystemTag());
}

/** 推导启动首帧语言：优先使用子窗口 URL 预传的 `?lang=`，避免首帧闪烁 */
export function getInitialLocale(): ResolvedLocale {
  if (typeof window !== 'undefined') {
    const paramLang = new URLSearchParams(window.location.search).get('lang');
    if (paramLang === 'zh-CN' || paramLang === 'en') {
      return paramLang;
    }
  }
  return resolveLocaleFromTag(detectSystemTag());
}

/** 同步 `<html lang>` 属性 */
function syncDocumentLang(locale: ResolvedLocale): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
}

/** 获取当前已生效的界面语言 */
export function getCurrentLocale(): ResolvedLocale {
  return i18next.language === 'zh-CN' ? 'zh-CN' : 'en';
}

/** 切换并同步应用语言偏好到 i18next 与 `<html lang>` */
export function applyLanguage(pref: string | null | undefined): ResolvedLocale {
  const resolved = resolveLocale(pref);
  syncDocumentLang(resolved);
  if (i18next.language !== resolved) {
    void i18next.changeLanguage(resolved);
  }
  return resolved;
}

const initialLocale = getInitialLocale();
syncDocumentLang(initialLocale);

void i18next.use(initReactI18next).init({
  resources: {
    'zh-CN': { translation: zhCN },
    en: { translation: en },
  },
  lng: initialLocale,
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
});

/** 监听后端广播的 `settings:language-changed` 事件，使多个已打开窗口实时同步语言 */
export function initLanguageSync(): () => void {
  let disposed = false;
  let unlisten: (() => void) | null = null;

  void listen<string>(EVENT_SETTINGS_LANGUAGE_CHANGED, (event) => {
    if (disposed) return;
    if (event.payload === 'zh-CN' || event.payload === 'en') {
      applyLanguage(event.payload);
    }
  })
    .then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    })
    .catch(() => {
      // 浏览器预览或无 Tauri 环境静默降级
    });

  return () => {
    disposed = true;
    unlisten?.();
  };
}

export default i18next;
