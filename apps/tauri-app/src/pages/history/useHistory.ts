import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  exportTextFile,
  formatExportDate,
  formatFavoritesCsv,
  formatFavoritesMarkdown,
} from '@/pages/history/utils';
import {
  clearHistory,
  deleteHistory,
  listHistory,
  toggleFavorite,
} from '@/services/translateService';
import type { HistoryRecord } from '@/types/translate';
import { isMobilePlatform } from '@/utils/platform';

export type HistoryModeFilter = 'all' | 'word' | 'sentence' | 'screenshot' | 'voice';

/** 单次从本地数据库加载的最大记录数 */
const HISTORY_FETCH_LIMIT = 500;

/** 封装历史记录与收藏页面的查询、类型筛选、收藏撤销、导出与清理逻辑 */
export function useHistory() {
  const { t } = useTranslation();
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [keyword, setKeyword] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [modeFilter, setModeFilter] = useState<HistoryModeFilter>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);
  const prevKeywordRef = useRef(keyword);

  const filteredRecords =
    modeFilter === 'all'
      ? records
      : records.filter((item) => item.mode === modeFilter);

  /** 复制单条记录的译文 */
  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t('common.copiedTranslation'));
    } catch {
      toast.error(t('common.copyFailed'));
    }
  };

  /** 恢复被误取消收藏的记录 */
  const handleRestoreFavorite = async (id: number) => {
    try {
      await toggleFavorite(id);
      setReloadTick((tick) => tick + 1);
      toast.success(t('history.restoredFavorite'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('history.restoreFailed'));
    }
  };

  /** 切换单条记录的收藏状态，取消收藏时提供一键撤销 */
  const handleToggleFavorite = async (id: number) => {
    try {
      const next = await toggleFavorite(id);
      setRecords((prev) => {
        if (onlyFavorites && !next) {
          return prev.filter((item) => item.id !== id);
        }
        return prev.map((item) =>
          item.id === id ? { ...item, isFavorite: next } : item,
        );
      });
      if (next) {
        toast.success(t('common.addedToFavorites'));
      } else {
        toast.success(t('common.removedFromFavorites'), {
          duration: 4500,
          action: {
            label: t('common.undo'),
            onClick: () => void handleRestoreFavorite(id),
          },
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.operationFailed'));
    }
  };

  /** 删除单条记录 */
  const handleDelete = async (id: number) => {
    try {
      await deleteHistory(id);
      setRecords((prev) => prev.filter((item) => item.id !== id));
      toast.success(t('history.deleted'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('history.deleteFailed'));
    }
  };

  /** 清空普通历史记录并保留已收藏条目 */
  const handleClearUnstarred = async () => {
    try {
      await clearHistory(true);
      setReloadTick((tick) => tick + 1);
      toast.success(t('history.clearedUnstarred'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('history.clearFailed'));
    }
  };

  /** 导出当前可见收藏条目为 Markdown 或 CSV（移动端优先走系统分享或复制） */
  const handleExportFavorites = async (format: 'md' | 'csv') => {
    if (filteredRecords.length === 0) {
      toast.info(t('history.noFavoritesToExport'));
      return;
    }
    const isMobile = isMobilePlatform();
    const dateSlug = formatExportDate();
    const isCsv = format === 'csv';
    const filename = isCsv
      ? `snaptrans-favorites-${dateSlug}.csv`
      : `snaptrans-favorites-${dateSlug}.md`;
    const content = isCsv
      ? formatFavoritesCsv(filteredRecords)
      : formatFavoritesMarkdown(filteredRecords);
    const mimeType = isCsv ? 'text/csv;charset=utf-8' : 'text/markdown;charset=utf-8';

    try {
      const outcome = await exportTextFile(filename, content, mimeType, isMobile);
      if (outcome === 'cancelled') return;

      if (outcome === 'shared') {
        toast.success(t('history.exportedShared', { count: filteredRecords.length }));
        return;
      }
      if (outcome === 'copied') {
        toast.success(t('history.exportedCopied', { count: filteredRecords.length }));
        return;
      }
      if (isCsv) {
        toast.success(t('history.exportedCsv', { count: filteredRecords.length }));
      } else {
        toast.success(t('history.exportedMarkdown', { count: filteredRecords.length }), {
          duration: 4500,
          action: {
            label: t('history.alsoExportCsv'),
            onClick: () => void handleExportFavorites('csv'),
          },
        });
      }
    } catch {
      toast.error(t('history.exportFailed'));
    }
  };

  /** 仅在关键词输入时防抖加载；切换筛选标签或刷新时立即请求，避免旧数据短暂闪烁 */
  useEffect(() => {
    let active = true;
    const isKeywordChange = keyword !== prevKeywordRef.current;
    prevKeywordRef.current = keyword;
    const delay = isKeywordChange ? 150 : 0;

    setIsLoading(true);
    const load = async () => {
      try {
        const list = await listHistory(keyword, onlyFavorites, HISTORY_FETCH_LIMIT);
        if (active) {
          setRecords(list);
        }
      } catch (err) {
        if (active) {
          toast.error(err instanceof Error ? err.message : t('history.loadFailed'));
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };

    const timer = delay > 0 ? window.setTimeout(() => void load(), delay) : null;
    if (delay === 0) {
      void load();
    }

    return () => {
      active = false;
      if (timer !== null) {
        window.clearTimeout(timer);
      }
    };
  }, [keyword, onlyFavorites, reloadTick]);

  return {
    records: filteredRecords,
    totalLoaded: records.length,
    keyword,
    setKeyword,
    onlyFavorites,
    setOnlyFavorites,
    modeFilter,
    setModeFilter,
    isLoading,
    handleCopy,
    handleToggleFavorite,
    handleDelete,
    handleClearUnstarred,
    handleExportFavorites,
  };
}
