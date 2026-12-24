package com.snaptrans.app

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.MediaPlayer
import android.os.Build
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Spinner
import android.widget.TextView
import android.widget.Toast
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import uniffi.snaptrans_ffi.FfiStreamCallback
import uniffi.snaptrans_ffi.SnapTransClient
import java.io.File
import java.util.Locale
import java.util.concurrent.Executors

/**
 * 原生浮窗双语文案表（仅维护少量系统浮窗 UI 短语，与 App 共享设置同步）
 */
private data class PopupStrings(
    val isZh: Boolean,
    val preparing: String,
    val pendingConfig: String,
    val missingKeyHint: String,
    val error: String,
    val failed: String,
    val openPopupFailed: (String) -> String,
    val initCoreFailed: (String) -> String,
    val executeFailed: (String) -> String,
    val unknownError: String,
    val translating: String,
    val dictMode: String,
    val sentenceMode: String,
    val favorite: String,
    val favorited: String,
    val addedToFavorites: String,
    val removedFromFavorites: String,
    val actionFailed: (String) -> String,
    val copied: String,
    val copyTranslation: String,
    val speak: String,
    val loadingSpeech: String,
    val stopSpeak: String,
    val speechFailed: (String) -> String,
    val ttsSystemUnavailable: String,
    val ttsMissingKey: String,
    val openSettings: String,
    val languages: List<Pair<String, String>>,
) {
    companion object {
        private val ZH = PopupStrings(
            isZh = true,
            preparing = "准备中",
            pendingConfig = "待配置",
            missingKeyHint = "请先打开 SnapTrans 主应用填写 Gemini 访问密钥，配置后即可随时划词秒译。",
            error = "错误",
            failed = "失败",
            openPopupFailed = { "打开翻译浮窗失败：$it" },
            initCoreFailed = { "初始化翻译核心失败：$it" },
            executeFailed = { "翻译执行异常：$it" },
            unknownError = "未知错误",
            translating = "翻译中…",
            dictMode = "词典",
            sentenceMode = "句子",
            favorite = "☆ 收藏",
            favorited = "★ 已收藏",
            addedToFavorites = "已加入生词本",
            removedFromFavorites = "已移出生词本",
            actionFailed = { "操作失败：$it" },
            copied = "已复制译文",
            copyTranslation = "复制译文",
            speak = "朗读",
            loadingSpeech = "合成中…",
            stopSpeak = "停止",
            speechFailed = { "朗读失败：$it" },
            ttsSystemUnavailable = "系统语音不可用，请检查语音设置或切换为 AI 语音",
            ttsMissingKey = "请先在 SnapTrans 主应用填写 Gemini 访问密钥后再使用 AI 语音",
            openSettings = "打开 SnapTrans 设置",
            languages = listOf(
                "zh-CN" to "简体中文",
                "en" to "英语",
                "ja" to "日语",
                "ko" to "韩语",
                "fr" to "法语",
                "de" to "德语",
                "es" to "西班牙语",
            ),
        )

        private val EN = PopupStrings(
            isZh = false,
            preparing = "Preparing",
            pendingConfig = "Setup",
            missingKeyHint = "Please open SnapTrans and add your Gemini API key first to enable instant selection translation.",
            error = "Error",
            failed = "Failed",
            openPopupFailed = { "Failed to open translation popup: $it" },
            initCoreFailed = { "Failed to initialize translation core: $it" },
            executeFailed = { "Translation error: $it" },
            unknownError = "Unknown error",
            translating = "Translating…",
            dictMode = "Dict",
            sentenceMode = "Sentence",
            favorite = "☆ Save",
            favorited = "★ Saved",
            addedToFavorites = "Added to favorites",
            removedFromFavorites = "Removed from favorites",
            actionFailed = { "Action failed: $it" },
            copied = "Translation copied",
            copyTranslation = "Copy",
            speak = "Speak",
            loadingSpeech = "Loading…",
            stopSpeak = "Stop",
            speechFailed = { "Speech failed: $it" },
            ttsSystemUnavailable = "System voice is unavailable. Check speech settings or switch to AI voice",
            ttsMissingKey = "Please enter your Gemini API key in SnapTrans before using AI voice",
            openSettings = "Open SnapTrans Settings",
            languages = listOf(
                "zh-CN" to "Chinese (Simplified)",
                "en" to "English",
                "ja" to "Japanese",
                "ko" to "Korean",
                "fr" to "French",
                "de" to "German",
                "es" to "Spanish",
            ),
        )

        fun resolve(pref: String?): PopupStrings {
            return when (pref?.trim()) {
                "zh-CN" -> ZH
                "en" -> EN
                else -> {
                    val tag = Locale.getDefault().toLanguageTag().lowercase(Locale.ROOT)
                    if (tag == "zh" || tag.startsWith("zh-") || tag.startsWith("zh_")) ZH else EN
                }
            }
        }
    }
}

