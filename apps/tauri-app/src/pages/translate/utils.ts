/** 结构化词典条目的释义行 */
export interface DictionaryEntry {
  pos: string | null;
  meaning: string;
}

/** 从词典流式纯文本中提取出的分层结构 */
export interface ParsedDictionary {
  phonetic: string | null;
  entries: DictionaryEntry[];
  examples: Array<{ source: string; translation: string | null }>;
}

const IPA_REGEX = /^(\/[^/\n]{1,64}\/|\[[^\]\n]{1,64}\])$/;
const POS_LINE_REGEX =
  /^(?:[-*•]\s*|\d+\.\s*)?((?:n\.f\.|n\.m\.|vt\.|vi\.|adj\.|adv\.|prep\.|conj\.|pron\.|interj\.|num\.|art\.|phr\.|pl\.|n\.|v\.))\s*(.+)$/i;
const SECTION_PREFIX_REGEX = /^(?:\d+\.\s*)?(?:音标|读音|发音|词性|释义|核心释义|例句|双语例句)[：:]?\s*/i;
const LIST_BULLET_REGEX = /^(?:[-*•]|\d+\.)\s*/;

/** 判断一行是否为中文占比更高的译文/释义行 */
function hasCjk(line: string): boolean {
  return /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(line);
}

/** 将词典模式的纯文本输出温和解析为音标、词性释义与双语例句；无法识别结构时返回 null 回退正文 */
export function parseDictionaryOutput(raw: string): ParsedDictionary | null {
  const lines = raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) return null;

  let phonetic: string | null = null;
  const entries: DictionaryEntry[] = [];
  const exampleRawLines: string[] = [];
  let inExamples = false;

  for (const rawLine of lines) {
    const cleaned = rawLine.replace(SECTION_PREFIX_REGEX, '').trim();
    if (!cleaned) {
      if (/例句/i.test(rawLine)) inExamples = true;
      continue;
    }

    if (/例句/i.test(rawLine)) {
      inExamples = true;
      const tail = cleaned.replace(LIST_BULLET_REGEX, '').trim();
      if (tail && !/^例句$/i.test(tail)) exampleRawLines.push(tail);
      continue;
    }

    if (inExamples) {
      exampleRawLines.push(cleaned.replace(LIST_BULLET_REGEX, '').trim());
      continue;
    }

    const noBullet = cleaned.replace(LIST_BULLET_REGEX, '').trim();
    if (!phonetic && (IPA_REGEX.test(noBullet) || /^\/[^/\n]+\//.test(noBullet))) {
      const match = noBullet.match(/(\/[^/\n]+\/|\[[^\]\n]+\])/);
      phonetic = match ? match[1] : noBullet;
      continue;
    }

    const posMatch = cleaned.match(POS_LINE_REGEX);
    if (posMatch) {
      entries.push({
        pos: posMatch[1],
        meaning: posMatch[2].trim(),
      });
      continue;
    }

    // 已经捕获到释义后的无词性外文行视为例句起点
    if (entries.length > 0 && !hasCjk(noBullet)) {
      inExamples = true;
      exampleRawLines.push(noBullet);
      continue;
    }

    if (phonetic && entries.length < 4 && hasCjk(noBullet)) {
      entries.push({ pos: null, meaning: noBullet });
    } else if (entries.length > 0 && hasCjk(noBullet)) {
      entries.push({ pos: null, meaning: noBullet });
    } else {
      exampleRawLines.push(noBullet);
    }
  }

  if (!phonetic && entries.length === 0) {
    return null;
  }

  const examples: Array<{ source: string; translation: string | null }> = [];
  for (let i = 0; i < exampleRawLines.length; i += 1) {
    const current = exampleRawLines[i];
    const next = exampleRawLines[i + 1];
    if (next && !hasCjk(current) && hasCjk(next)) {
      examples.push({ source: current, translation: next });
      i += 1;
    } else {
      examples.push({ source: current, translation: null });
    }
  }

  return { phonetic, entries, examples };
}

/** 清理词典编号前缀与换行，生成适合「最近翻译」单行展示的精简预览 */
export function formatRecentPreview(text: string): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  const parsed = parseDictionaryOutput(text);
  if (parsed && parsed.entries.length > 0) {
    const first = parsed.entries[0];
    return first.pos ? `${first.pos} ${first.meaning}` : first.meaning;
  }
  return collapsed
    .replace(/^\d+\.\s*(?:音标|读音|发音|词性|核心释义|释义)[：:]?\s*/i, '')
    .trim();
}
