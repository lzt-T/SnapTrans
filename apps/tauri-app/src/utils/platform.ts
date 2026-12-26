/** Android 原生 WebView 注入桥接接口 */
interface SnapTransAndroidBridge {
  setSystemBarTheme?: (isDark: boolean) => void;
  readClipboardText?: () => string;
  shareText?: (title: string, content: string) => void;
  speakSystemText?: (text: string, lang: string, sessionId: string) => void;
  stopSystemSpeech?: () => void;
  isFloatingBubbleSupported?: () => boolean;
  hasOverlayPermission?: () => boolean;
  openOverlayPermissionSettings?: () => void;
  isFloatingBubbleRunning?: () => boolean;
  setFloatingBubbleEnabled?: (enabled: boolean) => boolean;
}

/** Android 跨应用翻译悬浮球运行与权限状态 */
export interface AndroidFloatingBubbleState {
  hasPermission: boolean;
  running: boolean;
}

declare global {
  interface Window {
    SnapTransAndroid?: SnapTransAndroidBridge;
  }
}

/** 同步判断当前是否运行在移动平台（Android / iOS / iPadOS），避免异步探测导致首帧按钮闪烁 */
export function isMobilePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return true;
  // 兼容 iPadOS 13+ 默认伪装为 Macintosh 的桌面级 User-Agent
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

/** 判断当前是否运行在 iOS / iPadOS 平台 */
export function isIosPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

/** 判断当前是否运行在 Android 平台 */
export function isAndroidPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent || '');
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

/** 将应用当前深浅主题同步给 Android 原生状态栏与导航栏 */
export function syncNativeSystemBarTheme(isDark: boolean): void {
  try {
    window.SnapTransAndroid?.setSystemBarTheme?.(isDark);
  } catch {
    // 非 Android 环境或旧壳忽略
  }
}

/** 读取剪贴板纯文本，Android 优先尝试原生桥接以规避 WebView 权限拦截 */
export async function readClipboardTextWithFallback(): Promise<string> {
  if (typeof window !== 'undefined' && window.SnapTransAndroid?.readClipboardText) {
    try {
      const nativeText = window.SnapTransAndroid.readClipboardText();
      if (nativeText) return nativeText;
    } catch {
      // 原生桥接异常时继续尝试 Web 标准剪贴板 API
    }
  }
  return navigator.clipboard.readText();
}

/** 调用 Android 原生系统分享面板，成功触发返回 true */
export function shareNativeText(title: string, text: string): boolean {
  if (typeof window === 'undefined' || !window.SnapTransAndroid?.shareText) {
    return false;
  }
  try {
    window.SnapTransAndroid.shareText(title, text);
    return true;
  } catch {
    return false;
  }
}

/** 判断当前环境是否具备 Android 原生系统 TTS 桥接 */
export function hasAndroidNativeTts(): boolean {
  return typeof window !== 'undefined' && typeof window.SnapTransAndroid?.speakSystemText === 'function';
}

/** 调用 Android 原生 TextToSpeech 朗读文本，成功发起返回 true */
export function speakAndroidSystemText(text: string, lang: string, sessionId: string): boolean {
  if (!hasAndroidNativeTts()) return false;
  try {
    window.SnapTransAndroid?.speakSystemText?.(text, lang, sessionId);
    return true;
  } catch {
    return false;
  }
}

/** 停止 Android 原生 TextToSpeech 朗读 */
export function stopAndroidSystemSpeech(): void {
  try {
    window.SnapTransAndroid?.stopSystemSpeech?.();
  } catch {
    // 忽略旧壳异常
  }
}

/** 判断当前环境是否具备 Android 原生悬浮球桥接能力 */
export function hasAndroidFloatingBubble(): boolean {
  if (typeof window === 'undefined' || !isAndroidPlatform()) return false;
  const bridge = window.SnapTransAndroid;
  if (!bridge) return false;
  try {
    if (typeof bridge.isFloatingBubbleSupported === 'function') {
      return Boolean(bridge.isFloatingBubbleSupported());
    }
  } catch {
    return false;
  }
  return typeof bridge.setFloatingBubbleEnabled === 'function';
}

/** 读取 Android 悬浮球权限与运行状态（非 Android 环境安全返回 false） */
export function getAndroidFloatingBubbleState(): AndroidFloatingBubbleState {
  if (!hasAndroidFloatingBubble()) {
    return { hasPermission: false, running: false };
  }
  const bridge = window.SnapTransAndroid;
  try {
    return {
      hasPermission: Boolean(bridge?.hasOverlayPermission?.()),
      running: Boolean(bridge?.isFloatingBubbleRunning?.()),
    };
  } catch {
    return { hasPermission: false, running: false };
  }
}

/** 启停 Android 跨应用翻译悬浮球，返回实际运行态 */
export function setAndroidFloatingBubbleEnabled(enabled: boolean): boolean {
  if (!hasAndroidFloatingBubble()) return false;
  try {
    return Boolean(window.SnapTransAndroid?.setFloatingBubbleEnabled?.(enabled));
  } catch {
    return false;
  }
}

/** 跳转 Android 系统「显示在其他应用上层」授权设置页 */
export function openAndroidOverlayPermissionSettings(): void {
  if (!hasAndroidFloatingBubble()) return;
  try {
    window.SnapTransAndroid?.openOverlayPermissionSettings?.();
  } catch {
    // 忽略异常
  }
}

/** 订阅 Android 原生派发的悬浮球权限与运行状态变更事件 */
export function subscribeAndroidFloatingBubbleState(
  listener: (state: AndroidFloatingBubbleState) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<Partial<AndroidFloatingBubbleState>>).detail;
    if (!detail || typeof detail !== 'object') {
      listener(getAndroidFloatingBubbleState());
      return;
    }
    listener({
      hasPermission: Boolean(detail.hasPermission),
      running: Boolean(detail.running),
    });
  };
  window.addEventListener('snaptrans-android-bubble-state', handler);
  return () => {
    window.removeEventListener('snaptrans-android-bubble-state', handler);
  };
}
