import { parseDictionaryOutput } from '@/pages/translate/utils';

interface DictionaryResultProps {
  /** 原文词条（仅词典模式用于展示词头） */
  headword: string;
  /** 模型流式或完整译文 */
  translatedText: string;
  /** 是否以词典结构化排版尝试渲染 */
  isWordMode: boolean;
  /** 是否处于流式输出中 */
  isTranslating: boolean;
}

/** 词典与正文的统一结果渲染组件：词典模式自动提取音标、词性与双语例句，未命中结构时回退自然正文 */
export default function DictionaryResult({
  headword,
  translatedText,
  isWordMode,
  isTranslating,
}: DictionaryResultProps) {
  const parsed = isWordMode ? parseDictionaryOutput(translatedText) : null;
  const displayWord = headword.trim();
  const showHeadword = displayWord.length > 0 && displayWord.length <= 42 && !displayWord.includes('\n');

  if (!parsed) {
    return (
      <p className="max-w-[70ch] whitespace-pre-wrap text-[16px] leading-relaxed text-[var(--color-ink)]">
        {translatedText}
        {isTranslating && <span className="streaming-cursor text-[var(--color-ink-muted)]" />}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 词头与音标 */}
      {(showHeadword || parsed.phonetic) && (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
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
        </div>
      )}

      {/* 词性标签与核心释义 */}
      {parsed.entries.length > 0 && (
        <div className="flex flex-col gap-2">
          {parsed.entries.map((entry, idx) => (
            <div key={idx} className="flex items-start gap-2.5">
              {entry.pos && (
                <span className="mt-0.5 shrink-0 rounded-md bg-[var(--color-surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--color-ink-secondary)]">
                  {entry.pos}
                </span>
              )}
              <span className="text-[15px] leading-relaxed text-[var(--color-ink)]">
                {entry.meaning}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* 双语例句柔色容器 */}
      {parsed.examples.length > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5">
          {parsed.examples.map((ex, idx) => (
            <div
              key={idx}
              className={
                idx > 0 ? 'border-t border-[var(--color-border)] pt-3' : undefined
              }
            >
              <p className="text-sm leading-relaxed text-[var(--color-ink)]">{ex.source}</p>
              {ex.translation && (
                <p className="mt-1 text-xs leading-relaxed text-[var(--color-ink-secondary)]">
                  {ex.translation}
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
