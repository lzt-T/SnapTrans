import { useEffect, useRef, useState } from 'react';
import { Copy, KeyRound, Layers, RotateCcw, Star, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Toaster } from 'sonner';
import { Button } from '@/components/ui/button';
import SpeakButton from '@/components/SpeakButton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { getTargetLanguages } from '@/constants/languages';
import { renderTranslatedCanvas } from './renderBlocks';
import { useScreenshotPin } from './useScreenshotPin';

/** Snipaste 风格无边框多贴图页：默认纯 1:1 原图贴字态，支持直觉手势、原生右键菜单与展开对照卡片 */
export default function ScreenshotPinPage() {
  const { t } = useTranslation();
  const targetLanguages = getTargetLanguages();
  const {
    pinId,
    imageUrl,
    blocks,
    targetLang,
    viewMode,
    setViewMode,
    isLoading,
    errorMessage,
    historyId,
    isFavorite,
    canUseOverlay,
    isMissingKey,
    peekingOriginal,
    isEmptyResult,
    isExpanded,
    cssOpacity,
    fullTranslation,
    runTranslate,
    handleChangeTargetLang,
    handleCopyText,
    handleToggleFavorite,
    handleClose,
    handleOpenSettings,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handleContextMenu,
    ensureWindowVisible,
  } = useScreenshotPin();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageWrapRef = useRef<HTMLDivElement | null>(null);
  const [imageEl, setImageEl] = useState<HTMLImageElement | null>(null);
  const [overlayReady, setOverlayReady] = useState(false);

  const showOverlayCanvas =
    !isLoading && viewMode === 'overlay' && canUseOverlay && overlayReady && !peekingOriginal;

  /** 原图或译文块更新后重绘 Canvas，并在下一帧触发平滑淡入 */
  useEffect(() => {
    if (isLoading || viewMode !== 'overlay' || !canvasRef.current || !imageEl || blocks.length === 0) {
      setOverlayReady(false);
      return;
    }
    renderTranslatedCanvas(canvasRef.current, imageEl, blocks);
    const raf = window.requestAnimationFrame(() => setOverlayReady(true));
    return () => window.cancelAnimationFrame(raf);
  }, [isLoading, viewMode, imageEl, blocks]);

  // 预热空槽尚未激活时保持完全透明静默
  if (!pinId) {
    return null;
  }

  // 默认态：纯无边框 1:1 贴图（零常驻顶栏、零留白、加载时仅叠加轻量银白扫描微光）
  if (!isExpanded) {
    return (
      <div
        ref={imageWrapRef}
        className="relative h-full w-full cursor-move select-none overflow-hidden ring-1 ring-inset ring-black/20 dark:ring-white/25"
        style={{ opacity: cssOpacity }}
        onMouseDown={handlePointerDown}
        onMouseMove={handlePointerMove}
        onMouseUp={handlePointerUp}
        onDoubleClick={handleClose}
        onContextMenu={(event) => handleContextMenu(event, imageWrapRef.current)}
      >
        {imageUrl && (
          <img
            src={imageUrl}
            alt={t('popup.cropImageAlt')}
            draggable={false}
            onLoad={(event) => {
              const el = event.currentTarget;
              setImageEl(el);
              ensureWindowVisible(el);
            }}
            onError={() => ensureWindowVisible()}
            className="pointer-events-none block h-full w-full object-fill"
          />
        )}

        {/* 加载中：轻量银白扫描微光，不遮挡小尺寸截图 */}
        {isLoading && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="scan-beam absolute inset-x-0 top-0 h-1/3 border-b border-white/75 bg-gradient-to-b from-transparent via-white/15 to-white/35" />
          </div>
        )}

        {/* 原位采色重绘译文 Canvas */}
        <canvas
          ref={canvasRef}
          className={`pointer-events-none absolute inset-0 h-full w-full transition-opacity duration-200 ease-out ${
            showOverlayCanvas ? 'opacity-100' : 'opacity-0'
          }`}
        />

        <Toaster position="bottom-center" richColors closeButton={false} />
      </div>
    );
  }

  // 展开态：文本对照、无坐标降级、报错或未识别文字时提供带极简顶栏的可读卡片
  return (
    <div
      className="popup-enter flex h-full flex-col overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-canvas)] text-[var(--color-ink)] shadow-lg"
      onContextMenu={(event) => handleContextMenu(event, null)}
    >
      <header
        data-tauri-drag-region
        className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-2.5"
      >
        <div className="flex items-center gap-1.5">
          {canUseOverlay && (
            <button
              type="button"
              onClick={() => setViewMode('overlay')}
              title={t('popup.backToPinTitle')}
              aria-label={t('popup.backToPinTitle')}
              className="flex h-6 cursor-pointer items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-[11px] font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-surface-muted)]"
            >
              <Layers className="h-3 w-3" />
              {t('popup.overlayLabel')}
            </button>
          )}

          <Select value={targetLang} onValueChange={handleChangeTargetLang}>
            <SelectTrigger
              aria-label={t('popup.targetLangAria')}
              className="h-6 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-[11px] font-medium hover:bg-[var(--color-surface-muted)]"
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

        <div className="flex items-center gap-0.5">
          {fullTranslation && (
            <button
              type="button"
              onClick={() => void handleCopyText(fullTranslation, t('popup.copiedAll'))}
              title={t('popup.copyAllTitle')}
              aria-label={t('popup.copyAllTitle')}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          )}

          {historyId !== null && (
            <button
              type="button"
              onClick={() => void handleToggleFavorite()}
              title={isFavorite ? t('common.unfavorite') : t('common.favorite')}
              aria-label={isFavorite ? t('common.unfavorite') : t('common.favorite')}
              className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-colors ${
                isFavorite
                  ? 'text-[var(--color-star)] hover:bg-[var(--color-star-bg)]'
                  : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${isFavorite ? 'star-pop fill-current' : ''}`} />
            </button>
          )}

          <button
            type="button"
            onClick={handleClose}
            title={t('popup.closeTitle')}
            aria-label={t('common.close')}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-danger-bg)] hover:text-[var(--color-danger)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto p-3">
        {errorMessage ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
            <p className="text-sm leading-relaxed text-[var(--color-danger)]">{errorMessage}</p>
            {isMissingKey ? (
              <Button type="button" size="sm" onClick={handleOpenSettings}>
                <KeyRound className="h-3.5 w-3.5" />
                {t('popup.openMainSettings')}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => pinId && void runTranslate(pinId, targetLang)}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t('common.retry')}
              </Button>
            )}
          </div>
        ) : isEmptyResult ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center">
            <p className="text-sm font-medium text-[var(--color-ink)]">{t('popup.noTextTitle')}</p>
            <p className="text-xs text-[var(--color-ink-muted)]">{t('popup.noTextSubtitle')}</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {blocks.map((block, index) => (
              <article
                key={index}
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3"
              >
                {block.source && (
                  <p className="text-xs leading-relaxed text-[var(--color-ink-muted)]">
                    {block.source}
                  </p>
                )}
                <div className="mt-1.5 flex items-start justify-between gap-2">
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--color-ink)]">
                    {block.translation}
                  </p>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {block.translation.trim() && (
                      <SpeakButton
                        id={`pin:${pinId}:block:${index}`}
                        text={block.translation}
                        langHint={targetLang}
                        label={t('tts.speakTranslation')}
                        size="xs"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => void handleCopyText(block.translation, t('popup.copiedBlock'))}
                      title={t('common.copyTranslation')}
                      aria-label={t('popup.copyBlockAria')}
                      className="shrink-0 cursor-pointer rounded-full p-1 text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      <Toaster position="top-center" richColors closeButton={false} />
    </div>
  );
}
