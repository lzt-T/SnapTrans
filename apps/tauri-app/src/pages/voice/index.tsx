import { useEffect, useRef } from 'react';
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
import { TARGET_LANGUAGES } from '@/constants/languages';
import WaveformCanvas from './WaveformCanvas';
import { useVoiceTranslate } from './useVoiceTranslate';

interface VoicePageProps {
  onOpenSettings: () => void;
}

/** 格式化录音时长为等宽 MM:SS */
function formatElapsed(seconds: number): string {
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

/** 实时录音翻译页面：双语滚动字幕 + 轻量声波 + 可选同声语音播报 */
export default function VoicePage({ onOpenSettings }: VoicePageProps) {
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

  return (
    <div className="mx-auto flex h-full w-full max-w-4xl flex-col gap-4 px-4 pb-6 pt-3 sm:px-6">
      {/* 顶部控制条 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-full bg-white px-1 py-1 shadow-xs ring-1 ring-zinc-200/70 dark:bg-zinc-900 dark:ring-zinc-800">
            <span className="pl-2.5 text-xs text-zinc-400 dark:text-zinc-500">译为</span>
            <select
              aria-label="目标语言"
              value={targetLang}
              disabled={isActive}
              onChange={(e) => setTargetLang(e.target.value)}
              className="cursor-pointer rounded-full bg-transparent px-2.5 py-1 text-sm font-medium text-zinc-700 outline-none transition-colors hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {TARGET_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code} className="bg-white dark:bg-zinc-900">
                  {lang.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleToggleSpeak}
            aria-pressed={speakEnabled}
            className={`flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all ring-1 ${
              speakEnabled
                ? 'bg-indigo-50 text-indigo-700 ring-indigo-300/80 dark:bg-indigo-500/20 dark:text-indigo-300 dark:ring-indigo-500/50'
                : 'bg-white text-zinc-600 ring-zinc-200/70 hover:text-zinc-900 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-800 dark:hover:text-zinc-100'
            }`}
          >
            {speakEnabled ? (
              <Volume2 className="h-3.5 w-3.5" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
            播报译文
          </button>
        </div>

        <div className="flex items-center gap-1">
          {historyId !== null && (
            <button
              type="button"
              onClick={() => void handleToggleFavorite()}
              title={isFavorite ? '移出生词本' : '加入生词本'}
              aria-label={isFavorite ? '移出生词本' : '加入生词本'}
              className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition-colors ${
                isFavorite
                  ? 'bg-amber-100 text-amber-500 dark:bg-amber-500/20 dark:text-amber-400'
                  : 'text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
              }`}
            >
              <Star className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} />
            </button>
          )}
          {hasTranscript && (
            <>
              <button
                type="button"
                onClick={() => void handleCopyAll()}
                title="复制译文"
                aria-label="复制译文"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                <Copy className="h-4 w-4" />
              </button>
              {!isActive && (
                <button
                  type="button"
                  onClick={handleClear}
                  title="清空字幕"
                  aria-label="清空字幕"
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* 实时双语字幕流 */}
      <section className="min-h-0 flex-1 overflow-y-auto rounded-3xl bg-white p-5 shadow-xs ring-1 ring-zinc-200/70 dark:bg-zinc-900 dark:ring-zinc-800">
        {items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            {status === 'connecting' ? (
              <div className="flex items-center gap-2 text-sm text-indigo-500 dark:text-indigo-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                正在连接实时语音…
              </div>
            ) : status === 'recording' ? (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">正在聆听，请直接说话…</p>
            ) : !hasApiKey ? (
              <>
                <p className="text-sm text-zinc-500 dark:text-zinc-400">
                  添加访问密钥即可开始实时录音翻译
                </p>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="mt-1 flex cursor-pointer items-center gap-1.5 rounded-full bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  前往设置
                </button>
              </>
            ) : (
              <>
                <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400">
                  点击下方按钮开始实时同传字幕
                </p>
                <p className="text-xs text-zinc-400 dark:text-zinc-500">
                  默认仅显示双语字幕；如需听到译文语音，请开启「播报译文」
                </p>
              </>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {items.map((item) => (
              <article
                key={item.id}
                className={`rounded-2xl p-4 transition-colors ${
                  item.finalized
                    ? 'bg-zinc-50/80 dark:bg-zinc-950/60'
                    : 'bg-indigo-50/60 ring-1 ring-indigo-200/70 dark:bg-indigo-500/10 dark:ring-indigo-500/30'
                }`}
              >
                <div className="flex items-start gap-2">
                  {!item.finalized && (
                    <span className="mt-2 h-2 w-2 shrink-0 animate-pulse rounded-full bg-indigo-500" />
                  )}
                  <div className="min-w-0 flex-1">
                    {item.source && (
                      <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                        {item.source}
                      </p>
                    )}
                    {item.translation ? (
                      <p className="mt-1 whitespace-pre-wrap text-[15px] font-medium leading-relaxed text-zinc-900 dark:text-zinc-100">
                        {item.translation}
                      </p>
                    ) : (
                      <p className="mt-1 text-xs italic text-indigo-500/80 dark:text-indigo-400">
                        正在翻译…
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
        <div className="rounded-2xl bg-rose-50 px-4 py-2.5 text-center text-xs font-medium text-rose-600 ring-1 ring-rose-200/70 dark:bg-rose-500/10 dark:text-rose-400 dark:ring-rose-500/30">
          {errorMessage}
        </div>
      )}

      {/* 底部录音主控浮岛 */}
      <div className="flex items-center justify-center">
        <div className="flex w-full max-w-sm items-center gap-3 rounded-full bg-white px-4 py-2.5 shadow-sm ring-1 ring-zinc-200/80 sm:w-auto sm:max-w-none sm:gap-4 sm:px-5 dark:bg-zinc-900 dark:ring-zinc-800">
          <span className="w-11 shrink-0 text-xs font-medium text-zinc-500 tabular-nums sm:w-12 dark:text-zinc-400">
            {formatElapsed(elapsedSec)}
          </span>

          <button
            type="button"
            onClick={() => (isActive ? void handleStop() : void handleStart())}
            aria-label={isActive ? '停止录音' : '开始录音'}
            title={isActive ? '停止录音' : '开始录音'}
            className={`relative flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full text-white shadow-sm transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900 ${
              isActive
                ? 'bg-rose-500 hover:bg-rose-400'
                : 'bg-indigo-600 hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-400'
            }`}
          >
            {status === 'recording' && (
              <span className="pointer-events-none absolute inset-0 animate-ping rounded-full bg-rose-400/35" />
            )}
            {status === 'connecting' ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : status === 'recording' ? (
              <Square className="h-4 w-4 fill-current" />
            ) : (
              <Mic className="h-5 w-5" />
            )}
          </button>

          <WaveformCanvas levelRef={levelRef} active={status === 'recording'} />
        </div>
      </div>
    </div>
  );
}
