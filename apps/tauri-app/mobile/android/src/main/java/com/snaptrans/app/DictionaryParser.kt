package com.snaptrans.app

/** 词典单条词性与释义 */
internal data class DictionaryEntry(
    val pos: String?,
    val meaning: String,
)

/** 词典双语例句 */
internal data class DictionaryExample(
    val source: String,
    val translation: String?,
)

/** 从词典流式纯文本中提取的分层结构 */
internal data class ParsedDictionary(
    val phonetic: String?,
    val entries: List<DictionaryEntry>,
    val examples: List<DictionaryExample>,
)

/**
 * 原生词典输出解析器（对齐前端 apps/tauri-app/src/pages/translate/utils.ts）
 *
 * 将词典模式下的流式/完整纯文本拆解为音标、词性释义与双语例句；
 * 若无法识别有效结构则返回 null，交由调用方平滑回退自然正文排版。
 */
internal object DictionaryParser {

    private enum class Section { NONE, PHONETIC, ENTRIES, EXAMPLES }

    private val ipaRegex = Regex("^(?:/[^/\\n]{1,64}/|\\[[^\\]\\n]{1,64}\\])$")
    private val labeledIpaRegex = Regex(
        "^(?:英|美|uk|us|ipa)\\s*[:：]?\\s*(?:/[^/\\n]{1,64}/|\\[[^\\]\\n]{1,64}\\])",
        RegexOption.IGNORE_CASE,
    )
    private val pinyinToneRegex = Regex("[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]")
    private val pinyinLineRegex = Regex("^[a-zA-ZāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüÜ\\s·'\"’-]{1,64}$")
    private val enPosLineRegex = Regex(
        "^((?:n\\.f\\.|n\\.m\\.|vt\\.|vi\\.|adj\\.|adv\\.|prep\\.|conj\\.|pron\\.|interj\\.|int\\.|num\\.|art\\.|phr\\.|pl\\.|aux\\.|abbr\\.|idiom\\.|n\\.|v\\.))\\s*[:：]?\\s*(.+)$",
        RegexOption.IGNORE_CASE,
    )
    private val bracketPosRegex = Regex(
        "^(?:\\[([^\\[\\]\\n]{1,12})\\]|【([^【】\\n]{1,12})】|\\(([^()\\n]{1,12})\\)|（([^（）\\n]{1,12})）)\\s*(.+)$",
    )
    private val zhPosRegex = Regex(
        "^(名词|动词|形容词|副词|代词|介词|连词|助词|叹词|感叹词|数词|量词|常用语|惯用语|习语|短语|缩略语|固定搭配)\\s*[:：]\\s*(.+)$",
    )
    private val phoneticPrefixRegex = Regex(
        "^(?:\\d+\\.\\s*)?(?:音标/读音|音标|读音|发音|拼音|phonetic|pronunciation)\\s*[：:]?\\s*",
        RegexOption.IGNORE_CASE,
    )
    private val entriesPrefixRegex = Regex(
        "^(?:\\d+\\.\\s*)?(?:词性与核心释义|词性与释义|词性及释义|核心释义|词性|释义|definitions?|meanings?)\\s*[：:]?\\s*",
        RegexOption.IGNORE_CASE,
    )
    private val examplesPrefixRegex = Regex(
        "^(?:\\d+\\.\\s*)?(?:双语例句|例句|examples?)\\s*[：:]?\\s*",
        RegexOption.IGNORE_CASE,
    )
    private val listBulletRegex = Regex("^(?:[-*•]|\\d+\\.)\\s*")
    private val inlineBilingualSepRegex = Regex("\\s+(?:/|\\||｜|—{1,2})\\s+")
    private val sentenceEndRegex = Regex("[.!?。！？]$")
    private val cjkRegex = Regex("[\\u4e00-\\u9fff\\u3040-\\u30ff\\uac00-\\ud7af]")
    private val headingPrefixRegex = Regex("^#{1,6}\\s+")
    private val boldStarRegex = Regex("\\*\\*(.+?)\\*\\*")
    private val boldUnderRegex = Regex("__(.+?)__")
    private val codeTickRegex = Regex("`([^`]+)`")
    private val danglingStarRegex = Regex("^\\*{1,2}(?=\\S)")

    /** 清理常见 Markdown 语法及流式未闭合前缀 */
    fun stripMarkdown(text: String): String {
        return text.lines()
            .joinToString("\n") { rawLine ->
                val cleaned = rawLine.trim()
                    .replace(headingPrefixRegex, "")
                    .replace(boldStarRegex, "$1")
                    .replace(boldUnderRegex, "$1")
                    .replace(codeTickRegex, "$1")
                    .trim()
                cleaned.replace(danglingStarRegex, "").trim()
            }
            .trim()
    }

