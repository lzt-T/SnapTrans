import type { NormalizedRect, TranslatedBlock } from '@/types/translate';

/** 像素级绘制矩形 */
interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 采样像素 RGB */
interface RgbColor {
  r: number;
  g: number;
  b: number;
}

/** 与背景 RGB 曼哈顿色差超过该阈值即视为前景文字笔画 */
const FOREGROUND_COLOR_DIFF = 55;

/** 扫描列/行前景占比超过该比例视为大面积色块/边框，停止外扩防误涂 */
const MAX_FOREGROUND_RATIO = 0.75;

/** 通用字体栈 */
const CANVAS_FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';

/** 判断结果列表中是否至少存在一个带有效边界框的段落块 */
export function hasRenderableBoxes(blocks: TranslatedBlock[]): boolean {
  return blocks.some((b) => b.bbox !== null && b.translation.trim().length > 0);
}

/** 将归一化坐标（0–1000）映射到图片真实像素矩形 */
function mapBboxToPixels(bbox: NormalizedRect, imgW: number, imgH: number): PixelRect {
  const x = Math.max(0, Math.floor((bbox.xMin / 1000) * imgW));
  const y = Math.max(0, Math.floor((bbox.yMin / 1000) * imgH));
  const x2 = Math.min(imgW, Math.ceil((bbox.xMax / 1000) * imgW));
  const y2 = Math.min(imgH, Math.ceil((bbox.yMax / 1000) * imgH));
  return {
    x,
    y,
    w: Math.max(8, x2 - x),
    h: Math.max(8, y2 - y),
  };
}

/** 计算数组的中位数，避免噪点/描边像素拉偏结果 */
function median(values: number[]): number {
  if (values.length === 0) return 255;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** 从整图像素缓冲区读取指定坐标像素是否属于前景（与背景色差显著） */
function isForegroundPixel(
  pixels: Uint8ClampedArray,
  imgW: number,
  px: number,
  py: number,
  bg: RgbColor,
): boolean {
  const idx = (py * imgW + px) * 4;
  const diff =
    Math.abs(pixels[idx] - bg.r) +
    Math.abs(pixels[idx + 1] - bg.g) +
    Math.abs(pixels[idx + 2] - bg.b);
  return diff > FOREGROUND_COLOR_DIFF;
}

/** 采样段落框外缘 2px 环带的 RGB 中位色，作为自然背景擦除色 */
function sampleBorderMedianColor(
  pixels: Uint8ClampedArray,
  rect: PixelRect,
  imgW: number,
  imgH: number,
): RgbColor {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const step = Math.max(1, Math.floor(Math.max(rect.w, rect.h) / 40));
  const band = 2;

  const sample = (px: number, py: number) => {
    const cx = Math.min(imgW - 1, Math.max(0, px));
    const cy = Math.min(imgH - 1, Math.max(0, py));
    const idx = (cy * imgW + cx) * 4;
    rs.push(pixels[idx]);
    gs.push(pixels[idx + 1]);
    bs.push(pixels[idx + 2]);
  };

  for (let px = rect.x; px <= rect.x + rect.w; px += step) {
    sample(px, rect.y - band);
    sample(px, rect.y + rect.h + band);
  }
  for (let py = rect.y; py <= rect.y + rect.h; py += step) {
    sample(rect.x - band, py);
    sample(rect.x + rect.w + band, py);
  }

  return { r: median(rs), g: median(gs), b: median(bs) };
}

/** 判断矩形某垂直列在 [y1, y2] 范围内是否含有适量文字笔画 */
function columnHasText(
  pixels: Uint8ClampedArray,
  imgW: number,
  x: number,
  y1: number,
  y2: number,
  bg: RgbColor,
): 'text' | 'empty' | 'solid' {
  let fgCount = 0;
  const height = Math.max(1, y2 - y1);
  for (let y = y1; y < y2; y += 1) {
    if (isForegroundPixel(pixels, imgW, x, y, bg)) {
      fgCount += 1;
    }
  }
  if (fgCount === 0) return 'empty';
  if (fgCount / height > MAX_FOREGROUND_RATIO) return 'solid';
  return 'text';
}

/** 判断矩形某水平行在 [x1, x2] 范围内是否含有适量文字笔画 */
function rowHasText(
  pixels: Uint8ClampedArray,
  imgW: number,
  y: number,
  x1: number,
  x2: number,
  bg: RgbColor,
): 'text' | 'empty' | 'solid' {
  let fgCount = 0;
  const width = Math.max(1, x2 - x1);
  for (let x = x1; x < x2; x += 1) {
    if (isForegroundPixel(pixels, imgW, x, y, bg)) {
      fgCount += 1;
    }
  }
  if (fgCount === 0) return 'empty';
  if (fgCount / width > MAX_FOREGROUND_RATIO) return 'solid';
  return 'text';
}

/** 计算某个块向四周外扩时不侵占邻近块的硬边界 */
function computeNeighborBounds(
  rect: PixelRect,
  others: PixelRect[],
  imgW: number,
  imgH: number,
): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = 0;
  let minY = 0;
  let maxX = imgW;
  let maxY = imgH;

  const rRight = rect.x + rect.w;
  const rBottom = rect.y + rect.h;

  for (const o of others) {
    const oRight = o.x + o.w;
    const oBottom = o.y + o.h;
    const overlapY = Math.min(rBottom, oBottom) - Math.max(rect.y, o.y);
    const overlapX = Math.min(rRight, oRight) - Math.max(rect.x, o.x);

    if (overlapY > 4) {
      if (oRight <= rect.x) minX = Math.max(minX, oRight + 2);
      if (o.x >= rRight) maxX = Math.min(maxX, o.x - 2);
    }
    if (overlapX > 4) {
      if (oBottom <= rect.y) minY = Math.max(minY, oBottom + 2);
      if (o.y >= rBottom) maxY = Math.min(maxY, o.y - 2);
    }
  }

  return { minX, minY, maxX, maxY };
}

