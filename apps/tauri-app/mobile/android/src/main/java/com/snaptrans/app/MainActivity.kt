package com.snaptrans.app

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * Android 主入口 Activity：启用 Edge-to-Edge、同步系统栏深浅主题，
 * 并通过 JS 桥接向 WebView 提供原生剪贴板读取与系统分享兜底能力。
 */
class MainActivity : TauriActivity() {

    /** 应用内显式切换的主题覆盖值；为 null 时跟随系统深浅色 */
    private var appThemeOverride: Boolean? = null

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
        webView.addJavascriptInterface(SnapTransAndroidBridge(), "SnapTransAndroid")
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
    }
}
