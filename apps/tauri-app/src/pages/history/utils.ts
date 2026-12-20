import { LANGUAGE_LABEL_MAP, MODE_LABEL_MAP } from '@/constants/languages';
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

/** 将收藏记录格式化为易读的 Markdown 文档 */
export function formatFavoritesMarkdown(records: HistoryRecord[]): string {
  const header = `# SnapTrans 收藏\n\n共 ${records.length} 条记录\n`;
  const body = records
    .map((item) => {
      const modeLabel = MODE_LABEL_MAP[item.mode] ?? '句子';
      const srcLang = LANGUAGE_LABEL_MAP[item.sourceLang] ?? item.sourceLang;
      const dstLang = LANGUAGE_LABEL_MAP[item.targetLang] ?? item.targetLang;
      const dateText = item.createdAt ? item.createdAt.slice(0, 16).replace('T', ' ') : '';
      return `## ${item.sourceText.replace(/\s+/g, ' ').trim()}\n\n- ${modeLabel} · ${srcLang} → ${dstLang}${dateText ? ` · ${dateText}` : ''}\n\n${item.translatedText.trim()}\n`;
    })
    .join('\n---\n\n');
  return `${header}\n${body}`;
}

/** 将收藏记录格式化为带 UTF-8 BOM 的 CSV（兼容 Excel / Anki 导入） */
export function formatFavoritesCsv(records: HistoryRecord[]): string {
  const header = ['原文', '译文', '源语言', '目标语言', '模式', '时间'].map(escapeCsvCell).join(',');
  const rows = records.map((item) => {
    const modeLabel = MODE_LABEL_MAP[item.mode] ?? '句子';
    const srcLang = LANGUAGE_LABEL_MAP[item.sourceLang] ?? item.sourceLang;
    const dstLang = LANGUAGE_LABEL_MAP[item.targetLang] ?? item.targetLang;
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
