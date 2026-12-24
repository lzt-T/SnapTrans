package com.snaptrans.app

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONObject
import java.util.Locale

/**
 * Android 主入口 Activity：启用 Edge-to-Edge、同步系统栏深浅主题，
 * 并通过 JS 桥接向 WebView 提供原生剪贴板读取与系统分享兜底能力。
 */
class MainActivity : TauriActivity() {

    /** 应用内显式切换的主题覆盖值；为 null 时跟随系统深浅色 */
    private var appThemeOverride: Boolean? = null

    /** 主界面 WebView 引用，用于向前端回传原生系统 TTS 播报结束事件 */
    private var webViewRef: WebView? = null

    /** 懒初始化的 Android 原生 TextToSpeech 实例 */
    private var textToSpeech: TextToSpeech? = null
    private var ttsReady: Boolean = false
    private var pendingSpeech: Triple<String, String, String>? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        val contentView = findViewById<View>(android.R.id.content)
        applySystemBarAppearance(isSystemDark())

        // 仅消费 systemBars 与 displayCutout，软键盘避让交由 WebView 默认 adjustResize 处理以避免双倍顶起
        ViewCompat.setOnApplyWindowInsetsListener(contentView) { view, windowInsets ->
            val insets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            view.setPadding(insets.left, insets.top, insets.right, insets.bottom)
            windowInsets
        }
        ViewCompat.requestApplyInsets(contentView)
    }

    override fun onWebViewCreate(webView: WebView) {
        super.onWebViewCreate(webView)
        webViewRef = webView
        webView.addJavascriptInterface(SnapTransAndroidBridge(), "SnapTransAndroid")
    }

    override fun onDestroy() {
        try {
            textToSpeech?.stop()
            textToSpeech?.shutdown()
        } catch (_: Throwable) {
            // 忽略销毁阶段异常
        }
        textToSpeech = null
        ttsReady = false
        pendingSpeech = null
        webViewRef = null
        super.onDestroy()
    }

    /** 向 WebView 派发原生系统 TTS 结束事件以复位朗读按钮状态 */
    private fun notifyTtsDone(sessionId: String) {
        runOnUiThread {
            val view = webViewRef ?: return@runOnUiThread
            val payload = JSONObject().put("sessionId", sessionId).toString()
            view.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('snaptrans-android-tts-done',{detail:$payload}))",
                null,
            )
        }
    }

    /** 在主线程懒初始化系统 TextToSpeech 并绑定播放结束回调 */
    private fun ensureTextToSpeech(onReady: (TextToSpeech) -> Unit, onFail: (String) -> Unit, sessionId: String) {
        val current = textToSpeech
        if (current != null && ttsReady) {
            onReady(current)
            return
        }
        if (current != null) {
            return
        }
        try {
            textToSpeech = TextToSpeech(applicationContext) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    ttsReady = true
                    textToSpeech?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) {}
                        override fun onDone(utteranceId: String?) {
                            if (!utteranceId.isNullOrEmpty()) {
                                notifyTtsDone(utteranceId)
                            }
                        }
                        @Deprecated("Deprecated in Java")
                        override fun onError(utteranceId: String?) {
                            if (!utteranceId.isNullOrEmpty()) {
                                notifyTtsDone(utteranceId)
                            }
                        }
                        override fun onError(utteranceId: String?, errorCode: Int) {
                            if (!utteranceId.isNullOrEmpty()) {
                                notifyTtsDone(utteranceId)
                            }
                        }
                        override fun onStop(utteranceId: String?, interrupted: Boolean) {
                            if (!utteranceId.isNullOrEmpty()) {
                                notifyTtsDone(utteranceId)
                            }
                        }
                    })
                    val pending = pendingSpeech
                    pendingSpeech = null
                    val readyEngine = textToSpeech
                    if (pending != null && readyEngine != null) {
                        speakWithEngine(readyEngine, pending.first, pending.second, pending.third)
                    }
                } else {
                    ttsReady = false
                    pendingSpeech = null
                    onFail(sessionId)
                }
            }
        } catch (_: Throwable) {
            ttsReady = false
            pendingSpeech = null
            onFail(sessionId)
        }
    }

    /** 使用已就绪的系统 TextToSpeech 按目标语种朗读文本 */
    private fun speakWithEngine(engine: TextToSpeech, text: String, lang: String, sessionId: String) {
        try {
            val locale = Locale.forLanguageTag(if (lang.isBlank() || lang == "auto") "en" else lang)
            engine.language = locale
            val result = engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, sessionId)
            if (result != TextToSpeech.SUCCESS) {
                notifyTtsDone(sessionId)
            }
        } catch (_: Throwable) {
            notifyTtsDone(sessionId)
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (appThemeOverride == null) {
            applySystemBarAppearance(isSystemDark(newConfig))
        }
    }

    /** 判断系统配置当前是否为深色模式 */
    private fun isSystemDark(config: Configuration = resources.configuration): Boolean {
        return (config.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    }

    /** 按目标深浅模式同步根视图底色与状态栏/导航栏图标明暗（对齐 DESIGN.md #F6F6F4 / #0B0B0D） */
    private fun applySystemBarAppearance(isDark: Boolean) {
        val bgColor = Color.parseColor(if (isDark) "#0B0B0D" else "#F6F6F4")
        findViewById<View>(android.R.id.content).setBackgroundColor(bgColor)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = !isDark
            isAppearanceLightNavigationBars = !isDark
        }
    }

    /** 供前端调用的轻量原生桥接对象 */
    inner class SnapTransAndroidBridge {
        /** 同步 WebView 当前生效的主题至原生状态栏与导航栏 */
        @JavascriptInterface
        fun setSystemBarTheme(isDark: Boolean) {
            appThemeOverride = isDark
            runOnUiThread {
                applySystemBarAppearance(isDark)
            }
        }

        /** 读取系统剪贴板纯文本（规避部分 Android WebView 拦截 navigator.clipboard.readText） */
        @JavascriptInterface
        fun readClipboardText(): String {
            return try {
                val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                val clip = clipboard.primaryClip ?: return ""
                if (clip.itemCount <= 0) return ""
                clip.getItemAt(0).coerceToText(this@MainActivity)?.toString().orEmpty()
            } catch (_: Throwable) {
                ""
            }
        }

        /** 调用系统分享面板导出文本内容 */
        @JavascriptInterface
        fun shareText(title: String, content: String) {
            runOnUiThread {
                try {
                    val shareIntent = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(Intent.EXTRA_SUBJECT, title)
                        putExtra(Intent.EXTRA_TEXT, content)
                    }
                    startActivity(Intent.createChooser(shareIntent, title))
                } catch (_: Throwable) {
                    // 忽略无可用分享目标的异常
                }
            }
        }

        /** 使用系统原生 TextToSpeech 朗读文本（规避 Android WebView speechSynthesis 不可用） */
        @JavascriptInterface
        fun speakSystemText(text: String, lang: String, sessionId: String) {
            val trimmed = text.trim()
            if (trimmed.isEmpty()) {
                notifyTtsDone(sessionId)
                return
            }
            runOnUiThread {
                pendingSpeech = Triple(trimmed, lang, sessionId)
                ensureTextToSpeech(
                    onReady = { engine ->
                        pendingSpeech = null
                        speakWithEngine(engine, trimmed, lang, sessionId)
                    },
                    onFail = { failedSessionId ->
                        notifyTtsDone(failedSessionId)
                    },
                    sessionId = sessionId,
                )
            }
        }

        /** 立即停止系统原生 TextToSpeech 朗读 */
        @JavascriptInterface
        fun stopSystemSpeech() {
            pendingSpeech = null
            runOnUiThread {
                try {
                    textToSpeech?.stop()
                } catch (_: Throwable) {
                    // 忽略停止异常
                }
            }
        }
    }
}
