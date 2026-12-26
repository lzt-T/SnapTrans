package com.snaptrans.app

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
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import uniffi.snaptrans_ffi.FfiStreamCallback
import uniffi.snaptrans_ffi.SnapTransClient
import java.io.File
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.math.roundToInt

/**
 * 原生浮窗双语文案表（仅维护少量系统浮窗 UI 短语，与 App 共享设置同步）
 */
data class PopupStrings(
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
    val copiedDone: String,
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
            copiedDone = "✓ 已复制",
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
            copiedDone = "✓ Copied",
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
 * 宿主能力与回调契约（解耦 Activity 宿主与 Service WindowManager Overlay 宿主）
 */
data class PopupHostConfig(
    val enableSelectableText: Boolean,
    val onDismiss: () -> Unit,
    val onOpenMainApp: () -> Unit,
)

/**
 * 统一零 WebView 原生翻译卡片控制器
 *
 * - 无任何 Activity 强依赖，可同时挂载于 ProcessTextActivity/ClipboardPopupActivity 与 FloatingBubbleService Overlay；
 * - 内置自绘卡片内语言下拉层（不依赖 Activity window token，彻底消除 BadTokenException）；
 * - 复用 UniFFI 直调 Rust 核心（libsnaptrans_ffi.so），共享 dataDir/snaptrans.db。
 */
class TranslatePopupController(
    private val context: Context,
    private val hostConfig: PopupHostConfig,
) {
    private val appContext: Context = context.applicationContext
    private val mainHandler = Handler(Looper.getMainLooper())
    private val executor = Executors.newSingleThreadExecutor()

    @Volatile
    private var isDestroyed = false

    private var client: SnapTransClient? = null
    private var sourceText: String = ""
    private var currentHistoryId: Long? = null
    private var isFavorite: Boolean = false
    private var translatedBuffer = StringBuilder()
    private var lastTranslatedText: String = ""

    private lateinit var rootView: FrameLayout
    private lateinit var cardView: LinearLayout
    private lateinit var titleView: TextView
    private lateinit var statusBadge: TextView
    private lateinit var languageTriggerBtn: TextView
    private lateinit var closeBtnView: ImageView
    private lateinit var sourceView: TextView
    private lateinit var loadingRow: LinearLayout
    private lateinit var loadingSpinner: ProgressBar
    private lateinit var loadingTextView: TextView
    private lateinit var dictContainer: LinearLayout
    private lateinit var resultView: TextView
    private lateinit var openAppBtn: TextView
    private lateinit var speakBtn: TextView
    private lateinit var favoriteBtn: TextView
    private lateinit var copyBtn: TextView
    private lateinit var langMenuScrim: FrameLayout
    private lateinit var langMenuCard: LinearLayout
    private lateinit var feedbackPill: TextView

    private val hideFeedbackRunnable = Runnable {
        if (!isDestroyed && ::feedbackPill.isInitialized) {
            feedbackPill.animate()
                .alpha(0f)
                .setDuration(180L)
                .withEndAction {
                    if (!isDestroyed && ::feedbackPill.isInitialized) {
                        feedbackPill.visibility = View.GONE
                    }
                }
                .start()
        }
    }

    private val resetCopyBtnRunnable = Runnable {
        if (!isDestroyed && ::copyBtn.isInitialized) {
            copyBtn.text = strings.copyTranslation
        }
    }

    private var isPopupDark: Boolean = false
    private var targetLangCode = "zh-CN"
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

    /** 构建极简墨白底部圆角浮窗卡片及内嵌语言下拉层 */
    fun buildView(): View {
        isPopupDark = resolvePopupDark("system")
        rootView = FrameLayout(context).apply {
            setBackgroundColor(Color.parseColor("#55000000"))
            setOnClickListener { hostConfig.onDismiss() }
        }

        cardView = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(16), dp(20), dp(16))
            elevation = dp(12).toFloat()
            isClickable = true
        }

        // 顶栏：品牌名 + 模式标签 + 自绘语言切换按钮 + 关闭
        val header = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }

        titleView = TextView(context).apply {
            text = "SnapTrans"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            typeface = Typeface.DEFAULT_BOLD
        }

        statusBadge = TextView(context).apply {
            text = strings.preparing
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            setPadding(dp(8), dp(2), dp(8), dp(2))
        }

        languageTriggerBtn = TextView(context).apply {
            text = formatLanguageTriggerLabel(targetLangCode)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            includeFontPadding = false
            isSingleLine = true
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(10), dp(5), dp(10), dp(5))
            isClickable = true
            isFocusable = true
            setOnClickListener {
                if (isLanguageMenuExpanded()) {
                    hideLanguageMenu()
                } else {
                    showLanguageMenu()
                }
            }
        }

        closeBtnView = ImageView(context).apply {
            setImageResource(R.drawable.ic_close_small)
            scaleType = ImageView.ScaleType.CENTER_INSIDE
            val pad = dp(8)
            setPadding(pad, pad, pad, pad)
            isClickable = true
            isFocusable = true
            setOnClickListener { hostConfig.onDismiss() }
        }

        header.addView(titleView)
        header.addView(
            statusBadge,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { marginStart = dp(8) },
        )
        header.addView(View(context), LinearLayout.LayoutParams(0, 1, 1f))
        header.addView(languageTriggerBtn)
        header.addView(
            closeBtnView,
            LinearLayout.LayoutParams(dp(30), dp(30)).apply { marginStart = dp(8) },
        )

        // 原文摘要（支持点击直接朗读原文）
        sourceView = TextView(context).apply {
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
        val scrollView = ScrollView(context)
        val contentContainer = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
        }
        loadingRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(4), 0, dp(4))
        }
        loadingSpinner = ProgressBar(context).apply {
            isIndeterminate = true
        }
        loadingTextView = TextView(context).apply {
            text = strings.translating
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            includeFontPadding = false
        }
        loadingRow.addView(loadingSpinner, LinearLayout.LayoutParams(dp(18), dp(18)))
        loadingRow.addView(
            loadingTextView,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { marginStart = dp(10) },
        )

        dictContainer = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
        }

        resultView = TextView(context).apply {
            text = ""
            visibility = View.GONE
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            setLineSpacing(dp(4).toFloat(), 1.1f)
            if (hostConfig.enableSelectableText) {
                setTextIsSelectable(true)
            }
        }
        contentContainer.addView(
            loadingRow,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ),
        )
        contentContainer.addView(
            dictContainer,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ),
        )
        contentContainer.addView(
            resultView,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ),
        )
        scrollView.addView(contentContainer)

        val actionTypeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        fun createFlatActionButton(label: String, onClick: () -> Unit): TextView {
            return TextView(context).apply {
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
        openAppBtn = createFlatActionButton(strings.openSettings) { hostConfig.onOpenMainApp() }.apply {
            visibility = View.GONE
        }

        // 底栏操作：朗读、收藏与复制
        val footer = LinearLayout(context).apply {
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

        footer.addView(
            speakBtn,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                dp(40),
            ).apply { marginEnd = dp(8) },
        )
        footer.addView(
            favoriteBtn,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                dp(40),
            ).apply { marginEnd = dp(8) },
        )
        footer.addView(
            copyBtn,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                dp(40),
            ),
        )

        cardView.addView(header)
        cardView.addView(
            sourceView,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { topMargin = dp(12) },
        )
        cardView.addView(
            scrollView,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f,
            ).apply {
                topMargin = dp(12)
                bottomMargin = dp(12)
            },
        )
        cardView.addView(
            openAppBtn,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(42),
            ).apply { bottomMargin = dp(8) },
        )
        cardView.addView(footer)

        val cardParams = FrameLayout.LayoutParams(
            computeCardWidth(),
            dp(360),
            Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL,
        ).apply {
            setMargins(dp(12), dp(24), dp(12), dp(16))
        }
        rootView.addView(cardView, cardParams)

        // 自绘卡片内语言下拉层（提高 Z 轴高于 cardView，避免被阴影层级遮挡渲染与点击）
        langMenuScrim = FrameLayout(context).apply {
            visibility = View.GONE
            isClickable = true
            translationZ = dp(24).toFloat()
            outlineProvider = null
            setBackgroundColor(Color.TRANSPARENT)
            setOnClickListener { hideLanguageMenu() }
        }
        langMenuCard = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            elevation = dp(10).toFloat()
            setPadding(dp(6), dp(6), dp(6), dp(6))
            isClickable = true
        }
        langMenuScrim.addView(
            langMenuCard,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP or Gravity.START,
            ),
        )
        rootView.addView(
            langMenuScrim,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )

        // 卡片内轻量反馈胶囊（规避 Service Overlay 下系统 Toast 被 ROM 吞掉的问题）
        feedbackPill = TextView(context).apply {
            visibility = View.GONE
            alpha = 0f
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
            gravity = Gravity.CENTER
            includeFontPadding = false
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            setPadding(dp(14), dp(8), dp(14), dp(8))
            translationZ = dp(28).toFloat()
            elevation = dp(10).toFloat()
        }
        rootView.addView(
            feedbackPill,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL,
            ).apply {
                setMargins(dp(24), dp(12), dp(24), dp(360 + 28))
            },
        )

        applyPopupTheme(isPopupDark)
        return rootView
    }

    /** 传入待翻译文本并初始化共享核心与流式翻译 */
    fun startWithText(text: String) {
        if (isDestroyed) return
        sourceText = text
        if (::sourceView.isInitialized) {
            sourceView.text = text
        }
        try {
            initAndTranslate()
        } catch (t: Throwable) {
            val detail = formatErrorSummary(t)
            if (::resultView.isInitialized && ::statusBadge.isInitialized) {
                showLoadingState(false)
                statusBadge.text = strings.error
                resultView.text = strings.openPopupFailed(detail)
            } else {
                Toast.makeText(appContext, strings.openPopupFailed(detail), Toast.LENGTH_LONG).show()
                hostConfig.onDismiss()
            }
        }
    }

    /** 更新安全区边距（避让系统状态栏、导航栏与屏幕挖孔） */
    fun updateSafeAreaInsets(left: Int, top: Int, right: Int, bottom: Int) {
        if (!::rootView.isInitialized) return
        rootView.setPadding(left, top, right, bottom)
        hideLanguageMenu()
    }

    /** 屏幕方向或尺寸变化时重新计算卡片宽度钳位 */
    fun updateCardWidth() {
        if (!::cardView.isInitialized) return
        val params = cardView.layoutParams as? FrameLayout.LayoutParams ?: return
        params.width = computeCardWidth()
        cardView.layoutParams = params
        hideLanguageMenu()
    }

    /** 若语言下拉层处于展开状态则收起并返回 true（供返回键拦截优先调用） */
    fun collapseLanguageMenuIfExpanded(): Boolean {
        if (isLanguageMenuExpanded()) {
            hideLanguageMenu()
            return true
        }
        return false
    }

    /** 释放全部音频、TTS、缓存与后台线程资源 */
    fun destroy() {
        if (isDestroyed) return
        isDestroyed = true
        mainHandler.removeCallbacks(hideFeedbackRunnable)
        mainHandler.removeCallbacks(resetCopyBtnRunnable)
        hideLanguageMenu()
        stopSpeech()
        try {
            textToSpeech?.shutdown()
        } catch (_: Throwable) {
            // 忽略销毁异常
        }
        textToSpeech = null
        ttsReady = false
        val tempWav = File(appContext.cacheDir, "snaptrans_tts_last.wav")
        if (tempWav.exists()) {
            tempWav.delete()
        }
        executor.shutdownNow()
    }

    private fun computeCardWidth(): Int {
        val maxCardWidth = dp(580)
        val screenCardWidth = (context.resources.displayMetrics.widthPixels - dp(24)).coerceAtLeast(dp(280))
        return if (screenCardWidth < maxCardWidth) screenCardWidth else maxCardWidth
    }

    private fun isLanguageMenuExpanded(): Boolean {
        return ::langMenuScrim.isInitialized && langMenuScrim.visibility == View.VISIBLE
    }

    private fun formatLanguageTriggerLabel(langCode: String): String {
        val label = strings.languages.firstOrNull { it.first == langCode }?.second
            ?: strings.languages.first().second
        return "$label ▾"
    }

    private fun syncLanguageTriggerText() {
        if (::languageTriggerBtn.isInitialized) {
            languageTriggerBtn.text = formatLanguageTriggerLabel(targetLangCode)
        }
    }

    private fun showLanguageMenu() {
        if (!::langMenuScrim.isInitialized || !::langMenuCard.isInitialized || !::languageTriggerBtn.isInitialized) {
            return
        }
        populateLanguageMenu()
        langMenuCard.measure(
            View.MeasureSpec.makeMeasureSpec(dp(220), View.MeasureSpec.AT_MOST),
            View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED),
        )
        val menuW = langMenuCard.measuredWidth.coerceAtLeast(dp(148))
        val menuH = langMenuCard.measuredHeight

        val rootLoc = IntArray(2)
        val cardLoc = IntArray(2)
        val triggerLoc = IntArray(2)
        rootView.getLocationInWindow(rootLoc)
        cardView.getLocationInWindow(cardLoc)
        languageTriggerBtn.getLocationInWindow(triggerLoc)

        val contentLeft = rootView.paddingLeft
        val contentTop = rootView.paddingTop
        val contentWidth = (rootView.width - rootView.paddingLeft - rootView.paddingRight).coerceAtLeast(menuW)
        val contentHeight = (rootView.height - rootView.paddingTop - rootView.paddingBottom).coerceAtLeast(menuH)

        // 右对齐至卡片内边距（或触发按钮右侧），垂直优先展开在触发按钮下方，空间不足则翻转到上方
        val cardRightInRoot = (cardLoc[0] - rootLoc[0]) + cardView.width - dp(16) - contentLeft
        val triggerRightInRoot = (triggerLoc[0] - rootLoc[0]) + languageTriggerBtn.width - contentLeft
        val preferredRight = maxOf(triggerRightInRoot, cardRightInRoot).coerceAtMost(contentWidth - dp(8))
        val menuLeft = (preferredRight - menuW).coerceIn(dp(8), (contentWidth - menuW - dp(8)).coerceAtLeast(dp(8)))

        val triggerBottomInRoot = (triggerLoc[1] - rootLoc[1]) + languageTriggerBtn.height - contentTop
        val triggerTopInRoot = (triggerLoc[1] - rootLoc[1]) - contentTop
        val belowTop = triggerBottomInRoot + dp(6)
        val menuTop = if (belowTop + menuH <= contentHeight - dp(8)) {
            belowTop
        } else {
            (triggerTopInRoot - menuH - dp(6)).coerceIn(dp(8), (contentHeight - menuH - dp(8)).coerceAtLeast(dp(8)))
        }

        val lp = langMenuCard.layoutParams as FrameLayout.LayoutParams
        lp.width = menuW
        lp.gravity = Gravity.TOP or Gravity.START
        lp.leftMargin = menuLeft
        lp.topMargin = menuTop
        langMenuCard.layoutParams = lp

        langMenuScrim.bringToFront()
        langMenuScrim.visibility = View.VISIBLE
        langMenuCard.alpha = 0f
        langMenuCard.scaleX = 0.96f
        langMenuCard.scaleY = 0.96f
        langMenuCard.pivotX = menuW.toFloat()
        langMenuCard.pivotY = if (menuTop >= triggerBottomInRoot) 0f else menuH.toFloat()
        langMenuCard.animate()
            .alpha(1f)
            .scaleX(1f)
            .scaleY(1f)
            .setDuration(140L)
            .start()
    }

    private fun hideLanguageMenu() {
        if (!::langMenuScrim.isInitialized) return
        langMenuCard.animate().cancel()
        langMenuScrim.visibility = View.GONE
    }

    private fun populateLanguageMenu() {
        val textPrimary = if (isPopupDark) Color.parseColor("#F4F4F5") else Color.parseColor("#18181B")
        val badgeBg = if (isPopupDark) Color.parseColor("#23232A") else Color.parseColor("#EFEFE9")
        val menuBg = if (isPopupDark) Color.parseColor("#1C1C22") else Color.WHITE
        val menuStroke = if (isPopupDark) Color.parseColor("#2E2E36") else Color.parseColor("#E5E5E0")
        val mediumTypeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)

        langMenuCard.background = GradientDrawable().apply {
            setColor(menuBg)
            setStroke(dp(1), menuStroke)
            cornerRadius = dp(14).toFloat()
        }
        langMenuCard.minimumWidth = dp(148)
        langMenuCard.removeAllViews()

        strings.languages.forEach { (code, label) ->
            val selected = code == targetLangCode
            val row = TextView(context).apply {
                text = if (selected) "$label ✓" else label
                setTextColor(textPrimary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                typeface = if (selected) Typeface.create("sans-serif-medium", Typeface.BOLD) else mediumTypeface
                includeFontPadding = false
                isSingleLine = true
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(12), dp(10), dp(12), dp(10))
                isClickable = true
                isFocusable = true
                if (selected) {
                    background = GradientDrawable().apply {
                        setColor(badgeBg)
                        cornerRadius = dp(8).toFloat()
                    }
                }
                setOnClickListener {
                    hideLanguageMenu()
                    if (code != targetLangCode) {
                        targetLangCode = code
                        syncLanguageTriggerText()
                        startStreamingTranslation(code)
                    }
                }
            }
            langMenuCard.addView(
                row,
                LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                ),
            )
        }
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
            else -> (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES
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
        if (::closeBtnView.isInitialized) {
            closeBtnView.setColorFilter(textSecondary)
            closeBtnView.background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(badgeBg)
            }
        }
        if (::feedbackPill.isInitialized) {
            val pillBg = if (isDark) Color.parseColor("#E627272F") else Color.parseColor("#E618181B")
            val pillStroke = if (isDark) Color.parseColor("#3F3F46") else Color.parseColor("#27272A")
            feedbackPill.setTextColor(Color.parseColor("#FAFAFA"))
            feedbackPill.background = GradientDrawable().apply {
                setColor(pillBg)
                setStroke(dp(1), pillStroke)
                cornerRadius = dp(20).toFloat()
            }
        }
        if (::statusBadge.isInitialized) {
            statusBadge.setTextColor(textSecondary)
            statusBadge.background = GradientDrawable().apply {
                setColor(badgeBg)
                cornerRadius = dp(8).toFloat()
            }
        }
        if (::languageTriggerBtn.isInitialized) {
            languageTriggerBtn.setTextColor(textPrimary)
            languageTriggerBtn.background = GradientDrawable().apply {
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
        if (isLanguageMenuExpanded()) {
            populateLanguageMenu()
        }
    }

    /** 应用新语言并刷新浮窗所有可见文本与语言触发按钮 */
    private fun applyPopupLanguage(pref: String) {
        strings = PopupStrings.resolve(pref)
        if (::openAppBtn.isInitialized) openAppBtn.text = strings.openSettings
        if (::copyBtn.isInitialized) copyBtn.text = strings.copyTranslation
        if (::loadingTextView.isInitialized) loadingTextView.text = strings.translating
        updateSpeakButtonLabel()
        if (::favoriteBtn.isInitialized) {
            favoriteBtn.text = if (isFavorite) strings.favorited else strings.favorite
        }
        syncLanguageTriggerText()
        if (isLanguageMenuExpanded()) {
            populateLanguageMenu()
        }
    }

    private fun runOnMain(block: () -> Unit) {
        mainHandler.post {
            if (!isDestroyed) {
                block()
            }
        }
    }

    /** 在浮窗内展示轻量反馈胶囊（避免 Service Overlay 下系统 Toast 被吞） */
    private fun showFeedback(message: String, durationMs: Long = 1800L) {
        if (isDestroyed || !::feedbackPill.isInitialized || message.isBlank()) return
        mainHandler.removeCallbacks(hideFeedbackRunnable)
        feedbackPill.animate().cancel()
        feedbackPill.text = message
        feedbackPill.bringToFront()
        feedbackPill.visibility = View.VISIBLE
        feedbackPill.animate().alpha(1f).setDuration(140L).start()
        mainHandler.postDelayed(hideFeedbackRunnable, durationMs)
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
        if (!isDestroyed) {
            mainHandler.post {
                if (!isDestroyed) {
                    updateSpeakButtonLabel()
                }
            }
        }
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
                showFeedback(strings.ttsMissingKey, durationMs = 2600L)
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
                    if (speechSessionSeq != mySeq || isDestroyed) return@execute
                    val tempWav = File(appContext.cacheDir, "snaptrans_tts_last.wav")
                    tempWav.writeBytes(wavBytes)
                    runOnMain {
                        if (speechSessionSeq != mySeq || isDestroyed) return@runOnMain
                        isSpeechLoading = false
                        updateSpeakButtonLabel()
                        playWavFile(tempWav, mySeq)
                    }
                } catch (t: Throwable) {
                    if (speechSessionSeq != mySeq || isDestroyed) return@execute
                    runOnMain {
                        activeSpeechTag = null
                        isSpeechLoading = false
                        updateSpeakButtonLabel()
                        showFeedback(
                            strings.speechFailed(t.message?.takeIf { it.isNotBlank() } ?: formatErrorSummary(t)),
                            durationMs = 2600L,
                        )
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
                showFeedback(strings.speechFailed(formatErrorSummary(t)), durationMs = 2600L)
            }
        }
    }

    /** 懒初始化并使用 Android TextToSpeech 朗读文本（防御无引擎时构造函数内同步回调失败导致实例残留） */
    private fun speakWithSystemTts(text: String, lang: String, mySeq: Long) {
        val current = textToSpeech
        if (current != null && ttsReady) {
            runSystemUtterance(current, text, lang, mySeq)
            return
        }
        pendingSystemSpeech = text to lang
        if (current != null) return
        try {
            var syncFailed = false
            var createdRef: TextToSpeech? = null
            val created = TextToSpeech(appContext) { status ->
                if (isDestroyed) return@TextToSpeech
                if (status == TextToSpeech.SUCCESS) {
                    ttsReady = true
                    val engine = createdRef ?: textToSpeech
                    engine?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) {}
                        override fun onDone(utteranceId: String?) {
                            if (utteranceId == speechSessionSeq.toString()) {
                                runOnMain {
                                    activeSpeechTag = null
                                    updateSpeakButtonLabel()
                                }
                            }
                        }

                        @Deprecated("Deprecated in Java")
                        override fun onError(utteranceId: String?) {
                            if (utteranceId == speechSessionSeq.toString()) {
                                runOnMain {
                                    activeSpeechTag = null
                                    updateSpeakButtonLabel()
                                    showFeedback(strings.ttsSystemUnavailable, durationMs = 2600L)
                                }
                            }
                        }

                        override fun onError(utteranceId: String?, errorCode: Int) {
                            if (utteranceId == speechSessionSeq.toString()) {
                                runOnMain {
                                    activeSpeechTag = null
                                    updateSpeakButtonLabel()
                                    showFeedback(strings.ttsSystemUnavailable, durationMs = 2600L)
                                }
                            }
                        }

                        override fun onStop(utteranceId: String?, interrupted: Boolean) {
                            if (utteranceId == speechSessionSeq.toString()) {
                                runOnMain {
                                    activeSpeechTag = null
                                    updateSpeakButtonLabel()
                                }
                            }
                        }
                    })
                    val pending = pendingSystemSpeech
                    pendingSystemSpeech = null
                    if (pending != null && engine != null) {
                        runSystemUtterance(engine, pending.first, pending.second, speechSessionSeq)
                    }
                } else {
                    syncFailed = true
                    ttsReady = false
                    pendingSystemSpeech = null
                    runOnMain {
                        try {
                            (createdRef ?: textToSpeech)?.shutdown()
                        } catch (_: Throwable) {
                            // 忽略销毁异常
                        }
                        textToSpeech = null
                        activeSpeechTag = null
                        updateSpeakButtonLabel()
                        showFeedback(strings.ttsSystemUnavailable, durationMs = 2600L)
                    }
                }
            }
            createdRef = created
            if (syncFailed) {
                try {
                    created.shutdown()
                } catch (_: Throwable) {
                    // 忽略销毁异常
                }
                textToSpeech = null
            } else {
                textToSpeech = created
            }
        } catch (_: Throwable) {
            try {
                textToSpeech?.shutdown()
            } catch (_: Throwable) {
                // 忽略销毁异常
            }
            textToSpeech = null
            ttsReady = false
            pendingSystemSpeech = null
            activeSpeechTag = null
            updateSpeakButtonLabel()
            showFeedback(strings.ttsSystemUnavailable, durationMs = 2600L)
        }
    }

    private fun runSystemUtterance(engine: TextToSpeech, text: String, lang: String, mySeq: Long) {
        try {
            engine.language = Locale.forLanguageTag(lang.ifBlank { "en" })
            val res = engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, mySeq.toString())
            if (res != TextToSpeech.SUCCESS) {
                runOnMain {
                    if (speechSessionSeq == mySeq) {
                        activeSpeechTag = null
                        updateSpeakButtonLabel()
                        showFeedback(strings.ttsSystemUnavailable, durationMs = 2600L)
                    }
                }
            }
        } catch (_: Throwable) {
            runOnMain {
                if (speechSessionSeq == mySeq) {
                    activeSpeechTag = null
                    updateSpeakButtonLabel()
                    showFeedback(strings.ttsSystemUnavailable, durationMs = 2600L)
                }
            }
        }
    }

    /** 初始化共享数据库客户端并读取主 App 设置后启动流式翻译 */
    private fun initAndTranslate() {
        val dbPath = resolveDatabasePath(appContext)
        executor.execute {
            try {
                val created = SnapTransClient(dbPath)
                if (isDestroyed) return@execute
                client = created
                val settings = created.getSettings()
                hasApiKey = settings.hasApiKey
                ttsEngine = settings.ttsEngine
                targetLangCode = settings.defaultTargetLang.ifBlank {
                    if (PopupStrings.resolve(settings.language).isZh) "zh-CN" else "en"
                }

                runOnMain {
                    applyPopupTheme(resolvePopupDark(settings.theme))
                    applyPopupLanguage(settings.language)
                    syncLanguageTriggerText()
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
                runOnMain {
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
            val headwordRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                isClickable = true
                setOnClickListener {
                    if (showHeadword) toggleSpeak("source", trimmedHeadword, "auto")
                }
            }
            if (showHeadword) {
                val wordView = TextView(context).apply {
                    text = trimmedHeadword
                    setTextColor(textPrimary)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 21f)
                    typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                    includeFontPadding = false
                }
                headwordRow.addView(
                    wordView,
                    LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                    ),
                )
            }
            if (!parsed.phonetic.isNullOrBlank()) {
                val phoneticView = TextView(context).apply {
                    text = parsed.phonetic
                    setTextColor(textMuted)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                    includeFontPadding = false
                }
                headwordRow.addView(
                    phoneticView,
                    LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                    ).apply {
                        topMargin = dp(2)
                        if (showHeadword) marginStart = dp(10)
                    },
                )
            }
            if (showHeadword) {
                val speakIcon = ImageView(context).apply {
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
                headwordRow.addView(
                    speakIcon,
                    LinearLayout.LayoutParams(dp(26), dp(26)).apply {
                        marginStart = dp(10)
                    },
                )
            }
            dictContainer.addView(
                headwordRow,
                LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = dp(12) },
            )
        }

        // 2. 词性圆角小徽标 + 核心释义
        if (parsed.entries.isNotEmpty()) {
            val entriesBox = LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
            }
            parsed.entries.forEachIndexed { idx, entry ->
                val row = LinearLayout(context).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.TOP
                }
                if (!entry.pos.isNullOrBlank()) {
                    val posBadge = TextView(context).apply {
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
                    row.addView(
                        posBadge,
                        LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams.WRAP_CONTENT,
                            dp(20),
                        ).apply { marginEnd = dp(9) },
                    )
                }
                val meaningView = TextView(context).apply {
                    text = entry.meaning
                    minHeight = dp(20)
                    gravity = Gravity.CENTER_VERTICAL
                    includeFontPadding = false
                    setTextColor(textPrimary)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
                    setLineSpacing(dp(3).toFloat(), 1.0f)
                    if (hostConfig.enableSelectableText) {
                        setTextIsSelectable(true)
                    }
                }
                row.addView(meaningView, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                entriesBox.addView(
                    row,
                    LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                    ).apply {
                        if (idx > 0) topMargin = dp(8)
                    },
                )
            }
            dictContainer.addView(
                entriesBox,
                LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                ).apply {
                    if (parsed.examples.isNotEmpty()) bottomMargin = dp(14)
                },
            )
        }

        // 3. 双语例句柔色圆角容器（例句间 1dp 细分割线，点击可朗读该句）
        if (parsed.examples.isNotEmpty()) {
            val exampleCard = LinearLayout(context).apply {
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
                    exampleCard.addView(
                        View(context).apply { setBackgroundColor(dividerColor) },
                        LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            dp(1),
                        ).apply {
                            topMargin = dp(10)
                            bottomMargin = dp(10)
                        },
                    )
                }
                val itemBox = LinearLayout(context).apply {
                    orientation = LinearLayout.VERTICAL
                    isClickable = true
                    setOnClickListener {
                        toggleSpeak("example_$idx", ex.source, "auto")
                    }
                }
                val srcView = TextView(context).apply {
                    text = ex.source
                    setTextColor(textPrimary)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                    setLineSpacing(dp(2).toFloat(), 1.15f)
                }
                itemBox.addView(
                    srcView,
                    LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                    ),
                )
                if (!ex.translation.isNullOrBlank()) {
                    val transView = TextView(context).apply {
                        text = ex.translation
                        setTextColor(textSecondary)
                        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
                        setLineSpacing(dp(2).toFloat(), 1.15f)
                    }
                    itemBox.addView(
                        transView,
                        LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.WRAP_CONTENT,
                        ).apply { topMargin = dp(4) },
                    )
                }
                exampleCard.addView(
                    itemBox,
                    LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                    ),
                )
            }
            dictContainer.addView(
                exampleCard,
                LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                ),
            )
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

        runOnMain {
            mainHandler.removeCallbacks(resetCopyBtnRunnable)
            statusBadge.text = strings.translating
            resultView.text = ""
            if (::sourceView.isInitialized) sourceView.visibility = View.VISIBLE
            if (::dictContainer.isInitialized) {
                dictContainer.visibility = View.GONE
                dictContainer.removeAllViews()
            }
            showLoadingState(true)
            copyBtn.text = strings.copyTranslation
            setActionEnabled(copyBtn, false)
            setActionEnabled(favoriteBtn, false)
            favoriteBtn.text = strings.favorite
            openAppBtn.visibility = View.GONE
        }

        var errorReported = false
        var hasFirstDelta = false
        val callback = object : FfiStreamCallback {
            override fun onStarted(resolvedMode: String) {
                this@TranslatePopupController.resolvedMode = resolvedMode
                runOnMain {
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
                runOnMain {
                    if (hasFirstDelta) {
                        showLoadingState(false)
                        statusBadge.text = if (resolvedMode == "word") strings.dictMode else strings.sentenceMode
                    }
                    renderTranslationContent(snapshot)
                }
            }

            override fun onCompleted(fullText: String, historyId: Long) {
                currentHistoryId = historyId
                runOnMain {
                    showLoadingState(false)
                    statusBadge.text = if (resolvedMode == "word") strings.dictMode else strings.sentenceMode
                    renderTranslationContent(fullText)
                    setActionEnabled(copyBtn, true)
                    setActionEnabled(favoriteBtn, true)
                }
            }

            override fun onError(message: String) {
                errorReported = true
                runOnMain {
                    showLoadingState(false)
                    if (::sourceView.isInitialized) sourceView.visibility = View.VISIBLE
                    if (::dictContainer.isInitialized) dictContainer.visibility = View.GONE
                    resultView.visibility = View.VISIBLE
                    statusBadge.text = strings.failed
                    resultView.text = message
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
                if (!errorReported) {
                    runOnMain {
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
                runOnMain {
                    val starFg = if (isPopupDark) Color.parseColor("#F59E0B") else Color.parseColor("#D97706")
                    val textPrimary = if (isPopupDark) Color.parseColor("#F4F4F5") else Color.parseColor("#18181B")
                    favoriteBtn.text = if (next) strings.favorited else strings.favorite
                    favoriteBtn.setTextColor(if (next) starFg else textPrimary)
                    showFeedback(if (next) strings.addedToFavorites else strings.removedFromFavorites)
                }
            } catch (t: Throwable) {
                runOnMain {
                    showFeedback(strings.actionFailed(formatErrorSummary(t)), durationMs = 2400L)
                }
            }
        }
    }

    /** 复制译文到系统剪贴板并给出按钮态与卡片内胶囊双重反馈 */
    private fun copyResult() {
        val text = lastTranslatedText.ifBlank { resultView.text?.toString().orEmpty() }
        if (text.isBlank()) return
        val clipboard = appContext.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText("SnapTrans", text))
        if (::copyBtn.isInitialized) {
            mainHandler.removeCallbacks(resetCopyBtnRunnable)
            copyBtn.text = strings.copiedDone
            mainHandler.postDelayed(resetCopyBtnRunnable, 1600L)
        }
        showFeedback(strings.copied)
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            context.resources.displayMetrics,
        ).roundToInt()

    companion object {
        private fun resolveDatabasePath(context: Context): String {
            val appDataDir = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                context.dataDir
            } else {
                File(context.applicationInfo.dataDir)
            }
            return File(appDataDir, "snaptrans.db").absolutePath
        }

        /** 安全读取剪贴板中的纯文本内容（过滤纯图片/非文本 URI） */
        fun readClipboardPlainText(context: Context): String {
            return try {
                val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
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
                item.coerceToText(context)?.toString()?.trim().orEmpty()
            } catch (_: Throwable) {
                ""
            }
        }

        /** 异步读取共享设置中的界面语言并解析浮窗文案（供空剪贴板 Toast 提示使用） */
        fun resolveLocalizedStrings(context: Context, onResolved: (PopupStrings) -> Unit) {
            val appCtx = context.applicationContext
            val dbPath = resolveDatabasePath(appCtx)
            val mainHandler = Handler(Looper.getMainLooper())
            val singleExecutor = Executors.newSingleThreadExecutor()
            singleExecutor.execute {
                val resolved = try {
                    val tempClient = SnapTransClient(dbPath)
                    PopupStrings.resolve(tempClient.getSettings().language)
                } catch (_: Throwable) {
                    PopupStrings.resolve("system")
                } finally {
                    singleExecutor.shutdown()
                }
                mainHandler.post {
                    onResolved(resolved)
                }
            }
        }

        /** 启动 SnapTrans 主应用引导配置密钥 */
        fun openMainApp(context: Context) {
            val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(launch)
            }
        }
    }
}