/** 像素级自动外扩擦除框，吃掉行尾漏出的标点/单词（如 , such as:）与左侧列表序号（1. / 2.） */
function expandRectToCoverText(
  pixels: Uint8ClampedArray,
  rect: PixelRect,
  otherRects: PixelRect[],
  bg: RgbColor,
  imgW: number,
  imgH: number,
  estLineH: number,
): PixelRect {
  const bounds = computeNeighborBounds(rect, otherRects, imgW, imgH);
  const yStart = Math.max(0, rect.y);
  const yEnd = Math.min(imgH, rect.y + rect.h);

  const rightGapTol = Math.max(18, Math.round(estLineH * 1.15));
  const leftGapTol = Math.max(16, Math.round(estLineH * 1.0));
  const maxHorizExpand = Math.max(120, Math.round(imgW * 0.42));
  const edgePadX = Math.max(6, Math.round(estLineH * 0.25));
  const edgePadY = 4;

  // 向右扫描吃掉被切掉的行尾字符与标点
  let bestRight = rect.x + rect.w;
  let emptyRun = 0;
  const rightLimit = Math.min(bounds.maxX, rect.x + rect.w + maxHorizExpand);
  for (let x = rect.x + rect.w; x < rightLimit; x += 1) {
    const state = columnHasText(pixels, imgW, x, yStart, yEnd, bg);
    if (state === 'solid') break;
    if (state === 'text') {
      bestRight = x + 1;
      emptyRun = 0;
    } else {
      emptyRun += 1;
      if (emptyRun > rightGapTol) break;
    }
  }

  // 向左扫描吃掉被切掉的列表序号或项目符号
  let bestLeft = rect.x;
  emptyRun = 0;
  const leftLimit = Math.max(bounds.minX, rect.x - Math.min(120, maxHorizExpand));
  for (let x = rect.x - 1; x >= leftLimit; x -= 1) {
    const state = columnHasText(pixels, imgW, x, yStart, yEnd, bg);
    if (state === 'solid') break;
    if (state === 'text') {
      bestLeft = x;
      emptyRun = 0;
    } else {
      emptyRun += 1;
      if (emptyRun > leftGapTol) break;
    }
  }

  const finalX = Math.max(bounds.minX, bestLeft - edgePadX);
  const finalRight = Math.min(bounds.maxX, bestRight + edgePadX);

  // 上下贴边微扩，吃掉字母上下延笔画（如 g/y/p/h/t）
  let bestTop = rect.y;
  emptyRun = 0;
  const topLimit = Math.max(bounds.minY, rect.y - Math.max(10, Math.round(estLineH * 0.35)));
  for (let y = rect.y - 1; y >= topLimit; y -= 1) {
    const state = rowHasText(pixels, imgW, y, finalX, finalRight, bg);
    if (state === 'solid') break;
    if (state === 'text') {
      bestTop = y;
      emptyRun = 0;
    } else {
      emptyRun += 1;
      if (emptyRun > 3) break;
    }
  }

  let bestBottom = rect.y + rect.h;
  emptyRun = 0;
  const bottomLimit = Math.min(bounds.maxY, rect.y + rect.h + Math.max(10, Math.round(estLineH * 0.35)));
  for (let y = rect.y + rect.h; y < bottomLimit; y += 1) {
    const state = rowHasText(pixels, imgW, y, finalX, finalRight, bg);
    if (state === 'solid') break;
    if (state === 'text') {
      bestBottom = y + 1;
      emptyRun = 0;
    } else {
      emptyRun += 1;
      if (emptyRun > 3) break;
    }
  }

  const finalY = Math.max(bounds.minY, bestTop - edgePadY);
  const finalBottom = Math.min(bounds.maxY, bestBottom + edgePadY);

  return {
    x: finalX,
    y: finalY,
    w: Math.max(8, finalRight - finalX),
    h: Math.max(8, finalBottom - finalY),
  };
}

