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

const IPA_REGEX = /^(?:\/[^/\n]{1,64}\/|\[[^\]\n]{1,64}\])$/;
const LABELED_IPA_REGEX = /^(?:英|美|uk|us|ipa)\s*[:：]?\s*(?:\/[^/\n]{1,64}\/|\[[^\]\n]{1,64}\])/i;
const PINYIN_TONE_REGEX = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/;
const PINYIN_LINE_REGEX = /^[a-zA-ZāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüÜ\s·'"’-]{1,64}$/;
const EN_POS_LINE_REGEX =
  /^((?:n\.f\.|n\.m\.|vt\.|vi\.|adj\.|adv\.|prep\.|conj\.|pron\.|interj\.|int\.|num\.|art\.|phr\.|pl\.|aux\.|abbr\.|idiom\.|n\.|v\.))\s*[:：]?\s*(.+)$/i;
const BRACKET_POS_REGEX = /^(?:\[([^\[\]\n]{1,12})\]|【([^【】\n]{1,12})】|\(([^()\n]{1,12})\)|（([^（）\n]{1,12})）)\s*(.+)$/;
const ZH_POS_REGEX =
  /^(名词|动词|形容词|副词|代词|介词|连词|助词|叹词|感叹词|数词|量词|常用语|惯用语|习语|短语|缩略语|固定搭配)\s*[:：]\s*(.+)$/;
const PHONETIC_PREFIX_REGEX =
  /^(?:\d+\.\s*)?(?:音标\/读音|音标|读音|发音|拼音|phonetic|pronunciation)\s*[：:]?\s*/i;
const ENTRIES_PREFIX_REGEX =
  /^(?:\d+\.\s*)?(?:词性与核心释义|词性与释义|词性及释义|核心释义|词性|释义|definitions?|meanings?)\s*[：:]?\s*/i;
const EXAMPLES_PREFIX_REGEX = /^(?:\d+\.\s*)?(?:双语例句|例句|examples?)\s*[：:]?\s*/i;
const LIST_BULLET_REGEX = /^(?:[-*•]|\d+\.)\s*/;
const INLINE_BILINGUAL_SEP_REGEX = /\s+(?:\/|\||｜|—{1,2})\s+/;
const SENTENCE_END_REGEX = /[.!?。！？]$/;
const SENTENCE_PUNCT_REGEX = /[.?!,;。？！，；]/;

type DictionarySection = 'none' | 'phonetic' | 'entries' | 'examples';

/** 预判智能模式是否会进入词典排版（与后端 resolve_translate_mode 保持一致），避免加载首帧骨架切换闪烁 */
export function predictWordMode(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.includes('\n')) return false;
  const charCount = [...trimmed].length;
  const wordCount = trimmed.split(/\s+/).length;
  return charCount <= 32 && wordCount <= 3 && !SENTENCE_PUNCT_REGEX.test(trimmed);
}

/** 判断一行是否为中日韩文字 */
function hasCjk(line: string): boolean {
  return /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(line);
}

