//! macOS / Linux 优化版 WebView 全屏冻结框选遮罩
//!
//! 复用单个隐藏预热遮罩窗口（`"capture"`），与多贴图预热槽共享 5 分钟闲置回收机制；
//! 后续可在 macOS 上新增原生 AppKit `macos.rs` 替换本回退实现。

use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

use super::CaptureSelection;
use crate::capture::{crop_pending_capture, CropRatio, ScreenCapturer, XcapCapturer};
use crate::{i18n, pin, AppState};

/// 通知预热遮罩窗口重新拉取最新预览图的事件名
const EVENT_CAPTURE_ACTIVATE: &str = "capture:activate";

/// 拉起或复用 WebView 全屏冻结遮罩
pub fn start_capture_overlay(app: &AppHandle) -> Result<(), String> {
    let locale = crate::current_locale(app);
    let cursor_pos = app
        .cursor_position()
        .ok()
        .map(|pos| (pos.x.round() as i32, pos.y.round() as i32));

    let capturer = XcapCapturer;
    let pending = capturer.capture_at_cursor(cursor_pos, locale)?;
    let phys_x = pending.monitor_x;
    let phys_y = pending.monitor_y;
    let phys_w = pending.raw_image.width();
    let phys_h = pending.raw_image.height();
    let logical_w = pending.logical_width;
    let logical_h = pending.logical_height;

    let state = app.state::<AppState>();
    {
        let mut slot = state
            .pending_capture
            .lock()
            .map_err(|e| i18n::capture_state_lock_error(locale, &e.to_string()))?;
        *slot = Some(pending);
    }

    if let Some(win) = app.get_webview_window("capture") {
        // 复用已预热的隐藏遮罩槽，避免二次冷启动 WebView
        let _ = win.set_position(PhysicalPosition::new(phys_x, phys_y));
        let _ = win.set_size(PhysicalSize::new(phys_w, phys_h));
        let _ = app.emit_to("capture", EVENT_CAPTURE_ACTIVATE, ());
        pin::reset_idle_reclaim_timer(app);
        return Ok(());
    }

    let capture_url = format!("index.html?view=capture&lang={}", locale.as_bcp47());
    let win = WebviewWindowBuilder::new(app, "capture", WebviewUrl::App(capture_url.into()))
        .title(i18n::window_title_capture(locale))
        .position(f64::from(phys_x), f64::from(phys_y))
        .inner_size(logical_w, logical_h)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .visible(false)
        .build()
        .map_err(|e| i18n::create_capture_window_failed(locale, &e.to_string()))?;

    crate::disable_window_transitions(&win);
    let _ = win.set_position(PhysicalPosition::new(phys_x, phys_y));
    let _ = win.set_size(PhysicalSize::new(phys_w, phys_h));
    pin::reset_idle_reclaim_timer(app);

    Ok(())
}

/// 提交 WebView 框选比例区域：裁剪原图、隐藏保留遮罩槽并激活无边框翻译贴图
pub fn commit_webview_crop(app: &AppHandle, ratio: CropRatio) -> Result<(), String> {
    let locale = crate::current_locale(app);
    let state = app.state::<AppState>();
    let pending = {
        let mut guard = state
            .pending_capture
            .lock()
            .map_err(|e| i18n::capture_state_lock_error(locale, &e.to_string()))?;
        guard
            .take()
            .ok_or_else(|| i18n::no_pending_capture(locale).to_string())?
    };

    let mon_x = pending.monitor_x;
    let mon_y = pending.monitor_y;
    let sf = pending.scale_factor;
    let img_w = f64::from(pending.raw_image.width());
    let img_h = f64::from(pending.raw_image.height());

    let rx = ratio.rx.clamp(0.0, 1.0);
    let ry = ratio.ry.clamp(0.0, 1.0);
    let rw = ratio.rw.clamp(0.0, 1.0 - rx);
    let rh = ratio.rh.clamp(0.0, 1.0 - ry);

    let anchor_x = mon_x + (rx * img_w).floor() as i32;
    let anchor_y = mon_y + (ry * img_h).floor() as i32;
    let phys_w = (rw * img_w).round().max(1.0) as u32;
    let phys_h = (rh * img_h).round().max(1.0) as u32;
    let logical_w = ((rw * img_w) / sf).max(1.0);
    let logical_h = ((rh * img_h) / sf).max(1.0);

    let crop = crop_pending_capture(pending, ratio, locale)?;
    let selection = CaptureSelection {
        anchor_x,
        anchor_y,
        phys_w,
        phys_h,
        logical_w,
        logical_h,
        scale_factor: sf,
        crop,
    };

    let pin_id = pin::open_or_activate_pin(app, selection)?;

    // 若遮罩仍在显示，则隐藏待复用，等待贴图首帧呈现后再保证焦点稳定
    if let Some(cap_win) = app.get_webview_window("capture") {
        let _ = cap_win.hide();
    }
    let _ = pin_id;
    Ok(())
}

/// 取消框选：立即释放整屏缓存并将遮罩窗口隐藏以备复用
pub fn cancel_webview_capture(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut guard) = state.pending_capture.lock() {
            let _ = guard.take();
        }
    }
    if let Some(cap_win) = app.get_webview_window("capture") {
        let _ = cap_win.hide();
    }
    pin::reset_idle_reclaim_timer(app);
}

/// 销毁预热的隐藏遮罩窗口（闲置回收或应用退出时调用）
pub fn destroy_warm_capture_window(app: &AppHandle) {
    if let Some(cap_win) = app.get_webview_window("capture") {
        let _ = cap_win.hide();
        let _ = cap_win.destroy();
    }
}
