/** 同步判断当前是否运行在移动平台（Android / iOS / iPadOS），避免异步探测导致首帧按钮闪烁 */
export function isMobilePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return true;
  // 兼容 iPadOS 13+ 默认伪装为 Macintosh 的桌面级 User-Agent
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

/** 判断当前桌面环境是否为 macOS，用于展示对应的快捷键文案 */
export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac/i.test(navigator.platform || navigator.userAgent || '');
}

/** 获取当前平台的翻译提交快捷键展示文本 */
export function getSubmitShortcutLabel(): string {
  return isMacPlatform() ? '⌘↩' : 'Ctrl+Enter';
}
