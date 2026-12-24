import { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  closePin,
  getPinImage,
  openMainWindow,
  presentPinWindow,
  resizePinWindow,
  setPinGeometry,
  setPinOpacity,
  showPinContextMenu,
  toggleFavorite,
  translateScreenshot,
} from '@/services/translateService';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useTtsStore } from '@/stores/useTtsStore';
import type { TranslatedBlock } from '@/types/translate';
import {
  clampOpacity,
  clampZoom,
  computeExpandedSize,
  findHitBlockIndex,
  PIN_OPACITY_STEP,
  PIN_ZOOM_STEP,
} from './pinGeometry';
import type { PinOverlayGeometry } from './pinGeometry';
import { hasRenderableBoxes } from './renderBlocks';

export type PinViewMode = 'overlay' | 'text';

interface PinActivatePayload {
  pinId: string;
  logicalW: number;
  logicalH: number;
  scaleFactor: number;
  theme: string;
  lang: string;
}

interface PinMenuActionPayload {
  action:
    | 'copy_block'
    | 'copy_all'
    | 'toggle_peek'
    | 'switch_view'
    | 'change_lang'
    | 'toggle_favorite'
    | 'sync_topmost';
  blockIndex?: number;
  targetLang?: string;
  isPinned?: boolean;
}

const DRAG_THRESHOLD_PX = 3;

/** 将当前主题应用到 document 根元素 */
function applyThemeClass(theme: string) {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const shouldDark = theme === 'dark' || (theme === 'system' && prefersDark);
  document.documentElement.classList.toggle('dark', shouldDark);
}

