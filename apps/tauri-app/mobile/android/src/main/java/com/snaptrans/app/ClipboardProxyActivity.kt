package com.snaptrans.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong

/**
 * 1×1px 全透明无动画剪贴板读取代理 Activity
 *
 * 用于两种场景：
 * 1. FloatingBubbleService 悬浮窗直读剪贴板返回空或被 Android 14/15 / 严格 ROM 拦截时，瞬时获焦读取并回调；
 * 2. 悬浮球运行期间用户点击「译剪贴板」快捷磁贴时，合法收起通知栏（API 34+）并读取剪贴板后派发至悬浮窗卡片。
 */
class ClipboardProxyActivity : Activity() {

    private val mainHandler = Handler(Looper.getMainLooper())
    private var consumed = false
    private var requestId = 0L
    private var dispatchToBubble = false

    private val safetyTimeoutRunnable = Runnable {
        completeAndFinish("", shouldFinish = true)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.setFormat(PixelFormat.TRANSLUCENT)
        window.setLayout(1, 1)
        window.setGravity(Gravity.TOP or Gravity.START)
        window.setDimAmount(0f)
        disableTransitionAnimation(isClosing = false)

        requestId = intent?.getLongExtra(EXTRA_REQUEST_ID, 0L) ?: 0L
        dispatchToBubble = intent?.getBooleanExtra(EXTRA_MODE_DISPATCH_TO_BUBBLE, false) == true

        setContentView(View(this).apply { setBackgroundColor(Color.TRANSPARENT) })
        mainHandler.postDelayed(safetyTimeoutRunnable, FOCUS_TIMEOUT_MS)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && !consumed) {
            val text = TranslatePopupController.readClipboardPlainText(this)
            completeAndFinish(text, shouldFinish = true)
        }
    }

    override fun finish() {
        super.finish()
        disableTransitionAnimation(isClosing = true)
    }

    override fun onDestroy() {
        mainHandler.removeCallbacks(safetyTimeoutRunnable)
        if (!consumed) {
            completeAndFinish("", shouldFinish = false)
        }
        super.onDestroy()
    }

    private fun completeAndFinish(text: String, shouldFinish: Boolean) {
        if (consumed) return
        consumed = true
        mainHandler.removeCallbacks(safetyTimeoutRunnable)

        if (dispatchToBubble) {
            FloatingBubbleService.showOverlayFromExternalTrigger(applicationContext, text)
        } else if (requestId > 0L) {
            deliverResult(requestId, text)
        }

        if (shouldFinish && !isFinishing) {
            finish()
        }
    }

    private fun disableTransitionAnimation(isClosing: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            overrideActivityTransition(
                if (isClosing) OVERRIDE_TRANSITION_CLOSE else OVERRIDE_TRANSITION_OPEN,
                0,
                0,
            )
        } else {
            @Suppress("DEPRECATION")
            overridePendingTransition(0, 0)
        }
    }

    companion object {
        const val EXTRA_REQUEST_ID = "com.snaptrans.app.EXTRA_PROXY_REQUEST_ID"
        const val EXTRA_MODE_DISPATCH_TO_BUBBLE = "com.snaptrans.app.EXTRA_MODE_DISPATCH_TO_BUBBLE"

        private const val FOCUS_TIMEOUT_MS = 1200L

        private val mainHandler = Handler(Looper.getMainLooper())
        private val requestSeq = AtomicLong(1L)
        private val pendingCallbacks = ConcurrentHashMap<Long, (String) -> Unit>()

        /** 注册一次性的剪贴板读取结果回调并返回唯一请求 ID */
        fun registerCallback(callback: (String) -> Unit): Long {
            val id = requestSeq.getAndIncrement()
            pendingCallbacks[id] = callback
            return id
        }

        /** 取消尚未完成的代理回调 */
        fun cancelCallback(requestId: Long) {
            if (requestId > 0L) {
                pendingCallbacks.remove(requestId)
            }
        }

        private fun deliverResult(requestId: Long, text: String) {
            val callback = pendingCallbacks.remove(requestId) ?: return
            mainHandler.post { callback(text) }
        }

        /** 构造悬浮球回退读取剪贴板请求 Intent */
        fun createRequestIntent(context: Context, requestId: Long): Intent {
            return Intent(context, ClipboardProxyActivity::class.java).apply {
                putExtra(EXTRA_REQUEST_ID, requestId)
                addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_CLEAR_TOP or
                        Intent.FLAG_ACTIVITY_NO_ANIMATION or
                        Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS,
                )
            }
        }

        /** 构造快捷磁贴联动运行中悬浮球展示 Overlay 卡片的 Intent */
        fun createDispatchToBubbleIntent(context: Context): Intent {
            return Intent(context, ClipboardProxyActivity::class.java).apply {
                putExtra(EXTRA_MODE_DISPATCH_TO_BUBBLE, true)
                addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_CLEAR_TOP or
                        Intent.FLAG_ACTIVITY_NO_ANIMATION or
                        Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS,
                )
            }
        }
    }
}
