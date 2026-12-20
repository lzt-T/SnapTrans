/** 同步判断当前是否运行在移动平台（Android / iOS / iPadOS），避免异步探测导致首帧按钮闪烁 */
export function isMobilePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return true;
  // 兼容 iPadOS 13+ 默认伪装为 Macintosh 的桌面级 User-Agent
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}
