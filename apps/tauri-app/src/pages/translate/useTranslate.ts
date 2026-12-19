import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { streamTranslate, toggleFavorite } from '@/services/translateService';
import { useSettingsStore } from '@/stores/useSettingsStore';
import type { HistoryRecord, TranslateMode } from '@/types/translate';

interface UseTranslateOptions {
  /** 从历史记录回填的条目 */
  restoredRecord: HistoryRecord | null;
  /** 完成回填后的清理回调 */
  onRestoredHandled: () => void;
  /** 需要引导打开设置弹窗的回调 */
  onOpenSettings: () => void;
}

/** 封装词句翻译页面的交互流程、流式接收与竞态防护 */
export function useTranslate({
  restoredRecord,
  onRestoredHandled,
  onOpenSettings,
}: UseTranslateOptions) {
  const settings = useSettingsStore((s) => s.settings);
  const settingsLoaded = useSettingsStore((s) => s.loaded);

  const [sourceText, setSourceText] = useState('');
  const [translatedText, setTranslatedText] = useState('');
  const [sourceLang, setSourceLang] = useState(settings.defaultSourceLang);
  const [targetLang, setTargetLang] = useState(settings.defaultTargetLang);
  const [mode, setMode] = useState<TranslateMode>('auto');
  const [resolvedMode, setResolvedMode] = useState<TranslateMode | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [historyId, setHistoryId] = useState<number | null>(null);
  const [isFavorite, setIsFavorite] = useState(false);

  const requestSeqRef = useRef(0);
  const hasSyncedDefaultsRef = useRef(false);

  const hasApiKey = settings.geminiApiKey.trim().length > 0;
  const canTranslate = sourceText.trim().length > 0 && !isTranslating;
  const canSwapLang = sourceLang !== 'auto';

  /** 执行流式翻译，使用自增序号丢弃过期响应 */
  const handleTranslate = async () => {
    const trimmed = sourceText.trim();
    if (!trimmed) return;

    if (!hasApiKey) {
      setErrorMessage('请先在设置中添加访问密钥后再开始翻译');
      onOpenSettings();
      return;
    }

    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;

    setIsTranslating(true);
    setErrorMessage('');
    setTranslatedText('');
    setResolvedMode(null);
    setHistoryId(null);
    setIsFavorite(false);

    try {
      await streamTranslate(
        {
          text: trimmed,
          sourceLang,
          targetLang,
          mode,
        },
        (event) => {
          if (requestSeqRef.current !== seq) return;
          if (event.type === 'started') {
            setResolvedMode(event.resolved_mode);
          } else if (event.type === 'delta') {
            setTranslatedText((prev) => prev + event.text);
          } else if (event.type === 'completed') {
            setTranslatedText(event.full_text);
            setHistoryId(event.history_id);
          } else if (event.type === 'error') {
            setErrorMessage(event.message);
          }
        },
      );
    } catch (err) {
      if (requestSeqRef.current !== seq) return;
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMessage(msg);
    } finally {
      if (requestSeqRef.current === seq) {
        setIsTranslating(false);
      }
    }
  };

  /** 清空输入与当前译文状态 */
  const handleClear = () => {
    requestSeqRef.current += 1;
    setSourceText('');
    setTranslatedText('');
    setResolvedMode(null);
    setErrorMessage('');
    setHistoryId(null);
    setIsFavorite(false);
    setIsTranslating(false);
  };

  /** 互换源语言与目标语言 */
  const handleSwapLanguages = () => {
    if (!canSwapLang) return;
    const prevSource = sourceLang;
    const prevTarget = targetLang;
    setSourceLang(prevTarget);
    setTargetLang(prevSource);
    if (translatedText && !isTranslating) {
      setSourceText(translatedText);
      setTranslatedText('');
      setHistoryId(null);
      setIsFavorite(false);
    }
  };

  /** 复制译文到剪贴板 */
  const handleCopyResult = async () => {
    if (!translatedText) return;
    try {
      await navigator.clipboard.writeText(translatedText);
      toast.success('已复制译文');
    } catch {
      toast.error('复制失败，请手动选中文本');
    }
  };

  /** 切换当前结果在生词本中的收藏状态 */
  const handleToggleFavorite = async () => {
    if (historyId === null) return;
    try {
      const next = await toggleFavorite(historyId);
      setIsFavorite(next);
      toast.success(next ? '已加入生词本' : '已移出生词本');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  /** 首次读取到持久化设置时同步默认语种 */
  useEffect(() => {
    if (!settingsLoaded || hasSyncedDefaultsRef.current) return;
    hasSyncedDefaultsRef.current = true;
    setSourceLang(settings.defaultSourceLang);
    setTargetLang(settings.defaultTargetLang);
  }, [settingsLoaded, settings.defaultSourceLang, settings.defaultTargetLang]);

  /** 从历史记录回填原文、译文与语种 */
  useEffect(() => {
    if (!restoredRecord) return;
    requestSeqRef.current += 1;
    setSourceText(restoredRecord.sourceText);
    setTranslatedText(restoredRecord.translatedText);
    setSourceLang(restoredRecord.sourceLang);
    setTargetLang(restoredRecord.targetLang);
    setResolvedMode(restoredRecord.mode);
    setHistoryId(restoredRecord.id);
    setIsFavorite(restoredRecord.isFavorite);
    setErrorMessage('');
    setIsTranslating(false);
    onRestoredHandled();
  }, [restoredRecord, onRestoredHandled]);

  return {
    sourceText,
    setSourceText,
    translatedText,
    sourceLang,
    setSourceLang,
    targetLang,
    setTargetLang,
    mode,
    setMode,
    resolvedMode,
    isTranslating,
    errorMessage,
    historyId,
    isFavorite,
    hasApiKey,
    canTranslate,
    canSwapLang,
    handleTranslate,
    handleClear,
    handleSwapLanguages,
    handleCopyResult,
    handleToggleFavorite,
  };
}
