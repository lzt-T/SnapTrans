import { getLanguageLabel, getModeLabel } from '@/constants/languages';
import i18n from '@/i18n';
import type { HistoryRecord } from '@/types/translate';

/** 转义 CSV 单元格并按 RFC 4180 包裹引号 */
function escapeCsvCell(value: string): string {
  const safe = value.replace(/"/g, '""');
  return `"${safe}"`;
}

/** 格式化导出文件使用的本地日期 YYYY-MM-DD */
export function formatExportDate(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 将收藏记录格式化为按当前界面语言本地化的 Markdown 文档 */
export function formatFavoritesMarkdown(records: HistoryRecord[]): string {
  const title = i18n.t('export.markdownTitle');
  const countLine = i18n.t('export.markdownCount', { count: records.length });
  const header = `# ${title}\n\n${countLine}\n`;
  const body = records
    .map((item) => {
      const modeLabel = getModeLabel(item.mode);
      const srcLang = getLanguageLabel(item.sourceLang);
      const dstLang = getLanguageLabel(item.targetLang);
      const dateText = item.createdAt ? item.createdAt.slice(0, 16).replace('T', ' ') : '';
      return `## ${item.sourceText.replace(/\s+/g, ' ').trim()}\n\n- ${modeLabel} · ${srcLang} → ${dstLang}${dateText ? ` · ${dateText}` : ''}\n\n${item.translatedText.trim()}\n`;
    })
    .join('\n---\n\n');
  return `${header}\n${body}`;
}

/** 将收藏记录格式化为带 UTF-8 BOM 的 CSV（表头与元数据遵循当前界面语言，兼容 Excel / Anki 导入） */
export function formatFavoritesCsv(records: HistoryRecord[]): string {
  const header = [
    i18n.t('export.csvHeaderSource'),
    i18n.t('export.csvHeaderTranslation'),
    i18n.t('export.csvHeaderSourceLang'),
    i18n.t('export.csvHeaderTargetLang'),
    i18n.t('export.csvHeaderMode'),
    i18n.t('export.csvHeaderTime'),
  ]
    .map(escapeCsvCell)
    .join(',');
  const rows = records.map((item) => {
    const modeLabel = getModeLabel(item.mode);
    const srcLang = getLanguageLabel(item.sourceLang);
    const dstLang = getLanguageLabel(item.targetLang);
    return [
      item.sourceText,
      item.translatedText,
      srcLang,
      dstLang,
      modeLabel,
      item.createdAt,
    ]
      .map(escapeCsvCell)
      .join(',');
  });
  return `\uFEFF${[header, ...rows].join('\r\n')}`;
}

import { shareNativeText } from '@/utils/platform';

/** 导出文本结果类型 */
export type ExportTextOutcome = 'downloaded' | 'shared' | 'copied' | 'cancelled';

/** 触发浏览器/WebView 下载纯文本文件并及时回收临时 URL */
export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 跨端导出文本：桌面端走文件下载，移动端依次尝试原生分享、Web Share 与剪贴板复制 */
export async function exportTextFile(
  filename: string,
  content: string,
  mimeType: string,
  isMobile: boolean,
): Promise<ExportTextOutcome> {
  if (!isMobile) {
    downloadTextFile(filename, content, mimeType);
    return 'downloaded';
  }

  if (shareNativeText(filename, content)) {
    return 'shared';
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: filename, text: content });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
      // 不支持或被拦截时回退至剪贴板复制
    }
  }

  await navigator.clipboard.writeText(content);
  return 'copied';
}
