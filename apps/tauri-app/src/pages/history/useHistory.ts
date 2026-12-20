import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  downloadTextFile,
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

export type HistoryModeFilter = 'all' | 'word' | 'sentence' | 'screenshot' | 'voice';

/** 单次从本地数据库加载的最大记录数 */
const HISTORY_FETCH_LIMIT = 500;

/** 封装历史记录与收藏页面的查询、类型筛选、收藏撤销、导出与清理逻辑 */
export function useHistory() {
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [keyword, setKeyword] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [modeFilter, setModeFilter] = useState<HistoryModeFilter>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);

  const filteredRecords =
    modeFilter === 'all'
      ? records
      : records.filter((item) => item.mode === modeFilter);

  /** 复制单条记录的译文 */
  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('已复制译文');
    } catch {
      toast.error('复制失败');
    }
  };

  /** 恢复被误取消收藏的记录 */
  const handleRestoreFavorite = async (id: number) => {
    try {
      await toggleFavorite(id);
      setReloadTick((tick) => tick + 1);
      toast.success('已恢复收藏');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '恢复失败');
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
        toast.success('已加入收藏');
      } else {
        toast.success('已取消收藏', {
          action: {
            label: '撤销',
            onClick: () => void handleRestoreFavorite(id),
          },
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  /** 删除单条记录 */
  const handleDelete = async (id: number) => {
    try {
      await deleteHistory(id);
      setRecords((prev) => prev.filter((item) => item.id !== id));
      toast.success('已删除');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    }
  };

  /** 清空普通历史记录并保留已收藏条目 */
  const handleClearUnstarred = async () => {
    try {
      await clearHistory(true);
      setReloadTick((tick) => tick + 1);
      toast.success('已清空未收藏记录');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '清空失败');
    }
  };

  /** 导出当前可见收藏条目为 Markdown 或 CSV（UTF-8 BOM） */
  const handleExportFavorites = (format: 'md' | 'csv') => {
    if (filteredRecords.length === 0) {
      toast.info('当前没有可导出的收藏内容');
      return;
    }
    const dateSlug = formatExportDate();
    try {
      if (format === 'csv') {
        downloadTextFile(
          `snaptrans-favorites-${dateSlug}.csv`,
          formatFavoritesCsv(filteredRecords),
          'text/csv;charset=utf-8',
        );
        toast.success(`已导出 ${filteredRecords.length} 条收藏（CSV）`);
      } else {
        downloadTextFile(
          `snaptrans-favorites-${dateSlug}.md`,
          formatFavoritesMarkdown(filteredRecords),
          'text/markdown;charset=utf-8',
        );
        toast.success(`已导出 ${filteredRecords.length} 条收藏（Markdown）`, {
          action: {
            label: '同时导出 CSV',
            onClick: () => handleExportFavorites('csv'),
          },
        });
      }
    } catch {
      toast.error('导出失败，请稍后重试');
    }
  };

  /** 随筛选条件与关键词防抖加载本地记录，忽略过期响应 */
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setIsLoading(true);
      try {
        const list = await listHistory(keyword, onlyFavorites, HISTORY_FETCH_LIMIT);
        if (active) {
          setRecords(list);
        }
      } catch (err) {
        if (active) {
          toast.error(err instanceof Error ? err.message : '读取记录失败');
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }, 150);

    return () => {
      active = false;
      window.clearTimeout(timer);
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
