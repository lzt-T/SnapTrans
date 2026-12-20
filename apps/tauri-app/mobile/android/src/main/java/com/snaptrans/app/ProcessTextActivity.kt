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
import android.os.Build
import android.os.Bundle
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
import uniffi.snaptrans_ffi.FfiStreamCallback
import uniffi.snaptrans_ffi.SnapTransClient
import java.io.File
import java.util.concurrent.Executors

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
    private lateinit var favoriteBtn: Button
    private lateinit var copyBtn: Button
    private lateinit var openAppBtn: Button
    private lateinit var languageSpinner: Spinner
    private var targetLangCode = "zh-CN"
    private var isSpinnerReady = false

    private val languageOptions = listOf(
        "zh-CN" to "简体中文",
        "en" to "英语",
        "ja" to "日语",
        "ko" to "韩语",
        "fr" to "法语",
        "de" to "德语",
        "es" to "西班牙语"
    )

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        try {
            val selected = extractIncomingText(intent)
            if (selected.isEmpty()) {
                finish()
                return
            }
            sourceText = selected

            val isDark = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES

            setContentView(buildPopupView(isDark))
            initAndTranslate()
        } catch (t: Throwable) {
            val detail = formatErrorSummary(t)
            if (::resultView.isInitialized && ::statusBadge.isInitialized) {
                statusBadge.text = "错误"
                resultView.text = "打开翻译浮窗失败：$detail"
            } else {
                Toast.makeText(this, "打开翻译浮窗失败：$detail", Toast.LENGTH_LONG).show()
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
        val msg = t.message?.takeIf { it.isNotBlank() } ?: "未知错误"
        return "${t::class.java.simpleName}: $msg"
    }

    /** 将顶部语言下拉框同步至目标语言，并在下次事件循环后开启用户交互监听 */
    private fun syncLanguageSpinner(langCode: String) {
        if (!::languageSpinner.isInitialized) return
        val idx = languageOptions.indexOfFirst { it.first == langCode }
        if (idx >= 0 && languageSpinner.selectedItemPosition != idx) {
            isSpinnerReady = false
            languageSpinner.setSelection(idx, false)
        }
        languageSpinner.post { isSpinnerReady = true }
    }

    override fun onDestroy() {
        executor.shutdownNow()
        super.onDestroy()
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
                targetLangCode = settings.defaultTargetLang.ifBlank { "zh-CN" }

                runOnUiThread {
                    syncLanguageSpinner(targetLangCode)
                    if (!settings.hasApiKey) {
                        statusBadge.text = "待配置"
                        resultView.text = "请先打开 SnapTrans 主应用填写 Gemini 访问密钥，配置后即可随时划词秒译。"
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
                    statusBadge.text = "错误"
                    resultView.text = "初始化翻译核心失败：${formatErrorSummary(t)}"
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
            statusBadge.text = "翻译中…"
            resultView.text = ""
            copyBtn.isEnabled = false
            favoriteBtn.isEnabled = false
            favoriteBtn.text = "☆ 收藏"
            openAppBtn.visibility = View.GONE
        }

        var errorReported = false
        val callback = object : FfiStreamCallback {
            override fun onStarted(resolvedMode: String) {
                runOnUiThread {
                    statusBadge.text = if (resolvedMode == "word") "词典" else "句子"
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
                    statusBadge.text = "失败"
                    resultView.text = message
                    if (message.contains("API Key") || message.contains("密钥")) {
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
                        statusBadge.text = "失败"
                        resultView.text = "翻译执行异常：${formatErrorSummary(t)}"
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
                    favoriteBtn.text = if (next) "★ 已收藏" else "☆ 收藏"
                    Toast.makeText(this, if (next) "已加入生词本" else "已移出生词本", Toast.LENGTH_SHORT).show()
                }
            } catch (t: Throwable) {
                runOnUiThread {
                    Toast.makeText(this, "操作失败：${formatErrorSummary(t)}", Toast.LENGTH_SHORT).show()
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
        Toast.makeText(this, "已复制译文", Toast.LENGTH_SHORT).show()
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

    /** 纯代码构建轻量底部圆角浮窗卡片 */
    private fun buildPopupView(isDark: Boolean): View {
        val cardBg = if (isDark) Color.parseColor("#18181B") else Color.WHITE
        val textPrimary = if (isDark) Color.parseColor("#F4F4F5") else Color.parseColor("#18181B")
        val textSecondary = if (isDark) Color.parseColor("#A1A1AA") else Color.parseColor("#71717A")
        val subtleBg = if (isDark) Color.parseColor("#27272A") else Color.parseColor("#F4F4F5")
        val accent = Color.parseColor("#4F46E5")

        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#44000000"))
            setOnClickListener { finish() }
        }

        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(16), dp(20), dp(16))
            background = GradientDrawable().apply {
                setColor(cardBg)
                cornerRadius = dp(24).toFloat()
            }
            elevation = dp(12).toFloat()
            isClickable = true
        }

        // 顶栏：品牌名 + 模式标签 + 语种切换 + 关闭
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }

        val title = TextView(this).apply {
            text = "SnapTrans"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(textPrimary)
        }

        statusBadge = TextView(this).apply {
            text = "准备中"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            setTextColor(accent)
            setPadding(dp(8), dp(2), dp(8), dp(2))
            background = GradientDrawable().apply {
                setColor(if (isDark) Color.parseColor("#312E81") else Color.parseColor("#EEF2FF"))
                cornerRadius = dp(10).toFloat()
            }
        }

        languageSpinner = Spinner(this).apply {
            adapter = ArrayAdapter(
                this@ProcessTextActivity,
                android.R.layout.simple_spinner_dropdown_item,
                languageOptions.map { it.second }
            )
            onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) {
                    if (!isSpinnerReady) return
                    val chosen = languageOptions[position].first
                    if (chosen != targetLangCode) {
                        targetLangCode = chosen
                        startStreamingTranslation(chosen)
                    }
                }
                override fun onNothingSelected(parent: AdapterView<*>?) {}
            }
        }

        val closeBtn = TextView(this).apply {
            text = "✕"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            setTextColor(textSecondary)
            setPadding(dp(10), dp(4), dp(4), dp(4))
            setOnClickListener { finish() }
        }

        header.addView(title)
        header.addView(statusBadge, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { marginStart = dp(8) })
        header.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        header.addView(languageSpinner)
        header.addView(closeBtn)

        // 原文摘要
        val sourceView = TextView(this).apply {
            text = sourceText
            maxLines = 3
            ellipsize = TextUtils.TruncateAt.END
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setTextColor(textSecondary)
            setPadding(dp(12), dp(8), dp(12), dp(8))
            background = GradientDrawable().apply {
                setColor(subtleBg)
                cornerRadius = dp(12).toFloat()
            }
        }

        // 流式译文展示区
        val scrollView = ScrollView(this)
        resultView = TextView(this).apply {
            text = ""
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            setLineSpacing(dp(4).toFloat(), 1.1f)
            setTextColor(textPrimary)
            setTextIsSelectable(true)
        }
        scrollView.addView(resultView)

        // 引导去主应用设置按钮（仅未配置密钥时显示）
        openAppBtn = Button(this).apply {
            text = "打开 SnapTrans 设置"
            visibility = View.GONE
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                setColor(accent)
                cornerRadius = dp(20).toFloat()
            }
            setOnClickListener { openMainApp() }
        }

        // 底栏操作：收藏与复制
        val footer = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END
        }
        favoriteBtn = Button(this).apply {
            text = "☆ 收藏"
            isEnabled = false
            isAllCaps = false
            setTextColor(textPrimary)
            background = GradientDrawable().apply {
                setColor(subtleBg)
                cornerRadius = dp(18).toFloat()
            }
            setOnClickListener { toggleFavorite() }
        }
        copyBtn = Button(this).apply {
            text = "复制译文"
            isEnabled = false
            isAllCaps = false
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                setColor(accent)
                cornerRadius = dp(18).toFloat()
            }
            setOnClickListener { copyResult() }
        }
        footer.addView(favoriteBtn, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, dp(38)
        ).apply { marginEnd = dp(10) })
        footer.addView(copyBtn, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, dp(38)
        ))

        card.addView(header)
        card.addView(sourceView, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(12) })
        card.addView(scrollView, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f
        ).apply { topMargin = dp(12); bottomMargin = dp(12) })
        card.addView(openAppBtn, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(42)
        ).apply { bottomMargin = dp(8) })
        card.addView(footer)

        val cardParams = FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(360),
            Gravity.BOTTOM
        ).apply {
            setMargins(dp(12), dp(24), dp(12), dp(18))
        }
        root.addView(card, cardParams)
        return root
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()
}
