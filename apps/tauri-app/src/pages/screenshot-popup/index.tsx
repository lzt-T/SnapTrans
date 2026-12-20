import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlignLeft,
  Copy,
  Eye,
  KeyRound,
  Layers,
  Loader2,
  Pin,
  RotateCcw,
  Star,
  X,
} from 'lucide-react';
import { Toaster } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { getTargetLanguages } from '@/constants/languages';
import { renderTranslatedCanvas } from '@/pages/screenshot-popup/renderBlocks';
import { useScreenshotPopup } from '@/pages/screenshot-popup/useScreenshotPopup';

/** 独立紧凑截图翻译结果浮窗：36px 极薄单色工具条 + 银白扫描光带 + 原图/对照双视图 */
export default function ScreenshotPopupPage() {
  const { t } = useTranslation();
  const targetLanguages = getTargetLanguages();
  const {
    imageUrl,
    blocks,
    targetLang,
    viewMode,
    setViewMode,
    isLoading,
    errorMessage,
    historyId,
    isFavorite,
    isPinned,
    canUseOverlay,
    isMissingKey,
    fullTranslation,
    runTranslate,
    handleChangeTargetLang,
    handleTogglePin,
    handleCopyText,
    handleToggleFavorite,
    handleClose,
    handleOpenSettings,
    ensureWindowVisible,
  } = useScreenshotPopup();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [imageEl, setImageEl] = useState<HTMLImageElement | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [overlayReady, setOverlayReady] = useState(false);
  const [peekingOriginal, setPeekingOriginal] = useState(false);

  const showOverlayCanvas =
    !isLoading && viewMode === 'overlay' && canUseOverlay && overlayReady && !peekingOriginal;

  /** 原图或译文块更新后重绘 Canvas，并在下一帧触发淡入过渡 */
  useEffect(() => {
    if (isLoading || viewMode !== 'overlay' || !canvasRef.current || !imageEl || blocks.length === 0) {
      setOverlayReady(false);
      return;
    }
    renderTranslatedCanvas(canvasRef.current, imageEl, blocks);
    const raf = window.requestAnimationFrame(() => setOverlayReady(true));
    return () => window.cancelAnimationFrame(raf);
  }, [isLoading, viewMode, imageEl, blocks]);

  return (
    <div className="popup-enter flex h-full flex-col overflow-hidden bg-[var(--color-canvas)] text-[var(--color-ink)]">
      {/* 极薄 36px 可拖拽单色磨砂工具条 */}
      <header
        data-tauri-drag-region
        className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--color-border)] bg-[var(--color-surface)]/92 px-2.5 backdrop-blur-md"
      >
        <div className="flex items-center gap-1.5">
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

          {blocks.length > 0 && !isLoading && (
            <div className="flex items-center gap-0.5 rounded-full bg-[var(--color-surface-muted)] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('overlay')}
                disabled={!canUseOverlay}
                title={
                  canUseOverlay
                    ? t('popup.overlayViewTitle')
                    : t('popup.overlayUnavailableTitle')
                }
                className={`flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${
                  viewMode === 'overlay'
                    ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                    : 'text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)]'
                }`}
              >
                <Layers className="h-3 w-3" />
                {t('popup.overlayLabel')}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('text')}
                className={`flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition-all duration-150 ${
                  viewMode === 'text'
                    ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                    : 'text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)]'
                }`}
              >
                <AlignLeft className="h-3 w-3" />
                {t('popup.textLabel')}
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-0.5">
          {!isLoading && viewMode === 'overlay' && canUseOverlay && (
            <button
              type="button"
              onPointerDown={() => setPeekingOriginal(true)}
              onPointerUp={() => setPeekingOriginal(false)}
              onPointerLeave={() => setPeekingOriginal(false)}
              onPointerCancel={() => setPeekingOriginal(false)}
              title={t('popup.peekOriginalTitle')}
              aria-label={t('popup.peekOriginalTitle')}
              className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-colors duration-150 ${
                peekingOriginal
                  ? 'bg-[var(--color-accent)] text-[var(--color-accent-foreground)]'
                  : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
            </button>
          )}

          {fullTranslation && (
            <button
              type="button"
              onClick={() => void handleCopyText(fullTranslation, t('popup.copiedAll'))}
              title={t('popup.copyAllTitle')}
              aria-label={t('popup.copyAllTitle')}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-muted)] transition-colors duration-150 hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]"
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
              className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-colors duration-150 ${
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
            onClick={() => void handleTogglePin()}
            title={isPinned ? t('popup.unpinTitle') : t('popup.pinTitle')}
            aria-label={isPinned ? t('popup.unpinTitle') : t('popup.pinTitle')}
            className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-colors duration-150 ${
              isPinned
                ? 'bg-[var(--color-accent)] text-[var(--color-accent-foreground)]'
                : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]'
            }`}
          >
            <Pin className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={handleClose}
            title={t('popup.closeTitle')}
            aria-label={t('common.close')}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-muted)] transition-colors duration-150 hover:bg-[var(--color-danger-bg)] hover:text-[var(--color-danger)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* 主体展示区 */}
      <main className="relative min-h-0 flex-1 overflow-y-auto p-3">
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
                onClick={() => void runTranslate(targetLang)}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t('common.retry')}
              </Button>
            )}
          </div>
        ) : !isLoading && blocks.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center">
            <p className="text-sm font-medium text-[var(--color-ink)]">
              {t('popup.noTextTitle')}
            </p>
            <p className="text-xs text-[var(--color-ink-muted)]">
              {t('popup.noTextSubtitle')}
            </p>
          </div>
        ) : viewMode === 'text' && !isLoading ? (
          <div className="popup-enter flex flex-col gap-2">
            {blocks.map((block, index) => (
              <article
                key={index}
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5"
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
              </article>
            ))}
          </div>
        ) : (
          <div className="flex min-h-full items-start justify-center">
            <div className="relative inline-block overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]">
              {/* 底层始终保留清晰原图，译文 Canvas 叠在上方实现平滑融化淡入与按住对比 */}
              {imageUrl && (
                <img
                  src={imageUrl}
                  alt={t('popup.cropImageAlt')}
                  draggable={false}
                  onLoad={(e) => {
                    const el = e.currentTarget;
                    setImageEl(el);
                    ensureWindowVisible(el);
                  }}
                  onError={() => ensureWindowVisible()}
                  className="block h-auto max-w-full select-none"
                />
              )}

              {/* 识别中：清透银白扫描光带 + 炭黑磨砂状态胶囊 */}
              {isLoading && (
                <div className="pointer-events-none absolute inset-0 overflow-hidden">
                  <div className="scan-beam absolute inset-x-0 top-0 h-1/3 border-b border-white/80 bg-gradient-to-b from-transparent via-white/18 to-white/40" />
                  <div className="absolute bottom-3 left-1/2 -translate-x-1/2">
                    <div className="flex items-center gap-1.5 rounded-full bg-zinc-900/82 px-3.5 py-1.5 text-[11px] font-medium text-white shadow-md backdrop-blur-md">
                      <Loader2 className="h-3 w-3 animate-spin text-zinc-200" />
                      {t('popup.scanning')}
                    </div>
                  </div>
                </div>
              )}

              {/* 上层贴字 Canvas：绘制完成后 280ms 平滑淡入覆盖原图 */}
              <canvas
                ref={canvasRef}
                className={`pointer-events-none absolute inset-0 h-full w-full transition-opacity duration-300 ease-out ${
                  showOverlayCanvas ? 'opacity-100' : 'opacity-0'
                }`}
              />

              {/* 悬停透明热区：点击任意段落复制单段译文 */}
              {!isLoading &&
                viewMode === 'overlay' &&
                canUseOverlay &&
                !peekingOriginal &&
                blocks.map((block, index) => {
                  if (!block.bbox || !block.translation.trim()) return null;
                  const { yMin, xMin, yMax, xMax } = block.bbox;
                  const active = hoveredIdx === index;
                  return (
                    <button
                      key={index}
                      type="button"
                      onMouseEnter={() => setHoveredIdx(index)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      onClick={() => void handleCopyText(block.translation, t('popup.copiedBlock'))}
                      title={t('popup.copyBlockTitle')}
                      className={`absolute cursor-pointer rounded-sm transition-all duration-150 ${
                        active
                          ? 'bg-zinc-900/8 ring-1 ring-zinc-900/45 dark:bg-white/10 dark:ring-white/60'
                          : 'bg-transparent'
                      }`}
                      style={{
                        left: `${xMin / 10}%`,
                        top: `${yMin / 10}%`,
                        width: `${(xMax - xMin) / 10}%`,
                        height: `${(yMax - yMin) / 10}%`,
                      }}
                    />
                  );
                })}
            </div>
          </div>
        )}
      </main>

      <Toaster position="top-center" richColors closeButton={false} />
    </div>
  );
}
