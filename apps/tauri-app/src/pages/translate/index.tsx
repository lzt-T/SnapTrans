import type { KeyboardEvent } from 'react';
import {
  ArrowLeftRight,
  Copy,
  KeyRound,
  Loader2,
  RotateCcw,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import {
  MODE_LABEL_MAP,
  SOURCE_LANGUAGES,
  TARGET_LANGUAGES,
  TRANSLATE_MODES,
} from '@/constants/languages';
import type { HistoryRecord } from '@/types/translate';
import { useTranslate } from './useTranslate';

interface TranslatePageProps {
  restoredRecord: HistoryRecord | null;
  onRestoredHandled: () => void;
  onOpenSettings: () => void;
}

/** 词句翻译主页面：极简双卡片响应式布局，宽屏对开、窄屏堆叠 */
export default function TranslatePage({
  restoredRecord,
  onRestoredHandled,
  onOpenSettings,
}: TranslatePageProps) {
  const {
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
  } = useTranslate({
    restoredRecord,
    onRestoredHandled,
    onOpenSettings,
  });

  const resolvedLabel = resolvedMode ? MODE_LABEL_MAP[resolvedMode] : null;

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      void handleTranslate();
    }
  };

  return (
    <div className="mx-auto flex h-full w-full max-w-5xl flex-col gap-4 px-4 pb-6 pt-3 sm:px-6">
      {/* 语种选择与模式切换条 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 rounded-full bg-white p-1 shadow-xs ring-1 ring-zinc-200/70 dark:bg-zinc-900 dark:ring-zinc-800">
          <select
            aria-label="源语言"
            value={sourceLang}
            onChange={(e) => setSourceLang(e.target.value)}
            className="cursor-pointer rounded-full bg-transparent px-3 py-1.5 text-sm font-medium text-zinc-700 outline-none transition-colors hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {SOURCE_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code} className="bg-white dark:bg-zinc-900">
                {lang.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleSwapLanguages}
            disabled={!canSwapLang}
            title={canSwapLang ? '互换语言' : '自动检测不支持互换'}
            aria-label="互换语言"
            className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-500 transition-all hover:bg-zinc-100 hover:text-zinc-800 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-35 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
          </button>

          <select
            aria-label="目标语言"
            value={targetLang}
            onChange={(e) => setTargetLang(e.target.value)}
            className="cursor-pointer rounded-full bg-transparent px-3 py-1.5 text-sm font-medium text-zinc-700 outline-none transition-colors hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {TARGET_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code} className="bg-white dark:bg-zinc-900">
                {lang.label}
              </option>
            ))}
          </select>
        </div>

        {/* 翻译模式胶囊 */}
        <div
          role="tablist"
          aria-label="翻译模式"
          className="flex items-center gap-0.5 rounded-full bg-zinc-200/60 p-1 dark:bg-zinc-900"
        >
          {TRANSLATE_MODES.map((item) => {
            const active = mode === item.value;
            return (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMode(item.value)}
                className={`cursor-pointer rounded-full px-3.5 py-1 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                  active
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 原文与译文双卡片工作区 */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 md:grid-cols-2">
        {/* 原文输入卡片 */}
        <section className="flex min-h-[220px] flex-col rounded-2xl bg-white p-5 shadow-xs ring-1 ring-zinc-200/70 transition-shadow focus-within:ring-indigo-400/70 dark:bg-zinc-900 dark:ring-zinc-800 dark:focus-within:ring-indigo-500/60">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-400 dark:text-zinc-500">原文</span>
            {sourceText && (
              <button
                type="button"
                onClick={handleClear}
                aria-label="清空原文"
                className="flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-xs text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
                清空
              </button>
            )}
          </div>

          <textarea
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="输入单词、短语或句子…"
            className="min-h-0 flex-1 resize-none bg-transparent text-[16px] leading-relaxed text-zinc-900 outline-none placeholder:text-zinc-300 dark:text-zinc-100 dark:placeholder:text-zinc-600"
          />

          <div className="mt-4 flex items-center justify-between gap-3 pt-2">
            <span className="text-xs text-zinc-400 tabular-nums dark:text-zinc-500">
              {sourceText.length} 字 · Ctrl+Enter
            </span>

            <button
              type="button"
              onClick={() => void handleTranslate()}
              disabled={!canTranslate}
              className="flex cursor-pointer items-center gap-1.5 rounded-full bg-indigo-600 px-5 py-2 text-sm font-medium text-white shadow-xs transition-all hover:bg-indigo-500 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-indigo-500 dark:hover:bg-indigo-400 dark:focus-visible:ring-offset-zinc-900"
            >
              {isTranslating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  翻译中
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  翻译
                </>
              )}
            </button>
          </div>
        </section>

        {/* 译文结果卡片 */}
        <section className="flex min-h-[220px] flex-col rounded-2xl bg-indigo-50/40 p-5 ring-1 ring-indigo-100/80 dark:bg-zinc-900/70 dark:ring-zinc-800">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">译文</span>
              {resolvedLabel && (
                <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                  {resolvedLabel}
                </span>
              )}
            </div>

            {translatedText && (
              <div className="flex items-center gap-1">
                {historyId !== null && (
                  <button
                    type="button"
                    onClick={() => void handleToggleFavorite()}
                    title={isFavorite ? '移出生词本' : '加入生词本'}
                    aria-label={isFavorite ? '移出生词本' : '加入生词本'}
                    className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                      isFavorite
                        ? 'bg-amber-100 text-amber-500 dark:bg-amber-500/20 dark:text-amber-400'
                        : 'text-zinc-400 hover:bg-white hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200'
                    }`}
                  >
                    <Star className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleCopyResult()}
                  title="复制译文"
                  aria-label="复制译文"
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-zinc-400 transition-all hover:bg-white hover:text-zinc-700 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                >
                  <Copy className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {errorMessage ? (
              <div className="flex h-full flex-col items-start justify-center gap-3 text-sm">
                <p className="leading-relaxed text-rose-600 dark:text-rose-400">{errorMessage}</p>
                <div className="flex items-center gap-2">
                  {!hasApiKey ? (
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="flex cursor-pointer items-center gap-1.5 rounded-full bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      去设置
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleTranslate()}
                      className="flex cursor-pointer items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-700 shadow-xs ring-1 ring-zinc-200 transition-colors hover:bg-zinc-50 dark:bg-zinc-800 dark:text-zinc-200 dark:ring-zinc-700"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      重试
                    </button>
                  )}
                </div>
              </div>
            ) : translatedText ? (
              <p className="whitespace-pre-wrap text-[16px] leading-relaxed text-zinc-900 dark:text-zinc-100">
                {translatedText}
                {isTranslating && <span className="streaming-cursor text-indigo-500" />}
              </p>
            ) : isTranslating ? (
              <div className="flex h-full items-center gap-2 text-sm text-indigo-500/80 dark:text-indigo-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                正在思考译文…
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                {!hasApiKey ? (
                  <>
                    <p className="text-sm text-zinc-500 dark:text-zinc-400">
                      添加访问密钥即可开始体验流式翻译
                    </p>
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="mt-1 flex cursor-pointer items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-medium text-indigo-600 shadow-xs ring-1 ring-indigo-200/80 transition-all hover:bg-indigo-50 active:scale-95 dark:bg-zinc-800 dark:text-indigo-300 dark:ring-zinc-700 dark:hover:bg-zinc-700"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      前往设置
                    </button>
                  </>
                ) : (
                  <p className="text-sm text-zinc-400 dark:text-zinc-500">
                    单词给出音标与例句，句子直接自然译出
                  </p>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