/** 按 WCAG 相对亮度公式计算高对比文字颜色 */
function pickContrastTextColor(bg: RgbColor): string {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * toLinear(bg.r) + 0.7152 * toLinear(bg.g) + 0.0722 * toLinear(bg.b);
  return lum > 0.45 ? '#18181b' : '#f4f4f5';
}

/** 将段落切分为原子换行单元：保留连续英文/数字/代码词不拆分，空白段与中文字符各自独立 */
function tokenizeWrapUnits(paragraph: string): string[] {
  const tokenRegex = /[A-Za-z0-9._:/@#+-]+|\s+|[^\sA-Za-z0-9._:/@#+-]/g;
  return paragraph.match(tokenRegex) ?? [];
}

/** 混合中英文词边界断行：优先整词换行，仅当单个词宽超过整行时才退回字符切分 */
function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const lines: string[] = [];
  const paragraphs = text.split('\n');

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }

    const tokens = tokenizeWrapUnits(para);
    let currentLine = '';

    for (const token of tokens) {
      const candidate = currentLine + token;
      if (ctx.measureText(candidate).width <= maxWidth) {
        currentLine = candidate;
        continue;
      }

      if (currentLine.length > 0) {
        lines.push(currentLine.trimEnd());
        currentLine = '';
        // 换行后丢弃行首纯空白，保持视觉左对齐整齐
        if (/^\s+$/.test(token)) {
          continue;
        }
      }

      if (ctx.measureText(token).width <= maxWidth) {
        currentLine = token;
      } else {
        // 超长无空格单词/命令/URL 才退回逐字符拆分，防止溢出框外
        let chunk = '';
        for (const char of Array.from(token)) {
          const next = chunk + char;
          if (ctx.measureText(next).width <= maxWidth || chunk.length === 0) {
            chunk = next;
          } else {
            lines.push(chunk);
            chunk = char;
          }
        }
        currentLine = chunk;
      }
    }

    if (currentLine.trimEnd().length > 0) {
      lines.push(currentLine.trimEnd());
    }
  }

  return lines;
}

/** 从目标字号向下适配（绝不反向盲目放大破坏层级），确保译文刚好塞进框内 */
function fitTextDownToBox(
  ctx: CanvasRenderingContext2D,
  text: string,
  targetSize: number,
  fontWeight: number,
  boxW: number,
  boxH: number,
): { fontSize: number; lineHeight: number; lines: string[] } {
  const minSize = 11;
  let size = Math.max(minSize, Math.round(targetSize));

  while (size > minSize) {
    ctx.font = `${fontWeight} ${size}px ${CANVAS_FONT_FAMILY}`;
    const lines = wrapTextLines(ctx, text, boxW);
    const lineHeight = Math.round(size * 1.32);
    if (lines.length * lineHeight <= boxH) {
      return { fontSize: size, lineHeight, lines };
    }
    size -= 1;
  }

  ctx.font = `${fontWeight} ${minSize}px ${CANVAS_FONT_FAMILY}`;
  const lines = wrapTextLines(ctx, text, boxW);
  return { fontSize: minSize, lineHeight: Math.round(minSize * 1.32), lines };
}

/** 绘制圆角矩形路径 */
function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  rect: PixelRect,
  radius: number,
): void {
  const r = Math.min(radius, rect.w / 2, rect.h / 2);
  ctx.beginPath();
  ctx.moveTo(rect.x + r, rect.y);
  ctx.lineTo(rect.x + rect.w - r, rect.y);
  ctx.quadraticCurveTo(rect.x + rect.w, rect.y, rect.x + rect.w, rect.y + r);
  ctx.lineTo(rect.x + rect.w, rect.y + rect.h - r);
  ctx.quadraticCurveTo(
    rect.x + rect.w,
    rect.y + rect.h,
    rect.x + rect.w - r,
    rect.y + rect.h,
  );
  ctx.lineTo(rect.x + r, rect.y + rect.h);
  ctx.quadraticCurveTo(rect.x, rect.y + rect.h, rect.x, rect.y + rect.h - r);
  ctx.lineTo(rect.x, rect.y + r);
  ctx.quadraticCurveTo(rect.x, rect.y, rect.x + r, rect.y);
  ctx.closePath();
  ctx.fill();
}

