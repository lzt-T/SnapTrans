package com.snaptrans.app

import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.widget.Toast

/**
 * Android 系统控制中心「译剪贴板」操作型快捷磁贴（API 24+）
 *
 * 零特殊权限、零后台常驻服务：点击后自动收起通知栏并拉起零 WebView 的剪贴板翻译浮窗。
 */
class ClipboardTranslateTileService : TileService() {

    override fun onStartListening() {
        super.onStartListening()
        qsTile?.apply {
            state = Tile.STATE_INACTIVE
            updateTile()
        }
    }

    override fun onClick() {
        super.onClick()
        val targetIntent = if (FloatingBubbleService.isRunning && FloatingBubbleService.hasOverlayPermission(this)) {
            ClipboardProxyActivity.createDispatchToBubbleIntent(this)
        } else {
            ProcessTextActivity.createClipboardTranslateIntent(this)
        }
        launchActivityAndCollapse(targetIntent)
    }

    /** 兼容 Android 14+ PendingIntent 与低版本 Intent 的收起拉起逻辑 */
    private fun launchActivityAndCollapse(intent: Intent) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                val pendingIntent = PendingIntent.getActivity(
                    this,
                    REQUEST_CODE_CLIPBOARD_TILE,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                )
                startActivityAndCollapse(pendingIntent)
            } else {
                @Suppress("DEPRECATION")
                startActivityAndCollapse(intent)
            }
        } catch (_: Throwable) {
            Toast.makeText(
                this,
                getString(R.string.snaptrans_bubble_open_popup_failed),
                Toast.LENGTH_SHORT,
            ).show()
        }
    }

    companion object {
        private const val REQUEST_CODE_CLIPBOARD_TILE = 1001
    }
}
