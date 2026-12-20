import type { TranslatedBlock } from '@/types/translate';

/** 原图贴字态的窗口几何快照（逻辑坐标与宽高 + 当前缩放倍率） */
export interface PinOverlayGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  zoom: number;
}

/** 贴图滚轮缩放倍率下限与上限 */
export const MIN_PIN_ZOOM = 0.5;
export const MAX_PIN_ZOOM = 3.0;
export const PIN_ZOOM_STEP = 0.1;

/** 贴图透明度下限与上限（下限 0.3 防止透明到难以找回） */
export const MIN_PIN_OPACITY = 0.3;
export const MAX_PIN_OPACITY = 1.0;
export const PIN_OPACITY_STEP = 0.08;

/** 展开为文本对照或异常卡片时的可读尺寸约束 */
export const EXPANDED_MIN_WIDTH = 360;
export const EXPANDED_MIN_HEIGHT = 220;
export const EXPANDED_MAX_HEIGHT = 560;

/** 钳制贴图缩放倍率在允许区间内 */
export function clampZoom(zoom: number): number {
  return Math.max(MIN_PIN_ZOOM, Math.min(MAX_PIN_ZOOM, Number(zoom.toFixed(2))));
}

/** 钳制贴图透明度在允许区间内 */
export function clampOpacity(opacity: number): number {
  return Math.max(MIN_PIN_OPACITY, Math.min(MAX_PIN_OPACITY, Number(opacity.toFixed(2))));
}

/** 判断右键位置（0–1000 归一化坐标）命中的译文段落索引，未命中返回 null */
export function findHitBlockIndex(
  blocks: TranslatedBlock[],
  normX: number,
  normY: number,
): number | null {
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    if (!block.bbox || !block.translation.trim()) continue;
    const { xMin, xMax, yMin, yMax } = block.bbox;
    if (normX >= xMin && normX <= xMax && normY >= yMin && normY <= yMax) {
      return i;
    }
  }
  return null;
}

/** 计算展开文本对照/错误/无文字卡片时的目标逻辑尺寸 */
export function computeExpandedSize(currentW: number, currentH: number, blockCount: number): {
  width: number;
  height: number;
} {
  const width = Math.max(EXPANDED_MIN_WIDTH, Math.round(currentW));
  const estimatedH = blockCount > 0 ? 72 + blockCount * 92 : 240;
  const height = Math.max(
    EXPANDED_MIN_HEIGHT,
    Math.min(EXPANDED_MAX_HEIGHT, Math.max(Math.round(currentH), estimatedH)),
  );
  return { width, height };
}
