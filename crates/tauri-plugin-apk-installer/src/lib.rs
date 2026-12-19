use serde::{Deserialize, Serialize};
use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime,
};

#[cfg(target_os = "android")]
use tauri::plugin::PluginHandle;

/// Android 安装插件标识符
#[cfg(target_os = "android")]
const PLUGIN_IDENTIFIER: &str = "com.snaptrans.apkinstaller";

/// 调用 Android APK 安装命令后的结果
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallApkResult {
    /// 是否已成功拉起系统安装器
    pub launched: bool,
    /// 是否因尚未授予未知来源安装权限而跳转到系统设置
    pub needs_permission: bool,
}

#[cfg(target_os = "android")]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InstallApkArgs<'a> {
    path: &'a str,
}

/// 跨平台 APK 安装插件句柄
pub struct ApkInstaller<R: Runtime> {
    #[cfg(target_os = "android")]
    handle: PluginHandle<R>,
    #[cfg(not(target_os = "android"))]
    _marker: std::marker::PhantomData<fn() -> R>,
}

impl<R: Runtime> ApkInstaller<R> {
    /// 使用指定本地 APK 文件路径拉起 Android 系统安装器
    pub fn install_apk(&self, path: &str) -> Result<InstallApkResult, String> {
        #[cfg(target_os = "android")]
        {
            return self
                .handle
                .run_mobile_plugin("installApk", InstallApkArgs { path })
                .map_err(|err| format!("拉起系统安装器失败：{err}"));
        }

        #[cfg(not(target_os = "android"))]
        {
            let _ = path;
            Err("当前平台不支持 APK 安装".to_string())
        }
    }
}

/// 为 Tauri `AppHandle` / `App` 暴露便捷扩展方法
pub trait ApkInstallerExt<R: Runtime> {
    fn apk_installer(&self) -> &ApkInstaller<R>;
}

impl<R: Runtime, T: Manager<R>> ApkInstallerExt<R> for T {
    fn apk_installer(&self) -> &ApkInstaller<R> {
        self.state::<ApkInstaller<R>>().inner()
    }
}

/// 初始化并注册 Android APK 安装插件
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("apk-installer")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let handle = api.register_android_plugin(PLUGIN_IDENTIFIER, "ApkInstallerPlugin")?;
            #[cfg(not(target_os = "android"))]
            let _ = api;

            app.manage(ApkInstaller::<R> {
                #[cfg(target_os = "android")]
                handle,
                #[cfg(not(target_os = "android"))]
                _marker: std::marker::PhantomData,
            });
            Ok(())
        })
        .build()
}