/** 在 Canvas 上执行商业级原图重绘：100% 不透明采色 + 像素外扩吃残字 + 全局同级字号对齐 */
export function renderTranslatedCanvas(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  blocks: TranslatedBlock[],
): void {
  const imgW = image.naturalWidth;
  const imgH = image.naturalHeight;
  if (imgW === 0 || imgH === 0) return;

  canvas.width = imgW;
  canvas.height = imgH;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  ctx.clearRect(0, 0, imgW, imgH);
  ctx.drawImage(image, 0, 0, imgW, imgH);

  const validBlocks = blocks.filter(
    (b): b is TranslatedBlock & { bbox: NormalizedRect } =>
      b.bbox !== null && b.translation.trim().length > 0,
  );
  if (validBlocks.length === 0) return;

  // 一次性读取整图像素到内存，避免后续边缘探测反复跨线程 readback
  const pixels = ctx.getImageData(0, 0, imgW, imgH).data;
  const baseRects = validBlocks.map((b) => mapBboxToPixels(b.bbox, imgW, imgH));

  // 第 1 步：统一采样背景中位色并做像素级外扩吃掉边缘残字/序号
  const items = validBlocks.map((block, idx) => {
    const rawRect = baseRects[idx];
    const lineCount = Math.max(1, block.lineCount || 1);
    const estLineH = rawRect.h / lineCount;
    const bg = sampleBorderMedianColor(pixels, rawRect, imgW, imgH);
    const others = baseRects.filter((_, j) => j !== idx);
    const expanded = expandRectToCoverText(pixels, rawRect, others, bg, imgW, imgH, estLineH);
    const rawSize = Math.min(42, Math.max(12, Math.round((rawRect.h / lineCount) * 0.64)));
    return { block, bg, expanded, rawSize, lineCount };
  });

  // 第 2 步：基于非标题块中位字号统一全图正文/列表字号，恢复清晰视觉层级
  const bodySizes = items.filter((it) => !it.block.isHeading).map((it) => it.rawSize);
  const bodyBaseSize = bodySizes.length > 0 ? median(bodySizes) : median(items.map((it) => it.rawSize));

  // 第 3 步：100% 不透明擦除原文字并按对齐后的字号重绘
  for (const { block, bg, expanded, rawSize, lineCount } of items) {
    ctx.fillStyle = `rgb(${bg.r}, ${bg.g}, ${bg.b})`;
    fillRoundedRect(ctx, expanded, Math.min(4, Math.round(expanded.h * 0.08)));

    let targetSize = rawSize;
    let fontWeight = 400;
    if (block.isHeading) {
      targetSize = Math.max(rawSize, Math.round(bodyBaseSize * 1.15));
      fontWeight = 600;
    } else if (Math.abs(rawSize - bodyBaseSize) / Math.max(1, bodyBaseSize) <= 0.35) {
      targetSize = bodyBaseSize;
    }

    const innerPadX = Math.max(2, Math.floor(Math.min(expanded.w, expanded.h) * 0.04));
    const innerPadY = 2;
    const boxW = Math.max(8, expanded.w - innerPadX * 2);
    const boxH = Math.max(8, expanded.h - innerPadY * 2);
    const fitted = fitTextDownToBox(
      ctx,
      block.translation.trim(),
      targetSize,
      fontWeight,
      boxW,
      boxH,
    );

    ctx.font = `${fontWeight} ${fitted.fontSize}px ${CANVAS_FONT_FAMILY}`;
    ctx.fillStyle = pickContrastTextColor(bg);
    ctx.textBaseline = 'top';

    const contentHeight = fitted.lines.length * fitted.lineHeight;
    const startY =
      lineCount === 1 && fitted.lines.length === 1
        ? expanded.y + Math.max(0, (expanded.h - contentHeight) / 2)
        : expanded.y + innerPadY + Math.max(0, (boxH - contentHeight) / 2);

    fitted.lines.forEach((line, i) => {
      ctx.fillText(line, expanded.x + innerPadX, startY + i * fitted.lineHeight);
    });
  }
}