    /** 解析词典结构，未识别出音标或释义时返回 null */
    fun parse(raw: String): ParsedDictionary? {
        val lines = stripMarkdown(raw)
            .lines()
            .map { it.trim() }
            .filter { it.isNotEmpty() }

        if (lines.isEmpty()) return null

        var phonetic: String? = null
        val entries = mutableListOf<DictionaryEntry>()
        val exampleRawLines = mutableListOf<String>()
        var section = Section.NONE

        for (line in lines) {
            val phoneticTail = stripSectionPrefix(line, phoneticPrefixRegex)
            if (phoneticTail != null) {
                if (phoneticTail.isNotEmpty()) {
                    if (phonetic == null) {
                        phonetic = phoneticTail.replace(listBulletRegex, "").trim()
                    }
                    section = Section.NONE
                } else {
                    section = Section.PHONETIC
                }
                continue
            }

            val entriesTail = stripSectionPrefix(line, entriesPrefixRegex)
            if (entriesTail != null) {
                section = Section.ENTRIES
                if (entriesTail.isEmpty()) continue
                val item = entriesTail.replace(listBulletRegex, "").trim()
                if (item.isNotEmpty()) {
                    entries.add(matchPosEntry(item) ?: DictionaryEntry(null, item))
                }
                continue
            }

            val examplesTail = stripSectionPrefix(line, examplesPrefixRegex)
            if (examplesTail != null) {
                section = Section.EXAMPLES
                val item = examplesTail.replace(listBulletRegex, "").trim()
                if (item.isNotEmpty()) exampleRawLines.add(item)
                continue
            }

            val noBullet = line.replace(listBulletRegex, "").trim()
            if (noBullet.isEmpty()) continue

            if (section == Section.EXAMPLES) {
                exampleRawLines.add(noBullet)
                continue
            }

            if (section == Section.PHONETIC) {
                if (phonetic == null) phonetic = noBullet
                section = Section.NONE
                continue
            }

            if (phonetic == null && isPhoneticLine(noBullet)) {
                phonetic = noBullet
                continue
            }

            val posEntry = matchPosEntry(noBullet)
            if (posEntry != null) {
                entries.add(posEntry)
                continue
            }

            if (section == Section.ENTRIES) {
                entries.add(DictionaryEntry(null, noBullet))
                continue
            }

            // 无显式小标题时，已有释义后出现双语分隔、脚本切换或句末标点视为例句起点
            if (entries.isNotEmpty()) {
                val hasInlinePair = splitInlineBilingual(noBullet) != null
                val scriptSwitched = hasCjk(noBullet) != hasCjk(entries[0].meaning)
                val looksLikeSentence = sentenceEndRegex.containsMatchIn(noBullet)
                if (hasInlinePair || scriptSwitched || looksLikeSentence) {
                    section = Section.EXAMPLES
                    exampleRawLines.add(noBullet)
                    continue
                }
            }

            if (entries.size < 4 && (phonetic != null || hasCjk(noBullet))) {
                entries.add(DictionaryEntry(null, noBullet))
            } else {
                exampleRawLines.add(noBullet)
            }
        }

        if (phonetic == null && entries.isEmpty()) return null

        val examples = mutableListOf<DictionaryExample>()
        var i = 0
        while (i < exampleRawLines.size) {
            val current = exampleRawLines[i]
            val inlinePair = splitInlineBilingual(current)
            if (inlinePair != null) {
                examples.add(inlinePair)
                i += 1
                continue
            }
            val next = exampleRawLines.getOrNull(i + 1)
            if (next != null && splitInlineBilingual(next) == null && hasCjk(current) != hasCjk(next)) {
                examples.add(DictionaryExample(current, next))
                i += 2
            } else {
                examples.add(DictionaryExample(current, null))
                i += 1
            }
        }

        return ParsedDictionary(phonetic = phonetic, entries = entries, examples = examples)
    }

    private fun hasCjk(line: String): Boolean = cjkRegex.containsMatchIn(line)

    private fun isPhoneticLine(line: String): Boolean {
        if (line.isEmpty() || line.length > 64) return false
        if (ipaRegex.matches(line) || Regex("^/[^/\\n]+/").containsMatchIn(line)) return true
        if (labeledIpaRegex.containsMatchIn(line)) return true
        return pinyinToneRegex.containsMatchIn(line) && pinyinLineRegex.matches(line)
    }

    private fun matchPosEntry(line: String): DictionaryEntry? {
        enPosLineRegex.find(line)?.let { match ->
            return DictionaryEntry(match.groupValues[1], match.groupValues[2].trim())
        }
        bracketPosRegex.find(line)?.let { match ->
            val pos = (1..4).firstNotNullOfOrNull { idx ->
                match.groupValues[idx].takeIf { it.isNotEmpty() }
            }?.trim().orEmpty()
            val meaning = match.groupValues[5].trim()
            if (pos.isNotEmpty() && meaning.isNotEmpty() && !meaning.startsWith("/") && !meaning.startsWith("[")) {
                return DictionaryEntry(pos, meaning)
            }
        }
        zhPosRegex.find(line)?.let { match ->
            return DictionaryEntry(match.groupValues[1], match.groupValues[2].trim())
        }
        return null
    }

    private fun splitInlineBilingual(line: String): DictionaryExample? {
        val parts = inlineBilingualSepRegex.split(line)
        if (parts.size != 2) return null
        val source = parts[0].trim()
        val translation = parts[1].trim()
        if (source.isEmpty() || translation.isEmpty()) return null
        return DictionaryExample(source, translation)
    }

    private fun stripSectionPrefix(line: String, pattern: Regex): String? {
        val match = pattern.find(line) ?: return null
        if (match.range.first != 0) return null
        return line.substring(match.range.last + 1).trim()
    }
}
