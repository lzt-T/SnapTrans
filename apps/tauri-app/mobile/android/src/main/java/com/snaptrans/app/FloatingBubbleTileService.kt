package com.snaptrans.app

import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.widget.Toast

/**
 * Android 系统控制中心「翻译悬浮球」开关型快捷磁贴（API 24+）
 *
 * 与 FloatingBubbleService 运行状态实时同步；未授予悬浮窗权限时自动收起通知栏并引导至系统授权页。
 */
class FloatingBubbleTileService : TileService() {

    override fun onStartListening() {
        super.onStartListening()
        syncTileState()
    }

    override fun onClick() {
        super.onClick()
        if (FloatingBubbleService.isRunning) {
            FloatingBubbleService.stop(this)
            syncTileState()
            return
        }

        if (!FloatingBubbleService.hasOverlayPermission(this)) {
            Toast.makeText(
                this,
                getString(R.string.snaptrans_overlay_permission_prompt),
                Toast.LENGTH_LONG,
            ).show()
            launchOverlaySettingsAndCollapse()
            syncTileState()
            return
        }

        val started = FloatingBubbleService.start(this)
        if (!started) {
            Toast.makeText(
                this,
                getString(R.string.snaptrans_bubble_start_failed),
                Toast.LENGTH_SHORT,
            ).show()
        }
        syncTileState()
    }

    private fun syncTileState() {
        qsTile?.apply {
            state = if (FloatingBubbleService.isRunning) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
            updateTile()
        }
    }

    private fun launchOverlaySettingsAndCollapse() {
        val intent = FloatingBubbleService.createOverlayPermissionIntent(this)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                val pendingIntent = PendingIntent.getActivity(
                    this,
                    REQUEST_CODE_OVERLAY_SETTINGS,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                )
                startActivityAndCollapse(pendingIntent)
            } else {
                @Suppress("DEPRECATION")
                startActivityAndCollapse(intent)
            }
        } catch (_: Throwable) {
            // 某些定制 ROM 可能不支持从磁贴直接拉起系统设置页，忽略异常避免闪退
        }
    }

    companion object {
        private const val REQUEST_CODE_OVERLAY_SETTINGS = 1002
    }
}
