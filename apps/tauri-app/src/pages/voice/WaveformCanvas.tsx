import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

interface WaveformCanvasProps {
  /** 瞬时音量 ref（0–1），直接读取绘制避免高频 React 重渲染 */
  levelRef: RefObject<number>;
  /** 是否处于活跃录音状态 */
  active: boolean;
}

const BAR_COUNT = 22;

/** 轻量 Canvas 单色精密声波柱组件（浅色炭黑 / 深色银白） */
export default function WaveformCanvas({ levelRef, active }: WaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const heights = new Float32Array(BAR_COUNT).fill(0.12);
    let rafId = 0;
    let tick = 0;

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth || 160;
      const height = canvas.clientHeight || 32;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const level = active ? Math.min(1, Math.max(0.06, levelRef.current)) : 0.08;
      const isDark = document.documentElement.classList.contains('dark');
      const gap = width / BAR_COUNT;
      const barW = Math.max(2, gap * 0.42);
      const center = (BAR_COUNT - 1) / 2;

      tick += 0.14;

      for (let i = 0; i < BAR_COUNT; i += 1) {
        const distanceWeight = 1 - Math.abs(i - center) / (center + 1.5);
        const ripple = active ? 0.55 + 0.45 * Math.sin(tick + i * 0.65) : 1;
        const target = active
          ? Math.min(0.95, Math.max(0.12, level * distanceWeight * ripple * 1.35))
          : 0.1 + 0.05 * distanceWeight;
        heights[i] += (target - heights[i]) * 0.24;

        const barH = Math.max(3, heights[i] * height);
        const x = i * gap + (gap - barW) / 2;
        const y = (height - barH) / 2;

        ctx.fillStyle = active
          ? isDark
            ? 'rgba(228, 228, 231, 0.92)'
            : 'rgba(24, 24, 27, 0.88)'
          : isDark
            ? 'rgba(143, 149, 160, 0.35)'
            : 'rgba(107, 107, 114, 0.3)';

        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, barW / 2);
        ctx.fill();
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [active, levelRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="h-8 min-w-0 flex-1 sm:w-44 sm:flex-none"
    />
  );
}
