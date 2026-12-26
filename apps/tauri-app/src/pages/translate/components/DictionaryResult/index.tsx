import { useTranslation } from 'react-i18next';
import SpeakButton from '@/components/SpeakButton';
import { parseDictionaryOutput, stripMarkdownSyntax } from '@/pages/translate/utils';
import { isMobilePlatform } from '@/utils/platform';

interface DictionaryResultProps {
  /** 原文词条（仅词典模式用于展示词头） */
  headword: string;
  /** 原文语种提示（供词头与例句原文朗读选用发音人） */
  sourceLang?: string;
  /** 目标语种提示（供释义与例句译文朗读选用发音人） */
  targetLang?: string;
  /** 模型流式或完整译文 */
  translatedText: string;
  /** 是否以词典结构化排版尝试渲染 */
  isWordMode: boolean;
  /** 是否处于流式输出中 */
  isTranslating: boolean;
  /** 加载骨架屏的辅助阅读状态文案 */
  loadingLabel?: string;
}

/** 词典与正文的统一结果渲染组件：加载期提供贴顶零跳动骨架，词典模式自动分层排版，未命中结构时回退自然正文 */
export default function DictionaryResult({
  headword,
  sourceLang = 'auto',
  targetLang = 'auto',
  translatedText,
  isWordMode,
  isTranslating,
  loadingLabel,
}: DictionaryResultProps) {
  const { t } = useTranslation();
  const isMobile = isMobilePlatform();
  const displayWord = headword.trim();
  const showHeadword = displayWord.length > 0 && displayWord.length <= 42 && !displayWord.includes('\n');

  if (!translatedText && isTranslating) {
    if (isWordMode) {
      return (
        <div
          role="status"
          aria-live="polite"
          aria-label={loadingLabel}
          className="flex flex-col gap-4"
        >
          {/* 词头即时回显 + 音标骨架，避免首字返回时跳位 */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {showHeadword && (
              <h2 className="text-xl font-semibold tracking-tight text-[var(--color-ink)]">
                {displayWord}
              </h2>
            )}
            <span aria-hidden="true" className="skeleton-shimmer h-4 w-20 rounded-md" />
          </div>

          {/* 词性与核心释义骨架 */}
          <div aria-hidden="true" className="flex flex-col gap-2.5">
            <div className="flex items-center gap-2.5">
              <span className="skeleton-shimmer h-5 w-12 shrink-0 rounded-md" />
              <span className="skeleton-shimmer h-4 w-[78%] max-w-[260px] rounded-md" />
            </div>
            <div className="flex items-center gap-2.5">
              <span className="skeleton-shimmer h-5 w-12 shrink-0 rounded-md" />
              <span className="skeleton-shimmer h-4 w-[58%] max-w-[200px] rounded-md" />
            </div>
          </div>

          {/* 双语例句柔色容器骨架 */}
          <div
            aria-hidden="true"
            className="flex flex-col gap-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5"
          >
            <span className="skeleton-shimmer h-3.5 w-[82%] rounded-md" />
            <span className="skeleton-shimmer h-3 w-[56%] rounded-md" />
          </div>
        </div>
      );
    }

    return (
      <div
        role="status"
        aria-live="polite"
        aria-label={loadingLabel}
        className="flex max-w-[70ch] flex-col gap-3 pt-1"
      >
        <span aria-hidden="true" className="skeleton-shimmer h-4 w-[92%] rounded-md" />
        <span aria-hidden="true" className="skeleton-shimmer h-4 w-[78%] rounded-md" />
        <span aria-hidden="true" className="skeleton-shimmer h-4 w-[52%] rounded-md" />
      </div>
    );
  }

  const parsed = isWordMode ? parseDictionaryOutput(translatedText) : null;

  if (!parsed) {
    const fallbackText = isWordMode ? stripMarkdownSyntax(translatedText) : translatedText;
    return (
      <p className="max-w-[70ch] whitespace-pre-wrap text-[16px] leading-relaxed text-[var(--color-ink)]">
        {fallbackText}
        {isTranslating && <span className="streaming-cursor text-[var(--color-ink-muted)]" />}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 词头与音标 */}
      {(showHeadword || parsed.phonetic) && (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          {showHeadword && (
            <h2 className="text-xl font-semibold tracking-tight text-[var(--color-ink)]">
              {displayWord}
            </h2>
          )}
          {parsed.phonetic && (
            <span className="text-sm text-[var(--color-ink-muted)] tabular-nums">
              {parsed.phonetic}
            </span>
          )}
          {!isTranslating && displayWord && (
            <SpeakButton
              id="translate:dict:headword"
              text={displayWord}
              langHint={sourceLang}
              label={t('tts.speakHeadword')}
              size="2xs"
            />
          )}
        </div>
      )}

      {/* 词性标签与核心释义（喇叭紧贴文字末尾内联摆放，悬停显亮，避免右侧图标墙） */}
      {parsed.entries.length > 0 && (
        <div className="flex flex-col gap-2">
          {parsed.entries.map((entry, idx) => (
            <div key={idx} className="group/entry flex items-start gap-2.5">
              {entry.pos && (
                <span className="mt-0.5 shrink-0 rounded-md bg-[var(--color-surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--color-ink-secondary)]">
                  {entry.pos}
                </span>
              )}
              <span className="text-[15px] leading-relaxed text-[var(--color-ink)]">
                {entry.meaning}
                {!isTranslating && entry.meaning.trim() && (
                  <SpeakButton
                    id={`translate:dict:entry:${idx}`}
                    text={entry.meaning}
                    langHint={targetLang}
                    label={t('tts.speakTranslation')}
                    size="2xs"
                    inline
                    className="ml-1 -mt-0.5"
                    idleClassName={
                      isMobile
                        ? 'opacity-60'
                        : 'opacity-60 [@media(hover:hover)]:opacity-30 group-hover/entry:opacity-100 focus-visible:opacity-100'
                    }
                  />
                )}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* 双语例句柔色容器（原文行与译文行各自紧贴末尾内联喇叭） */}
      {parsed.examples.length > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5">
          {parsed.examples.map((ex, idx) => (
            <div
              key={idx}
              className={`flex flex-col gap-1.5 ${
                idx > 0 ? 'border-t border-[var(--color-border)] pt-3' : ''
              }`}
            >
              <p className="group/src text-sm leading-relaxed text-[var(--color-ink)]">
                {ex.source}
                {!isTranslating && ex.source.trim() && (
                  <SpeakButton
                    id={`translate:dict:example:${idx}:src`}
                    text={ex.source}
                    langHint={sourceLang}
                    label={t('tts.speakSource')}
                    size="2xs"
                    inline
                    className="ml-1 -mt-0.5"
                    idleClassName={
                      isMobile
                        ? 'opacity-60'
                        : 'opacity-60 [@media(hover:hover)]:opacity-30 group-hover/src:opacity-100 focus-visible:opacity-100'
                    }
                  />
                )}
              </p>
              {ex.translation && (
                <p className="group/dst text-xs leading-relaxed text-[var(--color-ink-secondary)]">
                  {ex.translation}
                  {!isTranslating && ex.translation.trim() && (
                    <SpeakButton
                      id={`translate:dict:example:${idx}:dst`}
                      text={ex.translation}
                      langHint={targetLang}
                      label={t('tts.speakTranslation')}
                      size="2xs"
                      inline
                      className="ml-1 -mt-0.5"
                      idleClassName={
                        isMobile
                          ? 'opacity-60'
                          : 'opacity-60 [@media(hover:hover)]:opacity-30 group-hover/dst:opacity-100 focus-visible:opacity-100'
                      }
                    />
                  )}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      {isTranslating && (
        <span className="streaming-cursor self-start text-[var(--color-ink-muted)]" />
      )}
    </div>
  );
}
