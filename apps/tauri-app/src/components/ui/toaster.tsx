import { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Loader2 } from 'lucide-react';
import { Toaster, type ToasterProps } from 'sonner';
import { isIosPlatform } from '@/utils/platform';

const NARROW_VIEWPORT_QUERY = '(max-width: 639px)';
const DEFAULT_TOAST_DURATION = 2800;

// Android 原生 MainActivity 已通过 WindowInsets 消费顶部安全区，仅 iOS 需叠加 CSS env(safe-area-inset-top)
const TOP_OFFSET = isIosPlatform() ? 'calc(env(safe-area-inset-top, 0px) + 10px)' : 10;

const NORMAL_OFFSET = {
  top: TOP_OFFSET,
  right: 16,
  bottom: 16,
  left: 16,
};

const NORMAL_MOBILE_OFFSET = {
  top: TOP_OFFSET,
  right: 12,
  bottom: 12,
  left: 12,
};

/** 跟随深浅主题语义色 token 的状态图标（颜色仅作用于图标本身） */
const TOAST_ICONS: ToasterProps['icons'] = {
  success: <CheckCircle2 className="h-full w-full text-[var(--color-success)]" strokeWidth={2.2} />,
  error: <AlertCircle className="h-full w-full text-[var(--color-danger)]" strokeWidth={2.2} />,
  warning: <AlertTriangle className="h-full w-full text-[var(--color-star)]" strokeWidth={2.2} />,
  info: <Info className="h-full w-full text-[var(--color-ink-secondary)]" strokeWidth={2.2} />,
  loading: (
    <Loader2
      className="h-full w-full text-[var(--color-ink-muted)] motion-safe:animate-spin"
      strokeWidth={2.2}
    />
  ),
};

/** 依据展示位置配置匹配的滑动关闭方向 */
function getSwipeDirections(
  position: NonNullable<ToasterProps['position']>,
): ToasterProps['swipeDirections'] {
  if (position === 'top-center') return ['top', 'left', 'right'];
  if (position === 'bottom-center') return ['bottom', 'left', 'right'];
  if (position === 'bottom-right') return ['right', 'bottom'];
  return ['right', 'bottom'];
}

/** 读取根节点当前是否处于深色主题 */
function readDocumentDark(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

/** 判断当前视口是否小于 640px */
function readIsNarrowViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia(NARROW_VIEWPORT_QUERY).matches;
}

export interface AppToasterProps {
  /** 显式覆盖 Toast 展示位置（如截图贴图窗口的双态定位） */
  position?: ToasterProps['position'];
  /** 启用超紧凑尺寸（适用于桌面端小尺寸截图贴图窗口） */
  compact?: boolean;
}

/** 统一磨砂瓷白/炭灰 Toast 宿主组件：自动同步主题、按视口宽度分流位置并避免 Android 顶部安全区双倍叠加 */
export function AppToaster({ position, compact = false }: AppToasterProps) {
  const [isDark, setIsDark] = useState<boolean>(readDocumentDark);
  const [isNarrow, setIsNarrow] = useState<boolean>(readIsNarrowViewport);

  // 通过 MutationObserver 监听根节点 class，兼容主窗口 applyTheme 与贴图窗口直接切换 .dark
  useEffect(() => {
    setIsDark(readDocumentDark());
    const observer = new MutationObserver(() => {
      setIsDark(readDocumentDark());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => observer.disconnect();
  }, []);

  // 监听视口宽度变化：宽屏（桌面/平板横屏 >= 640px）右下角，窄屏（竖屏手机/窄窗 < 640px）顶部居中
  useEffect(() => {
    if (position) return;
    const media = window.matchMedia(NARROW_VIEWPORT_QUERY);
    const onChange = (event: MediaQueryListEvent) => setIsNarrow(event.matches);
    setIsNarrow(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [position]);

  const resolvedPosition: NonNullable<ToasterProps['position']> =
    position ?? (isNarrow ? 'top-center' : 'bottom-right');

  return (
    <Toaster
      theme={isDark ? 'dark' : 'light'}
      position={resolvedPosition}
      richColors={false}
      closeButton={false}
      duration={DEFAULT_TOAST_DURATION}
      gap={8}
      offset={compact ? 8 : NORMAL_OFFSET}
      mobileOffset={compact ? 8 : NORMAL_MOBILE_OFFSET}
      swipeDirections={getSwipeDirections(resolvedPosition)}
      icons={TOAST_ICONS}
      className={compact ? 'snaptrans-toaster snaptrans-toaster-compact' : 'snaptrans-toaster'}
    />
  );
}
