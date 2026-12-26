package com.snaptrans.app

import android.os.Build
import android.os.Bundle

/**
 * 独立任务栈的剪贴板翻译透明浮窗入口（供快捷磁贴与悬浮球调用）
 *
 * 与 MainActivity / ProcessTextActivity 分离 taskAffinity，确保从 X、微信等其他应用
 * 携带 FLAG_ACTIVITY_NEW_TASK 启动时原地叠加浮窗，不拉起 SnapTrans 主应用任务栈。
 */
class ClipboardPopupActivity : ProcessTextActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        disableTransitionAnimation(isClosing = false)
    }

    override fun finish() {
        super.finish()
        disableTransitionAnimation(isClosing = true)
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
}