/**
 * Android 系统选中文字与分享翻译入口（ACTION_PROCESS_TEXT / ACTION_SEND）
 *
 * 特点：纯原生轻量 View 实现，不拉起 WebView，毫秒级弹出且极低内存占用；
 * 通过 UniFFI 直调 Rust 核心（libsnaptrans_ffi.so），与主 App 共享 dataDir/snaptrans.db。
 */
class ProcessTextActivity : Activity() {

    private val executor = Executors.newSingleThreadExecutor()
    private var client: SnapTransClient? = null
    private var sourceText: String = ""
    private var currentHistoryId: Long? = null
    private var isFavorite: Boolean = false
    private var translatedBuffer = StringBuilder()

    private lateinit var resultView: TextView
    private lateinit var statusBadge: TextView
    private lateinit var speakBtn: Button
    private lateinit var favoriteBtn: Button
    private lateinit var copyBtn: Button
    private lateinit var openAppBtn: Button
    private lateinit var languageSpinner: Spinner
    private lateinit var cardView: LinearLayout
    private lateinit var titleView: TextView
    private lateinit var closeBtnView: TextView
    private lateinit var sourceView: TextView
    private var isPopupDark: Boolean = false
    private var targetLangCode = "zh-CN"
    private var isSpinnerReady = false
    private var hasApiKey = false
    private var resolvedMode = "sentence"
    private var ttsEngine = "system"
    private var strings: PopupStrings = PopupStrings.resolve("system")

    private var textToSpeech: TextToSpeech? = null
    private var ttsReady = false
    private var pendingSystemSpeech: Pair<String, String>? = null
    private var mediaPlayer: MediaPlayer? = null
    private var speechSessionSeq = 0L
    private var activeSpeechTag: String? = null
    private var isSpeechLoading = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        strings = PopupStrings.resolve("system")

