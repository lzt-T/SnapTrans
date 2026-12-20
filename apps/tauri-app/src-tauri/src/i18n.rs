use snaptrans_core::AppLocale;

/// 桌面托盘菜单文案
pub fn tray_open_main(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "打开主窗口",
        AppLocale::En => "Open Main Window",
    }
}

pub fn tray_screenshot(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "截图翻译",
        AppLocale::En => "Screenshot Translate",
    }
}

/// 托盘「关闭全部贴图」菜单文案（活跃数量大于 0 时展示数量）
#[cfg(any(not(any(target_os = "android", target_os = "ios")), test))]
pub fn tray_close_all_pins(locale: AppLocale, count: usize) -> String {
    match (locale, count) {
        (AppLocale::ZhCn, 0) => "关闭全部贴图".to_string(),
        (AppLocale::ZhCn, n) => format!("关闭全部贴图 ({n})"),
        (AppLocale::En, 0) => "Close All Pins".to_string(),
        (AppLocale::En, n) => format!("Close All Pins ({n})"),
    }
}

/// 贴图原生右键菜单文案
#[cfg(any(not(any(target_os = "android", target_os = "ios")), test))]
pub fn ctx_copy_block(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "复制此段译文",
        AppLocale::En => "Copy This Paragraph",
    }
}

#[cfg(any(not(any(target_os = "android", target_os = "ios")), test))]
pub fn ctx_copy_all(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "复制全部译文 (Ctrl+C)",
        AppLocale::En => "Copy All Translations (Ctrl+C)",
    }
}

#[cfg(any(not(any(target_os = "android", target_os = "ios")), test))]
pub fn ctx_peek_original(locale: AppLocale, peeking: bool) -> &'static str {
    match (locale, peeking) {
        (AppLocale::ZhCn, false) => "查看原图",
        (AppLocale::ZhCn, true) => "显示译文",
        (AppLocale::En, false) => "Peek Original",
        (AppLocale::En, true) => "Show Translation",
    }
}

#[cfg(any(not(any(target_os = "android", target_os = "ios")), test))]
pub fn ctx_switch_view(locale: AppLocale, current_is_overlay: bool) -> &'static str {
    match (locale, current_is_overlay) {
        (AppLocale::ZhCn, true) => "切换为文本对照",
        (AppLocale::ZhCn, false) => "切回原图贴字",
        (AppLocale::En, true) => "Switch to Text Compare",
        (AppLocale::En, false) => "Back to Image Overlay",
    }
}

#[cfg(any(not(any(target_os = "android", target_os = "ios")), test))]
pub fn ctx_target_language(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "目标语言",
        AppLocale::En => "Target Language",
    }
}

#[cfg(any(not(any(target_os = "android", target_os = "ios")), test))]
pub fn ctx_toggle_favorite(locale: AppLocale, is_favorite: bool) -> &'static str {
    match (locale, is_favorite) {
        (AppLocale::ZhCn, false) => "加入生词本",
        (AppLocale::ZhCn, true) => "移出生词本",
        (AppLocale::En, false) => "Add to Favorites",
        (AppLocale::En, true) => "Remove from Favorites",
    }
}

#[cfg(any(not(any(target_os = "android", target_os = "ios")), test))]
pub fn ctx_always_on_top(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "置顶显示",
        AppLocale::En => "Always on Top",
    }
}

#[cfg(any(not(any(target_os = "android", target_os = "ios")), test))]
pub fn ctx_close_pin(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "关闭贴图 (Esc)",
        AppLocale::En => "Close Pin (Esc)",
    }
}

#[cfg(any(not(any(target_os = "android", target_os = "ios")), test))]
pub fn ctx_close_all_pins(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "关闭全部贴图",
        AppLocale::En => "Close All Pins",
    }
}

/// 原生右键菜单中的目标语言展示名称
#[cfg(any(not(any(target_os = "android", target_os = "ios")), test))]
pub fn language_label_for_menu(locale: AppLocale, code: &str) -> &'static str {
    match (locale, code) {
        (AppLocale::ZhCn, "zh-CN") => "简体中文",
        (AppLocale::ZhCn, "en") => "英语",
        (AppLocale::ZhCn, "ja") => "日语",
        (AppLocale::ZhCn, "ko") => "韩语",
        (AppLocale::ZhCn, "fr") => "法语",
        (AppLocale::ZhCn, "de") => "德语",
        (AppLocale::ZhCn, "es") => "西班牙语",
        (AppLocale::En, "zh-CN") => "Simplified Chinese",
        (AppLocale::En, "en") => "English",
        (AppLocale::En, "ja") => "Japanese",
        (AppLocale::En, "ko") => "Korean",
        (AppLocale::En, "fr") => "French",
        (AppLocale::En, "de") => "German",
        (AppLocale::En, "es") => "Spanish",
        _ => "Unknown",
    }
}

