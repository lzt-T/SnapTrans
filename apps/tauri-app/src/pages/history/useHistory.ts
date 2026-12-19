import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  clearHistory,
  deleteHistory,
  listHistory,
  toggleFavorite,
} from '@/services/translateService';
import type { HistoryRecord } from '@/types/translate';

/** 封装历史记录与生词本页面的查询、筛选、收藏与清理逻辑 */
export function useHistory() {
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [keyword, setKeyword] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);

  /** 复制单条记录的译文 */
  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('已复制译文');
    } catch {
      toast.error('复制失败');
    }
  };

  /** 切换单条记录的收藏状态，在生词本视图下自动移除取消收藏的条目 */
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
      toast.success(next ? '已加入生词本' : '已移出生词本');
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

  /** 清空普通历史记录并保留已收藏生词 */
  const handleClearUnstarred = async () => {
    try {
      await clearHistory(true);
      setReloadTick((tick) => tick + 1);
      toast.success('已清空未收藏记录');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '清空失败');
    }
  };

  /** 随筛选条件与关键词防抖加载本地记录，忽略过期响应 */
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setIsLoading(true);
      try {
        const list = await listHistory(keyword, onlyFavorites, 150);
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
    records,
    keyword,
    setKeyword,
    onlyFavorites,
    setOnlyFavorites,
    isLoading,
    handleCopy,
    handleToggleFavorite,
    handleDelete,
    handleClearUnstarred,
  };
}
