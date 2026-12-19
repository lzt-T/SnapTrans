import { useEffect, useRef, useState } from 'react';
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
import { TARGET_LANGUAGES } from '@/constants/languages';
import { renderTranslatedCanvas } from './renderBlocks';
import { useScreenshotPopup } from './useScreenshotPopup';

/** 独立紧凑截图翻译结果浮窗：支持扫描等待动效、译文融化淡入、按住对比原图、置顶与双视图切换 */
export default function ScreenshotPopupPage() {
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
    <div className="popup-enter flex h-full flex-col overflow-hidden bg-stone-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      {/* 可拖拽顶部工具条 */}
      <header
        data-tauri-drag-region
        className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-200/70 bg-white/95 px-3 py-2 backdrop-blur-sm dark:border-zinc-800 dark:bg-zinc-900/95"
      >
        <div className="flex items-center gap-2">
          <select
            aria-label="目标语言"
            value={targetLang}
            onChange={(e) => handleChangeTargetLang(e.target.value)}
            className="cursor-pointer rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-700 outline-none transition-colors hover:bg-zinc-200/80 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            {TARGET_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code} className="bg-white dark:bg-zinc-900">
                {lang.label}
              </option>
            ))}
          </select>

          {blocks.length > 0 && !isLoading && (
            <div className="flex items-center gap-0.5 rounded-full bg-zinc-100 p-0.5 dark:bg-zinc-800">
              <button
                type="button"
                onClick={() => setViewMode('overlay')}
                disabled={!canUseOverlay}
                title={canUseOverlay ? '原图贴字视图' : '当前结果无位置信息，已切换文本对照'}
                className={`flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-all disabled:cursor-not-allowed disabled:opacity-40 ${
                  viewMode === 'overlay'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-700 dark:text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                <Layers className="h-3 w-3" />
                原图
              </button>
              <button
                type="button"
                onClick={() => setViewMode('text')}
                className={`flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-all ${
                  viewMode === 'text'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-700 dark:text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                <AlignLeft className="h-3 w-3" />
                对照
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
              title="按住对比原图"
              aria-label="按住对比原图"
              className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors ${
                peekingOriginal
                  ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300'
                  : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
            </button>
          )}

          {fullTranslation && (
            <button
              type="button"
              onClick={() => void handleCopyText(fullTranslation, '已复制全部译文')}
              title="复制全部译文"
              aria-label="复制全部译文"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          )}

          {historyId !== null && (
            <button
              type="button"
              onClick={() => void handleToggleFavorite()}
              title={isFavorite ? '移出生词本' : '加入生词本'}
              aria-label={isFavorite ? '移出生词本' : '加入生词本'}
              className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors ${
                isFavorite
                  ? 'text-amber-500 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-500/15'
                  : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${isFavorite ? 'fill-current' : ''}`} />
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleTogglePin()}
            title={isPinned ? '取消置顶' : '窗口置顶'}
            aria-label={isPinned ? '取消置顶' : '窗口置顶'}
            className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors ${
              isPinned
                ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300'
                : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
            }`}
          >
            <Pin className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleClose}
            title="关闭 (Esc)"
            aria-label="关闭"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:text-zinc-400 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* 主体展示区 */}
      <main className="relative min-h-0 flex-1 overflow-y-auto p-3">
        {errorMessage ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
            <p className="text-sm leading-relaxed text-rose-600 dark:text-rose-400">
              {errorMessage}
            </p>
            {isMissingKey ? (
              <button
                type="button"
                onClick={handleOpenSettings}
                className="flex cursor-pointer items-center gap-1.5 rounded-full bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900"
              >
                <KeyRound className="h-3.5 w-3.5" />
                打开主窗口设置
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void runTranslate(targetLang)}
                className="flex cursor-pointer items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-medium text-zinc-700 shadow-xs ring-1 ring-zinc-200 transition-colors hover:bg-zinc-50 dark:bg-zinc-800 dark:text-zinc-200 dark:ring-zinc-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                重试
              </button>
            )}
          </div>
        ) : !isLoading && blocks.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400">
              未识别到文字
            </p>
            <p className="text-xs text-zinc-400 dark:text-zinc-500">
              请尝试重新框选包含清晰文字的区域
            </p>
          </div>
        ) : viewMode === 'text' && !isLoading ? (
          <div className="popup-enter flex flex-col gap-2.5">
            {blocks.map((block, index) => (
              <article
                key={index}
                className="group rounded-xl bg-white p-3.5 shadow-xs ring-1 ring-zinc-200/70 dark:bg-zinc-900 dark:ring-zinc-800"
              >
                {block.source && (
                  <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                    {block.source}
                  </p>
                )}
                <div className="mt-1.5 flex items-start justify-between gap-2">
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-900 dark:text-zinc-100">
                    {block.translation}
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleCopyText(block.translation, '已复制该段译文')}
                    title="复制译文"
                    aria-label="复制该段译文"
                    className="shrink-0 cursor-pointer rounded-full p-1 text-zinc-400 opacity-70 transition-all hover:bg-zinc-100 hover:text-zinc-800 hover:opacity-100 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="flex min-h-full items-start justify-center">
            <div className="relative inline-block overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-zinc-200/80 dark:bg-zinc-900 dark:ring-zinc-800">
              {/* 底层始终保留清晰原图，译文 Canvas 叠在上方实现平滑融化淡入与按住对比 */}
              {imageUrl && (
                <img
                  src={imageUrl}
                  alt="裁剪原图"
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

              {/* 识别中：柔和扫描光带 + 底部轻量毛玻璃胶囊 */}
              {isLoading && (
                <div className="pointer-events-none absolute inset-0 overflow-hidden">
                  <div className="scan-beam absolute inset-x-0 top-0 h-1/3 bg-gradient-to-b from-transparent via-indigo-400/25 to-indigo-500/45 border-b border-indigo-400/70" />
                  <div className="absolute bottom-3 left-1/2 -translate-x-1/2">
                    <div className="flex items-center gap-1.5 rounded-full bg-zinc-900/78 px-3.5 py-1.5 text-[11px] font-medium text-white shadow-md backdrop-blur-md">
                      <Loader2 className="h-3 w-3 animate-spin text-indigo-300" />
                      正在识别并翻译…
                    </div>
                  </div>
                </div>
              )}

              {/* 上层贴字 Canvas：绘制完成后 300ms 平滑淡入覆盖原图 */}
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
                      onClick={() => void handleCopyText(block.translation, '已复制该段译文')}
                      title="点击复制该段译文"
                      className={`absolute cursor-pointer rounded-sm transition-all duration-150 ${
                        active
                          ? 'bg-indigo-500/12 ring-1 ring-indigo-500/70'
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