/// 贴图窗口与状态相关错误
#[cfg(any(not(any(target_os = "android", target_os = "ios")), test))]
pub fn create_pin_window_failed(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("创建翻译贴图窗口失败：{detail}"),
        AppLocale::En => format!("Failed to create pin window: {detail}"),
    }
}

#[cfg(any(not(any(target_os = "android", target_os = "ios")), test))]
pub fn pin_not_found(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "未找到对应的翻译贴图数据",
        AppLocale::En => "Corresponding translation pin data not found",
    }
}

#[cfg(any(not(any(target_os = "android", target_os = "ios")), test))]
pub fn native_capture_window_failed(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "创建原生截图遮罩窗口失败",
        AppLocale::En => "Failed to create native capture overlay window",
    }
}

pub fn tray_check_update(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "检查更新",
        AppLocale::En => "Check for Updates",
    }
}

pub fn tray_update_available(locale: AppLocale, version: &str) -> String {
    let clean = version.trim().trim_start_matches(['v', 'V']);
    match locale {
        AppLocale::ZhCn => format!("发现新版本 v{clean}"),
        AppLocale::En => format!("New Version v{clean} Available"),
    }
}

pub fn tray_quit(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "退出",
        AppLocale::En => "Quit",
    }
}

/// 窗口标题文案
pub fn window_title_capture(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "SnapTrans 框选截图",
        AppLocale::En => "SnapTrans Capture",
    }
}

pub fn window_title_popup(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "SnapTrans 截图翻译",
        AppLocale::En => "SnapTrans Screenshot Translate",
    }
}

/// 窗口与快捷键相关错误/警告
pub fn create_main_window_failed(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("创建主窗口失败：{detail}"),
        AppLocale::En => format!("Failed to create main window: {detail}"),
    }
}

pub fn create_capture_window_failed(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("创建框选遮罩窗口失败：{detail}"),
        AppLocale::En => format!("Failed to create capture overlay window: {detail}"),
    }
}

pub fn create_popup_window_failed(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("创建结果浮窗失败：{detail}"),
        AppLocale::En => format!("Failed to create result popup window: {detail}"),
    }
}

pub fn shortcut_screenshot_occupied(locale: AppLocale, key: &str, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("截图快捷键「{key}」注册失败或已被占用：{detail}"),
        AppLocale::En => {
            format!("Screenshot shortcut \"{key}\" failed to register or is occupied: {detail}")
        }
    }
}

pub fn shortcut_screenshot_invalid(locale: AppLocale, key: &str, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("截图快捷键「{key}」格式无效：{detail}"),
        AppLocale::En => format!("Invalid screenshot shortcut \"{key}\": {detail}"),
    }
}

pub fn shortcut_toggle_main_occupied(locale: AppLocale, key: &str, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("主窗口快捷键「{key}」注册失败或已被占用：{detail}"),
        AppLocale::En => {
            format!("Main window shortcut \"{key}\" failed to register or is occupied: {detail}")
        }
    }
}

pub fn shortcut_toggle_main_invalid(locale: AppLocale, key: &str, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("主窗口快捷键「{key}」格式无效：{detail}"),
        AppLocale::En => format!("Invalid main window shortcut \"{key}\": {detail}"),
    }
}

/// 截屏与缓存相关错误
pub fn no_monitor_detected(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "未检测到可用显示器",
        AppLocale::En => "No available display detected",
    }
}

pub fn invalid_capture_size(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "截图尺寸无效",
        AppLocale::En => "Invalid screenshot dimensions",
    }
}

pub fn selection_too_small(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "框选区域过小，请重新选择",
        AppLocale::En => "Selected area is too small. Please select again",
    }
}

pub fn image_encode_failed(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("图片编码失败：{detail}"),
        AppLocale::En => format!("Failed to encode image: {detail}"),
    }
}

