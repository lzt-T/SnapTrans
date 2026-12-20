import { Copy, Download, Loader2, Search, Star, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LANGUAGE_LABEL_MAP, MODE_LABEL_MAP } from '@/constants/languages';
import { useHistory, type HistoryModeFilter } from '@/pages/history/useHistory';
import type { HistoryRecord } from '@/types/translate';

interface HistoryPageProps {
  /** 点击记录卡片后回填到翻译页 */
  onRestore: (record: HistoryRecord) => void;
}

/** 记录类型筛选选项 */
const MODE_FILTER_OPTIONS: Array<{ value: HistoryModeFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'word', label: '词典' },
  { value: 'sentence', label: '句子' },
  { value: 'screenshot', label: '截图' },
  { value: 'voice', label: '语音' },
];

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

/** 历史记录与收藏页面：一体化墨白容器内的细线紧凑列表流 */
export default function HistoryPage({ onRestore }: HistoryPageProps) {
  const {
    records,
    totalLoaded,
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
  } = useHistory();

  return (
    <div className="mx-auto flex h-full w-full max-w-4xl flex-col px-3 pb-4 pt-2 sm:px-6 sm:pb-6 sm:pt-3">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]">
        {/* 集成工具栏：凹陷筛选分段 + 胶囊搜索 + 导出/清空 */}
        <div className="flex shrink-0 flex-col gap-2 border-b border-[var(--color-border)] px-3.5 py-2.5 sm:px-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div
              role="tablist"
              aria-label="记录筛选"
              className="flex items-center gap-0.5 rounded-full bg-[var(--color-surface-muted)] p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={!onlyFavorites}
                onClick={() => setOnlyFavorites(false)}
                className={`cursor-pointer rounded-full px-3.5 py-1 text-xs font-medium transition-all duration-150 ${
                  !onlyFavorites
                    ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                    : 'text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)]'
                }`}
              >
                全部记录
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={onlyFavorites}
                onClick={() => setOnlyFavorites(true)}
                className={`flex cursor-pointer items-center gap-1 rounded-full px-3.5 py-1 text-xs font-medium transition-all duration-150 ${
                  onlyFavorites
                    ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                    : 'text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)]'
                }`}
              >
                <span>收藏</span>
                {onlyFavorites && records.length > 0 && (
                  <span className="text-[11px] text-[var(--color-ink-muted)] tabular-nums">
                    {records.length}
                  </span>
                )}
              </button>
            </div>

            <div className="flex flex-1 items-center justify-end gap-2">
              <div className="relative w-full max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--color-ink-muted)]" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="搜索原文或译文…"
                  className="w-full rounded-full border border-[var(--color-border)] bg-[var(--color-surface-subtle)] py-1.5 pl-8 pr-8 text-xs text-[var(--color-ink)] outline-none transition-colors placeholder:text-[var(--color-ink-muted)] focus:border-[var(--color-border-strong)] focus:bg-[var(--color-surface)]"
                />
                {keyword && (
                  <button
                    type="button"
                    onClick={() => setKeyword('')}
                    aria-label="清空搜索"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-full p-0.5 text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {onlyFavorites && records.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => handleExportFavorites('md')}
                  title="导出为 Markdown（提示中可同时导出 CSV）"
                >
                  <Download className="h-3.5 w-3.5" />
                  导出
                </Button>
              )}

              {!onlyFavorites && totalLoaded > 0 && (
                <button
                  type="button"
                  onClick={() => void handleClearUnstarred()}
                  title="清空未收藏的历史记录"
                  className="shrink-0 cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]"
                >
                  清空
                </button>
              )}
            </div>
          </div>

          {/* 轻量类型筛选行 */}
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="类型筛选">
            {MODE_FILTER_OPTIONS.map((opt) => {
              const active = modeFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setModeFilter(opt.value)}
                  className={`cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors duration-150 ${
                    active
                      ? 'bg-[var(--color-surface-muted)] text-[var(--color-ink)]'
                      : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-subtle)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 细线分隔紧凑列表流 */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {isLoading ? (
            <div className="flex h-48 items-center justify-center gap-2 text-sm text-[var(--color-ink-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              正在读取…
            </div>
          ) : records.length === 0 ? (
            <div className="flex h-56 flex-col items-center justify-center gap-1.5 px-4 text-center">
              <p className="text-sm font-medium text-[var(--color-ink)]">
                {modeFilter !== 'all'
                  ? '该分类下暂无记录'
                  : onlyFavorites
                    ? '还没有收藏任何内容'
                    : '暂无翻译记录'}
              </p>
              <p className="text-xs text-[var(--color-ink-muted)]">
                {onlyFavorites
                  ? '在翻译、语音或截图结果右上角点亮星标即可收藏'
                  : '开始翻译后，这里会自动保存历史记录'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--color-border)]">
              {records.map((item) => {
                const sourceLabel = LANGUAGE_LABEL_MAP[item.sourceLang] ?? item.sourceLang;
                const targetLabel = LANGUAGE_LABEL_MAP[item.targetLang] ?? item.targetLang;
                const modeLabel = MODE_LABEL_MAP[item.mode] ?? '句子';

                return (
                  <article
                    key={item.id}
                    onClick={() => onRestore(item)}
                    className="group flex cursor-pointer items-center gap-3 px-4 py-3.5 transition-colors duration-150 hover:bg-[var(--color-surface-subtle)] sm:px-5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--color-ink-muted)]">
                        <span className="rounded-md bg-[var(--color-surface-muted)] px-1.5 py-0.5 font-medium text-[var(--color-ink-secondary)]">
                          {modeLabel}
                        </span>
                        <span>
                          {sourceLabel} → {targetLabel}
                        </span>
                        <span className="tabular-nums">{formatTime(item.createdAt)}</span>
                      </div>

                      <p className="line-clamp-1 text-sm font-medium text-[var(--color-ink)]">
                        {item.sourceText}
                      </p>
                      <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap text-xs leading-relaxed text-[var(--color-ink-secondary)]">
                        {item.translatedText}
                      </p>
                    </div>

                    <div
                      className="flex shrink-0 items-center gap-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => void handleCopy(item.translatedText)}
                        aria-label="复制译文"
                        title="复制译文"
                        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-muted)] transition-all duration-150 hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)] sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item.id)}
                        aria-label="删除记录"
                        title="删除记录"
                        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-muted)] transition-all duration-150 hover:bg-[var(--color-danger-bg)] hover:text-[var(--color-danger)] sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleFavorite(item.id)}
                        aria-label={item.isFavorite ? '取消收藏' : '加入收藏'}
                        title={item.isFavorite ? '取消收藏' : '加入收藏'}
                        className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors duration-150 ${
                          item.isFavorite
                            ? 'text-[var(--color-star)] hover:bg-[var(--color-star-bg)]'
                            : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)] sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100'
                        }`}
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${item.isFavorite ? 'star-pop fill-current' : ''}`}
                        />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