        try {
            val selected = extractIncomingText(intent)
            if (selected.isEmpty()) {
                finish()
                return
            }
            sourceText = selected

            isPopupDark = resolvePopupDark("system")
            setContentView(buildPopupView(isPopupDark))
            initAndTranslate()
        } catch (t: Throwable) {
            val detail = formatErrorSummary(t)
            if (::resultView.isInitialized && ::statusBadge.isInitialized) {
                statusBadge.text = strings.error
                resultView.text = strings.openPopupFailed(detail)
            } else {
                Toast.makeText(this, strings.openPopupFailed(detail), Toast.LENGTH_LONG).show()
                finish()
            }
        }
    }

    /** 按 Intent Action 兼容提取选词（EXTRA_PROCESS_TEXT）与分享（EXTRA_TEXT）文本 */
    private fun extractIncomingText(incoming: Intent?): String {
        val primary = when (incoming?.action) {
            Intent.ACTION_SEND -> incoming.getCharSequenceExtra(Intent.EXTRA_TEXT)
                ?: incoming.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)
            Intent.ACTION_PROCESS_TEXT -> incoming.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)
                ?: incoming.getCharSequenceExtra(Intent.EXTRA_TEXT)
            else -> incoming?.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)
                ?: incoming?.getCharSequenceExtra(Intent.EXTRA_TEXT)
        }
        return primary?.toString()?.trim().orEmpty()
    }

    /** 格式化异常类型为可读摘要，便于在浮窗内诊断底层加载或运行错误 */
    private fun formatErrorSummary(t: Throwable): String {
        val msg = t.message?.takeIf { it.isNotBlank() } ?: strings.unknownError
        return "${t::class.java.simpleName}: $msg"
    }

    /** 根据应用主题偏好解析浮窗是否使用深色模式 */
    private fun resolvePopupDark(themePref: String?): Boolean {
        return when (themePref?.trim()) {
            "dark" -> true
            "light" -> false
            else -> (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES
        }
    }

    /** 构建与浅/深主题匹配的极简墨白语言下拉适配器 */
    private fun buildLanguageAdapter(isDark: Boolean): ArrayAdapter<String> {
        val textPrimary = if (isDark) Color.parseColor("#F4F4F5") else Color.parseColor("#18181B")
        val menuBg = if (isDark) Color.parseColor("#1C1C22") else Color.WHITE
        val labels = strings.languages.map { it.second }
        return object : ArrayAdapter<String>(
            this,
            android.R.layout.simple_spinner_item,
            labels
        ) {
            override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
                val view = super.getView(position, convertView, parent) as TextView
                view.setTextColor(textPrimary)
                view.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                return view
            }

            override fun getDropDownView(position: Int, convertView: View?, parent: ViewGroup): View {
                val view = super.getDropDownView(position, convertView, parent) as TextView
                view.setTextColor(textPrimary)
                view.setBackgroundColor(menuBg)
                view.setPadding(dp(14), dp(10), dp(14), dp(10))
                view.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                return view
            }
        }
    }

    /** 应用极简墨白主题至浮窗所有元素 */
    private fun applyPopupTheme(isDark: Boolean) {
        isPopupDark = isDark
        val cardBg = if (isDark) Color.parseColor("#1C1C22") else Color.WHITE
        val cardStroke = if (isDark) Color.parseColor("#2E2E36") else Color.parseColor("#E5E5E0")
        val textPrimary = if (isDark) Color.parseColor("#F4F4F5") else Color.parseColor("#18181B")
        val textSecondary = if (isDark) Color.parseColor("#A1A1AA") else Color.parseColor("#52525B")
        val subtleBg = if (isDark) Color.parseColor("#111115") else Color.parseColor("#F9F9F7")
        val badgeBg = if (isDark) Color.parseColor("#23232A") else Color.parseColor("#EFEFE9")
        val accentBg = if (isDark) Color.parseColor("#F4F4F5") else Color.parseColor("#18181B")
        val accentFg = if (isDark) Color.parseColor("#111115") else Color.WHITE
        val starFg = if (isDark) Color.parseColor("#F59E0B") else Color.parseColor("#D97706")

        if (::cardView.isInitialized) {
            cardView.background = GradientDrawable().apply {
                setColor(cardBg)
                setStroke(dp(1), cardStroke)
                cornerRadius = dp(20).toFloat()
            }
        }
        if (::titleView.isInitialized) titleView.setTextColor(textPrimary)
        if (::closeBtnView.isInitialized) closeBtnView.setTextColor(textSecondary)
        if (::statusBadge.isInitialized) {
            statusBadge.setTextColor(textSecondary)
            statusBadge.background = GradientDrawable().apply {
                setColor(badgeBg)
                cornerRadius = dp(8).toFloat()
            }
        }
        if (::sourceView.isInitialized) {
            sourceView.setTextColor(textSecondary)
            sourceView.background = GradientDrawable().apply {
                setColor(subtleBg)
                cornerRadius = dp(12).toFloat()
            }
        }
        if (::resultView.isInitialized) resultView.setTextColor(textPrimary)
        if (::openAppBtn.isInitialized) {
            openAppBtn.setTextColor(accentFg)
            openAppBtn.background = GradientDrawable().apply {
                setColor(accentBg)
                cornerRadius = dp(10).toFloat()
            }
        }
        if (::speakBtn.isInitialized) {
            speakBtn.setTextColor(textPrimary)
            speakBtn.background = GradientDrawable().apply {
                setColor(badgeBg)
                cornerRadius = dp(10).toFloat()
            }
        }
        if (::favoriteBtn.isInitialized) {
            favoriteBtn.setTextColor(if (isFavorite) starFg else textPrimary)
            favoriteBtn.background = GradientDrawable().apply {
                setColor(badgeBg)
                cornerRadius = dp(10).toFloat()
            }
        }
        if (::copyBtn.isInitialized) {
            copyBtn.setTextColor(accentFg)
            copyBtn.background = GradientDrawable().apply {
                setColor(accentBg)
                cornerRadius = dp(10).toFloat()
            }
        }
        if (::languageSpinner.isInitialized) {
            isSpinnerReady = false
            languageSpinner.adapter = buildLanguageAdapter(isDark)
            val idx = strings.languages.indexOfFirst { it.first == targetLangCode }
            if (idx >= 0) {
                languageSpinner.setSelection(idx, false)
            }
            languageSpinner.post { isSpinnerReady = true }
        }
    }

    /** 应用新语言并刷新浮窗所有可见文本与语言下拉适配器（暂停监听避免重复翻译） */
    private fun applyPopupLanguage(pref: String) {
        strings = PopupStrings.resolve(pref)
        if (::openAppBtn.isInitialized) openAppBtn.text = strings.openSettings
        if (::copyBtn.isInitialized) copyBtn.text = strings.copyTranslation
        updateSpeakButtonLabel()
        if (::favoriteBtn.isInitialized) {
            favoriteBtn.text = if (isFavorite) strings.favorited else strings.favorite
        }
        if (::languageSpinner.isInitialized) {
            isSpinnerReady = false
            languageSpinner.adapter = buildLanguageAdapter(isPopupDark)
            val idx = strings.languages.indexOfFirst { it.first == targetLangCode }
            if (idx >= 0) {
                languageSpinner.setSelection(idx, false)
            }
            languageSpinner.post { isSpinnerReady = true }
        }
    }

    /** 将顶部语言下拉框同步至目标语言，并在下次事件循环后开启用户交互监听 */
    private fun syncLanguageSpinner(langCode: String) {
        if (!::languageSpinner.isInitialized) return
        val idx = strings.languages.indexOfFirst { it.first == langCode }
        if (idx >= 0 && languageSpinner.selectedItemPosition != idx) {
            isSpinnerReady = false
            languageSpinner.setSelection(idx, false)
        }
        languageSpinner.post { isSpinnerReady = true }
    }

    override fun onDestroy() {
        stopSpeech()
        try {
            textToSpeech?.shutdown()
        } catch (_: Throwable) {
            // 忽略销毁异常
        }
        textToSpeech = null
        ttsReady = false
        val tempWav = File(cacheDir, "snaptrans_tts_last.wav")
        if (tempWav.exists()) {
            tempWav.delete()
        }
        executor.shutdownNow()
        super.onDestroy()
    }

    /** 从词典输出中提取可读释义正文（过滤音标、小标题与词性前缀，便于目标语言朗读） */
    private fun extractSpeakableTranslation(raw: String): String {
        if (resolvedMode != "word") return raw.trim()
        val posPrefix = Regex("^(?:n\\.f\\.|n\\.m\\.|vt\\.|vi\\.|adj\\.|adv\\.|prep\\.|conj\\.|pron\\.|interj\\.|num\\.|art\\.|phr\\.|pl\\.|aux\\.|abbr\\.|idiom\\.|n\\.|v\\.)\\s*[:：]?\\s*", RegexOption.IGNORE_CASE)
        val zhPosPrefix = Regex("^(?:名词|动词|形容词|副词|代词|介词|连词|助词|叹词|感叹词|数词|量词|常用语|惯用语|习语|短语|缩略语|固定搭配)\\s*[:：]\\s*")
        val sectionPrefix = Regex("^(?:\\d+\\.\\s*)?(?:音标/读音|音标|读音|发音|拼音|phonetic|pronunciation|词性与核心释义|词性与释义|词性及释义|核心释义|释义|双语例句|例句|definitions?|meanings?|examples?)\\s*[:：]?\\s*$", RegexOption.IGNORE_CASE)
        val phoneticLine = Regex("^(?:(?:英|美|uk|us|ipa)\\s*[:：]?\\s*)?(?:/[^/\\n]{1,64}/|\\[[^\\]\\n]{1,64}\\])$", RegexOption.IGNORE_CASE)
        val pinyinLine = Regex("^[a-zA-ZāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüÜ\\s·'\"’-]{1,64}$")
        val pinyinTone = Regex("[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]")
        val bulletPrefix = Regex("^(?:[-*•]|\\d+\\.)\\s*")
        val leadingTitlePrefix = Regex("^(?:\\d+\\.\\s*)?(?:词性与核心释义|词性与释义|词性及释义|核心释义|释义|definitions?|meanings?)\\s*[:：]\\s*", RegexOption.IGNORE_CASE)
        val examplesHeader = Regex("^(?:\\d+\\.\\s*)?(?:双语例句|例句|examples?)\\s*[:：]?", RegexOption.IGNORE_CASE)

        val meanings = mutableListOf<String>()
        for (rawLine in raw.lines()) {
            var line = rawLine.trim()
                .replace(Regex("^#{1,6}\\s+"), "")
                .replace("**", "")
                .replace("__", "")
                .replace("`", "")
                .trim()
            if (line.isEmpty()) continue
            if (examplesHeader.containsMatchIn(line)) break
            if (sectionPrefix.matches(line)) continue
            if (Regex("^(?:\\d+\\.\\s*)?(?:音标/读音|音标|读音|发音|拼音|phonetic|pronunciation)\\s*[:：]", RegexOption.IGNORE_CASE).containsMatchIn(line)) continue
            line = line.replace(leadingTitlePrefix, "").replace(bulletPrefix, "").trim()
            if (line.isEmpty()) continue
            if (phoneticLine.matches(line)) continue
            if (pinyinTone.containsMatchIn(line) && pinyinLine.matches(line)) continue
            val stripped = line.replace(posPrefix, "").replace(zhPosPrefix, "").trim()
            if (stripped.isNotEmpty()) {
                meanings.add(stripped)
            }
        }
        return if (meanings.isNotEmpty()) meanings.joinToString("；") else raw.trim()
    }

    /** 刷新底栏朗读按钮文字 */
    private fun updateSpeakButtonLabel() {
        if (!::speakBtn.isInitialized) return
        speakBtn.text = when {
            isSpeechLoading && activeSpeechTag == "primary" -> strings.loadingSpeech
            activeSpeechTag == "primary" -> strings.stopSpeak
            else -> strings.speak
        }
    }

    /** 停止全部正在进行的系统或 AI 朗读并释放播放器 */
    private fun stopSpeech() {
        speechSessionSeq += 1
        activeSpeechTag = null
        isSpeechLoading = false
        pendingSystemSpeech = null
        try {
            textToSpeech?.stop()
        } catch (_: Throwable) {
            // 忽略停止异常
        }
        try {
            mediaPlayer?.stop()
        } catch (_: Throwable) {
            // 忽略未开始播放器异常
        }
        try {
            mediaPlayer?.release()
        } catch (_: Throwable) {
            // 忽略释放异常
        }
        mediaPlayer = null
        runOnUiThread { updateSpeakButtonLabel() }
    }

    /** 切换指定目标（原文或译文）的朗读状态 */
    private fun toggleSpeak(tag: String, text: String, langHint: String) {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) return
        if (activeSpeechTag == tag) {
            stopSpeech()
            return
        }

        stopSpeech()
        val mySeq = speechSessionSeq
        activeSpeechTag = tag

        if (ttsEngine == "ai") {
            if (!hasApiKey) {
                activeSpeechTag = null
                Toast.makeText(this, strings.ttsMissingKey, Toast.LENGTH_LONG).show()
                updateSpeakButtonLabel()
                return
            }
            val activeClient = client ?: run {
                activeSpeechTag = null
                updateSpeakButtonLabel()
                return
            }
            isSpeechLoading = true
            updateSpeakButtonLabel()

            executor.execute {
                try {
                    val wavBytes = activeClient.synthesizeSpeech(trimmed)
                    if (speechSessionSeq != mySeq || isFinishing || isDestroyed) return@execute
                    val tempWav = File(cacheDir, "snaptrans_tts_last.wav")
                    tempWav.writeBytes(wavBytes)
                    runOnUiThread {
                        if (speechSessionSeq != mySeq || isFinishing || isDestroyed) return@runOnUiThread
                        isSpeechLoading = false
                        updateSpeakButtonLabel()
                        playWavFile(tempWav, mySeq)
                    }
                } catch (t: Throwable) {
                    if (speechSessionSeq != mySeq) return@execute
                    runOnUiThread {
                        activeSpeechTag = null
                        isSpeechLoading = false
                        updateSpeakButtonLabel()
                        Toast.makeText(
                            this,
                            strings.speechFailed(t.message?.takeIf { it.isNotBlank() } ?: formatErrorSummary(t)),
                            Toast.LENGTH_LONG,
                        ).show()
                    }
                }
            }
            return
        }

        // 系统原生 TextToSpeech（零费用离线）
        val resolvedLang = try {
            client?.detectSpeechLanguage(trimmed, langHint) ?: if (langHint == "auto") "en" else langHint
        } catch (_: Throwable) {
            if (langHint == "auto") "en" else langHint
        }
        updateSpeakButtonLabel()
        speakWithSystemTts(trimmed, resolvedLang, mySeq)
    }

    /** 使用 MediaPlayer 播报 AI 合成的 24kHz WAV 临时文件 */
    private fun playWavFile(wavFile: File, mySeq: Long) {
        try {
            val player = MediaPlayer()
            mediaPlayer = player
            player.setDataSource(wavFile.absolutePath)
            player.setOnCompletionListener {
                if (speechSessionSeq == mySeq) {
                    stopSpeech()
                }
            }
            player.setOnErrorListener { _, _, _ ->
                if (speechSessionSeq == mySeq) {
                    stopSpeech()
                }
                true
            }
            player.prepare()
            player.start()
        } catch (t: Throwable) {
            if (speechSessionSeq == mySeq) {
                activeSpeechTag = null
                isSpeechLoading = false
                updateSpeakButtonLabel()
                Toast.makeText(this, strings.speechFailed(formatErrorSummary(t)), Toast.LENGTH_LONG).show()
            }
        }
    }

    /** 懒初始化并使用 Android TextToSpeech 朗读文本 */
    private fun speakWithSystemTts(text: String, lang: String, mySeq: Long) {
        val current = textToSpeech
        if (current != null && ttsReady) {
            runSystemUtterance(current, text, lang, mySeq)
            return
        }
        pendingSystemSpeech = text to lang
        if (current != null) return
        try {
            textToSpeech = TextToSpeech(applicationContext) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    ttsReady = true
                    textToSpeech?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) {}
                        override fun onDone(utteranceId: String?) {
                            if (utteranceId == speechSessionSeq.toString()) {
                                runOnUiThread {
                                    activeSpeechTag = null
                                    updateSpeakButtonLabel()
                                }
                            }
                        }
                        @Deprecated("Deprecated in Java")
                        override fun onError(utteranceId: String?) {
                            if (utteranceId == speechSessionSeq.toString()) {
                                runOnUiThread {
                                    activeSpeechTag = null
                                    updateSpeakButtonLabel()
                                }
                            }
                        }
                        override fun onStop(utteranceId: String?, interrupted: Boolean) {
                            if (utteranceId == speechSessionSeq.toString()) {
                                runOnUiThread {
                                    activeSpeechTag = null
                                    updateSpeakButtonLabel()
                                }
                            }
                        }
                    })
                    val pending = pendingSystemSpeech
                    pendingSystemSpeech = null
                    val engine = textToSpeech
                    if (pending != null && engine != null) {
                        runSystemUtterance(engine, pending.first, pending.second, speechSessionSeq)
                    }
                } else {
                    ttsReady = false
                    pendingSystemSpeech = null
                    runOnUiThread {
                        activeSpeechTag = null
                        updateSpeakButtonLabel()
                        Toast.makeText(this, strings.ttsSystemUnavailable, Toast.LENGTH_LONG).show()
                    }
                }
            }
        } catch (_: Throwable) {
            ttsReady = false
            pendingSystemSpeech = null
            activeSpeechTag = null
            updateSpeakButtonLabel()
            Toast.makeText(this, strings.ttsSystemUnavailable, Toast.LENGTH_LONG).show()
        }
    }

    private fun runSystemUtterance(engine: TextToSpeech, text: String, lang: String, mySeq: Long) {
        try {
            engine.language = Locale.forLanguageTag(lang.ifBlank { "en" })
            val res = engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, mySeq.toString())
            if (res != TextToSpeech.SUCCESS) {
                runOnUiThread {
                    if (speechSessionSeq == mySeq) {
                        activeSpeechTag = null
                        updateSpeakButtonLabel()
                        Toast.makeText(this, strings.ttsSystemUnavailable, Toast.LENGTH_LONG).show()
                    }
                }
            }
        } catch (_: Throwable) {
            runOnUiThread {
                if (speechSessionSeq == mySeq) {
                    activeSpeechTag = null
                    updateSpeakButtonLabel()
                    Toast.makeText(this, strings.ttsSystemUnavailable, Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    /** 初始化共享数据库客户端并读取主 App 设置后启动流式翻译 */
    private fun initAndTranslate() {
        // 与 Tauri Android PathPlugin.getDataDir 保持一致（Android N+ 使用 dataDir，低版本回退 applicationInfo.dataDir）
        val appDataDir = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            dataDir
        } else {
            File(applicationInfo.dataDir)
        }
        val dbPath = File(appDataDir, "snaptrans.db").absolutePath
        executor.execute {
            try {
                val created = SnapTransClient(dbPath)
                client = created
                val settings = created.getSettings()
                hasApiKey = settings.hasApiKey
                ttsEngine = settings.ttsEngine
                targetLangCode = settings.defaultTargetLang.ifBlank {
                    if (PopupStrings.resolve(settings.language).isZh) "zh-CN" else "en"
                }

                runOnUiThread {
                    applyPopupTheme(resolvePopupDark(settings.theme))
                    applyPopupLanguage(settings.language)
                    syncLanguageSpinner(targetLangCode)
                    if (!settings.hasApiKey) {
                        statusBadge.text = strings.pendingConfig
                        resultView.text = strings.missingKeyHint
                        openAppBtn.visibility = View.VISIBLE
                        copyBtn.isEnabled = false
                    } else {
                        startStreamingTranslation(targetLangCode)
                    }
                }
            } catch (t: Throwable) {
                runOnUiThread {
                    if (::languageSpinner.isInitialized) {
                        languageSpinner.post { isSpinnerReady = true }
                    }
                    statusBadge.text = strings.error
                    resultView.text = strings.initCoreFailed(formatErrorSummary(t))
                }
            }
        }
    }

    /** 在后台线程发起流式翻译并实时刷新 UI */
    private fun startStreamingTranslation(targetLang: String) {
        val activeClient = client ?: return
        translatedBuffer.clear()
        currentHistoryId = null
        isFavorite = false

        runOnUiThread {
            statusBadge.text = strings.translating
            resultView.text = ""
            copyBtn.isEnabled = false
            favoriteBtn.isEnabled = false
            favoriteBtn.text = strings.favorite
            openAppBtn.visibility = View.GONE
        }

        var errorReported = false
        val callback = object : FfiStreamCallback {
            override fun onStarted(resolvedMode: String) {
                this@ProcessTextActivity.resolvedMode = resolvedMode
                runOnUiThread {
                    statusBadge.text = if (resolvedMode == "word") strings.dictMode else strings.sentenceMode
                }
            }

            override fun onDelta(text: String) {
                translatedBuffer.append(text)
                val snapshot = translatedBuffer.toString()
                runOnUiThread {
                    resultView.text = snapshot
                }
            }

            override fun onCompleted(fullText: String, historyId: Long) {
                currentHistoryId = historyId
                runOnUiThread {
                    resultView.text = fullText
                    copyBtn.isEnabled = true
                    favoriteBtn.isEnabled = true
                }
            }

            override fun onError(message: String) {
                errorReported = true
                runOnUiThread {
                    statusBadge.text = strings.failed
                    resultView.text = message
                    // 直接依据结构化密钥配置状态展示引导按钮，不再匹配错误字符串子串
                    if (!hasApiKey) {
                        openAppBtn.visibility = View.VISIBLE
                    }
                }
            }
        }

        executor.execute {
            try {
                activeClient.translateSelection(sourceText, targetLang, callback)
            } catch (t: Throwable) {
                // 若底层在触发 onError 前直接抛出 Error/Exception，则在浮窗内兜底展示可读错误
                if (!errorReported) {
                    runOnUiThread {
                        statusBadge.text = strings.failed
                        resultView.text = strings.executeFailed(formatErrorSummary(t))
                    }
                }
            }
        }
    }

    /** 切换当前译文在共享生词本中的收藏状态 */
    private fun toggleFavorite() {
        val id = currentHistoryId ?: return
        val activeClient = client ?: return
        executor.execute {
            try {
                val next = activeClient.toggleFavorite(id)
                isFavorite = next
                runOnUiThread {
                    val starFg = if (isPopupDark) Color.parseColor("#F59E0B") else Color.parseColor("#D97706")
                    val textPrimary = if (isPopupDark) Color.parseColor("#F4F4F5") else Color.parseColor("#18181B")
                    favoriteBtn.text = if (next) strings.favorited else strings.favorite
                    favoriteBtn.setTextColor(if (next) starFg else textPrimary)
                    Toast.makeText(
                        this,
                        if (next) strings.addedToFavorites else strings.removedFromFavorites,
                        Toast.LENGTH_SHORT
                    ).show()
                }
            } catch (t: Throwable) {
                runOnUiThread {
                    Toast.makeText(this, strings.actionFailed(formatErrorSummary(t)), Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    /** 复制译文到系统剪贴板 */
    private fun copyResult() {
        val text = resultView.text?.toString().orEmpty()
        if (text.isBlank()) return
        val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText("SnapTrans", text))
        Toast.makeText(this, strings.copied, Toast.LENGTH_SHORT).show()
    }

    /** 打开 SnapTrans 主应用引导配置密钥 */
    private fun openMainApp() {
        val launch = packageManager.getLaunchIntentForPackage(packageName)
        if (launch != null) {
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(launch)
        }
        finish()
    }

    /** 纯代码构建极简墨白底部圆角浮窗卡片，并自动避让系统导航栏与手势条 */
    private fun buildPopupView(isDark: Boolean): View {
        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#55000000"))
            setOnClickListener { finish() }
        }

        // 消费系统状态栏、导航栏与挖孔区域安全边距，避免底部操作按钮贴边或被手势条遮挡
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, windowInsets ->
            val insets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            view.setPadding(insets.left, insets.top, insets.right, insets.bottom)
            windowInsets
        }

        cardView = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(16), dp(20), dp(16))
            elevation = dp(12).toFloat()
            isClickable = true
        }

        // 顶栏：品牌名 + 模式标签 + 语种切换 + 关闭
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }

        titleView = TextView(this).apply {
            text = "SnapTrans"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            typeface = Typeface.DEFAULT_BOLD
        }

        statusBadge = TextView(this).apply {
            text = strings.preparing
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            setPadding(dp(8), dp(2), dp(8), dp(2))
        }

        languageSpinner = Spinner(this).apply {
            adapter = buildLanguageAdapter(isDark)
            onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) {
                    if (!isSpinnerReady) return
                    val chosen = strings.languages[position].first
                    if (chosen != targetLangCode) {
                        targetLangCode = chosen
                        startStreamingTranslation(chosen)
                    }
                }
                override fun onNothingSelected(parent: AdapterView<*>?) {}
            }
        }

        closeBtnView = TextView(this).apply {
            text = "✕"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            setPadding(dp(10), dp(4), dp(4), dp(4))
            setOnClickListener { finish() }
        }

        header.addView(titleView)
        header.addView(statusBadge, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { marginStart = dp(8) })
        header.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        header.addView(languageSpinner)
        header.addView(closeBtnView)

        // 原文摘要（支持点击直接朗读原文）
        sourceView = TextView(this).apply {
            text = sourceText
            maxLines = 3
            ellipsize = TextUtils.TruncateAt.END
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setPadding(dp(12), dp(8), dp(12), dp(8))
            setOnClickListener {
                toggleSpeak("source", sourceText, "auto")
            }
        }

        // 流式译文展示区
        val scrollView = ScrollView(this)
        resultView = TextView(this).apply {
            text = ""
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            setLineSpacing(dp(4).toFloat(), 1.1f)
            setTextIsSelectable(true)
        }
        scrollView.addView(resultView)

        // 引导去主应用设置按钮（仅未配置密钥时显示）
        openAppBtn = Button(this).apply {
            text = strings.openSettings
            visibility = View.GONE
            isAllCaps = false
            setOnClickListener { openMainApp() }
        }

        // 底栏操作：朗读、收藏与复制
        val footer = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END
        }
        speakBtn = Button(this).apply {
            text = strings.speak
            isAllCaps = false
            setOnClickListener {
                // 顶部原文卡片已支持点按朗读原文；底栏按钮统一优先朗读译文（词典模式剥离音标与词性前缀）
                val rawTarget = translatedBuffer.toString().ifBlank { resultView.text?.toString().orEmpty() }
                val speakTarget = extractSpeakableTranslation(rawTarget)
                if (speakTarget.isNotBlank()) {
                    toggleSpeak("primary", speakTarget, targetLangCode)
                } else {
                    toggleSpeak("primary", sourceText, "auto")
                }
            }
        }
        favoriteBtn = Button(this).apply {
            text = strings.favorite
            isEnabled = false
            isAllCaps = false
            setOnClickListener { toggleFavorite() }
        }
        copyBtn = Button(this).apply {
            text = strings.copyTranslation
            isEnabled = false
            isAllCaps = false
            setOnClickListener { copyResult() }
        }
        footer.addView(speakBtn, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, dp(38)
        ).apply { marginEnd = dp(8) })
        footer.addView(favoriteBtn, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, dp(38)
        ).apply { marginEnd = dp(8) })
        footer.addView(copyBtn, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, dp(38)
        ))

        cardView.addView(header)
        cardView.addView(sourceView, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(12) })
        cardView.addView(scrollView, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f
        ).apply { topMargin = dp(12); bottomMargin = dp(12) })
        cardView.addView(openAppBtn, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(42)
        ).apply { bottomMargin = dp(8) })
        cardView.addView(footer)

        val cardParams = FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(360),
            Gravity.BOTTOM
        ).apply {
            setMargins(dp(12), dp(24), dp(12), dp(16))
        }
        root.addView(cardView, cardParams)
        applyPopupTheme(isDark)
        ViewCompat.requestApplyInsets(root)
        return root
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()
}