pub fn capture_failed_macos(locale: AppLocale, raw: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!(
            "屏幕捕获失败，请在「系统设置 → 隐私与安全性 → 屏幕录制」中允许 SnapTrans（详情：{raw}）"
        ),
        AppLocale::En => format!(
            "Screen capture failed. Please allow SnapTrans in System Settings → Privacy & Security → Screen Recording ({raw})"
        ),
    }
}

pub fn capture_failed_linux(locale: AppLocale, raw: &str) -> String {
    match locale {
        AppLocale::ZhCn => {
            format!("屏幕捕获失败，若当前为 Wayland 会话可能暂不支持直接截取（详情：{raw}）")
        }
        AppLocale::En => format!(
            "Screen capture failed. Direct capture may not be supported on Wayland sessions ({raw})"
        ),
    }
}

pub fn capture_failed_generic(locale: AppLocale, raw: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("屏幕捕获失败：{raw}"),
        AppLocale::En => format!("Screen capture failed: {raw}"),
    }
}

pub fn capture_state_lock_error(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("截图状态锁异常：{detail}"),
        AppLocale::En => format!("Capture state lock error: {detail}"),
    }
}

pub fn crop_cache_lock_error(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("裁剪缓存锁异常：{detail}"),
        AppLocale::En => format!("Crop cache lock error: {detail}"),
    }
}

pub fn no_pending_capture(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "当前没有待框选的截图",
        AppLocale::En => "No pending screenshot available",
    }
}

pub fn crop_not_found(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "未找到裁剪截图",
        AppLocale::En => "Cropped screenshot not found",
    }
}

pub fn pending_crop_not_found(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "未找到待翻译的截图",
        AppLocale::En => "No screenshot found to translate",
    }
}

#[cfg(any(target_os = "windows", target_os = "android", target_os = "ios"))]
pub fn platform_unsupported(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "当前平台不支持",
        AppLocale::En => "Not supported on this platform",
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn platform_screenshot_unsupported(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "当前平台暂不支持桌面框选截图",
        AppLocale::En => "Desktop screenshot capture is not supported on this platform",
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn platform_screenshot_translate_unsupported(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "当前平台暂不支持桌面截图翻译",
        AppLocale::En => "Desktop screenshot translation is not supported on this platform",
    }
}

pub fn no_voice_transcript(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "无有效字幕可归档",
        AppLocale::En => "No transcript available to save",
    }
}

/// 更新器错误文案
pub fn app_state_uninitialized(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "应用状态尚未初始化",
        AppLocale::En => "Application state is not initialized",
    }
}

pub fn invalid_version_format(locale: AppLocale, raw: &str, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("版本号格式无效「{raw}」：{detail}"),
        AppLocale::En => format!("Invalid version format \"{raw}\": {detail}"),
    }
}

#[cfg(any(target_os = "android", test))]
pub fn manifest_parse_failed(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("解析更新清单失败：{detail}"),
        AppLocale::En => format!("Failed to parse update manifest: {detail}"),
    }
}

#[cfg(any(target_os = "android", test))]
pub fn manifest_url_https_required(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "更新包地址必须使用 HTTPS",
        AppLocale::En => "Update package URL must use HTTPS",
    }
}

#[cfg(any(target_os = "android", test))]
pub fn manifest_checksum_invalid(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "更新清单中的校验摘要格式无效",
        AppLocale::En => "Invalid checksum format in update manifest",
    }
}

#[cfg(any(target_os = "android", test))]
pub fn read_installer_failed(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("读取安装包失败：{detail}"),
        AppLocale::En => format!("Failed to read installer package: {detail}"),
    }
}

#[cfg(any(target_os = "android", test))]
pub fn verify_installer_failed(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("校验安装包失败：{detail}"),
        AppLocale::En => format!("Failed to verify installer package: {detail}"),
    }
}

#[cfg(any(target_os = "android", test))]
pub fn installer_integrity_failed(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "安装包完整性校验失败，已清理损坏文件，请重试下载",
        AppLocale::En => {
            "Installer integrity check failed. The corrupted file has been removed; please download again"
        }
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn updater_init_failed(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("初始化更新组件失败：{detail}"),
        AppLocale::En => format!("Failed to initialize updater: {detail}"),
    }
}

#[cfg(not(target_os = "ios"))]
pub fn updater_check_failed(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("检查更新失败，请检查网络连接后重试：{detail}"),
        AppLocale::En => {
            format!("Failed to check for updates. Please check your network and try again: {detail}")
        }
    }
}

