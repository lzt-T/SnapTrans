package com.snaptrans.app

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.service.quicksettings.TileService
import android.util.TypedValue
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.util.concurrent.CopyOnWriteArraySet
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.roundToInt

/**
 * Android 按需贴边悬浮球前台服务（纯原生 WindowManager，零 WebView）
 *
 * - 默认关闭、不开机自启，仅在用户主动开启时运行；
 * - 支持自由拖动、松手平滑左右吸边并记忆位置、屏幕旋转坐标钳位、静止 2.5 秒自动半透明；
 * - 单击在当前应用画面上方直接以 TYPE_APPLICATION_OVERLAY 弹出翻译卡片（无黑底、无跨应用切换）：
 *   优先在可获焦探测窗口直读剪贴板，若返回空或被系统拦截则瞬时拉起 1×1px ClipboardProxyActivity 兜底读取；
 * - 拖入底部 × 关闭靶区或点击静音前台通知「关闭悬浮球」按钮立即移除悬浮球与当前卡片并彻底销毁。
 */
class FloatingBubbleService : Service() {

    private lateinit var windowManager: WindowManager
    private lateinit var prefs: android.content.SharedPreferences
    private val mainHandler = Handler(Looper.getMainLooper())

    private var bubbleView: FrameLayout? = null
    private var bubbleIcon: ImageView? = null
    private var bubbleParams: WindowManager.LayoutParams? = null

    private var closeTargetView: FrameLayout? = null
    private var closeCapsuleView: LinearLayout? = null
    private var closeIconDiscView: FrameLayout? = null
    private var closeIconView: ImageView? = null
    private var closeCaptionView: TextView? = null
    private var closeTargetCenterX = 0f
    private var closeTargetCenterY = 0f
    private var isCloseTargetVisible = false
    private var isOverCloseTarget = false

    private var probeView: FrameLayout? = null
    private var overlayHostView: FrameLayout? = null
    private var popupController: TranslatePopupController? = null
    private var pendingProxyRequestId: Long = 0L
    private var isTriggerInFlight: Boolean = false

    private var snapAnimator: ValueAnimator? = null
    private var touchSlop = 0
    private var edgeMarginPx = 0
    private var bubbleSizePx = 0
    private var closeTargetSizePx = 0

    private var initialX = 0
    private var initialY = 0
    private var initialTouchX = 0f
    private var initialTouchY = 0f
    private var isDragging = false

    private val idleDimRunnable = Runnable {
        bubbleView?.animate()?.alpha(IDLE_ALPHA)?.setDuration(260L)?.start()
    }

    private val probeTimeoutRunnable = Runnable {
        if (probeView != null) {
            removeProbeView()
            launchClipboardProxyFallback()
        }
    }

