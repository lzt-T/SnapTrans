import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useTranslation } from 'react-i18next';
import { cancelCapture, commitCaptureCrop, getCapturePreview } from '@/services/translateService';

interface Point {
  x: number;
  y: number;
}

interface SelectionRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 有效框选的最小逻辑像素阈值，防止单击误触发 */
const MIN_SELECTION_PX = 12;

/** 像素放大镜采样边长（CSS 像素） */
const LOUPE_SAMPLE_PX = 16;

/** 像素放大镜放大倍率 */
const LOUPE_ZOOM = 8;

/** 像素放大镜相对光标的偏移量 */
const LOUPE_OFFSET = 18;

/** 计算拖拽起点与当前点围成的标准矩形 */
function buildRect(start: Point, end: Point): SelectionRect {
  const left = Math.min(start.x, end.x);
  const top = Math.min(start.y, end.y);
  return {
    left,
    top,
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  };
}

/** 计算放大镜容器位置，靠近右侧或底边时自动翻转避让 */
function computeLoupePosition(cursor: Point, loupeW: number, loupeH: number): Point {
  const viewW = window.innerWidth;
  const viewH = window.innerHeight;
  let x = cursor.x + LOUPE_OFFSET;
  let y = cursor.y + LOUPE_OFFSET;
  if (x + loupeW > viewW - 6) x = cursor.x - LOUPE_OFFSET - loupeW;
  if (y + loupeH > viewH - 6) y = cursor.y - LOUPE_OFFSET - loupeH;
  return {
    x: Math.max(4, Math.min(x, viewW - loupeW - 4)),
    y: Math.max(4, Math.min(y, viewH - loupeH - 4)),
  };
}

