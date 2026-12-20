package com.snaptrans.app

import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.view.View
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/**
 * Android 主入口 Activity：启用 Edge-to-Edge 并通过 WindowInsets 避让系统状态栏、挖孔与底部手势条。
 */
class MainActivity : TauriActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        val contentView = findViewById<View>(android.R.id.content)
        applySystemBarBackground(contentView)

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

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applySystemBarBackground(findViewById(android.R.id.content))
    }

    /** 按当前系统深浅色模式同步根视图底色（对应 Tailwind stone-50 / zinc-950） */
    private fun applySystemBarBackground(view: View) {
        val isDark = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES
        view.setBackgroundColor(Color.parseColor(if (isDark) "#09090B" else "#FAFAF9"))
    }
}
