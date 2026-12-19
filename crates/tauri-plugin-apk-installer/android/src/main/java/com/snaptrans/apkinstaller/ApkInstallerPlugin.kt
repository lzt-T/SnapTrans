package com.snaptrans.apkinstaller

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File

@InvokeArg
class InstallApkArgs {
    lateinit var path: String
}

/** Tauri Android 插件：检查未知来源安装权限并通过 FileProvider 拉起系统 APK 安装器 */
@TauriPlugin
class ApkInstallerPlugin(private val activity: Activity) : Plugin(activity) {
    @Command
    fun installApk(invoke: Invoke) {
        val args = invoke.parseArgs(InstallApkArgs::class.java)
        val apkFile = File(args.path)
        if (!apkFile.exists() || !apkFile.isFile) {
            invoke.reject("安装包文件不存在或已被清理")
            return
        }

        // Android 8.0+ 需要先授予当前应用安装未知来源应用权限
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.packageManager.canRequestPackageInstalls()) {
            val settingsIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${activity.packageName}")
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            activity.startActivity(settingsIntent)

            val result = JSObject()
            result.put("launched", false)
            result.put("needsPermission", true)
            invoke.resolve(result)
            return
        }

        val authority = "${activity.packageName}.apkinstaller.fileprovider"
        val apkUri = FileProvider.getUriForFile(activity, authority, apkFile)
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(apkUri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        activity.startActivity(installIntent)

        val result = JSObject()
        result.put("launched", true)
        result.put("needsPermission", false)
        invoke.resolve(result)
    }
}
