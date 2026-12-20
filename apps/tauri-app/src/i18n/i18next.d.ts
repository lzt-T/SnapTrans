import 'i18next';
import type { zhCN } from '@/i18n/locales/zh-CN';

/** 扩展 i18next 默认资源类型以获得键名自动补全与静态校验 */
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: {
      translation: typeof zhCN;
    };
  }
}