/** 封装无边框多贴图的预热激活、翻译、手势交互、原生右键菜单与展开/恢复几何流程 */
export function useScreenshotPin() {
  const { t, i18n } = useTranslation();
  const settings = useSettingsStore((s) => s.settings);
  const settingsLoaded = useSettingsStore((s) => s.loaded);
  const loadSettings = useSettingsStore((s) => s.loadSettings);

  const initialParams = new URLSearchParams(window.location.search);
  const initialPinId = initialParams.get('pinId');

  const [pinId, setPinId] = useState<string | null>(initialPinId);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [blocks, setBlocks] = useState<TranslatedBlock[]>([]);
  const [targetLang, setTargetLang] = useState('zh-CN');
  const [viewMode, setViewMode] = useState<PinViewMode>('overlay');
  const [isLoading, setIsLoading] = useState(Boolean(initialPinId));
  const [errorMessage, setErrorMessage] = useState('');
  const [historyId, setHistoryId] = useState<number | null>(null);
  const [isFavorite, setIsFavorite] = useState(false);
  const [isPinned, setIsPinned] = useState(true);
  const [menuPeeking, setMenuPeeking] = useState(false);
  const [spacePeeking, setSpacePeeking] = useState(false);
  const [cssOpacity, setCssOpacity] = useState(1);

  const urlRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);
  // 隔离多次激活或 StrictMode 双挂载期间在途的图片加载与窗口尺寸探测
  const activationSeqRef = useRef(0);
  const startedForPinRef = useRef<string | null>(null);
  const shownForPinRef = useRef<string | null>(null);
  const baseSizeRef = useRef<{ w: number; h: number }>({ w: 200, h: 100 });
  const zoomRef = useRef(1);
  const opacityRef = useRef(1);
  const overlayGeometryRef = useRef<PinOverlayGeometry | null>(null);
  const isExpandedRef = useRef(false);
  const dragOriginRef = useRef<{ x: number; y: number; started: boolean } | null>(null);
  const latestStateRef = useRef({
    pinId: initialPinId,
    blocks: [] as TranslatedBlock[],
    targetLang: 'zh-CN',
    viewMode: 'overlay' as PinViewMode,
    isPinned: true,
    isFavorite: false,
    historyId: null as number | null,
    menuPeeking: false,
    canUseOverlay: false,
    fullTranslation: '',
  });

  const canUseOverlay = hasRenderableBoxes(blocks);
  const isMissingKey = Boolean(errorMessage) && settingsLoaded && !settings.geminiApiKey.trim();
  const peekingOriginal = menuPeeking || spacePeeking;
  const isEmptyResult = !isLoading && !errorMessage && Boolean(pinId) && blocks.length === 0;
  const isExpanded = Boolean(errorMessage) || isEmptyResult || viewMode === 'text';
  const fullTranslation = blocks
    .map((b) => b.translation.trim())
    .filter(Boolean)
    .join('\n\n');

  latestStateRef.current = {
    pinId,
    blocks,
    targetLang,
    viewMode,
    isPinned,
    isFavorite,
    historyId,
    menuPeeking,
    canUseOverlay,
    fullTranslation,
  };

  /** 记录当前窗口物理位置与逻辑尺寸，用于跨屏混合 DPI 下切回原图贴字态时精确恢复 */
  const snapshotOverlayGeometry = async () => {
    const win = getCurrentWindow();
    const [pos, size, sf] = await Promise.all([
      win.outerPosition(),
      win.innerSize(),
      win.scaleFactor(),
    ]);
    const scale = sf > 0 ? sf : 1;
    overlayGeometryRef.current = {
      x: pos.x,
      y: pos.y,
      width: size.width / scale,
      height: size.height / scale,
      zoom: zoomRef.current,
    };
  };

  /** 应用整窗透明度：Windows 走原生 WS_EX_LAYERED，非 Windows 回退 CSS opacity */
  const applyPinOpacity = (activePinId: string, nextOpacity: number) => {
    void setPinOpacity(activePinId, nextOpacity)
      .then((handledNatively) => {
        if (handledNatively) {
          setCssOpacity(1);
        } else {
          setCssOpacity(nextOpacity);
        }
      })
      .catch(() => {
        setCssOpacity(nextOpacity);
      });
  };

  /** 解码首帧完成后展示并聚焦当前贴图窗口 */
  const ensureWindowVisible = (imgEl?: HTMLImageElement) => {
    const currentId = latestStateRef.current.pinId;
    if (!currentId || shownForPinRef.current === currentId) return;
    shownForPinRef.current = currentId;

    const decodePromise = imgEl ? imgEl.decode().catch(() => undefined) : Promise.resolve();
    void decodePromise.then(() => {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          void presentPinWindow(currentId);
        });
      });
    });
  };

  /** 复制指定文本到系统剪贴板并弹出轻量反馈 */
  const handleCopyText = async (text: string, label?: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      toast.success(label ?? t('common.copiedTranslation'));
    } catch {
      toast.error(t('common.copyFailed'));
    }
  };

  /** 发起指定贴图的识别翻译，自增序号防止切语种时过期结果覆盖 */
  const runTranslate = async (activePinId: string, lang: string) => {
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    setIsLoading(true);
    setErrorMessage('');
    setBlocks([]);
    setHistoryId(null);
    setIsFavorite(false);
    setMenuPeeking(false);

    try {
      const result = await translateScreenshot(activePinId, lang);
      if (requestSeqRef.current !== seq) return;
      setBlocks(result.blocks);
      setHistoryId(result.historyId);
      setIsFavorite(Boolean(result.isFavorite));
      // 无坐标块时自动平滑降级到文本对照并展开卡片
      if (result.blocks.length > 0 && !hasRenderableBoxes(result.blocks)) {
        setViewMode('text');
      } else if (result.blocks.length > 0) {
        setViewMode('overlay');
      }
    } catch (err) {
      if (requestSeqRef.current !== seq) return;
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      if (requestSeqRef.current === seq) {
        setIsLoading(false);
      }
    }
  };

  /** 加载指定贴图裁剪预览图并重置状态 */
  const activatePin = async (
    nextPinId: string,
    logicalW?: number,
    logicalH?: number,
    theme?: string,
    lang?: string,
  ) => {
    const activationSeq = activationSeqRef.current + 1;
    activationSeqRef.current = activationSeq;

    if (theme) {
      applyThemeClass(theme);
    }
    if (lang && i18n.language !== lang) {
      void i18n.changeLanguage(lang);
    }

    // 在任何 await 之前同步重置序号与状态，避免慢速 IPC 返回后作废已发起的翻译请求
    requestSeqRef.current += 1;
    startedForPinRef.current = null;
    shownForPinRef.current = null;
    overlayGeometryRef.current = null;
    isExpandedRef.current = false;
    zoomRef.current = 1;

    setPinId(nextPinId);
    setBlocks([]);
    setErrorMessage('');
    setHistoryId(null);
    setIsFavorite(false);
    setIsPinned(true);
    setMenuPeeking(false);
    setSpacePeeking(false);
    opacityRef.current = 1;
    setCssOpacity(1);
    applyPinOpacity(nextPinId, 1);
    setViewMode('overlay');
    setIsLoading(true);

    const win = getCurrentWindow();
    if (logicalW && logicalH) {
      baseSizeRef.current = { w: logicalW, h: logicalH };
    } else {
      // 异步探测窗口基准尺寸，不阻塞图片拉取，并通过 activationSeq 丢弃过期回调
      void Promise.all([win.innerSize(), win.scaleFactor()])
        .then(([size, sf]) => {
          if (activationSeqRef.current !== activationSeq) return;
          const scale = sf > 0 ? sf : 1;
          baseSizeRef.current = { w: size.width / scale, h: size.height / scale };
        })
        .catch(() => {
          if (activationSeqRef.current !== activationSeq) return;
          baseSizeRef.current = { w: 200, h: 100 };
        });
    }

    try {
      const buffer = await getPinImage(nextPinId);
      if (activationSeqRef.current !== activationSeq) return;
      const prevUrl = urlRef.current;
      const blob = new Blob([buffer], { type: 'image/jpeg' });
      const objectUrl = URL.createObjectURL(blob);
      urlRef.current = objectUrl;
      setImageUrl(objectUrl);
      if (prevUrl) {
        URL.revokeObjectURL(prevUrl);
      }
    } catch (err) {
      if (activationSeqRef.current !== activationSeq) return;
      setErrorMessage(err instanceof Error ? err.message : t('popup.loadImageFailed'));
      setIsLoading(false);
      ensureWindowVisible();
    }
  };

  /** 切换目标语言并立即重译 */
  const handleChangeTargetLang = (nextLang: string) => {
    setTargetLang(nextLang);
    if (pinId) {
      void runTranslate(pinId, nextLang);
    }
  };

  /** 切换收藏状态 */
  const handleToggleFavorite = async () => {
    const id = latestStateRef.current.historyId;
    if (id === null) return;
    try {
      const next = await toggleFavorite(id);
      setIsFavorite(next);
      toast.success(next ? t('common.addedToFavorites') : t('common.removedFromFavorites'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.operationFailed'));
    }
  };

  /** 关闭当前贴图窗口并释放后端缓存 */
  const handleClose = () => {
    const activeId = latestStateRef.current.pinId;
    const ttsActiveId = useTtsStore.getState().activeId;
    if (activeId && ttsActiveId?.startsWith(`pin:${activeId}:`)) {
      useTtsStore.getState().stop();
    }
    if (activeId) {
      void closePin(activeId);
    } else {
      void getCurrentWindow().close();
    }
  };

  /** 引导打开主窗口设置页 */
  const handleOpenSettings = () => {
    void openMainWindow();
  };

  /** 左键按下记录拖拽起点（仅原图态启用无延迟拖拽，不阻碍双击关闭） */
  const handlePointerDown = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button === 1) {
      event.preventDefault();
      handleClose();
      return;
    }
    if (event.button !== 0 || isExpanded) return;
    dragOriginRef.current = { x: event.screenX, y: event.screenY, started: false };
  };

  /** 移动超过阈值后立即调用系统原生拖拽 */
  const handlePointerMove = (event: React.MouseEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current;
    if (!origin || origin.started) return;
    const dist = Math.hypot(event.screenX - origin.x, event.screenY - origin.y);
    if (dist >= DRAG_THRESHOLD_PX) {
      origin.started = true;
      void getCurrentWindow().startDragging();
    }
  };

  const handlePointerUp = () => {
    dragOriginRef.current = null;
  };

  /** 右键命中测试并弹出不受窗口边界裁剪的原生操作系统右键菜单 */
  const handleContextMenu = (
    event: React.MouseEvent<HTMLElement>,
    containerEl?: HTMLElement | null,
  ) => {
    event.preventDefault();
    const snap = latestStateRef.current;
    if (!snap.pinId) return;

    let hitBlockIndex: number | null = null;
    if (snap.viewMode === 'overlay' && snap.canUseOverlay && containerEl) {
      const rect = containerEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const normX = ((event.clientX - rect.left) / rect.width) * 1000;
        const normY = ((event.clientY - rect.top) / rect.height) * 1000;
        hitBlockIndex = findHitBlockIndex(snap.blocks, normX, normY);
      }
    }

    void showPinContextMenu(snap.pinId, hitBlockIndex, {
      viewMode: snap.viewMode,
      peekingOriginal: snap.menuPeeking,
      isPinned: snap.isPinned,
      isFavorite: snap.isFavorite,
      canUseOverlay: snap.canUseOverlay,
      hasTranslation: snap.fullTranslation.length > 0,
      hasHistory: snap.historyId !== null,
      targetLang: snap.targetLang,
    });
  };

  /** 启动时加载设置，若为冷启动贴图则立刻拉取裁剪图 */
  useEffect(() => {
    let disposed = false;
    void loadSettings();
    if (initialPinId) {
      void activatePin(initialPinId);
    }

    const unlistenActivate = listen<PinActivatePayload>('pin:activate', (event) => {
      if (disposed) return;
      const { pinId: nextId, logicalW, logicalH, theme, lang } = event.payload;
      void activatePin(nextId, logicalW, logicalH, theme, lang);
    });

    const unlistenMenu = listen<PinMenuActionPayload>('pin:menu-action', (event) => {
      if (disposed) return;
      const payload = event.payload;
      const snap = latestStateRef.current;
      switch (payload.action) {
        case 'copy_block': {
          const blk =
            payload.blockIndex !== undefined ? snap.blocks[payload.blockIndex] : undefined;
          if (blk?.translation) {
            void handleCopyText(blk.translation, t('popup.copiedBlock'));
          }
          break;
        }
        case 'copy_all':
          void handleCopyText(snap.fullTranslation, t('popup.copiedAll'));
          break;
        case 'toggle_peek':
          setMenuPeeking((prev) => !prev);
          break;
        case 'switch_view':
          setViewMode((prev) => (prev === 'overlay' ? 'text' : 'overlay'));
          break;
        case 'change_lang':
          if (payload.targetLang) {
            handleChangeTargetLang(payload.targetLang);
          }
          break;
        case 'toggle_favorite':
          void handleToggleFavorite();
          break;
        case 'sync_topmost':
          if (typeof payload.isPinned === 'boolean') {
            setIsPinned(payload.isPinned);
          }
          break;
        default:
          break;
      }
    });

    return () => {
      disposed = true;
      activationSeqRef.current += 1;
      void unlistenActivate.then((fn) => fn());
      void unlistenMenu.then((fn) => fn());
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
    };
  }, []);

  /** 设置加载完成后，自动为当前激活的贴图发起首次识别翻译 */
  useEffect(() => {
    if (!settingsLoaded || !pinId || startedForPinRef.current === pinId) return;
    startedForPinRef.current = pinId;
    const initialLang = settings.defaultTargetLang || 'zh-CN';
    setTargetLang(initialLang);
    void runTranslate(pinId, initialLang);
  }, [settingsLoaded, pinId, settings.defaultTargetLang]);

  /** 在原图态与展开卡片态（文本对照/错误/无文字）之间平滑调整并精确恢复窗口几何 */
  useEffect(() => {
    if (!pinId) return;
    if (isExpanded && !isExpandedRef.current) {
      isExpandedRef.current = true;
      // 展开为文本对照/异常卡片时临时恢复 100% 不透明，保证清晰阅读
      applyPinOpacity(pinId, 1);
      void (async () => {
        await snapshotOverlayGeometry();
        const prev = overlayGeometryRef.current;
        const expanded = computeExpandedSize(prev?.width ?? 240, prev?.height ?? 120, blocks.length);
        await setPinGeometry(pinId, {
          width: expanded.width,
          height: expanded.height,
        });
      })();
    } else if (!isExpanded && isExpandedRef.current) {
      isExpandedRef.current = false;
      applyPinOpacity(pinId, opacityRef.current);
      const saved = overlayGeometryRef.current;
      if (saved) {
        zoomRef.current = saved.zoom;
        void setPinGeometry(pinId, {
          x: saved.x,
          y: saved.y,
          width: saved.width,
          height: saved.height,
        });
      }
    }
  }, [isExpanded, pinId, blocks.length]);

  /** 使用非 passive 滚轮监听彻底拦截 WebView2 内置 Ctrl+滚轮缩放，并分派等比缩放/原生透明度 */
  useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      const activeId = latestStateRef.current.pinId;
      if (isExpandedRef.current || !activeId) return;
      event.preventDefault();
      const delta = event.deltaY < 0 ? 1 : -1;
      if (event.ctrlKey) {
        const nextOpacity = clampOpacity(opacityRef.current + delta * PIN_OPACITY_STEP);
        if (nextOpacity === opacityRef.current) return;
        opacityRef.current = nextOpacity;
        applyPinOpacity(activeId, nextOpacity);
        return;
      }
      const nextZoom = clampZoom(zoomRef.current + delta * PIN_ZOOM_STEP);
      if (nextZoom === zoomRef.current) return;
      zoomRef.current = nextZoom;
      void resizePinWindow(
        activeId,
        baseSizeRef.current.w * nextZoom,
        baseSizeRef.current.h * nextZoom,
      );
    };

    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, []);

  /** 键盘快捷键：Esc 关闭、Ctrl+C 复制全部译文、按住 Space 临时偷看原图 */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleClose();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
        const text = latestStateRef.current.fullTranslation;
        if (text && window.getSelection()?.toString().length === 0) {
          event.preventDefault();
          void handleCopyText(text, t('popup.copiedAll'));
        }
        return;
      }
      if (event.code === 'Space' && !event.repeat && !isExpanded) {
        event.preventDefault();
        setSpacePeeking(true);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') {
        setSpacePeeking(false);
      }
    };
    const onBlur = () => {
      setSpacePeeking(false);
      dragOriginRef.current = null;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [isExpanded]);

  return {
    pinId,
    imageUrl,
    blocks,
    targetLang,
    viewMode,
    setViewMode,
    isLoading,
    errorMessage,
    historyId,
    isFavorite,
    canUseOverlay,
    isMissingKey,
    peekingOriginal,
    isEmptyResult,
    isExpanded,
    cssOpacity,
    fullTranslation,
    runTranslate,
    handleChangeTargetLang,
    handleCopyText,
    handleToggleFavorite,
    handleClose,
    handleOpenSettings,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handleContextMenu,
    ensureWindowVisible,
  };
}