    private val proxyTimeoutRunnable = Runnable {
        if (pendingProxyRequestId > 0L) {
            ClipboardProxyActivity.cancelCallback(pendingProxyRequestId)
            pendingProxyRequestId = 0L
        }
        isTriggerInFlight = false
        restoreBubbleVisibility()
        Toast.makeText(
            applicationContext,
            getString(R.string.snaptrans_bubble_open_popup_failed),
            Toast.LENGTH_SHORT,
        ).show()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        touchSlop = ViewConfiguration.get(this).scaledTouchSlop
        edgeMarginPx = dp(EDGE_MARGIN_DP)
        bubbleSizePx = dp(BUBBLE_SIZE_DP)
        closeTargetSizePx = dp(CLOSE_TARGET_SIZE_DP)

        if (!hasOverlayPermission(this)) {
            stopSelf()
            return
        }

        if (!enterForegroundSafely()) {
            stopSelf()
            return
        }

        if (!attachBubbleView()) {
            stopSelf()
            return
        }

        activeInstance = this
        notifyStateChanged(this, true)
        scheduleIdleDim()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP || !hasOverlayPermission(this)) {
            stopSelf()
            return START_NOT_STICKY
        }
        return START_NOT_STICKY
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applyBubbleTheme(isSystemDark(newConfig))
        val params = bubbleParams
        val view = bubbleView
        if (params != null && view != null) {
            val bounds = computeSafeBounds()
            val onRight = prefs.getBoolean(KEY_ON_RIGHT, true)
            val yRatio = prefs.getFloat(KEY_Y_RATIO, DEFAULT_Y_RATIO).coerceIn(0f, 1f)
            params.x = if (onRight) bounds.maxX else bounds.minX
            params.y = (bounds.minY + (bounds.maxY - bounds.minY) * yRatio).roundToInt()
                .coerceIn(bounds.minY, bounds.maxY)
            try {
                windowManager.updateViewLayout(view, params)
            } catch (_: Throwable) {
                // 忽略窗口已移除异常
            }
        }
        popupController?.let { controller ->
            applyOverlaySafeAreaInsets(controller)
            controller.updateCardWidth()
        }
    }

    override fun onDestroy() {
        if (activeInstance === this) {
            activeInstance = null
        }
        mainHandler.removeCallbacks(idleDimRunnable)
        cancelPendingClipboardTrigger()
        snapAnimator?.cancel()
        snapAnimator = null
        dismissOverlayCard(restoreBubble = false)
        removeCloseTargetView()
        removeBubbleView()
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
        } catch (_: Throwable) {
            // 忽略停止前台异常
        }
        notifyStateChanged(this, false)
        super.onDestroy()
    }

    /** 兼容 Android 14+ specialUse 前台服务声明与低通知权限优雅降级 */
    private fun enterForegroundSafely(): Boolean {
        return try {
            ensureNotificationChannel()
            val notification = buildForegroundNotification()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
            true
        } catch (_: SecurityException) {
            Toast.makeText(this, getString(R.string.snaptrans_bubble_start_failed), Toast.LENGTH_SHORT).show()
            false
        } catch (_: IllegalStateException) {
            Toast.makeText(this, getString(R.string.snaptrans_bubble_start_failed), Toast.LENGTH_SHORT).show()
            false
        } catch (_: Throwable) {
            Toast.makeText(this, getString(R.string.snaptrans_bubble_start_failed), Toast.LENGTH_SHORT).show()
            false
        }
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            val channel = NotificationChannel(
                CHANNEL_ID,
                getString(R.string.snaptrans_bubble_channel_name),
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                setShowBadge(false)
                enableLights(false)
                enableVibration(false)
                setSound(null, null)
            }
            nm.createNotificationChannel(channel)
        }
    }

    private fun buildForegroundNotification(): Notification {
        val stopIntent = Intent(this, FloatingBubbleService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPendingIntent = PendingIntent.getService(
            this,
            REQUEST_CODE_STOP_ACTION,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val openAppIntent = packageManager.getLaunchIntentForPackage(packageName)
            ?: Intent(this, MainActivity::class.java)
        val openPendingIntent = PendingIntent.getActivity(
            this,
            REQUEST_CODE_OPEN_APP,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_tile_bubble)
            .setContentTitle(getString(R.string.snaptrans_bubble_notification_title))
            .setContentText(getString(R.string.snaptrans_bubble_notification_text))
            .setContentIntent(openPendingIntent)
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .addAction(
                0,
                getString(R.string.snaptrans_bubble_notification_stop),
                stopPendingIntent,
            )
            .build()
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun attachBubbleView(): Boolean {
        val icon = ImageView(this).apply {
            setImageResource(R.drawable.ic_bubble_logo)
            scaleType = ImageView.ScaleType.CENTER_INSIDE
            val pad = dp(11)
            setPadding(pad, pad, pad, pad)
        }
        val container = FrameLayout(this).apply {
            elevation = dp(8).toFloat()
            contentDescription = getString(R.string.snaptrans_bubble_content_desc)
            addView(
                icon,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT,
                ),
            )
        }

        val bounds = computeSafeBounds()
        val onRight = prefs.getBoolean(KEY_ON_RIGHT, true)
        val yRatio = prefs.getFloat(KEY_Y_RATIO, DEFAULT_Y_RATIO).coerceIn(0f, 1f)
        val startX = if (onRight) bounds.maxX else bounds.minX
        val startY = (bounds.minY + (bounds.maxY - bounds.minY) * yRatio).roundToInt()
            .coerceIn(bounds.minY, bounds.maxY)

        val params = WindowManager.LayoutParams(
            bubbleSizePx,
            bubbleSizePx,
            overlayWindowType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = startX
            y = startY
        }

        container.setOnTouchListener { _, event -> handleBubbleTouch(event) }

        bubbleView = container
        bubbleIcon = icon
        bubbleParams = params
        applyBubbleTheme(isSystemDark())

        return try {
            windowManager.addView(container, params)
            true
        } catch (_: Throwable) {
            bubbleView = null
            bubbleIcon = null
            bubbleParams = null
            Toast.makeText(this, getString(R.string.snaptrans_bubble_start_failed), Toast.LENGTH_SHORT).show()
            false
        }
    }

    private fun handleBubbleTouch(event: MotionEvent): Boolean {
        val params = bubbleParams ?: return false
        val view = bubbleView ?: return false

        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                mainHandler.removeCallbacks(idleDimRunnable)
                snapAnimator?.cancel()
                view.animate().alpha(1f).setDuration(120L).start()

                initialX = params.x
                initialY = params.y
                initialTouchX = event.rawX
                initialTouchY = event.rawY
                isDragging = false
                return true
            }

            MotionEvent.ACTION_MOVE -> {
                val dx = event.rawX - initialTouchX
                val dy = event.rawY - initialTouchY
                if (!isDragging && hypot(dx.toDouble(), dy.toDouble()) > touchSlop) {
                    isDragging = true
                    showCloseTarget()
                }
                if (isDragging) {
                    val bounds = computeSafeBounds()
                    params.x = (initialX + dx).roundToInt().coerceIn(bounds.minX, bounds.maxX)
                    params.y = (initialY + dy).roundToInt().coerceIn(bounds.minY, bounds.maxY)
                    try {
                        windowManager.updateViewLayout(view, params)
                    } catch (_: Throwable) {
                        // 忽略更新异常
                    }
                    updateCloseTargetHighlight(params)
                }
                return true
            }

            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                if (!isDragging && event.actionMasked == MotionEvent.ACTION_UP) {
                    launchClipboardTranslate()
                } else if (isDragging) {
                    val shouldClose = event.actionMasked == MotionEvent.ACTION_UP && isOverCloseTarget
                    hideCloseTarget()
                    if (shouldClose) {
                        stopSelf()
                    } else {
                        bubbleView?.animate()?.scaleX(1f)?.scaleY(1f)?.alpha(1f)?.setDuration(140L)?.start()
                        snapToNearestEdgeAndSave()
                        scheduleIdleDim()
                    }
                } else {
                    bubbleView?.animate()?.scaleX(1f)?.scaleY(1f)?.alpha(1f)?.setDuration(140L)?.start()
                    scheduleIdleDim()
                }
                isDragging = false
                return true
            }
        }
        return false
    }

    /** 触发混合剪贴板读取并弹出原地 Overlay 翻译卡片 */
    private fun launchClipboardTranslate() {
        if (isTriggerInFlight || overlayHostView != null) return
        if (!hasOverlayPermission(this)) {
            Toast.makeText(
                applicationContext,
                getString(R.string.snaptrans_overlay_permission_prompt),
                Toast.LENGTH_LONG,
            ).show()
            return
        }
        isTriggerInFlight = true
        hideBubbleForPopup()
        startDirectOverlayClipboardProbe()
    }

    /** Step 1：挂载全透明可获焦探测窗口尝试零跳转直读剪贴板 */
    private fun startDirectOverlayClipboardProbe() {
        val probe = object : FrameLayout(this) {
            private var handled = false

            init {
                isFocusable = true
                isFocusableInTouchMode = true
                setBackgroundColor(Color.TRANSPARENT)
            }

            override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
                super.onWindowFocusChanged(hasWindowFocus)
                if (hasWindowFocus && !handled) {
                    handled = true
                    mainHandler.removeCallbacks(probeTimeoutRunnable)
                    val text = TranslatePopupController.readClipboardPlainText(this@FloatingBubbleService)
                    removeProbeView()
                    if (text.isNotEmpty()) {
                        isTriggerInFlight = false
                        showOverlayCardWithText(text)
                    } else {
                        // 直读为空或被 Android 14/15 / 严格 ROM 拦截：先移除探测窗口，再由隐形代理 Activity 兜底读取
                        launchClipboardProxyFallback()
                    }
                }
            }
        }

        probeView = probe
        try {
            windowManager.addView(probe, createFocusableOverlayParams())
            probe.requestFocus()
            mainHandler.postDelayed(probeTimeoutRunnable, PROBE_TIMEOUT_MS)
        } catch (_: Throwable) {
            removeProbeView()
            launchClipboardProxyFallback()
        }
    }

    /** Step 2：通过 1×1px 隐形代理 Activity 兜底读取剪贴板，带超时保护 */
    private fun launchClipboardProxyFallback() {
        val requestId = ClipboardProxyActivity.registerCallback { text ->
            if (pendingProxyRequestId == 0L) return@registerCallback
            mainHandler.removeCallbacks(proxyTimeoutRunnable)
            pendingProxyRequestId = 0L
            isTriggerInFlight = false
            if (text.isNotEmpty()) {
                showOverlayCardWithText(text)
            } else {
                showEmptyClipboardToastAndRestoreBubble()
            }
        }
        pendingProxyRequestId = requestId
        mainHandler.postDelayed(proxyTimeoutRunnable, PROXY_TIMEOUT_MS)

        try {
            startActivity(ClipboardProxyActivity.createRequestIntent(this, requestId))
        } catch (_: Throwable) {
            mainHandler.removeCallbacks(proxyTimeoutRunnable)
            ClipboardProxyActivity.cancelCallback(requestId)
            pendingProxyRequestId = 0L
            isTriggerInFlight = false
            restoreBubbleVisibility()
            Toast.makeText(
                applicationContext,
                getString(R.string.snaptrans_bubble_open_popup_failed),
                Toast.LENGTH_SHORT,
            ).show()
        }
    }

    /** 在 TYPE_APPLICATION_OVERLAY 容器内展示统一原生翻译卡片 */
    private fun showOverlayCardWithText(text: String) {
        cancelPendingClipboardTrigger()
        dismissOverlayCard(restoreBubble = false)
        hideBubbleForPopup()

        val controller = TranslatePopupController(
            context = this,
            hostConfig = PopupHostConfig(
                enableSelectableText = false,
                onDismiss = { dismissOverlayCard(restoreBubble = true) },
                onOpenMainApp = {
                    TranslatePopupController.openMainApp(this)
                    dismissOverlayCard(restoreBubble = true)
                },
            ),
        )
        popupController = controller

        val hostLayout = object : FrameLayout(this) {
            init {
                isFocusable = true
                isFocusableInTouchMode = true
            }

            override fun dispatchKeyEvent(event: KeyEvent): Boolean {
                if (event.keyCode == KeyEvent.KEYCODE_BACK) {
                    if (event.action == KeyEvent.ACTION_UP) {
                        if (popupController?.collapseLanguageMenuIfExpanded() != true) {
                            dismissOverlayCard(restoreBubble = true)
                        }
                    }
                    return true
                }
                return super.dispatchKeyEvent(event)
            }
        }

        val contentView = controller.buildView()
        hostLayout.addView(
            contentView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            ),
        )

        ViewCompat.setOnApplyWindowInsetsListener(hostLayout) { _, windowInsets ->
            val insets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            controller.updateSafeAreaInsets(insets.left, insets.top, insets.right, insets.bottom)
            windowInsets
        }

        overlayHostView = hostLayout
        try {
            windowManager.addView(hostLayout, createFocusableOverlayParams())
            applyOverlaySafeAreaInsets(controller)
            hostLayout.requestFocus()
            ViewCompat.requestApplyInsets(hostLayout)
            controller.startWithText(text)
        } catch (_: Throwable) {
            overlayHostView = null
            popupController = null
            controller.destroy()
            restoreBubbleVisibility()
            Toast.makeText(
                applicationContext,
                getString(R.string.snaptrans_bubble_open_popup_failed),
                Toast.LENGTH_SHORT,
            ).show()
        }
    }

    private fun dismissOverlayCard(restoreBubble: Boolean = true) {
        val host = overlayHostView
        val controller = popupController
        overlayHostView = null
        popupController = null
        if (host != null) {
            try {
                windowManager.removeView(host)
            } catch (_: Throwable) {
                // 忽略窗口已移除异常
            }
        }
        controller?.destroy()
        if (restoreBubble) {
            restoreBubbleVisibility()
        }
    }

    private fun showEmptyClipboardToastAndRestoreBubble() {
        restoreBubbleVisibility()
        TranslatePopupController.resolveLocalizedStrings(this) { resolved ->
            Toast.makeText(applicationContext, resolved.clipboardEmpty, Toast.LENGTH_SHORT).show()
        }
    }

    private fun hideBubbleForPopup() {
        mainHandler.removeCallbacks(idleDimRunnable)
        bubbleView?.animate()?.cancel()
        bubbleView?.visibility = View.GONE
    }

    private fun restoreBubbleVisibility() {
        val view = bubbleView ?: return
        view.visibility = View.VISIBLE
        view.alpha = 1f
        scheduleIdleDim()
    }

    private fun cancelPendingClipboardTrigger() {
        mainHandler.removeCallbacks(probeTimeoutRunnable)
        mainHandler.removeCallbacks(proxyTimeoutRunnable)
        if (pendingProxyRequestId > 0L) {
            ClipboardProxyActivity.cancelCallback(pendingProxyRequestId)
            pendingProxyRequestId = 0L
        }
        removeProbeView()
        isTriggerInFlight = false
    }

    private fun removeProbeView() {
        val view = probeView ?: return
        probeView = null
        try {
            windowManager.removeView(view)
        } catch (_: Throwable) {
            // 忽略窗口已移除异常
        }
    }

    private fun createFocusableOverlayParams(): WindowManager.LayoutParams {
        return WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            overlayWindowType(),
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
    }

    private fun applyOverlaySafeAreaInsets(controller: TranslatePopupController) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val insets = windowManager.currentWindowMetrics.windowInsets.getInsets(
                WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout(),
            )
            controller.updateSafeAreaInsets(insets.left, insets.top, insets.right, insets.bottom)
        } else {
            val statusBarH = getSystemDimenPx("status_bar_height", dp(28))
            val navBarH = getSystemDimenPx("navigation_bar_height", dp(24))
            controller.updateSafeAreaInsets(0, statusBarH, 0, navBarH)
        }
    }

    private fun snapToNearestEdgeAndSave() {
        val params = bubbleParams ?: return
        val bounds = computeSafeBounds()
        val centerX = params.x + bubbleSizePx / 2
        val screenMidX = (bounds.minX + bounds.maxX + bubbleSizePx) / 2
        val snapRight = centerX >= screenMidX
        val targetX = if (snapRight) bounds.maxX else bounds.minX

        val spanY = (bounds.maxY - bounds.minY).coerceAtLeast(1)
        val yRatio = ((params.y - bounds.minY).toFloat() / spanY.toFloat()).coerceIn(0f, 1f)
        prefs.edit()
            .putBoolean(KEY_ON_RIGHT, snapRight)
            .putFloat(KEY_Y_RATIO, yRatio)
            .apply()

        snapAnimator?.cancel()
        val startX = params.x
        snapAnimator = ValueAnimator.ofInt(startX, targetX).apply {
            duration = 220L
            interpolator = DecelerateInterpolator()
            addUpdateListener { anim ->
                val cur = bubbleView ?: return@addUpdateListener
                val p = bubbleParams ?: return@addUpdateListener
                p.x = anim.animatedValue as Int
                try {
                    windowManager.updateViewLayout(cur, p)
                } catch (_: Throwable) {
                    // 忽略动画期间视图移除
                }
            }
            start()
        }
    }

    private fun showCloseTarget() {
        if (isCloseTargetVisible) return
        val bounds = computeSafeBounds()
        val navBarH = getSystemDimenPx("navigation_bar_height", dp(24))
        val screenH = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            windowManager.currentWindowMetrics.bounds.height()
        } else {
            resources.displayMetrics.heightPixels
        }

        val capsuleHeightPx = dp(46)
        val dockBottomPad = navBarH + dp(26)

        val icon = ImageView(this).apply {
            setImageResource(R.drawable.ic_close_small)
            scaleType = ImageView.ScaleType.CENTER_INSIDE
            val pad = dp(5)
            setPadding(pad, pad, pad, pad)
        }
        val iconDisc = FrameLayout(this).apply {
            addView(
                icon,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT,
                ),
            )
        }
        val caption = TextView(this).apply {
            text = getString(R.string.snaptrans_bubble_close_hint)
            gravity = Gravity.CENTER_VERTICAL
            includeFontPadding = false
            isSingleLine = true
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        }

        val capsule = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(14), 0, dp(18), 0)
            elevation = dp(10).toFloat()
            alpha = 0f
            translationY = dp(20).toFloat()
            addView(iconDisc, LinearLayout.LayoutParams(dp(24), dp(24)))
            addView(
                caption,
                LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                ).apply { marginStart = dp(10) },
            )
        }

        val dock = FrameLayout(this).apply {
            clipChildren = false
            clipToPadding = false
            alpha = 0f
            background = GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                intArrayOf(0x00000000, 0x6609090B),
            )
            addView(
                capsule,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    capsuleHeightPx,
                    Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL,
                ).apply { bottomMargin = dockBottomPad },
            )
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            dp(128),
            overlayWindowType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.BOTTOM or Gravity.START
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }

        closeTargetCenterX = bounds.screenWidth / 2f
        closeTargetCenterY = screenH - dockBottomPad - capsuleHeightPx / 2f
        closeTargetView = dock
        closeCapsuleView = capsule
        closeIconDiscView = iconDisc
        closeIconView = icon
        closeCaptionView = caption
        isOverCloseTarget = false
        applyCloseTargetStyle(active = false)

        try {
            windowManager.addView(dock, params)
            isCloseTargetVisible = true
            dock.animate().alpha(1f).setDuration(160L).start()
            capsule.animate()
                .alpha(1f)
                .translationY(0f)
                .setDuration(180L)
                .setInterpolator(DecelerateInterpolator())
                .start()
        } catch (_: Throwable) {
            closeTargetView = null
            closeCapsuleView = null
            closeIconDiscView = null
            closeIconView = null
            closeCaptionView = null
            isCloseTargetVisible = false
        }
    }

    private fun updateCloseTargetHighlight(curBubbleParams: WindowManager.LayoutParams) {
        val capsule = closeCapsuleView ?: return
        val bubbleCx = curBubbleParams.x + bubbleSizePx / 2f
        val bubbleCy = curBubbleParams.y + bubbleSizePx / 2f
        val dx = abs(bubbleCx - closeTargetCenterX)
        val dy = abs(bubbleCy - closeTargetCenterY)
        val inside = dx <= dp(112) && dy <= dp(54)

        if (inside != isOverCloseTarget) {
            isOverCloseTarget = inside
            applyCloseTargetStyle(active = inside)
            capsule.animate()
                .scaleX(if (inside) 1.05f else 1f)
                .scaleY(if (inside) 1.05f else 1f)
                .setDuration(140L)
                .setInterpolator(DecelerateInterpolator())
                .start()
            bubbleView?.animate()
                ?.scaleX(if (inside) 0.82f else 1f)
                ?.scaleY(if (inside) 0.82f else 1f)
                ?.alpha(if (inside) 0.55f else 1f)
                ?.setDuration(140L)
                ?.setInterpolator(DecelerateInterpolator())
                ?.start()
            if (inside) {
                try {
                    bubbleView?.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                } catch (_: Throwable) {
                    // 忽略不支持触觉反馈的设备
                }
            }
        }
    }

    private fun applyCloseTargetStyle(active: Boolean) {
        closeCapsuleView?.background = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(23).toFloat()
            setColor(Color.parseColor(if (active) "#F2291319" else "#EB18181B"))
            setStroke(
                dp(1),
                Color.parseColor(if (active) "#99E11D48" else "#2EFFFFFF"),
            )
        }
        closeIconDiscView?.background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(Color.parseColor(if (active) "#E11D48" else "#1FFFFFFF"))
        }
        closeIconView?.setColorFilter(Color.parseColor(if (active) "#FFFFFF" else "#E4E4E7"))
        closeCaptionView?.apply {
            text = getString(
                if (active) R.string.snaptrans_bubble_close_release else R.string.snaptrans_bubble_close_hint,
            )
            setTextColor(Color.parseColor(if (active) "#FFF1F2" else "#E4E4E7"))
        }
    }

    private fun hideCloseTarget() {
        isOverCloseTarget = false
        removeCloseTargetView()
    }

    private fun removeCloseTargetView() {
        val view = closeTargetView ?: return
        try {
            windowManager.removeView(view)
        } catch (_: Throwable) {
            // 忽略重复移除
        }
        closeTargetView = null
        closeCapsuleView = null
        closeIconDiscView = null
        closeIconView = null
        closeCaptionView = null
        isCloseTargetVisible = false
    }

    private fun removeBubbleView() {
        val view = bubbleView ?: return
        try {
            windowManager.removeView(view)
        } catch (_: Throwable) {
            // 忽略重复移除
        }
        bubbleView = null
        bubbleIcon = null
        bubbleParams = null
    }

    private fun scheduleIdleDim() {
        mainHandler.removeCallbacks(idleDimRunnable)
        mainHandler.postDelayed(idleDimRunnable, IDLE_DIM_DELAY_MS)
    }

    private fun applyBubbleTheme(isDark: Boolean) {
        val container = bubbleView ?: return
        val icon = bubbleIcon ?: return
        val bgColor = if (isDark) Color.parseColor("#1C1C22") else Color.parseColor("#18181B")
        val strokeColor = Color.parseColor("#3F3F46")
        container.background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(bgColor)
            setStroke(dp(1), strokeColor)
        }
        icon.setColorFilter(Color.parseColor("#FAFAFA"))
    }

    private fun isSystemDark(config: Configuration = resources.configuration): Boolean {
        return (config.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    }

    private fun overlayWindowType(): Int {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }
    }

    private data class SafeBounds(
        val screenWidth: Int,
        val minX: Int,
        val maxX: Int,
        val minY: Int,
        val maxY: Int,
    )

    private fun computeSafeBounds(): SafeBounds {
        val metrics = resources.displayMetrics
        val width: Int
        val height: Int
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val wb = windowManager.currentWindowMetrics.bounds
            width = wb.width()
            height = wb.height()
        } else {
            width = metrics.widthPixels
            height = metrics.heightPixels
        }
        val statusBarH = getSystemDimenPx("status_bar_height", dp(28))
        val navBarH = getSystemDimenPx("navigation_bar_height", dp(24))
        val minX = edgeMarginPx
        val maxX = (width - bubbleSizePx - edgeMarginPx).coerceAtLeast(minX)
        val minY = (statusBarH + dp(8)).coerceAtLeast(0)
        val maxY = (height - navBarH - bubbleSizePx - dp(12)).coerceAtLeast(minY)
        return SafeBounds(
            screenWidth = width,
            minX = minX,
            maxX = maxX,
            minY = minY,
            maxY = maxY,
        )
    }

    @SuppressLint("DiscouragedApi", "InternalInsetResource")
    private fun getSystemDimenPx(name: String, fallback: Int): Int {
        val resId = resources.getIdentifier(name, "dimen", "android")
        return if (resId > 0) resources.getDimensionPixelSize(resId) else fallback
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics,
        ).toInt()

    companion object {
        const val ACTION_START = "com.snaptrans.app.ACTION_BUBBLE_START"
        const val ACTION_STOP = "com.snaptrans.app.ACTION_BUBBLE_STOP"

        private const val CHANNEL_ID = "snaptrans_floating_bubble"
        private const val NOTIFICATION_ID = 4102
        private const val REQUEST_CODE_STOP_ACTION = 2001
        private const val REQUEST_CODE_OPEN_APP = 2002

        private const val PREFS_NAME = "snaptrans_bubble"
        private const val KEY_ON_RIGHT = "on_right"
        private const val KEY_Y_RATIO = "y_ratio"
        private const val DEFAULT_Y_RATIO = 0.38f

        private const val BUBBLE_SIZE_DP = 46
        private const val CLOSE_TARGET_SIZE_DP = 56
        private const val EDGE_MARGIN_DP = 4
        private const val IDLE_DIM_DELAY_MS = 2500L
        private const val IDLE_ALPHA = 0.45f
        private const val PROBE_TIMEOUT_MS = 400L
        private const val PROXY_TIMEOUT_MS = 1500L

        @Volatile
        var isRunning: Boolean = false
            private set

        @Volatile
        private var activeInstance: FloatingBubbleService? = null

        private val mainThreadHandler = Handler(Looper.getMainLooper())
        private val stateListeners = CopyOnWriteArraySet<(Boolean) -> Unit>()

        fun addStateListener(listener: (Boolean) -> Unit) {
            stateListeners.add(listener)
        }

        fun removeStateListener(listener: (Boolean) -> Unit) {
            stateListeners.remove(listener)
        }

        /** 由外部触发（如运行中悬浮球配合「译剪贴板」磁贴）直接展示原地 Overlay 翻译卡片 */
        fun showOverlayFromExternalTrigger(context: Context, text: String) {
            val appCtx = context.applicationContext
            mainThreadHandler.post {
                val instance = activeInstance
                if (instance != null) {
                    instance.cancelPendingClipboardTrigger()
                    if (text.isNotEmpty()) {
                        instance.showOverlayCardWithText(text)
                    } else {
                        instance.showEmptyClipboardToastAndRestoreBubble()
                    }
                } else if (text.isEmpty()) {
                    TranslatePopupController.resolveLocalizedStrings(appCtx) { resolved ->
                        Toast.makeText(appCtx, resolved.clipboardEmpty, Toast.LENGTH_SHORT).show()
                    }
                }
            }
        }

        fun hasOverlayPermission(context: Context): Boolean {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Settings.canDrawOverlays(context)
            } else {
                true
            }
        }

        fun createOverlayPermissionIntent(context: Context): Intent {
            return Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:${context.packageName}"),
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        fun start(context: Context): Boolean {
            if (!hasOverlayPermission(context)) return false
            val appContext = context.applicationContext
            val intent = Intent(appContext, FloatingBubbleService::class.java).apply {
                action = ACTION_START
            }
            return try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    appContext.startForegroundService(intent)
                } else {
                    appContext.startService(intent)
                }
                true
            } catch (_: Throwable) {
                false
            }
        }

        fun stop(context: Context) {
            val appContext = context.applicationContext
            try {
                appContext.stopService(Intent(appContext, FloatingBubbleService::class.java))
            } catch (_: Throwable) {
                // 忽略停止异常
            }
            notifyStateChanged(appContext, false)
        }

        internal fun notifyStateChanged(context: Context, running: Boolean) {
            isRunning = running
            for (listener in stateListeners) {
                try {
                    listener(running)
                } catch (_: Throwable) {
                    // 忽略单个监听器异常
                }
            }
            try {
                TileService.requestListeningState(
                    context.applicationContext,
                    ComponentName(context.applicationContext, FloatingBubbleTileService::class.java),
                )
            } catch (_: Throwable) {
                // 忽略系统磁贴刷新异常
            }
        }
    }
}
