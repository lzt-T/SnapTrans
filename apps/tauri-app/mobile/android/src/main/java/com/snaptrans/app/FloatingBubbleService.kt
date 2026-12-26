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
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.NotificationCompat
import java.util.concurrent.CopyOnWriteArraySet
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.roundToInt

/**
 * Android 按需贴边悬浮球前台服务（纯原生 WindowManager，零 WebView）
 *
 * - 默认关闭、不开机自启，仅在用户主动开启时运行；
 * - 支持自由拖动、松手平滑左右吸边并记忆位置、屏幕旋转坐标钳位、静止 2.5 秒自动半透明；
 * - 单击拉起 ProcessTextActivity 剪贴板翻译模式；
 * - 拖入底部 × 关闭靶区或点击静音前台通知「关闭悬浮球」按钮立即彻底销毁。
 */
class FloatingBubbleService : Service() {

    private lateinit var windowManager: WindowManager
    private lateinit var prefs: android.content.SharedPreferences
    private val mainHandler = Handler(Looper.getMainLooper())

    private var bubbleView: FrameLayout? = null
    private var bubbleIcon: ImageView? = null
    private var bubbleParams: WindowManager.LayoutParams? = null

    private var closeTargetView: FrameLayout? = null
    private var closeTargetLabel: TextView? = null
    private var closeTargetParams: WindowManager.LayoutParams? = null
    private var isCloseTargetVisible = false
    private var isOverCloseTarget = false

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
        val params = bubbleParams ?: return
        val view = bubbleView ?: return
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

    override fun onDestroy() {
        mainHandler.removeCallbacks(idleDimRunnable)
        snapAnimator?.cancel()
        snapAnimator = null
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
                    scheduleIdleDim()
                } else if (isDragging) {
                    val shouldClose = event.actionMasked == MotionEvent.ACTION_UP && isOverCloseTarget
                    hideCloseTarget()
                    if (shouldClose) {
                        stopSelf()
                    } else {
                        snapToNearestEdgeAndSave()
                        scheduleIdleDim()
                    }
                } else {
                    scheduleIdleDim()
                }
                isDragging = false
                return true
            }
        }
        return false
    }

    private fun launchClipboardTranslate() {
        try {
            startActivity(ProcessTextActivity.createClipboardTranslateIntent(this))
        } catch (_: Throwable) {
            Toast.makeText(
                this,
                getString(R.string.snaptrans_bubble_open_popup_failed),
                Toast.LENGTH_SHORT,
            ).show()
        }
    }

    private fun snapToNearestEdgeAndSave() {
        val params = bubbleParams ?: return
        val view = bubbleView ?: return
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
        val label = TextView(this).apply {
            text = "✕"
            gravity = Gravity.CENTER
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.WHITE)
        }
        val target = FrameLayout(this).apply {
            alpha = 0f
            scaleX = 0.85f
            scaleY = 0.85f
            background = createCloseTargetBackground(active = false)
            addView(
                label,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT,
                ),
            )
        }
        val bounds = computeSafeBounds()
        val params = WindowManager.LayoutParams(
            closeTargetSizePx,
            closeTargetSizePx,
            overlayWindowType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = (bounds.screenWidth - closeTargetSizePx) / 2
            y = bounds.maxY - dp(20)
        }

        closeTargetView = target
        closeTargetLabel = label
        closeTargetParams = params
        isOverCloseTarget = false

        try {
            windowManager.addView(target, params)
            isCloseTargetVisible = true
            target.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(150L).start()
        } catch (_: Throwable) {
            closeTargetView = null
            closeTargetLabel = null
            closeTargetParams = null
            isCloseTargetVisible = false
        }
    }

    private fun updateCloseTargetHighlight(curBubbleParams: WindowManager.LayoutParams) {
        val target = closeTargetView ?: return
        val tParams = closeTargetParams ?: return
        val bubbleCx = curBubbleParams.x + bubbleSizePx / 2f
        val bubbleCy = curBubbleParams.y + bubbleSizePx / 2f
        val targetCx = tParams.x + closeTargetSizePx / 2f
        val targetCy = tParams.y + closeTargetSizePx / 2f
        val hitRadius = dp(56).toFloat()
        val inside = hypot((bubbleCx - targetCx).toDouble(), (bubbleCy - targetCy).toDouble()) <= hitRadius

        if (inside != isOverCloseTarget) {
            isOverCloseTarget = inside
            target.background = createCloseTargetBackground(active = inside)
            target.animate()
                .scaleX(if (inside) 1.18f else 1f)
                .scaleY(if (inside) 1.18f else 1f)
                .setDuration(120L)
                .start()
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
        closeTargetLabel = null
        closeTargetParams = null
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

    private fun createCloseTargetBackground(active: Boolean): GradientDrawable {
        return GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(
                if (active) Color.parseColor("#EF4444") else Color.parseColor("#B318181B"),
            )
            setStroke(
                dp(1),
                if (active) Color.parseColor("#FCA5A5") else Color.parseColor("#55FFFFFF"),
            )
        }
    }

    private fun applyBubbleTheme(isDark: Boolean) {
        val container = bubbleView ?: return
        val icon = bubbleIcon ?: return
        val bgColor = if (isDark) Color.parseColor("#1C1C22") else Color.parseColor("#18181B")
        val strokeColor = if (isDark) Color.parseColor("#3F3F46") else Color.parseColor("#3F3F46")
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

        @Volatile
        var isRunning: Boolean = false
            private set

        private val stateListeners = CopyOnWriteArraySet<(Boolean) -> Unit>()

        fun addStateListener(listener: (Boolean) -> Unit) {
            stateListeners.add(listener)
        }

        fun removeStateListener(listener: (Boolean) -> Unit) {
            stateListeners.remove(listener)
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