/** macOS / Linux 优化版全屏冻结遮罩框选页：支持预热槽复用、青蓝精细选框与 Canvas 像素放大镜 */
export default function CapturePage() {
  const { t } = useTranslation();
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragStart, setDragStart] = useState<Point | null>(null);
  const [dragCurrent, setDragCurrent] = useState<Point | null>(null);
  const [cursor, setCursor] = useState<Point | null>(null);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const isSubmittingRef = useRef(false);
  const shownRef = useRef(false);
  const rect = dragStart && dragCurrent ? buildRect(dragStart, dragCurrent) : null;

  /** 拉取最新整屏预览 JPEG 并替换旧 Blob URL */
  const loadPreview = useCallback(() => {
    isSubmittingRef.current = false;
    shownRef.current = false;
    setDragStart(null);
    setDragCurrent(null);

    void getCapturePreview()
      .then((buffer) => {
        const prevUrl = urlRef.current;
        const blob = new Blob([buffer], { type: 'image/jpeg' });
        const objectUrl = URL.createObjectURL(blob);
        urlRef.current = objectUrl;
        setPreviewUrl(objectUrl);
        if (prevUrl) {
          URL.revokeObjectURL(prevUrl);
        }
      })
      .catch(() => {
        void cancelCapture();
      });
  }, []);

  /** 预览图完成 GPU 解码与双 rAF 帧提交后再显示遮罩窗口，消除闪烁 */
  const handlePreviewLoaded = (imgEl: HTMLImageElement) => {
    imgRef.current = imgEl;
    if (shownRef.current) return;
    shownRef.current = true;
    void imgEl
      .decode()
      .catch(() => undefined)
      .then(() => {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            const win = getCurrentWindow();
            void win.show().then(() => win.setFocus());
          });
        });
      });
  };

  /** 取消截图并释放缓存 */
  const handleCancel = () => {
    if (isSubmittingRef.current) return;
    setDragStart(null);
    setDragCurrent(null);
    void cancelCapture();
  };

  const handleMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0 || isSubmittingRef.current) return;
    const pt = { x: event.clientX, y: event.clientY };
    setCursor(pt);
    setDragStart(pt);
    setDragCurrent(pt);
  };

  const handleMouseMove = (event: MouseEvent<HTMLDivElement>) => {
    if (isSubmittingRef.current) return;
    const pt = { x: event.clientX, y: event.clientY };
    setCursor(pt);
    if (dragStart) {
      setDragCurrent(pt);
    }
  };

  const handleMouseUp = async () => {
    if (!dragStart || !dragCurrent || isSubmittingRef.current) return;
    const finalRect = buildRect(dragStart, dragCurrent);

    if (finalRect.width < MIN_SELECTION_PX || finalRect.height < MIN_SELECTION_PX) {
      setDragStart(null);
      setDragCurrent(null);
      await cancelCapture();
      return;
    }

    const viewW = window.innerWidth || 1;
    const viewH = window.innerHeight || 1;

    isSubmittingRef.current = true;
    try {
      await commitCaptureCrop({
        rx: finalRect.left / viewW,
        ry: finalRect.top / viewH,
        rw: finalRect.width / viewW,
        rh: finalRect.height / viewH,
      });
    } catch {
      isSubmittingRef.current = false;
      await cancelCapture();
    }
  };

  /** 首次挂载拉取预览并监听预热槽复用事件 */
  useEffect(() => {
    loadPreview();
    const unlistenPromise = listen('capture:activate', () => {
      loadPreview();
    });

    return () => {
      void unlistenPromise.then((unlisten) => unlisten());
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
    };
  }, [loadPreview]);

  /** 支持按 Esc 随时取消框选 */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmittingRef.current) {
        event.preventDefault();
        handleCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  /** 更新跟随光标的 Canvas 像素放大镜 */
  useEffect(() => {
    const canvas = loupeCanvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !cursor || !img.complete || img.naturalWidth === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = LOUPE_SAMPLE_PX * LOUPE_ZOOM;
    const scaleX = img.naturalWidth / (window.innerWidth || 1);
    const scaleY = img.naturalHeight / (window.innerHeight || 1);
    const srcW = LOUPE_SAMPLE_PX * scaleX;
    const srcH = LOUPE_SAMPLE_PX * scaleY;
    const srcX = Math.max(0, Math.min(img.naturalWidth - srcW, cursor.x * scaleX - srcW / 2));
    const srcY = Math.max(0, Math.min(img.naturalHeight - srcH, cursor.y * scaleY - srcH / 2));

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, size, size);

    // 中心青蓝十字准星
    ctx.fillStyle = '#00A2FF';
    ctx.fillRect(0, Math.floor(size / 2), size, 1);
    ctx.fillRect(Math.floor(size / 2), 0, 1, size);
  }, [cursor, previewUrl]);

  const loupeSize = LOUPE_SAMPLE_PX * LOUPE_ZOOM;
  const loupePos = cursor ? computeLoupePosition(cursor, loupeSize, loupeSize + 26) : null;

  return (
    <div
      className="fixed inset-0 select-none overflow-hidden bg-transparent"
      style={{ cursor: 'crosshair' }}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={() => void handleMouseUp()}
      onContextMenu={(event) => {
        event.preventDefault();
        handleCancel();
      }}
    >
      {previewUrl && (
        <img
          src={previewUrl}
          alt={t('capture.previewAlt')}
          draggable={false}
          onLoad={(e) => handlePreviewLoaded(e.currentTarget)}
          className="pointer-events-none h-full w-full object-fill"
        />
      )}

      {/* 未开始框选时的干净暗色遮罩（不展示顶部大文字提示横幅） */}
      {!rect && <div className="pointer-events-none fixed inset-0 bg-black/40" />}

      {/* 框选区域：挖空显示清晰原图 + 青蓝精细边框 + 左上角紧凑 W × H 标签 */}
      {rect && (
        <div
          className="pointer-events-none fixed border-[1.5px] border-[#00A2FF]"
          style={{
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.42)',
          }}
        >
          <span
            className={`absolute left-0 rounded bg-zinc-900/90 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums ${
              rect.top < 28 ? 'left-1 top-1' : '-top-6 left-0'
            }`}
          >
            {Math.round(rect.width)} × {Math.round(rect.height)}
          </span>
        </div>
      )}

      {/* 跟随光标的像素放大镜 */}
      {cursor && loupePos && previewUrl && (
        <div
          className="pointer-events-none fixed overflow-hidden border border-zinc-600/90 bg-zinc-900/92 shadow-xl"
          style={{
            left: loupePos.x,
            top: loupePos.y,
            width: loupeSize,
          }}
        >
          <canvas ref={loupeCanvasRef} width={loupeSize} height={loupeSize} className="block" />
          <div className="flex h-[26px] items-center justify-center bg-zinc-900 text-[11px] font-medium text-white tabular-nums">
            {rect
              ? `${Math.round(rect.width)} × ${Math.round(rect.height)}`
              : `${Math.round(cursor.x)}, ${Math.round(cursor.y)}`}
          </div>
        </div>
      )}
    </div>
  );
}
