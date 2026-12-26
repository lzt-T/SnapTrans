import { useEffect, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeftRight,
  ArrowUpRight,
  ClipboardPaste,
  Copy,
  History,
  KeyRound,
  RotateCcw,
  ScanText,
  Send,
  Square,
  Star,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import ConfirmDialog from '@/components/ui/confirm-dialog';
import SpeakButton from '@/components/SpeakButton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  getModeLabel,
  getSourceLanguages,
  getTargetLanguages,
  getTranslateModes,
} from '@/constants/languages';
import DictionaryResult from '@/pages/translate/components/DictionaryResult';
import { STARTER_PHRASES } from '@/pages/translate/constants';
import { useTranslate } from '@/pages/translate/useTranslate';
import {
  formatRecentPreview,
  parseDictionaryOutput,
  predictWordMode,
} from '@/pages/translate/utils';
import type { HistoryRecord } from '@/types/translate';
import { isMobilePlatform } from '@/utils/platform';

interface TranslatePageProps {
  restoredRecord: HistoryRecord | null;
  onRestoredHandled: () => void;
  onOpenSettings: () => void;
  shortcutScreenshot: string;
  onQuickScreenshot: () => Promise<void>;
  isVisible?: boolean;
}

/** 词句翻译主页面：极简墨白一体台，左栏专注语种与输入，右栏承载模式、译文与截图快捷入口 */
export default function TranslatePage({
  restoredRecord,
  onRestoredHandled,
  onOpenSettings,
  shortcutScreenshot,
  onQuickScreenshot,
  isVisible = true,
}: TranslatePageProps) {
  const {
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
    handleCancel,
    handlePasteAndTranslate,
    handleClear,
    handleSelectRecent,
    handleClearRecent,
    handleSwapLanguages,
    handleCopyResult,
    handleToggleFavorite,
  } = useTranslate({
    restoredRecord,
    onRestoredHandled,
    onOpenSettings,
    isVisible,
  });

  const { t } = useTranslation();
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const isMobile = isMobilePlatform();
  const screenshotKeyLabel = shortcutScreenshot.trim() || 'F2';
  const sourceLanguages = getSourceLanguages();
  const targetLanguages = getTargetLanguages();
  const translateModes = getTranslateModes();
  const resolvedLabel = resolvedMode ? getModeLabel(resolvedMode) : null;
  const isWordMode =
    resolvedMode !== null
      ? resolvedMode === 'word'
      : mode === 'word' || (mode === 'auto' && predictWordMode(translatedSource));
  // 词典结构化视图下拆读词头与例句，不在顶栏混读音标与词性标签
  const isStructuredDict =
    isWordMode && translatedText.trim().length > 0 && parseDictionaryOutput(translatedText) !== null;
  const showRecent = !isMobile && !sourceText && recentRecords.length > 0;

  /** 桌面端翻译中按 Esc 快速取消，避免拦截弹窗或输入法组合态 */
  useEffect(() => {
    if (isMobile || !isVisible || !isTranslating || confirmClearOpen) return;
    const handleGlobalKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (event.isComposing || event.keyCode === 229) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      event.preventDefault();
      handleCancel();
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isMobile, isVisible, isTranslating, confirmClearOpen, handleCancel]);

  /** 桌面端 Enter 直接翻译、Shift+Enter 换行（兼容 Ctrl/Cmd+Enter 并规避输入法选词误触） */
  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (isMobile || event.key !== 'Enter') return;
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.ctrlKey || event.metaKey || !event.shiftKey) {
      event.preventDefault();
      if (canTranslate) {
        void handleTranslate();
      }
    }
  };

  return (
    <div className="mx-auto flex h-full w-full max-w-5xl flex-col px-3 pb-4 pt-2 sm:px-6 sm:pb-6 sm:pt-3">
      {/* 一体化无缝对开墨白工作台 */}
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] md:grid-cols-2">
        {/* 左栏：语种选择 + 原文输入 + 底部唯一主按钮 */}
        <section className="flex min-h-[210px] flex-col bg-[var(--color-surface)]">
          {/* 左顶栏：仅保留语种互换与清空，确保 920px 窗宽下长语种零挤撞 */}
          <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--color-border)] px-3.5 sm:px-4">
            <div className="flex min-w-0 items-center gap-0.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-1 py-0.5">
              <Select value={sourceLang} onValueChange={setSourceLang}>
                <SelectTrigger
                  aria-label={t('translate.sourceLangAria')}
                  className="h-7 rounded-md px-2 text-[13px] font-medium hover:bg-[var(--color-surface-muted)]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sourceLanguages.map((lang) => (
                    <SelectItem key={lang.code} value={lang.code}>
                      {lang.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <button
                type="button"
                onClick={handleSwapLanguages}
                disabled={!canSwapLang}
                title={canSwapLang ? t('translate.swapLanguages') : t('translate.swapDisabledHint')}
                aria-label={t('translate.swapLanguages')}
                className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--color-ink-muted)] transition-colors duration-150 hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-strong)] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
              </button>

              <Select value={targetLang} onValueChange={setTargetLang}>
                <SelectTrigger
                  aria-label={t('translate.targetLangAria')}
                  className="h-7 rounded-md px-2 text-[13px] font-medium hover:bg-[var(--color-surface-muted)]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {targetLanguages.map((lang) => (
                    <SelectItem key={lang.code} value={lang.code}>
                      {lang.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {sourceText && (
              <div className="flex shrink-0 items-center gap-0.5">
                {sourceText.trim() && (
                  <SpeakButton
                    id="translate:source"
                    text={sourceText}
                    langHint={sourceLang}
                    label={t('tts.speakSource')}
                  />
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={handleClear}
                  aria-label={t('translate.clearSourceAria')}
                  className="text-[var(--color-ink-muted)]"
                >
                  <X className="h-3.5 w-3.5" />
                  {t('common.clear')}
                </Button>
              </div>
            )}
          </div>

          {/* 移动端专属精简模式切换条，避免与长语种挤在同一行 */}
          <div className="flex items-center border-b border-[var(--color-border)] px-3.5 py-1.5 md:hidden">
            <div
              role="tablist"
              aria-label={t('translate.modeTablistAria')}
              className="flex items-center gap-0.5 rounded-full bg-[var(--color-surface-muted)] p-0.5"
            >
              {translateModes.map((item) => {
                const active = mode === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setMode(item.value)}
                    className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-all duration-150 ${
                      active
                        ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                        : 'text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 原文编辑区 */}
          <div className="flex min-h-0 flex-1 flex-col px-4 pb-3 pt-4 sm:px-5">
            <textarea
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={t('translate.inputPlaceholder')}
              className="min-h-[84px] flex-1 resize-none bg-transparent text-[16px] leading-relaxed text-[var(--color-ink)] outline-none placeholder:text-[var(--color-ink-muted)]/75"
            />

            {!sourceText && (
              <div className="mt-3 flex items-center">
                <Button
                  type="button"
                  variant="subtle"
                  size="sm"
                  onClick={() => void handlePasteAndTranslate()}
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  {t('translate.pasteAndTranslate')}
                </Button>
              </div>
            )}
          </div>

          {/* 桌面端空态最近记录（有输入时自动收起，移动端不占位） */}
          {showRecent && (
            <div className="hidden border-t border-[var(--color-border)] px-4 py-3 md:block sm:px-5">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink-muted)]">
                  <History className="h-3.5 w-3.5" />
                  {t('translate.recentTitle')}
                </span>
                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(true)}
                  className="cursor-pointer rounded px-1.5 py-0.5 text-xs text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]"
                >
                  {t('common.clear')}
                </button>
              </div>
              <div className="flex flex-col">
                {recentRecords.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectRecent(item)}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--color-surface-subtle)]"
                  >
                    <span className="max-w-[44%] shrink-0 truncate font-medium text-[var(--color-ink)]">
                      {item.sourceText}
                    </span>
                    <span className="text-[var(--color-ink-muted)]">—</span>
                    <span className="min-w-0 flex-1 truncate text-[var(--color-ink-secondary)]">
                      {formatRecentPreview(item.translatedText)}
                    </span>
                    {item.isFavorite && (
                      <Star
                        aria-label={t('common.favorited')}
                        className="h-3 w-3 shrink-0 fill-current text-[var(--color-star)]"
                      />
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 左底栏：清晰易读的字数/快捷键提示 + 单屏唯一主 CTA */}
          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--color-border)] px-4 py-3 sm:px-5">
            <span className="min-w-0 truncate text-xs text-[var(--color-ink-muted)] tabular-nums">
              {t('translate.charCount', { count: sourceText.length })}
              {!isMobile ? ` · ${t('translate.shortcutHint')}` : ''}
            </span>

            {isTranslating ? (
              <Button
                type="button"
                variant="outline"
                onClick={handleCancel}
                aria-label={t('translate.cancelAction')}
                title={!isMobile ? t('translate.cancelActionTitle') : t('translate.cancelAction')}
                className="focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-surface)]"
              >
                <Square className="h-3 w-3 fill-current" />
                {t('translate.cancelAction')}
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => void handleTranslate()}
                disabled={!canTranslate}
                className="focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-surface)]"
              >
                <Send className="h-3.5 w-3.5" />
                {t('translate.translateAction')}
              </Button>
            )}
          </div>
        </section>

        {/* 右栏：模式切换 + 截图副入口 + 译文/空态 */}
        <section className="flex min-h-[200px] flex-col border-t border-[var(--color-border)] bg-[var(--color-surface-subtle)] md:border-l md:border-t-0">
          {/* 右顶栏：桌面端放模式分段与次级截图按钮，移动端精简为译文与操作图标 */}
          <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--color-border)] px-3.5 sm:px-4">
            <div className="flex min-w-0 items-center gap-2">
              <div
                role="tablist"
                aria-label={t('translate.modeTablistAria')}
                className="hidden items-center gap-0.5 rounded-full bg-[var(--color-surface-muted)] p-0.5 md:flex"
              >
                {translateModes.map((item) => {
                  const active = mode === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setMode(item.value)}
                      className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-strong)] ${
                        active
                          ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                          : 'text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <span className="text-xs font-medium text-[var(--color-ink-secondary)] md:hidden">
                {t('translate.translationLabel')}
              </span>

              {resolvedLabel && (translatedText || isTranslating) && (
                <span className="rounded-md bg-[var(--color-surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--color-ink-secondary)]">
                  {resolvedLabel}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {translatedText && (
                <>
                  {historyId !== null && (
                    <button
                      type="button"
                      onClick={() => void handleToggleFavorite()}
                      title={isFavorite ? t('common.unfavorite') : t('common.favorite')}
                      aria-label={isFavorite ? t('common.unfavorite') : t('common.favorite')}
                      className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-strong)] ${
                        isFavorite
                          ? 'bg-[var(--color-star-bg)] text-[var(--color-star)]'
                          : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]'
                      }`}
                    >
                      <Star
                        className={`h-3.5 w-3.5 ${isFavorite ? 'star-pop fill-current' : ''}`}
                      />
                    </button>
                  )}

                  {!isTranslating && !isStructuredDict && (
                    <SpeakButton
                      id="translate:result"
                      text={translatedText}
                      langHint={targetLang}
                      label={t('tts.speakTranslation')}
                    />
                  )}

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => void handleCopyResult()}
                    title={t('common.copyTranslation')}
                    aria-label={t('common.copyTranslation')}
                    className="text-[var(--color-ink-muted)]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                </>
              )}

              {!isMobile && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => void onQuickScreenshot()}
                  title={t('translate.screenshotTitle', { key: screenshotKeyLabel })}
                  aria-label={t('translate.screenshotAria')}
                  className="ml-0.5"
                >
                  <ScanText className="h-3.5 w-3.5 text-[var(--color-ink-secondary)]" />
                  <span>{t('translate.screenshotShort')}</span>
                  <kbd className="rounded bg-[var(--color-surface-muted)] px-1 py-0.5 text-[10px] font-medium leading-none text-[var(--color-ink-secondary)]">
                    {screenshotKeyLabel}
                  </kbd>
                </Button>
              )}
            </div>
          </div>

          {/* 译文内容 / 空态引导 */}
          <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
            {errorMessage ? (
              <div className="flex h-full flex-col items-start justify-center gap-3 text-sm">
                <p className="leading-relaxed text-[var(--color-danger)]">{errorMessage}</p>
                {!hasApiKey ? (
                  <Button type="button" size="sm" onClick={onOpenSettings}>
                    <KeyRound className="h-3.5 w-3.5" />
                    {t('common.openSettings')}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleTranslate()}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t('common.retry')}
                  </Button>
                )}
              </div>
            ) : translatedText || isTranslating ? (
              <DictionaryResult
                headword={translatedSource}
                sourceLang={sourceLang}
                targetLang={targetLang}
                translatedText={translatedText}
                isWordMode={isWordMode}
                isTranslating={isTranslating}
                loadingLabel={t('translate.translating')}
              />
            ) : !hasApiKey ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <p className="text-sm text-[var(--color-ink-secondary)]">
                  {t('translate.missingKeyHint')}
                </p>
                <Button type="button" size="sm" onClick={onOpenSettings}>
                  <KeyRound className="h-3.5 w-3.5" />
                  {t('common.openSettings')}
                </Button>
              </div>
            ) : isMobile ? (
              <div className="flex h-full items-center justify-center text-center">
                <p className="text-sm text-[var(--color-ink-muted)]">
                  {t('translate.mobileEmptyHint')}
                </p>
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-4 px-2 text-center">
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-medium text-[var(--color-ink)]">
                    {t('translate.desktopEmptyHint', { key: screenshotKeyLabel })}
                  </p>
                  <p className="text-xs text-[var(--color-ink-muted)]">
                    {t('translate.starterTitle')}
                  </p>
                </div>

                <div className="flex w-full max-w-xs flex-col gap-2">
                  {STARTER_PHRASES.map((phrase) => (
                    <button
                      key={phrase}
                      type="button"
                      onClick={() => void handleTranslate(phrase)}
                      className="group flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2.5 text-left text-[13px] font-medium text-[var(--color-ink)] transition-all duration-150 hover:-translate-y-0.5 hover:border-[var(--color-border-strong)] active:translate-y-0"
                    >
                      <span className="truncate">{phrase}</span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--color-ink-muted)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--color-ink)]" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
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
          void handleClearRecent();
        }}
      />
    </div>
  );
}
