package com.snaptrans.app

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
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
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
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
    val clipboardEmpty: String,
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
            clipboardEmpty = "剪贴板暂无可翻译的文字",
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
            clipboardEmpty = "No translatable text in clipboard",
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
open class ProcessTextActivity : Activity() {

    companion object {
        const val ACTION_TRANSLATE_CLIPBOARD = "com.snaptrans.app.ACTION_TRANSLATE_CLIPBOARD"
        const val EXTRA_FROM_CLIPBOARD = "com.snaptrans.app.EXTRA_FROM_CLIPBOARD"

        /** 构造独立任务栈的内部剪贴板翻译启动 Intent（避免把主 App 任务栈拉回前台） */
        fun createClipboardTranslateIntent(context: Context): Intent {
            return Intent(context, ClipboardPopupActivity::class.java).apply {
                action = ACTION_TRANSLATE_CLIPBOARD
                putExtra(EXTRA_FROM_CLIPBOARD, true)
                addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_CLEAR_TOP or
                        Intent.FLAG_ACTIVITY_NO_ANIMATION,
                )
            }
        }
    }

    private val executor = Executors.newSingleThreadExecutor()
    private var client: SnapTransClient? = null
    private var sourceText: String = ""
    private var currentHistoryId: Long? = null
    private var isFavorite: Boolean = false
    private var translatedBuffer = StringBuilder()
    private var lastTranslatedText: String = ""

    private lateinit var resultView: TextView
    private lateinit var dictContainer: LinearLayout
    private lateinit var loadingRow: LinearLayout
    private lateinit var loadingSpinner: ProgressBar
    private lateinit var loadingTextView: TextView
    private lateinit var statusBadge: TextView
    private lateinit var speakBtn: TextView
    private lateinit var favoriteBtn: TextView
    private lateinit var copyBtn: TextView
    private lateinit var openAppBtn: TextView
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
    private var isClipboardMode = false
    private var clipboardConsumed = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        strings = PopupStrings.resolve("system")

        try {
            isClipboardMode = intent?.action == ACTION_TRANSLATE_CLIPBOARD ||
                intent?.getBooleanExtra(EXTRA_FROM_CLIPBOARD, false) == true
            if (isClipboardMode) {
                // 先挂载极简全透明占位视图以获取前台焦点，避免在读到有效剪贴板文本前闪烁空卡片
                setContentView(View(this).apply { setBackgroundColor(Color.TRANSPARENT) })
                return
            }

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

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && isClipboardMode && !clipboardConsumed) {
            clipboardConsumed = true
            handleClipboardLaunch()
        }
    }

    /** 窗口获焦后一次性读取系统剪贴板纯文本；空或非文本则按有效界面语言轻提示并关闭 */
    private fun handleClipboardLaunch() {
        val clipText = readClipboardPlainText()
        if (clipText.isEmpty()) {
            val appDataDir = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                dataDir
            } else {
                File(applicationInfo.dataDir)
            }
            val dbPath = File(appDataDir, "snaptrans.db").absolutePath
            executor.execute {
                val resolvedStrings = try {
                    val tempClient = SnapTransClient(dbPath)
                    PopupStrings.resolve(tempClient.getSettings().language)
                } catch (_: Throwable) {
                    PopupStrings.resolve("system")
                }
                runOnUiThread {
                    Toast.makeText(this, resolvedStrings.clipboardEmpty, Toast.LENGTH_SHORT).show()
                    finish()
                }
            }
            return
        }

        try {
            sourceText = clipText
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

    /** 安全读取剪贴板中的纯文本内容（过滤纯图片/非文本 URI） */
    private fun readClipboardPlainText(): String {
        return try {
            val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                ?: return ""
            val clip = clipboard.primaryClip ?: return ""
            if (clip.itemCount <= 0) return ""
            val item = clip.getItemAt(0) ?: return ""
            val desc = clip.description
            val hasTextMime = desc != null && (0 until desc.mimeTypeCount).any { idx ->
                val mime = desc.getMimeType(idx).lowercase(Locale.ROOT)
                mime.startsWith("text/")
            }
            if (item.text == null && item.htmlText == null && item.uri != null && !hasTextMime) {
                return ""
            }
            item.coerceToText(this)?.toString()?.trim().orEmpty()
        } catch (_: Throwable) {
            ""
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
                view.gravity = Gravity.CENTER_VERTICAL
                view.includeFontPadding = false
                view.setPadding(dp(8), dp(4), dp(4), dp(4))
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
        if (::loadingTextView.isInitialized) loadingTextView.setTextColor(textSecondary)
        if (::loadingSpinner.isInitialized) {
            loadingSpinner.indeterminateTintList = ColorStateList.valueOf(textSecondary)
        }
        if (::dictContainer.isInitialized && dictContainer.visibility == View.VISIBLE && lastTranslatedText.isNotEmpty()) {
            renderTranslationContent(lastTranslatedText)
        }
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
        if (::loadingTextView.isInitialized) loadingTextView.text = strings.translating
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

    /** 从词典输出中提取可读释义正文（复用 DictionaryParser 彻底隔离音标与例句） */
    private fun extractSpeakableTranslation(raw: String): String {
        if (resolvedMode != "word") return raw.trim()
        val parsed = DictionaryParser.parse(raw)
        if (parsed != null && parsed.entries.isNotEmpty()) {
            val joined = parsed.entries
                .map { it.meaning.trim() }
                .filter { it.isNotEmpty() }
                .joinToString("；")
            if (joined.isNotEmpty()) return joined
        }
        return DictionaryParser.stripMarkdown(raw)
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
                        showLoadingState(false)
                        statusBadge.text = strings.pendingConfig
                        resultView.text = strings.missingKeyHint
                        openAppBtn.visibility = View.VISIBLE
                        setActionEnabled(copyBtn, false)
                    } else {
                        startStreamingTranslation(targetLangCode)
                    }
                }
            } catch (t: Throwable) {
                runOnUiThread {
                    if (::languageSpinner.isInitialized) {
                        languageSpinner.post { isSpinnerReady = true }
                    }
                    showLoadingState(false)
                    statusBadge.text = strings.error
                    resultView.text = strings.initCoreFailed(formatErrorSummary(t))
                }
            }
        }
    }

    /** 切换翻译中加载指示器与译文结果区可见性 */
    private fun showLoadingState(loading: Boolean) {
        if (::loadingRow.isInitialized) {
            loadingRow.visibility = if (loading) View.VISIBLE else View.GONE
        }
        if (loading) {
            if (::resultView.isInitialized) resultView.visibility = View.GONE
            if (::dictContainer.isInitialized) dictContainer.visibility = View.GONE
        } else {
            if (::dictContainer.isInitialized && dictContainer.visibility != View.VISIBLE && ::resultView.isInitialized) {
                resultView.visibility = View.VISIBLE
            }
        }
    }

    /** 统一渲染译文内容：词典模式命中结构时使用分层卡片排版，否则平滑回退自然正文 */
    private fun renderTranslationContent(rawText: String) {
        lastTranslatedText = rawText
        val trimmedHeadword = sourceText.trim()
        val showHeadword = trimmedHeadword.isNotEmpty() &&
            trimmedHeadword.length <= 42 &&
            !trimmedHeadword.contains('\n')

        val parsed = if (resolvedMode == "word") DictionaryParser.parse(rawText) else null
        if (parsed == null) {
            if (::sourceView.isInitialized) sourceView.visibility = View.VISIBLE
            if (::dictContainer.isInitialized) {
                dictContainer.visibility = View.GONE
                dictContainer.removeAllViews()
            }
            if (::resultView.isInitialized) {
                resultView.visibility = View.VISIBLE
                resultView.text = if (resolvedMode == "word") DictionaryParser.stripMarkdown(rawText) else rawText
            }
            return
        }

        val textPrimary = if (isPopupDark) Color.parseColor("#F4F4F5") else Color.parseColor("#18181B")
        val textSecondary = if (isPopupDark) Color.parseColor("#A1A1AA") else Color.parseColor("#52525B")
        val textMuted = if (isPopupDark) Color.parseColor("#71717A") else Color.parseColor("#71717A")
        val badgeBg = if (isPopupDark) Color.parseColor("#23232A") else Color.parseColor("#EFEFE9")
        val exampleBg = if (isPopupDark) Color.parseColor("#141418") else Color.parseColor("#F9F9F7")
        val dividerColor = if (isPopupDark) Color.parseColor("#27272F") else Color.parseColor("#E5E5E0")
        val mediumTypeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)

        if (::sourceView.isInitialized) {
            sourceView.visibility = if (showHeadword) View.GONE else View.VISIBLE
        }
        if (::resultView.isInitialized) resultView.visibility = View.GONE
        if (!::dictContainer.isInitialized) return

        dictContainer.removeAllViews()
        dictContainer.visibility = View.VISIBLE

        // 1. 词头 + 音标（点击整行可朗读原词）
        if (showHeadword || !parsed.phonetic.isNullOrBlank()) {
            val headwordRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                isClickable = true
                setOnClickListener {
                    if (showHeadword) toggleSpeak("source", trimmedHeadword, "auto")
                }
            }
            if (showHeadword) {
                val wordView = TextView(this).apply {
                    text = trimmedHeadword
                    setTextColor(textPrimary)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 21f)
                    typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                    includeFontPadding = false
                }
                headwordRow.addView(wordView, LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                ))
            }
            if (!parsed.phonetic.isNullOrBlank()) {
                val phoneticView = TextView(this).apply {
                    text = parsed.phonetic
                    setTextColor(textMuted)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                    includeFontPadding = false
                }
                headwordRow.addView(phoneticView, LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                ).apply {
                    topMargin = dp(2)
                    if (showHeadword) marginStart = dp(10)
                })
            }
            if (showHeadword) {
                val speakIcon = ImageView(this).apply {
                    setImageResource(R.drawable.ic_speak_small)
                    setColorFilter(textSecondary)
                    scaleType = ImageView.ScaleType.CENTER_INSIDE
                    val pad = dp(5)
                    setPadding(pad, pad, pad, pad)
                    background = GradientDrawable().apply {
                        shape = GradientDrawable.OVAL
                        setColor(badgeBg)
                    }
                    contentDescription = strings.speak
                }
                headwordRow.addView(speakIcon, LinearLayout.LayoutParams(dp(26), dp(26)).apply {
                    marginStart = dp(10)
                })
            }
            dictContainer.addView(headwordRow, LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(12) })
        }

        // 2. 词性圆角小徽标 + 核心释义（统一无 fontPadding、固定徽标宽度与行高，像素级对齐）
        if (parsed.entries.isNotEmpty()) {
            val entriesBox = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
            }
            parsed.entries.forEachIndexed { idx, entry ->
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.TOP
                }
                if (!entry.pos.isNullOrBlank()) {
                    val posBadge = TextView(this).apply {
                        text = entry.pos
                        minWidth = dp(28)
                        gravity = Gravity.CENTER
                        setTextColor(textSecondary)
                        setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                        typeface = mediumTypeface
                        includeFontPadding = false
                        setPadding(dp(6), 0, dp(6), 0)
                        background = GradientDrawable().apply {
                            setColor(badgeBg)
                            cornerRadius = dp(6).toFloat()
                        }
                    }
                    row.addView(posBadge, LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        dp(20),
                    ).apply {
                        marginEnd = dp(9)
                    })
                }
                val meaningView = TextView(this).apply {
                    text = entry.meaning
                    minHeight = dp(20)
                    gravity = Gravity.CENTER_VERTICAL
                    includeFontPadding = false
                    setTextColor(textPrimary)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
                    setLineSpacing(dp(3).toFloat(), 1.0f)
                    setTextIsSelectable(true)
                }
                row.addView(meaningView, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                entriesBox.addView(row, LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                ).apply {
                    if (idx > 0) topMargin = dp(8)
                })
            }
            dictContainer.addView(entriesBox, LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply {
                if (parsed.examples.isNotEmpty()) bottomMargin = dp(14)
            })
        }

        // 3. 双语例句柔色圆角容器（例句间 1dp 细分割线，点击可朗读该句）
        if (parsed.examples.isNotEmpty()) {
            val exampleCard = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(dp(14), dp(12), dp(14), dp(12))
                background = GradientDrawable().apply {
                    setColor(exampleBg)
                    setStroke(dp(1), dividerColor)
                    cornerRadius = dp(12).toFloat()
                }
            }
            parsed.examples.forEachIndexed { idx, ex ->
                if (idx > 0) {
                    exampleCard.addView(View(this).apply {
                        setBackgroundColor(dividerColor)
                    }, LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        dp(1),
                    ).apply {
                        topMargin = dp(10)
                        bottomMargin = dp(10)
                    })
                }
                val itemBox = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    isClickable = true
                    setOnClickListener {
                        toggleSpeak("example_$idx", ex.source, "auto")
                    }
                }
                val srcView = TextView(this).apply {
                    text = ex.source
                    setTextColor(textPrimary)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                    setLineSpacing(dp(2).toFloat(), 1.15f)
                }
                itemBox.addView(srcView, LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                ))
                if (!ex.translation.isNullOrBlank()) {
                    val transView = TextView(this).apply {
                        text = ex.translation
                        setTextColor(textSecondary)
                        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
                        setLineSpacing(dp(2).toFloat(), 1.15f)
                    }
                    itemBox.addView(transView, LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                    ).apply { topMargin = dp(4) })
                }
                exampleCard.addView(itemBox, LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                ))
            }
            dictContainer.addView(exampleCard, LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ))
        }
    }

    /** 统一更新扁平操作按钮的可用状态与视觉透明度 */
    private fun setActionEnabled(view: TextView, enabled: Boolean) {
        view.isEnabled = enabled
        view.alpha = if (enabled) 1f else 0.42f
    }

    /** 在后台线程发起流式翻译并实时刷新 UI */
    private fun startStreamingTranslation(targetLang: String) {
        val activeClient = client ?: return
        translatedBuffer.clear()
        lastTranslatedText = ""
        currentHistoryId = null
        isFavorite = false

        runOnUiThread {
            statusBadge.text = strings.translating
            resultView.text = ""
            if (::sourceView.isInitialized) sourceView.visibility = View.VISIBLE
            if (::dictContainer.isInitialized) {
                dictContainer.visibility = View.GONE
                dictContainer.removeAllViews()
            }
            showLoadingState(true)
            setActionEnabled(copyBtn, false)
            setActionEnabled(favoriteBtn, false)
            favoriteBtn.text = strings.favorite
            openAppBtn.visibility = View.GONE
        }

        var errorReported = false
        var hasFirstDelta = false
        val callback = object : FfiStreamCallback {
            override fun onStarted(resolvedMode: String) {
                this@ProcessTextActivity.resolvedMode = resolvedMode
                runOnUiThread {
                    val modeLabel = if (resolvedMode == "word") strings.dictMode else strings.sentenceMode
                    statusBadge.text = if (hasFirstDelta) modeLabel else "$modeLabel · ${strings.translating}"
                }
            }

            override fun onDelta(text: String) {
                if (text.isNotEmpty()) {
                    hasFirstDelta = true
                }
                translatedBuffer.append(text)
                val snapshot = translatedBuffer.toString()
                runOnUiThread {
                    if (hasFirstDelta) {
                        showLoadingState(false)
                        statusBadge.text = if (resolvedMode == "word") strings.dictMode else strings.sentenceMode
                    }
                    renderTranslationContent(snapshot)
                }
            }

            override fun onCompleted(fullText: String, historyId: Long) {
                currentHistoryId = historyId
                runOnUiThread {
                    showLoadingState(false)
                    statusBadge.text = if (resolvedMode == "word") strings.dictMode else strings.sentenceMode
                    renderTranslationContent(fullText)
                    setActionEnabled(copyBtn, true)
                    setActionEnabled(favoriteBtn, true)
                }
            }

            override fun onError(message: String) {
                errorReported = true
                runOnUiThread {
                    showLoadingState(false)
                    if (::sourceView.isInitialized) sourceView.visibility = View.VISIBLE
                    if (::dictContainer.isInitialized) dictContainer.visibility = View.GONE
                    resultView.visibility = View.VISIBLE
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
                        showLoadingState(false)
                        if (::sourceView.isInitialized) sourceView.visibility = View.VISIBLE
                        if (::dictContainer.isInitialized) dictContainer.visibility = View.GONE
                        resultView.visibility = View.VISIBLE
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
        val text = lastTranslatedText.ifBlank { resultView.text?.toString().orEmpty() }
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

        // 流式译文展示区（含轻量加载指示器）
        val scrollView = ScrollView(this)
        val contentContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        loadingRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(4), 0, dp(4))
        }
        loadingSpinner = ProgressBar(this).apply {
            isIndeterminate = true
        }
        loadingTextView = TextView(this).apply {
            text = strings.translating
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            includeFontPadding = false
        }
        loadingRow.addView(loadingSpinner, LinearLayout.LayoutParams(dp(18), dp(18)))
        loadingRow.addView(loadingTextView, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
        ).apply { marginStart = dp(10) })

        dictContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
        }

        resultView = TextView(this).apply {
            text = ""
            visibility = View.GONE
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            setLineSpacing(dp(4).toFloat(), 1.1f)
            setTextIsSelectable(true)
        }
        contentContainer.addView(loadingRow, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
        ))
        contentContainer.addView(dictContainer, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
        ))
        contentContainer.addView(resultView, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
        ))
        scrollView.addView(contentContainer)

        val actionTypeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        fun createFlatActionButton(label: String, onClick: () -> Unit): TextView {
            return TextView(this).apply {
                text = label
                gravity = Gravity.CENTER
                includeFontPadding = false
                isSingleLine = true
                typeface = actionTypeface
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                setPadding(dp(16), 0, dp(16), 0)
                isClickable = true
                isFocusable = true
                setOnClickListener { onClick() }
            }
        }

        // 引导去主应用设置按钮（仅未配置密钥时显示）
        openAppBtn = createFlatActionButton(strings.openSettings) { openMainApp() }.apply {
            visibility = View.GONE
        }

        // 底栏操作：朗读、收藏与复制
        val footer = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END or Gravity.CENTER_VERTICAL
        }
        speakBtn = createFlatActionButton(strings.speak) {
            // 外译中词典模式一键朗读原词发音；其他方向（中译外/句子）朗读核心译文（隔离例句）
            val isCjkSource = Regex("[\\u4e00-\\u9fff\\u3040-\\u30ff\\uac00-\\ud7af]").containsMatchIn(sourceText)
            if (resolvedMode == "word" && targetLangCode.startsWith("zh", ignoreCase = true) && !isCjkSource) {
                toggleSpeak("primary", sourceText, "auto")
            } else {
                val rawTarget = translatedBuffer.toString()
                    .ifBlank { lastTranslatedText }
                    .ifBlank { resultView.text?.toString().orEmpty() }
                val speakTarget = extractSpeakableTranslation(rawTarget)
                if (speakTarget.isNotBlank()) {
                    toggleSpeak("primary", speakTarget, targetLangCode)
                } else {
                    toggleSpeak("primary", sourceText, "auto")
                }
            }
        }
        favoriteBtn = createFlatActionButton(strings.favorite) { toggleFavorite() }
        setActionEnabled(favoriteBtn, false)
        copyBtn = createFlatActionButton(strings.copyTranslation) { copyResult() }
        setActionEnabled(copyBtn, false)

        footer.addView(speakBtn, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, dp(40)
        ).apply { marginEnd = dp(8) })
        footer.addView(favoriteBtn, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, dp(40)
        ).apply { marginEnd = dp(8) })
        footer.addView(copyBtn, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, dp(40)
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

        val maxCardWidth = dp(580)
        val screenCardWidth = (resources.displayMetrics.widthPixels - dp(24)).coerceAtLeast(dp(280))
        val cardWidth = if (screenCardWidth < maxCardWidth) screenCardWidth else maxCardWidth
        val cardParams = FrameLayout.LayoutParams(
            cardWidth,
            dp(360),
            Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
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
