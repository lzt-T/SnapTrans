import { useState } from 'react';
import { Copy, Download, Loader2, Search, Star, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import ConfirmDialog from '@/components/ui/confirm-dialog';
import SpeakButton from '@/components/SpeakButton';
import { getLanguageLabel, getModeLabel } from '@/constants/languages';
import { getCurrentLocale } from '@/i18n';
import { useHistory, type HistoryModeFilter } from '@/pages/history/useHistory';
import { parseDictionaryOutput, stripMarkdownSyntax } from '@/pages/translate/utils';
import type { HistoryRecord } from '@/types/translate';
import { isMobilePlatform } from '@/utils/platform';

interface HistoryPageProps {
  /** 点击记录卡片后回填到翻译页 */
  onRestore: (record: HistoryRecord) => void;
}

/** 记录类型筛选顺序 */
const MODE_FILTER_CODES: HistoryModeFilter[] = ['all', 'word', 'sentence', 'screenshot', 'voice'];

/** 格式化 ISO 时间戳为按当前界面语言展示的短时间文本 */
function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(getCurrentLocale(), {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface HistoryDisplayParts {
  phonetic: string | null;
  translationPreview: string;
  speakableTranslation: string;
}

/** 拆解历史记录的展示与朗读文本：词典记录将音标并入词头行、避免空行/孤立省略号，朗读跳过音标与词性 */
function getHistoryDisplayParts(item: HistoryRecord): HistoryDisplayParts {
  if (item.mode === 'word') {
    const parsed = parseDictionaryOutput(item.translatedText);
    if (parsed) {
      const entryPreview = parsed.entries
        .map((entry) => (entry.pos ? `${entry.pos} ${entry.meaning.trim()}` : entry.meaning.trim()))
        .filter(Boolean)
        .join('；');
      const entrySpeakable = parsed.entries
        .map((entry) => entry.meaning.trim())
        .filter(Boolean)
        .join('; ');
      const fallback = stripMarkdownSyntax(item.translatedText).replace(/\s*\n+\s*/g, ' ').trim();
      return {
        phonetic: parsed.phonetic,
        translationPreview: entryPreview || fallback,
        speakableTranslation: entrySpeakable || fallback,
      };
    }
    const cleaned = stripMarkdownSyntax(item.translatedText).replace(/\s*\n+\s*/g, ' ').trim();
    return {
      phonetic: null,
      translationPreview: cleaned,
      speakableTranslation: cleaned,
    };
  }

  return {
    phonetic: null,
    translationPreview: item.translatedText.replace(/\s*\n+\s*/g, ' ').trim(),
    speakableTranslation: item.translatedText,
  };
}

/** 历史记录与收藏页面：一体化墨白容器内的细线紧凑列表流 */
export default function HistoryPage({ onRestore }: HistoryPageProps) {
  const { t } = useTranslation();
  const isMobile = isMobilePlatform();
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const visibleModeFilters = isMobile
    ? MODE_FILTER_CODES.filter((code) => code !== 'screenshot')
    : MODE_FILTER_CODES;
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
              aria-label={t('history.filterAria')}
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
                {t('history.allRecords')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={onlyFavorites}
                onClick={() => setOnlyFavorites(true)}
                className={`cursor-pointer rounded-full px-3.5 py-1 text-xs font-medium transition-all duration-150 ${
                  onlyFavorites
                    ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                    : 'text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)]'
                }`}
              >
                {t('history.favorites')}
              </button>
            </div>

            <div className="flex flex-1 items-center justify-end gap-2">
              <div className="relative w-full max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--color-ink-muted)]" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder={t('history.searchPlaceholder')}
                  className="w-full rounded-full border border-[var(--color-border)] bg-[var(--color-surface-subtle)] py-1.5 pl-8 pr-8 text-xs text-[var(--color-ink)] outline-none transition-colors placeholder:text-[var(--color-ink-muted)] focus:border-[var(--color-border-strong)] focus:bg-[var(--color-surface)]"
                />
                {keyword && (
                  <button
                    type="button"
                    onClick={() => setKeyword('')}
                    aria-label={t('history.clearSearchAria')}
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
                  onClick={() => void handleExportFavorites('md')}
                  title={t('history.exportTitle')}
                >
                  <Download className="h-3.5 w-3.5" />
                  {t('common.export')}
                </Button>
              )}

              {!onlyFavorites && totalLoaded > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(true)}
                  title={t('history.clearUnstarredTitle')}
                  className="shrink-0 cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]"
                >
                  {t('common.clear')}
                </button>
              )}
            </div>
          </div>

          {/* 轻量类型筛选行与右侧静态条目计数 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="flex flex-wrap items-center gap-1"
              role="group"
              aria-label={t('history.modeFilterAria')}
            >
              {visibleModeFilters.map((value) => {
                const active = modeFilter === value;
                const label = value === 'all' ? t('common.all') : getModeLabel(value);
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setModeFilter(value)}
                    className={`cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors duration-150 ${
                      active
                        ? 'bg-[var(--color-surface-muted)] text-[var(--color-ink)]'
                        : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-subtle)] hover:text-[var(--color-ink)]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {!isLoading && (
              <span className="text-[11px] text-[var(--color-ink-muted)] tabular-nums">
                {t('history.totalCount', { count: records.length })}
              </span>
            )}
          </div>
        </div>

        {/* 细线分隔紧凑列表流 */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {isLoading ? (
            <div className="flex h-48 items-center justify-center gap-2 text-sm text-[var(--color-ink-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t('history.loading')}
            </div>
          ) : records.length === 0 ? (
            <div className="flex h-56 flex-col items-center justify-center gap-1.5 px-4 text-center">
              <p className="text-sm font-medium text-[var(--color-ink)]">
                {modeFilter !== 'all'
                  ? t('history.emptyFiltered')
                  : onlyFavorites
                    ? t('history.emptyFavorites')
                    : t('history.emptyAll')}
              </p>
              <p className="text-xs text-[var(--color-ink-muted)]">
                {onlyFavorites
                  ? isMobile
                    ? t('history.emptyFavoritesHintMobile')
                    : t('history.emptyFavoritesHint')
                  : t('history.emptyAllHint')}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--color-border)]">
              {records.map((item) => {
                const sourceLabel = getLanguageLabel(item.sourceLang);
                const targetLabel = getLanguageLabel(item.targetLang);
                const modeLabel = getModeLabel(item.mode);
                const { phonetic, translationPreview, speakableTranslation } =
                  getHistoryDisplayParts(item);

                return (
                  <article
                    key={item.id}
                    onClick={() => onRestore(item)}
                    className="group flex cursor-pointer items-center gap-3 px-4 py-3.5 transition-colors duration-150 hover:bg-[var(--color-surface-subtle)] sm:px-5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--color-ink-muted)]">
                        <span className="rounded-md bg-[var(--color-surface-muted)] px-1.5 py-0.5 font-medium text-[var(--color-ink-secondary)]">
                          {modeLabel}
                        </span>
                        <span>
                          {sourceLabel} → {targetLabel}
                        </span>
                        <span className="tabular-nums">{formatTime(item.createdAt)}</span>
                      </div>

                      <div className="flex items-start gap-2">
                        {item.sourceText.trim() ? (
                          <SpeakButton
                            id={`history:${item.id}:src`}
                            text={item.sourceText}
                            langHint={item.sourceLang}
                            label={t('tts.speakSource')}
                            size="xs"
                            className="!h-5 !w-5"
                          />
                        ) : (
                          <span aria-hidden="true" className="h-5 w-5 shrink-0" />
                        )}
                        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <p className="min-w-0 line-clamp-1 text-sm font-medium leading-5 text-[var(--color-ink)]">
                            {item.sourceText}
                          </p>
                          {phonetic && (
                            <span className="text-xs leading-5 text-[var(--color-ink-muted)] tabular-nums">
                              {phonetic}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-1 flex items-start gap-2">
                        {speakableTranslation.trim() ? (
                          <SpeakButton
                            id={`history:${item.id}:dst`}
                            text={speakableTranslation}
                            langHint={item.targetLang}
                            label={t('tts.speakTranslation')}
                            size="xs"
                            className="!h-5 !w-5"
                          />
                        ) : (
                          <span aria-hidden="true" className="h-5 w-5 shrink-0" />
                        )}
                        <p className="min-w-0 flex-1 line-clamp-2 text-xs leading-5 text-[var(--color-ink-secondary)]">
                          {translationPreview}
                        </p>
                      </div>
                    </div>

                    <div
                      className="flex shrink-0 items-center gap-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => void handleCopy(item.translatedText)}
                        aria-label={t('common.copyTranslation')}
                        title={t('common.copyTranslation')}
                        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-muted)] transition-all duration-150 hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)] sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item.id)}
                        aria-label={t('history.deleteRecord')}
                        title={t('history.deleteRecord')}
                        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-muted)] transition-all duration-150 hover:bg-[var(--color-danger-bg)] hover:text-[var(--color-danger)] sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleFavorite(item.id)}
                        aria-label={item.isFavorite ? t('common.unfavorite') : t('common.favorite')}
                        title={item.isFavorite ? t('common.unfavorite') : t('common.favorite')}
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

      <ConfirmDialog
        open={confirmClearOpen}
        title={t('history.clearConfirmTitle')}
        description={t('history.clearConfirmDescription')}
        confirmLabel={t('history.clearConfirmAction')}
        destructive
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={() => {
          setConfirmClearOpen(false);
          void handleClearUnstarred();
        }}
      />
    </div>
  );
}
