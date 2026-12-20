import { useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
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

/** 全屏冻结遮罩框选页：加载二进制 JPEG 预览，松手即按相对比例裁剪并弹窗翻译 */
export default function CapturePage() {
  const { t } = useTranslation();
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragStart, setDragStart] = useState<Point | null>(null);
  const [dragCurrent, setDragCurrent] = useState<Point | null>(null);

  const urlRef = useRef<string | null>(null);
  const isSubmittingRef = useRef(false);
  const shownRef = useRef(false);
  const rect = dragStart && dragCurrent ? buildRect(dragStart, dragCurrent) : null;

  /** 预览图完成 GPU 解码与双 rAF 帧提交后再显示遮罩窗口，彻底消除闪烁 */
  const handlePreviewLoaded = (imgEl: HTMLImageElement) => {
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
    void cancelCapture();
  };

  const handleMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0 || isSubmittingRef.current) return;
    const pt = { x: event.clientX, y: event.clientY };
    setDragStart(pt);
    setDragCurrent(pt);
  };

  const handleMouseMove = (event: MouseEvent<HTMLDivElement>) => {
    if (!dragStart || isSubmittingRef.current) return;
    setDragCurrent({ x: event.clientX, y: event.clientY });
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

    // 保持冻结选区定格，直到浮窗就绪并调用 present_popup_window 将本窗口原子关闭
    isSubmittingRef.current = true;
    try {
      await commitCaptureCrop(
        {
          rx: finalRect.left / viewW,
          ry: finalRect.top / viewH,
          rw: finalRect.width / viewW,
          rh: finalRect.height / viewH,
        },
        window.screenX + finalRect.left,
        window.screenY + finalRect.top,
      );
    } catch {
      await cancelCapture();
    }
  };

  /** 挂载时拉取二进制预览图并在卸载时回收 Blob URL */
  useEffect(() => {
    let active = true;
    void getCapturePreview()
      .then((buffer) => {
        if (!active) return;
        const blob = new Blob([buffer], { type: 'image/jpeg' });
        const objectUrl = URL.createObjectURL(blob);
        urlRef.current = objectUrl;
        setPreviewUrl(objectUrl);
      })
      .catch(() => {
        if (active) {
          void cancelCapture();
        }
      });

    return () => {
      active = false;
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
    };
  }, []);

  /** 支持按 Esc 随时取消框选 */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmittingRef.current) {
        event.preventDefault();
        void cancelCapture();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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

      {/* 未开始框选时的全屏暗色提示遮罩（与拖拽时透明度统一为 0.40，消除按下跳变） */}
      {!rect && (
        <div className="pointer-events-none fixed inset-0 bg-black/40">
          <div className="fade-slide-down fixed left-1/2 top-6 -translate-x-1/2 rounded-full bg-zinc-900/80 px-4 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur-sm">
            {t('capture.overlayHint')}
          </div>
        </div>
      )}

      {/* 框选区域：使用超大外阴影挖空显示清晰原图 + 四角取景角标 */}
      {rect && (
        <div
          className="pointer-events-none fixed border border-white/85"
          style={{
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.42)',
          }}
        >
          {/* 四角 L 形取景线 */}
          <span className="absolute -left-[2px] -top-[2px] h-3 w-3 border-l-2 border-t-2 border-white" />
          <span className="absolute -right-[2px] -top-[2px] h-3 w-3 border-r-2 border-t-2 border-white" />
          <span className="absolute -bottom-[2px] -left-[2px] h-3 w-3 border-b-2 border-l-2 border-white" />
          <span className="absolute -bottom-[2px] -right-[2px] h-3 w-3 border-b-2 border-r-2 border-white" />

          {/* 尺寸标签：靠近底边时自动翻到选区内侧，防止被屏幕裁切 */}
          <span
            className={`absolute right-1.5 rounded bg-zinc-900/85 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums backdrop-blur-xs ${
              window.innerHeight - (rect.top + rect.height) < 34
                ? 'bottom-1.5'
                : '-bottom-6 right-0'
            }`}
          >
            {Math.round(rect.width)} × {Math.round(rect.height)}
          </span>
        </div>
      )}
    </div>
  );
}
