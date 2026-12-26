package com.snaptrans.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.os.Bundle
import android.view.View
import android.widget.Toast
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/**
 * Android 系统选中文字与分享翻译入口（ACTION_PROCESS_TEXT / ACTION_SEND）
 *
 * 薄 Activity 宿主：卡片 UI、UniFFI 流式翻译、词典排版、收藏与双引擎朗读均由
 * TranslatePopupController 统一承载，保留自由选词体验并透明透底叠加在原应用之上。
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

    private var popupController: TranslatePopupController? = null
    private var isClipboardMode = false
    private var clipboardConsumed = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.setFormat(PixelFormat.TRANSLUCENT)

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
            mountPopupAndTranslate(selected)
        } catch (t: Throwable) {
            val strings = PopupStrings.resolve("system")
            val detail = "${t::class.java.simpleName}: ${t.message?.takeIf { it.isNotBlank() } ?: strings.unknownError}"
            Toast.makeText(this, strings.openPopupFailed(detail), Toast.LENGTH_LONG).show()
            finish()
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && isClipboardMode && !clipboardConsumed) {
            clipboardConsumed = true
            handleClipboardLaunch()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (popupController?.collapseLanguageMenuIfExpanded() == true) {
            return
        }
        @Suppress("DEPRECATION")
        super.onBackPressed()
    }

    override fun onDestroy() {
        popupController?.destroy()
        popupController = null
        super.onDestroy()
    }

    /** 窗口获焦后一次性读取系统剪贴板纯文本；空或非文本则按有效界面语言轻提示并关闭 */
    private fun handleClipboardLaunch() {
        val clipText = TranslatePopupController.readClipboardPlainText(this)
        if (clipText.isEmpty()) {
            TranslatePopupController.resolveLocalizedStrings(this) { resolvedStrings ->
                Toast.makeText(applicationContext, resolvedStrings.clipboardEmpty, Toast.LENGTH_SHORT).show()
                finish()
            }
            return
        }

        try {
            mountPopupAndTranslate(clipText)
        } catch (t: Throwable) {
            val strings = PopupStrings.resolve("system")
            val detail = "${t::class.java.simpleName}: ${t.message?.takeIf { it.isNotBlank() } ?: strings.unknownError}"
            Toast.makeText(this, strings.openPopupFailed(detail), Toast.LENGTH_LONG).show()
            finish()
        }
    }

    /** 挂载统一翻译卡片控制器并绑定安全区 Insets 监听 */
    private fun mountPopupAndTranslate(text: String) {
        popupController?.destroy()
        val controller = TranslatePopupController(
            context = this,
            hostConfig = PopupHostConfig(
                enableSelectableText = true,
                onDismiss = { finish() },
                onOpenMainApp = {
                    TranslatePopupController.openMainApp(this)
                    finish()
                },
            ),
        )
        popupController = controller

        val root = controller.buildView()
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, windowInsets ->
            val insets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            controller.updateSafeAreaInsets(insets.left, insets.top, insets.right, insets.bottom)
            windowInsets
        }
        setContentView(root)
        ViewCompat.requestApplyInsets(root)
        controller.startWithText(text)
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
}
