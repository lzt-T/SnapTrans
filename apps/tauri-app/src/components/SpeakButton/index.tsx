import { Loader2, Square, Volume2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { useTtsStore } from '@/stores/useTtsStore';

interface SpeakButtonProps {
  /** 单路互斥唯一标识（例如 `translate:source`、`history:12`、`pin:p1:block:0`） */
  id: string;
  /** 待朗读纯文本 */
  text: string;
  /** 语种提示（默认 `auto`） */
  langHint?: string;
  /** 空闲态 tooltip / 无障碍标签 */
  label?: string;
  /** 按钮尺寸：`sm` 适配卡片操作栏，`xs` 适配贴图段落，`2xs` 适配词典行内与历史列表 */
  size?: '2xs' | 'xs' | 'sm';
  /** 是否以行内模式紧贴文字末尾渲染 */
  inline?: boolean;
  /** 始终生效的额外样式类（布局、间距等） */
  className?: string;
  /** 仅空闲态生效的额外样式类（如列表 hover 显隐控制） */
  idleClassName?: string;
}

/** 轻量通用朗读按钮：自动绑定全局单路互斥状态，区分空闲、合成中与播放中 */
export default function SpeakButton({
  id,
  text,
  langHint = 'auto',
  label,
  size = 'sm',
  inline = false,
  className = '',
  idleClassName = '',
}: SpeakButtonProps) {
  const { t } = useTranslation();
  const activeId = useTtsStore((s) => s.activeId);
  const status = useTtsStore((s) => s.status);
  const toggleSpeak = useTtsStore((s) => s.toggleSpeak);

  const isActive = activeId === id && status !== 'idle';
  const isLoading = isActive && status === 'loading';
  const isPlaying = isActive && status === 'playing';
  const tooltip = isLoading
    ? t('tts.synthesizing')
    : isPlaying
      ? t('tts.stopSpeaking')
      : label || t('tts.speak');

  const sizeClass =
    size === '2xs' ? 'h-5 w-5' : size === 'xs' ? 'h-6 w-6' : 'h-7 w-7';
  const iconClass = size === 'sm' ? 'h-3.5 w-3.5' : 'h-3 w-3';
  const displayClass = inline ? 'inline-flex align-middle' : 'flex';

  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        void toggleSpeak(id, text, langHint);
      }}
      title={tooltip}
      aria-label={tooltip}
      aria-pressed={isActive}
      className={cn(
        displayClass,
        'shrink-0 cursor-pointer items-center justify-center rounded-full transition-all duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-strong)]',
        sizeClass,
        isActive
          ? 'bg-[var(--color-surface-muted)] text-[var(--color-ink)] opacity-100'
          : [
              'text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]',
              idleClassName,
            ],
        className,
      )}
    >
      {isLoading ? (
        <Loader2 className={`${iconClass} animate-spin`} />
      ) : isPlaying ? (
        <Square className={`${iconClass} fill-current`} />
      ) : (
        <Volume2 className={iconClass} />
      )}
    </button>
  );
}
