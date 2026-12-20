import { useCallback, useEffect, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  getPopupImage,
  openMainWindow,
  presentPopupWindow,
  toggleFavorite,
  translateScreenshot,
} from '@/services/translateService';
import { useSettingsStore } from '@/stores/useSettingsStore';
import type { TranslatedBlock } from '@/types/translate';
import { hasRenderableBoxes } from './renderBlocks';

export type PopupViewMode = 'overlay' | 'text';

/** 封装独立截图结果浮窗的图像加载、识别请求、置顶、收藏与复制流程 */
export function useScreenshotPopup() {
  const { t } = useTranslation();
  const settings = useSettingsStore((s) => s.settings);
  const settingsLoaded = useSettingsStore((s) => s.loaded);
  const loadSettings = useSettingsStore((s) => s.loadSettings);

  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [blocks, setBlocks] = useState<TranslatedBlock[]>([]);
  const [targetLang, setTargetLang] = useState('zh-CN');
  const [viewMode, setViewMode] = useState<PopupViewMode>('overlay');
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [historyId, setHistoryId] = useState<number | null>(null);
  const [isFavorite, setIsFavorite] = useState(false);
  const [isPinned, setIsPinned] = useState(true);

  const urlRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);
  const startedRef = useRef(false);
  const shownRef = useRef(false);

  /** 解码完成并提交首帧后原子亮出浮窗、关闭背后的遮罩窗，彻底消除松手闪烁断层 */
  const ensureWindowVisible = useCallback((imgEl?: HTMLImageElement) => {
    if (shownRef.current) return;
    shownRef.current = true;
    const decodePromise = imgEl ? imgEl.decode().catch(() => undefined) : Promise.resolve();
    void decodePromise.then(() => {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          void presentPopupWindow();
        });
      });
    });
  }, []);

  const canUseOverlay = hasRenderableBoxes(blocks);
  // 直接基于持久化设置判断是否缺失 API Key，避免耦合错误文案语言
  const isMissingKey =
    Boolean(errorMessage) && settingsLoaded && !settings.geminiApiKey.trim();
  const fullTranslation = blocks
    .map((b) => b.translation.trim())
    .filter(Boolean)
    .join('\n\n');

  /** 执行截图翻译，使用自增序号避免切语种时过期响应覆盖 */
  const runTranslate = async (lang: string) => {
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    setIsLoading(true);
    setErrorMessage('');
    setBlocks([]);
    setHistoryId(null);
    setIsFavorite(false);

    try {
      const result = await translateScreenshot(lang);
      if (requestSeqRef.current !== seq) return;
      setBlocks(result.blocks);
      setHistoryId(result.historyId);
      setIsFavorite(Boolean(result.isFavorite));
      // 若模型未提供有效边界框，自动平滑降级到文本对照视图
      if (result.blocks.length > 0 && !hasRenderableBoxes(result.blocks)) {
        setViewMode('text');
      } else {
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

  /** 切换目标语言并立即重新翻译当前裁剪图 */
  const handleChangeTargetLang = (nextLang: string) => {
    setTargetLang(nextLang);
    void runTranslate(nextLang);
  };

  /** 切换窗口置顶状态 */
  const handleTogglePin = async () => {
    const next = !isPinned;
    try {
      await getCurrentWindow().setAlwaysOnTop(next);
      setIsPinned(next);
    } catch {
      toast.error(t('popup.pinFailed'));
    }
  };

  /** 复制指定文本到剪贴板 */
  const handleCopyText = async (text: string, label?: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      toast.success(label ?? t('common.copiedTranslation'));
    } catch {
      toast.error(t('common.copyFailed'));
    }
  };

  /** 切换生词本收藏状态 */
  const handleToggleFavorite = async () => {
    if (historyId === null) return;
    try {
      const next = await toggleFavorite(historyId);
      setIsFavorite(next);
      toast.success(next ? t('common.addedToFavorites') : t('common.removedFromFavorites'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.operationFailed'));
    }
  };

  /** 关闭浮窗释放 WebView 内存 */
  const handleClose = () => {
    void getCurrentWindow().close();
  };

  /** 引导用户打开主窗口配置访问密钥 */
  const handleOpenSettings = () => {
    void openMainWindow();
  };

  /** 启动时加载设置与裁剪预览图 */
  useEffect(() => {
    void loadSettings();

    let active = true;
    void getPopupImage()
      .then((buffer) => {
        if (!active) return;
        const blob = new Blob([buffer], { type: 'image/jpeg' });
        const objectUrl = URL.createObjectURL(blob);
        urlRef.current = objectUrl;
        setImageUrl(objectUrl);
      })
      .catch((err) => {
        if (active) {
          setErrorMessage(err instanceof Error ? err.message : t('popup.loadImageFailed'));
          setIsLoading(false);
          ensureWindowVisible();
        }
      });

    // 兜底定时器：确保即便图片加载异常也会关闭遮罩并亮出浮窗
    const fallbackTimer = window.setTimeout(() => ensureWindowVisible(), 450);

    return () => {
      active = false;
      window.clearTimeout(fallbackTimer);
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
    };
  }, [loadSettings, ensureWindowVisible, t]);

  /** 出现错误提示时立即确保浮窗可见 */
  useEffect(() => {
    if (errorMessage) {
      ensureWindowVisible();
    }
  }, [errorMessage, ensureWindowVisible]);

  /** 设置加载完毕后按默认目标语言发起首次识别与翻译 */
  useEffect(() => {
    if (!settingsLoaded || startedRef.current) return;
    startedRef.current = true;
    const defaultLang = settings.defaultTargetLang || 'zh-CN';
    setTargetLang(defaultLang);
    void runTranslate(defaultLang);
  }, [settingsLoaded, settings.defaultTargetLang]);

  /** 支持按 Esc 关闭浮窗 */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return {
    imageUrl,
    blocks,
    targetLang,
    viewMode,
    setViewMode,
    isLoading,
    errorMessage,
    historyId,
    isFavorite,
    isPinned,
    canUseOverlay,
    isMissingKey,
    fullTranslation,
    runTranslate,
    handleChangeTargetLang,
    handleTogglePin,
    handleCopyText,
    handleToggleFavorite,
    handleClose,
    handleOpenSettings,
    ensureWindowVisible,
  };
}
