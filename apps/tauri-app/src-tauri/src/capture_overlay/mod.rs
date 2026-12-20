//! 跨平台全屏截屏框选遮罩抽象
//!
//! Windows 端使用原生 Win32 双缓冲遮罩实现约 15–30ms 瞬时冻结；
//! macOS / Linux 端使用优化后的 WebView 遮罩并支持隐藏预热槽复用，
//! 后续可在 macOS 实机验证时在此模块下新增 `macos.rs`（`NSPanel` + `CoreGraphics`）无缝替换。

use tauri::AppHandle;

use crate::capture::CroppedCapture;

#[cfg(target_os = "windows")]
mod windows;
#[cfg(not(target_os = "windows"))]
mod webview;

/// 有效框选的最小逻辑像素阈值（宽高均须达到该值，否则视为取消）
pub const MIN_SELECTION_LOGICAL_PX: f64 = 12.0;

/// 一次有效框选完成后回传给多贴图管理器的统一结果
pub struct CaptureSelection {
    /// 选区左上角物理桌面坐标 X
    pub anchor_x: i32,
    /// 选区左上角物理桌面坐标 Y
    pub anchor_y: i32,
    /// 选区物理像素宽度（用于跨屏混合 DPI 精准落位）
    pub phys_w: u32,
    /// 选区物理像素高度（用于跨屏混合 DPI 精准落位）
    pub phys_h: u32,
    /// 选区逻辑宽度
    pub logical_w: f64,
    /// 选区逻辑高度
    pub logical_h: f64,
    /// 所在显示器的 DPI 缩放系数
    pub scale_factor: f64,
    /// 裁剪并压缩后的截图数据
    pub crop: CroppedCapture,
}

/// 触发当前平台的全屏冻结框选遮罩
pub fn start_capture_overlay(app: &AppHandle) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        windows::start_capture_overlay(app)
    }
    #[cfg(not(target_os = "windows"))]
    {
        webview::start_capture_overlay(app)
    }
}

/// 非 Windows 平台：提交 WebView 遮罩选区并激活翻译贴图
#[cfg(not(target_os = "windows"))]
pub fn commit_webview_crop(
    app: &AppHandle,
    ratio: crate::capture::CropRatio,
) -> Result<(), String> {
    webview::commit_webview_crop(app, ratio)
}

/// 非 Windows 平台：取消 WebView 遮罩并释放整屏缓存（保留预热槽隐藏待命）
#[cfg(not(target_os = "windows"))]
pub fn cancel_webview_capture(app: &AppHandle) {
    webview::cancel_webview_capture(app);
}

/// 清理预热隐藏的遮罩窗口（供闲置回收与进程退出调用）
pub fn destroy_warm_capture_window(app: &AppHandle) {
    #[cfg(not(target_os = "windows"))]
    {
        webview::destroy_warm_capture_window(app);
    }
    #[cfg(target_os = "windows")]
    {
        let _ = app;
    }
}
