import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  clearHistory,
  listHistory,
  streamTranslate,
  toggleFavorite,
} from '@/services/translateService';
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

/** 封装词句翻译页面的交互流程、最近记录、粘贴即译、流式接收与竞态防护 */
export function useTranslate({
  restoredRecord,
  onRestoredHandled,
  onOpenSettings,
}: UseTranslateOptions) {
  const settings = useSettingsStore((s) => s.settings);
  const settingsLoaded = useSettingsStore((s) => s.loaded);

  const [sourceText, setSourceText] = useState('');
  const [translatedSource, setTranslatedSource] = useState('');
  const [translatedText, setTranslatedText] = useState('');
  const [sourceLang, setSourceLang] = useState(settings.defaultSourceLang);
  const [targetLang, setTargetLang] = useState(settings.defaultTargetLang);
  const [mode, setMode] = useState<TranslateMode>('auto');
  const [resolvedMode, setResolvedMode] = useState<TranslateMode | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [historyId, setHistoryId] = useState<number | null>(null);
  const [isFavorite, setIsFavorite] = useState(false);
  const [recentRecords, setRecentRecords] = useState<HistoryRecord[]>([]);

  const requestSeqRef = useRef(0);
  const hasSyncedDefaultsRef = useRef(false);

  const hasApiKey = settings.geminiApiKey.trim().length > 0;
  const canTranslate = sourceText.trim().length > 0 && !isTranslating;
  const canSwapLang = sourceLang !== 'auto';

  /** 拉取最近 3 条历史记录用于空态快捷回填 */
  const refreshRecentRecords = async () => {
    try {
      const list = await listHistory('', false, 3);
      setRecentRecords(list);
    } catch {
      // 无后端或读取失败时静默保持空列表
    }
  };

  /** 执行流式翻译，支持传入覆盖文本（用于例句点击与粘贴即译） */
  const handleTranslate = async (overrideText?: string) => {
    const raw = overrideText !== undefined ? overrideText : sourceText;
    const trimmed = raw.trim();
    if (!trimmed) return;

    if (overrideText !== undefined) {
      setSourceText(overrideText);
    }

    if (!hasApiKey) {
      setErrorMessage('请先在设置中添加访问密钥后再开始翻译');
      onOpenSettings();
      return;
    }

    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;

    setIsTranslating(true);
    setErrorMessage('');
    setTranslatedSource(trimmed);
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
            setIsFavorite(Boolean(event.is_favorite));
            void refreshRecentRecords();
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

  /** 一键读取剪贴板并立即发起翻译 */
  const handlePasteAndTranslate = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        toast.info('剪贴板暂无可翻译的文本');
        return;
      }
      await handleTranslate(text);
    } catch {
      toast.error('无法读取剪贴板，请直接粘贴到输入框');
    }
  };

  /** 清空输入与当前译文状态 */
  const handleClear = () => {
    requestSeqRef.current += 1;
    setSourceText('');
    setTranslatedSource('');
    setTranslatedText('');
    setResolvedMode(null);
    setErrorMessage('');
    setHistoryId(null);
    setIsFavorite(false);
    setIsTranslating(false);
  };

  /** 回填一条最近翻译记录 */
  const handleSelectRecent = (record: HistoryRecord) => {
    requestSeqRef.current += 1;
    setSourceText(record.sourceText);
    setTranslatedSource(record.sourceText);
    setTranslatedText(record.translatedText);
    setSourceLang(record.sourceLang);
    setTargetLang(record.targetLang);
    setResolvedMode(record.mode);
    setHistoryId(record.id);
    setIsFavorite(record.isFavorite);
    setErrorMessage('');
    setIsTranslating(false);
  };

  /** 清空未收藏的历史记录并刷新最近列表 */
  const handleClearRecent = async () => {
    try {
      await clearHistory(true);
      await refreshRecentRecords();
      toast.success('已清空未收藏的历史记录');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '清空失败');
    }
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
      setTranslatedSource('');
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
      toast.success(next ? '已加入收藏' : '已取消收藏');
      void refreshRecentRecords();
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

  /** 挂载时读取最近 3 条记录 */
  useEffect(() => {
    void refreshRecentRecords();
  }, []);

  /** 从历史记录回填原文、译文与语种 */
  useEffect(() => {
    if (!restoredRecord) return;
    requestSeqRef.current += 1;
    setSourceText(restoredRecord.sourceText);
    setTranslatedSource(restoredRecord.sourceText);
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
    translatedSource,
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
    recentRecords,
    hasApiKey,
    canTranslate,
    canSwapLang,
    handleTranslate,
    handlePasteAndTranslate,
    handleClear,
    handleSelectRecent,
    handleClearRecent,
    handleSwapLanguages,
    handleCopyResult,
    handleToggleFavorite,
  };
}
