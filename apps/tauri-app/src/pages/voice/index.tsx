import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Copy,
  KeyRound,
  Loader2,
  Mic,
  Square,
  Star,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { getTargetLanguages } from '@/constants/languages';
import WaveformCanvas from '@/pages/voice/WaveformCanvas';
import { useVoiceTranslate, type VoiceStatus } from '@/pages/voice/useVoiceTranslate';

interface VoicePageProps {
  onOpenSettings: () => void;
  /** 录音会话状态变更回调，用于同步顶部导航栏活跃指示点 */
  onStatusChange?: (status: VoiceStatus) => void;
}

/** 格式化录音时长为等宽 MM:SS */
function formatElapsed(seconds: number): string {
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

/** 实时录音翻译页面：极简墨白一体台承载双语字幕流 + 底部悬浮单色声波控制岛 */
export default function VoicePage({ onOpenSettings, onStatusChange }: VoicePageProps) {
  const { t } = useTranslation();
  const targetLanguages = getTargetLanguages();
  const {
    status,
    targetLang,
    setTargetLang,
    speakEnabled,
    items,
    elapsedSec,
    errorMessage,
    historyId,
    isFavorite,
    hasApiKey,
    hasTranscript,
    levelRef,
    handleStart,
    handleStop,
    handleToggleSpeak,
    handleCopyAll,
    handleToggleFavorite,
    handleClear,
  } = useVoiceTranslate(onOpenSettings);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const isActive = status !== 'idle';

  /** 有新字幕到达时平滑滚动至底部 */
  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [items]);

  /** 将录音状态同步给顶栏，确保切换标签页后仍可感知后台工作状态 */
  useEffect(() => {
    onStatusChange?.(status);
  }, [status, onStatusChange]);

  useEffect(() => {
    return () => {
      onStatusChange?.('idle');
    };
  }, [onStatusChange]);

  return (
    <div className="mx-auto flex h-full w-full max-w-4xl flex-col gap-3 px-3 pb-4 pt-2 sm:px-6 sm:pb-6 sm:pt-3">
      {/* 一体化纯净字幕台 */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]">
        {/* 顶栏控制条 */}
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--color-border)] px-3.5 sm:px-4">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-1.5 py-0.5">
              <span className="pl-1 text-xs text-[var(--color-ink-muted)]">
                {t('voice.translateTo')}
              </span>
              <Select value={targetLang} onValueChange={setTargetLang} disabled={isActive}>
                <SelectTrigger
                  aria-label={t('voice.targetLangAria')}
                  className="h-7 rounded-md px-1.5 text-[13px] font-medium hover:bg-[var(--color-surface-muted)]"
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

            <button
              type="button"
              onClick={handleToggleSpeak}
              aria-pressed={speakEnabled}
              className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 ${
                speakEnabled
                  ? 'border-[var(--color-ink)] bg-[var(--color-surface-muted)] text-[var(--color-ink)]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-ink-secondary)] hover:border-[var(--color-border-strong)] hover:text-[var(--color-ink)]'
              }`}
            >
              {speakEnabled ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              <span className="whitespace-nowrap">{t('voice.speakTranslation')}</span>
            </button>
          </div>

          <div className="flex items-center gap-1">
            {historyId !== null && (
              <button
                type="button"
                onClick={() => void handleToggleFavorite()}
                title={isFavorite ? t('common.unfavorite') : t('common.favorite')}
                aria-label={isFavorite ? t('common.unfavorite') : t('common.favorite')}
                className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors duration-150 ${
                  isFavorite
                    ? 'bg-[var(--color-star-bg)] text-[var(--color-star)]'
                    : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                <Star className={`h-3.5 w-3.5 ${isFavorite ? 'star-pop fill-current' : ''}`} />
              </button>
            )}
            {hasTranscript && (
              <>
                <button
                  type="button"
                  onClick={() => void handleCopyAll()}
                  title={t('common.copyTranslation')}
                  aria-label={t('common.copyTranslation')}
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-muted)] transition-colors duration-150 hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                {!isActive && (
                  <button
                    type="button"
                    onClick={handleClear}
                    title={t('voice.clearTranscript')}
                    aria-label={t('voice.clearTranscript')}
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-muted)] transition-colors duration-150 hover:bg-[var(--color-danger-bg)] hover:text-[var(--color-danger)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* 双语字幕流 */}
        <section className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-6">
          {items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
              {status === 'connecting' ? (
                <div className="flex items-center gap-2 text-sm text-[var(--color-ink-secondary)]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {t('voice.connecting')}
                </div>
              ) : status === 'recording' ? (
                <p className="text-sm text-[var(--color-ink-secondary)]">{t('voice.listening')}</p>
              ) : !hasApiKey ? (
                <>
                  <p className="text-sm text-[var(--color-ink-secondary)]">
                    {t('voice.missingKeyHint')}
                  </p>
                  <Button type="button" size="sm" onClick={onOpenSettings} className="mt-1">
                    <KeyRound className="h-3.5 w-3.5" />
                    {t('common.openSettings')}
                  </Button>
                </>
              ) : (
                <>
                  <p className="text-sm font-medium text-[var(--color-ink)]">
                    {t('voice.idleTitle')}
                  </p>
                  <p className="text-xs text-[var(--color-ink-muted)]">
                    {t('voice.idleSubtitle')}
                  </p>
                </>
              )}
            </div>
          ) : (
            <div className="divide-y divide-[var(--color-border)] pb-4">
              {items.map((item) => (
                <article key={item.id} className="py-4">
                  <div className="flex items-start gap-2.5">
                    {!item.finalized && (
                      <span
                        aria-hidden="true"
                        className="mt-1.5 h-2 w-2 shrink-0 animate-pulse rounded-full bg-[var(--color-danger)]"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        {item.source && (
                          <p className="text-xs leading-relaxed text-[var(--color-ink-muted)]">
                            {item.source}
                          </p>
                        )}
                        {!item.finalized && (
                          <span className="text-[11px] font-medium text-[var(--color-danger)]">
                            {t('voice.liveBadge')}
                          </span>
                        )}
                      </div>
                      {item.translation ? (
                        <p className="mt-1 whitespace-pre-wrap text-[15px] font-medium leading-relaxed text-[var(--color-ink)]">
                          {item.translation}
                        </p>
                      ) : (
                        <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                          {t('voice.translating')}
                        </p>
                      )}
                    </div>
                  </div>
                </article>
              ))}
              <div ref={listEndRef} />
            </div>
          )}
        </section>

        {/* 错误提示条 */}
        {errorMessage && (
          <div className="mx-4 mb-3 rounded-xl bg-[var(--color-danger-bg)] px-4 py-2 text-center text-xs font-medium text-[var(--color-danger)] sm:mx-6">
            {errorMessage}
          </div>
        )}
      </div>

      {/* 底部录音单色控制岛（仅用柔和阴影声明层级，避免边框与阴影叠加） */}
      <div className="flex shrink-0 items-center justify-center pt-1">
        <div className="flex w-full max-w-sm items-center gap-3 rounded-full bg-[var(--color-surface)] px-4 py-2 shadow-md dark:shadow-[0_10px_28px_rgba(0,0,0,0.45)] sm:w-auto sm:max-w-none sm:gap-4 sm:px-5">
          <span className="w-11 shrink-0 text-xs font-medium text-[var(--color-ink-secondary)] tabular-nums sm:w-12">
            {formatElapsed(elapsedSec)}
          </span>

          <button
            type="button"
            onClick={() => (isActive ? void handleStop() : void handleStart())}
            aria-label={isActive ? t('voice.stopRecording') : t('voice.startRecording')}
            title={isActive ? t('voice.stopRecording') : t('voice.startRecording')}
            className={`relative flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full transition-all duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-strong)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-surface)] ${
              isActive
                ? 'bg-[#e11d48] text-white hover:bg-[#be123c]'
                : 'bg-[var(--color-accent)] text-[var(--color-accent-foreground)] hover:bg-[var(--color-accent-hover)]'
            }`}
          >
            {status === 'recording' && (
              <span className="pointer-events-none absolute inset-0 animate-ping rounded-full bg-[#e11d48]/30" />
            )}
            {status === 'connecting' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : status === 'recording' ? (
              <Square className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
          </button>

          <WaveformCanvas levelRef={levelRef} active={status === 'recording'} />
        </div>
      </div>
    </div>
  );
}