#[cfg(target_os = "android")]
pub fn updater_fetch_status(locale: AppLocale, status: u16) -> String {
    match locale {
        AppLocale::ZhCn => format!("获取更新信息失败（状态码 {status}）"),
        AppLocale::En => format!("Failed to fetch update info (HTTP {status})"),
    }
}

#[cfg(target_os = "android")]
pub fn updater_read_info_failed(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("读取更新信息失败：{detail}"),
        AppLocale::En => format!("Failed to read update info: {detail}"),
    }
}

#[cfg(target_os = "ios")]
pub fn updater_ios_store_hint(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "iOS 端请通过应用商店更新",
        AppLocale::En => "Please update SnapTrans via the App Store on iOS",
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn updater_no_installable(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "当前没有可安装的新版本",
        AppLocale::En => "No update available to install",
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn updater_failed(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("更新失败，请稍后重试：{detail}"),
        AppLocale::En => format!("Update failed. Please try again later: {detail}"),
    }
}

#[cfg(target_os = "android")]
pub fn updater_no_installable_android(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "当前没有可安装的新版本，请先检查更新",
        AppLocale::En => "No update available to install. Please check for updates first",
    }
}

#[cfg(target_os = "android")]
pub fn updater_cache_dir_failed(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("获取缓存目录失败：{detail}"),
        AppLocale::En => format!("Failed to locate cache directory: {detail}"),
    }
}

#[cfg(target_os = "android")]
pub fn updater_create_dir_failed(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("创建更新目录失败：{detail}"),
        AppLocale::En => format!("Failed to create update directory: {detail}"),
    }
}

#[cfg(target_os = "android")]
pub fn updater_download_status(locale: AppLocale, status: u16) -> String {
    match locale {
        AppLocale::ZhCn => format!("下载安装包失败（状态码 {status}）"),
        AppLocale::En => format!("Failed to download installer (HTTP {status})"),
    }
}

#[cfg(target_os = "android")]
pub fn updater_download_network(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("下载安装包失败，请检查网络连接：{detail}"),
        AppLocale::En => {
            format!("Failed to download installer. Please check your network: {detail}")
        }
    }
}

#[cfg(target_os = "android")]
pub fn updater_create_file_failed(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("创建安装包文件失败：{detail}"),
        AppLocale::En => format!("Failed to create installer file: {detail}"),
    }
}

#[cfg(target_os = "android")]
pub fn updater_download_interrupted(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("下载中断，请重试：{detail}"),
        AppLocale::En => format!("Download interrupted. Please try again: {detail}"),
    }
}

#[cfg(target_os = "android")]
pub fn updater_save_file_failed(locale: AppLocale, detail: &str) -> String {
    match locale {
        AppLocale::ZhCn => format!("保存安装包失败：{detail}"),
        AppLocale::En => format!("Failed to save installer file: {detail}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tray_close_all_pins_formats_count_by_locale() {
        assert_eq!(tray_close_all_pins(AppLocale::ZhCn, 0), "关闭全部贴图");
        assert_eq!(tray_close_all_pins(AppLocale::ZhCn, 3), "关闭全部贴图 (3)");
        assert_eq!(tray_close_all_pins(AppLocale::En, 0), "Close All Pins");
        assert_eq!(tray_close_all_pins(AppLocale::En, 2), "Close All Pins (2)");
    }

    #[test]
    fn context_menu_labels_are_localized() {
        assert_eq!(ctx_copy_block(AppLocale::ZhCn), "复制此段译文");
        assert_eq!(ctx_copy_block(AppLocale::En), "Copy This Paragraph");
        assert_eq!(ctx_peek_original(AppLocale::ZhCn, false), "查看原图");
        assert_eq!(ctx_peek_original(AppLocale::ZhCn, true), "显示译文");
        assert_eq!(ctx_switch_view(AppLocale::En, true), "Switch to Text Compare");
        assert_eq!(ctx_switch_view(AppLocale::En, false), "Back to Image Overlay");
        assert_eq!(ctx_toggle_favorite(AppLocale::ZhCn, false), "加入生词本");
        assert_eq!(ctx_toggle_favorite(AppLocale::ZhCn, true), "移出生词本");
        assert_eq!(language_label_for_menu(AppLocale::ZhCn, "ja"), "日语");
        assert_eq!(language_label_for_menu(AppLocale::En, "ja"), "Japanese");
    }
}