/** 移除单行常见的行内 Markdown 语法（标题符、粗斜体、行内代码） */
function stripInlineMarkdown(line: string): string {
  return line
    .replace(/^#{1,6}\s+/, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

/** 清理文本中的常见 Markdown 语法及流式未闭合的粗斜体前缀，适合纯文本回退与预览 */
export function stripMarkdownSyntax(text: string): string {
  return text
    .split('\n')
    .map((rawLine) => {
      const cleaned = stripInlineMarkdown(rawLine.trim());
      // 流式输出尚未闭合时，移除行首孤立的 * 或 **，避免直接裸露
      return cleaned.replace(/^\*{1,2}(?=\S)/, '').trim();
    })
    .join('\n')
    .trim();
}

/** 判断去前缀后的行是否为音标或汉语拼音行 */
function isPhoneticLine(line: string): boolean {
  if (!line || line.length > 64) return false;
  if (IPA_REGEX.test(line) || /^\/[^/\n]+\//.test(line)) return true;
  if (LABELED_IPA_REGEX.test(line)) return true;
  return PINYIN_TONE_REGEX.test(line) && PINYIN_LINE_REGEX.test(line);
}

/** 从去列表符的释义行中提取词性与释义正文 */
function matchPosEntry(line: string): DictionaryEntry | null {
  const enMatch = line.match(EN_POS_LINE_REGEX);
  if (enMatch) {
    return { pos: enMatch[1], meaning: enMatch[2].trim() };
  }

  const bracketMatch = line.match(BRACKET_POS_REGEX);
  if (bracketMatch) {
    const pos = (bracketMatch[1] || bracketMatch[2] || bracketMatch[3] || bracketMatch[4]).trim();
    const meaning = bracketMatch[5].trim();
    // 排除如 [美] /.../ 这类带地区标签的音标行
    if (meaning && !/^[\/\[]/.test(meaning)) {
      return { pos, meaning };
    }
  }

  const zhMatch = line.match(ZH_POS_REGEX);
  if (zhMatch) {
    return { pos: zhMatch[1], meaning: zhMatch[2].trim() };
  }

  return null;
}

/** 将单行双语例句按分隔符拆分为原文与译文 */
function splitInlineBilingual(line: string): { source: string; translation: string } | null {
  const parts = line.split(INLINE_BILINGUAL_SEP_REGEX);
  if (parts.length !== 2) return null;
  const source = parts[0].trim();
  const translation = parts[1].trim();
  if (!source || !translation) return null;
  return { source, translation };
}

/** 剥离段落小标题前缀，命中时返回剩余内容，未命中时返回 null */
function stripSectionPrefix(line: string, pattern: RegExp): string | null {
  const match = line.match(pattern);
  if (!match) return null;
  return line.slice(match[0].length).trim();
}

/** 将词典模式的文本输出解析为音标、词性释义与双语例句；无法识别结构时返回 null 回退正文 */
export function parseDictionaryOutput(raw: string): ParsedDictionary | null {
  const lines = stripMarkdownSyntax(raw)
    .split('\n')
    .filter((line) => line.length > 0);

  if (lines.length === 0) return null;

  let phonetic: string | null = null;
  const entries: DictionaryEntry[] = [];
  const exampleRawLines: string[] = [];
  let section: DictionarySection = 'none';

  for (const line of lines) {
    const phoneticTail = stripSectionPrefix(line, PHONETIC_PREFIX_REGEX);
    if (phoneticTail !== null) {
      if (phoneticTail) {
        if (!phonetic) phonetic = phoneticTail.replace(LIST_BULLET_REGEX, '').trim();
        section = 'none';
      } else {
        section = 'phonetic';
      }
      continue;
    }

    const entriesTail = stripSectionPrefix(line, ENTRIES_PREFIX_REGEX);
    if (entriesTail !== null) {
      section = 'entries';
      if (!entriesTail) continue;
      const item = entriesTail.replace(LIST_BULLET_REGEX, '').trim();
      if (item) {
        entries.push(matchPosEntry(item) ?? { pos: null, meaning: item });
      }
      continue;
    }

    const examplesTail = stripSectionPrefix(line, EXAMPLES_PREFIX_REGEX);
    if (examplesTail !== null) {
      section = 'examples';
      const item = examplesTail.replace(LIST_BULLET_REGEX, '').trim();
      if (item) exampleRawLines.push(item);
      continue;
    }

    const noBullet = line.replace(LIST_BULLET_REGEX, '').trim();
    if (!noBullet) continue;

    if (section === 'examples') {
      exampleRawLines.push(noBullet);
      continue;
    }

    if (section === 'phonetic') {
      if (!phonetic) phonetic = noBullet;
      section = 'none';
      continue;
    }

    if (!phonetic && isPhoneticLine(noBullet)) {
      phonetic = noBullet;
      continue;
    }

    const posEntry = matchPosEntry(noBullet);
    if (posEntry) {
      entries.push(posEntry);
      continue;
    }

    if (section === 'entries') {
      entries.push({ pos: null, meaning: noBullet });
      continue;
    }

    // 无显式小标题时，已有释义后出现双语分隔、脚本切换或句末标点视为例句起点
    if (entries.length > 0) {
      const hasInlinePair = splitInlineBilingual(noBullet) !== null;
      const scriptSwitched = hasCjk(noBullet) !== hasCjk(entries[0].meaning);
      const looksLikeSentence = SENTENCE_END_REGEX.test(noBullet);
      if (hasInlinePair || scriptSwitched || looksLikeSentence) {
        section = 'examples';
        exampleRawLines.push(noBullet);
        continue;
      }
    }

    if (entries.length < 4 && (phonetic || hasCjk(noBullet))) {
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
    const inlinePair = splitInlineBilingual(current);
    if (inlinePair) {
      examples.push(inlinePair);
      continue;
    }

    const next = exampleRawLines[i + 1];
    if (next && !splitInlineBilingual(next) && hasCjk(current) !== hasCjk(next)) {
      examples.push({ source: current, translation: next });
      i += 1;
    } else {
      examples.push({ source: current, translation: null });
    }
  }

  return { phonetic, entries, examples };
}

/** 清理词典编号前缀、Markdown 符号与换行，生成适合「最近翻译」单行展示的精简预览 */
export function formatRecentPreview(text: string): string {
  const parsed = parseDictionaryOutput(text);
  if (parsed && parsed.entries.length > 0) {
    const first = parsed.entries[0];
    return first.pos ? `${first.pos} ${first.meaning}` : first.meaning;
  }
  const collapsed = stripMarkdownSyntax(text).replace(/\s+/g, ' ').trim();
  return collapsed
    .replace(/^\d+\.\s*(?:音标|读音|发音|词性|核心释义|释义)[：:]?\s*/i, '')
    .trim();
}
