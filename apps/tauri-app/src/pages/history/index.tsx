import { Copy, Loader2, Search, Star, Trash2, X } from 'lucide-react';
import { LANGUAGE_LABEL_MAP, MODE_LABEL_MAP } from '@/constants/languages';
import type { HistoryRecord } from '@/types/translate';
import { useHistory } from './useHistory';

interface HistoryPageProps {
  /** 点击记录卡片后回填到翻译页 */
  onRestore: (record: HistoryRecord) => void;
}

/** 格式化 ISO 时间戳为简洁中文相对/短时间文本 */
function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** 历史记录与生词本页面：卡片流布局，轻量搜索与收藏管理 */
export default function HistoryPage({ onRestore }: HistoryPageProps) {
  const {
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
  } = useHistory();

  return (
    <div className="mx-auto flex h-full w-full max-w-4xl flex-col gap-4 px-4 pb-6 pt-3 sm:px-6">
      {/* 筛选胶囊与搜索栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="记录筛选"
          className="flex items-center gap-0.5 rounded-full bg-zinc-200/60 p-1 dark:bg-zinc-900"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!onlyFavorites}
            onClick={() => setOnlyFavorites(false)}
            className={`cursor-pointer rounded-full px-4 py-1.5 text-xs font-medium transition-all ${
              !onlyFavorites
                ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            全部记录
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={onlyFavorites}
            onClick={() => setOnlyFavorites(true)}
            className={`cursor-pointer rounded-full px-4 py-1.5 text-xs font-medium transition-all ${
              onlyFavorites
                ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            生词本
          </button>
        </div>

        <div className="flex flex-1 items-center justify-end gap-2">
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索原文或译文…"
              className="w-full rounded-full bg-white py-1.5 pl-9 pr-8 text-sm text-zinc-800 shadow-xs ring-1 ring-zinc-200/80 outline-none transition-shadow placeholder:text-zinc-400 focus:ring-indigo-400/80 dark:bg-zinc-900 dark:text-zinc-100 dark:ring-zinc-800 dark:placeholder:text-zinc-500"
            />
            {keyword && (
              <button
                type="button"
                onClick={() => setKeyword('')}
                aria-label="清空搜索"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-full p-0.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {!onlyFavorites && records.length > 0 && (
            <button
              type="button"
              onClick={() => void handleClearUnstarred()}
              title="清空未收藏的历史记录"
              className="shrink-0 cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium text-zinc-500 transition-colors hover:bg-zinc-200/70 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            >
              清空
            </button>
          )}
        </div>
      </div>

      {/* 卡片列表区 */}
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {isLoading ? (
          <div className="flex h-48 items-center justify-center gap-2 text-sm text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            正在读取…
          </div>
        ) : records.length === 0 ? (
          <div className="flex h-56 flex-col items-center justify-center gap-1.5 text-center">
            <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400">
              {onlyFavorites ? '生词本还是空的' : '暂无翻译记录'}
            </p>
            <p className="text-xs text-zinc-400 dark:text-zinc-500">
              {onlyFavorites
                ? '在翻译结果右上角点亮星标即可收藏'
                : '开始翻译后，这里会自动保存历史记录'}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {records.map((item) => {
              const sourceLabel = LANGUAGE_LABEL_MAP[item.sourceLang] ?? item.sourceLang;
              const targetLabel = LANGUAGE_LABEL_MAP[item.targetLang] ?? item.targetLang;
              const modeLabel = MODE_LABEL_MAP[item.mode] ?? '句子';

              return (
                <article
                  key={item.id}
                  onClick={() => onRestore(item)}
                  className="group cursor-pointer rounded-2xl bg-white p-4 shadow-xs ring-1 ring-zinc-200/70 transition-all hover:ring-indigo-300/80 dark:bg-zinc-900 dark:ring-zinc-800 dark:hover:ring-indigo-500/50"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[11px] text-zinc-400 dark:text-zinc-500">
                      <span className="rounded-full bg-zinc-100 px-2 py-0.5 font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                        {modeLabel}
                      </span>
                      <span>
                        {sourceLabel} → {targetLabel}
                      </span>
                      <span className="tabular-nums">{formatTime(item.createdAt)}</span>
                    </div>

                    <div
                      className="flex items-center gap-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => void handleToggleFavorite(item.id)}
                        aria-label={item.isFavorite ? '移出生词本' : '加入生词本'}
                        className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors ${
                          item.isFavorite
                            ? 'text-amber-500 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-500/15'
                            : 'text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200'
                        }`}
                      >
                        <Star className={`h-3.5 w-3.5 ${item.isFavorite ? 'fill-current' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopy(item.translatedText)}
                        aria-label="复制译文"
                        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item.id)}
                        aria-label="删除记录"
                        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="line-clamp-2 text-sm font-medium text-zinc-800 dark:text-zinc-100">
                    {item.sourceText}
                  </p>
                  <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">
                    {item.translatedText}
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
