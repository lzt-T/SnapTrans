//! Snipaste 风格无边框多贴图管理器
//!
//! 维护多张并存贴图的独立裁剪缓存、最多 1 个按需创建的隐藏预热空槽（5 分钟闲置自动回收）、
//! 窗口销毁自动清理以及不受小贴图裁切的原生操作系统右键菜单。

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use snaptrans_core::AppLocale;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewUrl,
    WebviewWindowBuilder, WindowEvent,
};

use crate::capture::CroppedCapture;
use crate::capture_overlay::{destroy_warm_capture_window, CaptureSelection};
use crate::{i18n, tray, AppState};

/// 激活预热空贴图槽的前端事件名
pub const EVENT_PIN_ACTIVATE: &str = "pin:activate";

/// 向指定贴图派发原生右键菜单动作的前端事件名
pub const EVENT_PIN_MENU_ACTION: &str = "pin:menu-action";

/// 预热隐藏窗口闲置自动销毁阈值（5 分钟）
const IDLE_RECLAIM_DURATION: Duration = Duration::from_secs(300);

/// 原生右键菜单支持的目标语言代码顺序
const MENU_TARGET_LANGS: [&str; 7] = ["zh-CN", "en", "ja", "ko", "fr", "de", "es"];

/// 贴图窗口允许的最小逻辑边长
const MIN_PIN_EDGE: f64 = 24.0;

/// 单张贴图的后端隔离会话数据
pub struct PinSession {
    pub crop: CroppedCapture,
    pub scale_factor: f64,
}

/// 激活预热空槽时下发给前端的初始化载荷
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PinActivatePayload {
    pub pin_id: String,
    pub logical_w: f64,
    pub logical_h: f64,
    pub scale_factor: f64,
    pub theme: String,
    pub lang: String,
}

/// 前端右键弹出原生菜单时传入的当前状态快照
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PinContextMenuSnapshot {
    pub view_mode: String,
    pub peeking_original: bool,
    pub is_pinned: bool,
    pub is_favorite: bool,
    pub can_use_overlay: bool,
    pub has_translation: bool,
    pub has_history: bool,
    pub target_lang: String,
}

/// 原生右键菜单动作回传给前端的事件载荷
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PinMenuActionPayload {
    pub action: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub block_index: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_lang: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_pinned: Option<bool>,
}

#[derive(Default)]
struct PinManagerInner {
    pins: HashMap<String, PinSession>,
    warm_slot_label: Option<String>,
    idle_reclaim_gen: u64,
}

/// 多贴图全局状态管理器（挂载在 `AppState` 内）
pub struct PinManager {
    next_id: AtomicU64,
    inner: Mutex<PinManagerInner>,
}

impl Default for PinManager {
    fn default() -> Self {
        Self::new()
    }
}

impl PinManager {
    /// 创建空的多贴图管理器
    pub fn new() -> Self {
        Self {
            next_id: AtomicU64::new(1),
            inner: Mutex::new(PinManagerInner::default()),
        }
    }

    /// 单调递增生成唯一贴图窗口标签 `pin-<n>`
    pub fn next_pin_id(&self) -> String {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        format!("pin-{id}")
    }

    /// 注册或覆盖指定 `pin_id` 的独立裁剪会话
    pub fn insert_session(&self, pin_id: String, session: PinSession) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.pins.insert(pin_id, session);
        }
    }

    /// 移除指定 `pin_id` 并释放其图像缓存；若恰好为预热槽也一并清空
    pub fn remove_session(&self, pin_id: &str) -> bool {
        if let Ok(mut guard) = self.inner.lock() {
            let removed = guard.pins.remove(pin_id).is_some();
            if guard.warm_slot_label.as_deref() == Some(pin_id) {
                guard.warm_slot_label = None;
            }
            return removed;
        }
        false
    }

    /// 读取指定贴图的 JPEG 原始字节供前端渲染
    pub fn get_jpeg_bytes(&self, pin_id: &str) -> Option<Vec<u8>> {
        let guard = self.inner.lock().ok()?;
        guard.pins.get(pin_id).map(|s| s.crop.jpeg_bytes.clone())
    }

    /// 读取指定贴图的 JPEG Base64 供视觉模型请求
    pub fn get_jpeg_base64(&self, pin_id: &str) -> Option<String> {
        let guard = self.inner.lock().ok()?;
        guard.pins.get(pin_id).map(|s| s.crop.jpeg_base64.clone())
    }

    /// 返回当前活跃贴图数量（不含隐藏预热槽）
    pub fn active_count(&self) -> usize {
        self.inner.lock().map(|g| g.pins.len()).unwrap_or(0)
    }

    /// 返回当前所有活跃贴图 ID 列表
    pub fn active_pin_ids(&self) -> Vec<String> {
        self.inner
            .lock()
            .map(|g| g.pins.keys().cloned().collect())
            .unwrap_or_default()
    }

    /// 取出当前预热空槽标签（若存在）
    pub fn take_warm_slot(&self) -> Option<String> {
        self.inner
            .lock()
            .ok()
            .and_then(|mut g| g.warm_slot_label.take())
    }

    /// 设置预热空槽标签
    pub fn set_warm_slot(&self, label: String) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.warm_slot_label = Some(label);
        }
    }

    /// 是否已有预热空槽登记
    pub fn has_warm_slot(&self) -> bool {
        self.inner
            .lock()
            .map(|g| g.warm_slot_label.is_some())
            .unwrap_or(false)
    }

    /// 递增闲置回收代数并返回最新值
    pub fn bump_idle_gen(&self) -> u64 {
        if let Ok(mut guard) = self.inner.lock() {
            guard.idle_reclaim_gen = guard.idle_reclaim_gen.wrapping_add(1);
            return guard.idle_reclaim_gen;
        }
        0
    }

    /// 判断给定代数是否仍是最新一次闲置倒计时（防止新截图后被旧任务误回收）
    pub fn should_reclaim_warm_slot(&self, expected_gen: u64) -> bool {
        self.inner
            .lock()
            .map(|g| g.idle_reclaim_gen == expected_gen)
            .unwrap_or(false)
    }
}

/// 读取当前主题与界面语言（供建窗与预热复用）
fn read_theme_and_locale(app: &AppHandle) -> (String, AppLocale) {
    let settings = app
        .try_state::<AppState>()
        .and_then(|s| s.storage.get_settings().ok());
    let theme = settings
        .as_ref()
        .map(|st| st.theme.clone())
        .unwrap_or_else(|| "system".to_string());
    let locale = settings
        .as_ref()
        .map(|st| AppLocale::resolve(&st.language))
        .unwrap_or_else(AppLocale::detect_system);
    (theme, locale)
}

/// 双重应用物理位置与尺寸抵消跨 DPI 缩放，并补偿 Windows 无边框阴影窗口的不可见非客户区边距，保证贴图客户区 1:1 落位
fn apply_pin_physical_bounds(
    win: &tauri::WebviewWindow,
    anchor_x: i32,
    anchor_y: i32,
    phys_w: u32,
    phys_h: u32,
) {
    let min_phys = MIN_PIN_EDGE as u32;
    let pw = phys_w.max(min_phys);
    let ph = phys_h.max(min_phys);
    let _ = win.set_position(PhysicalPosition::new(anchor_x, anchor_y));
    let _ = win.set_size(PhysicalSize::new(pw, ph));
    // 目标屏 DPI 与 WM_NCCALCSIZE 生效后，计算客户区相对外框的不可见左/上阴影边框偏移并反向补偿
    let (dx, dy) = match (win.outer_position(), win.inner_position()) {
        (Ok(outer), Ok(inner)) => (inner.x - outer.x, inner.y - outer.y),
        _ => (0, 0),
    };
    let _ = win.set_position(PhysicalPosition::new(anchor_x - dx, anchor_y - dy));
    let _ = win.set_size(PhysicalSize::new(pw, ph));
}

/// 创建无边框透明贴图窗口并挂载销毁清理回调
fn build_pin_window(
    app: &AppHandle,
    pin_id: &str,
    url: String,
    locale: AppLocale,
    width: f64,
    height: f64,
    phys_bounds: Option<(i32, i32, u32, u32)>,
) -> Result<tauri::WebviewWindow, String> {
    let builder = WebviewWindowBuilder::new(app, pin_id, WebviewUrl::App(url.into()))
        .title(i18n::window_title_popup(locale))
        .inner_size(width.max(MIN_PIN_EDGE), height.max(MIN_PIN_EDGE))
        .min_inner_size(MIN_PIN_EDGE, MIN_PIN_EDGE)
        .decorations(false)
        .zoom_hotkeys_enabled(false)
        .resizable(false)
        .skip_taskbar(true)
        .shadow(true)
        .always_on_top(true)
        .visible(false);

    // Windows 上配合原生 WS_EX_LAYERED 整窗透明度使用不透明底色，彻底避免透明帧 + CSS opacity 灰块伪影
    #[cfg(target_os = "windows")]
    let builder = builder
        .transparent(false)
        .background_color(tauri::window::Color(11, 11, 13, 255));
    #[cfg(not(target_os = "windows"))]
    let builder = builder.transparent(true);

    let win = builder
        .build()
        .map_err(|e| i18n::create_pin_window_failed(locale, &e.to_string()))?;

    crate::disable_window_transitions(&win);

    if let Some((x, y, pw, ph)) = phys_bounds {
        apply_pin_physical_bounds(&win, x, y, pw, ph);
    } else {
        let _ = win.set_size(LogicalSize::new(
            width.max(MIN_PIN_EDGE),
            height.max(MIN_PIN_EDGE),
        ));
    }

    let app_for_event = app.clone();
    let id_for_event = pin_id.to_string();
    win.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            if let Some(state) = app_for_event.try_state::<AppState>() {
                state.pin_manager.remove_session(&id_for_event);
            }
            tray::refresh_close_all_pins(&app_for_event);
        }
    });

    Ok(win)
}

/// 在选区精确物理位置与尺寸处创建或复用预热槽弹出无边框翻译贴图
pub fn open_or_activate_pin(
    app: &AppHandle,
    selection: CaptureSelection,
) -> Result<String, String> {
    let (theme, locale) = read_theme_and_locale(app);
    let logical_w = selection.logical_w.max(MIN_PIN_EDGE);
    let logical_h = selection.logical_h.max(MIN_PIN_EDGE);
    let session = PinSession {
        crop: selection.crop,
        scale_factor: selection.scale_factor,
    };

    let state = app.state::<AppState>();
    let reused_label = state.pin_manager.take_warm_slot();

    let pin_id = if let Some(warm_id) = reused_label {
        if let Some(win) = app.get_webview_window(&warm_id) {
            // 命中预热空槽：原地写入会话、按物理矩形跨屏定位并下发激活事件
            state.pin_manager.insert_session(warm_id.clone(), session);
            apply_pin_physical_bounds(
                &win,
                selection.anchor_x,
                selection.anchor_y,
                selection.phys_w,
                selection.phys_h,
            );
            let _ = set_pin_opacity(app, &warm_id, 1.0);
            let _ = win.set_always_on_top(true);
            let payload = PinActivatePayload {
                pin_id: warm_id.clone(),
                logical_w,
                logical_h,
                scale_factor: selection.scale_factor,
                theme: theme.clone(),
                lang: locale.as_bcp47().to_string(),
            };
            let _ = app.emit_to(&warm_id, EVENT_PIN_ACTIVATE, payload);
            warm_id
        } else {
            create_cold_pin(
                app,
                &theme,
                locale,
                logical_w,
                logical_h,
                selection.anchor_x,
                selection.anchor_y,
                selection.phys_w,
                selection.phys_h,
                session,
            )?
        }
    } else {
        create_cold_pin(
            app,
            &theme,
            locale,
            logical_w,
            logical_h,
            selection.anchor_x,
            selection.anchor_y,
            selection.phys_w,
            selection.phys_h,
            session,
        )?
    };

    tray::refresh_close_all_pins(app);
    spawn_warm_pin_slot(app.clone());
    reset_idle_reclaim_timer(app);

    Ok(pin_id)
}

/// 首次触发或预热槽已回收时，直接新建指定物理坐标与尺寸的贴图窗口
#[allow(clippy::too_many_arguments)]
fn create_cold_pin(
    app: &AppHandle,
    theme: &str,
    locale: AppLocale,
    logical_w: f64,
    logical_h: f64,
    anchor_x: i32,
    anchor_y: i32,
    phys_w: u32,
    phys_h: u32,
    session: PinSession,
) -> Result<String, String> {
    let state = app.state::<AppState>();
    let pin_id = state.pin_manager.next_pin_id();
    state.pin_manager.insert_session(pin_id.clone(), session);

    let url = format!(
        "index.html?view=pin&pinId={pin_id}&theme={theme}&lang={}",
        locale.as_bcp47()
    );
    if let Err(err) = build_pin_window(
        app,
        &pin_id,
        url,
        locale,
        logical_w,
        logical_h,
        Some((anchor_x, anchor_y, phys_w, phys_h)),
    ) {
        state.pin_manager.remove_session(&pin_id);
        return Err(err);
    }
    Ok(pin_id)
}

/// 异步预热最多 1 个隐藏贴图空槽，加速下一次松手弹出
fn spawn_warm_pin_slot(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let Some(state) = app.try_state::<AppState>() else {
            return;
        };
        if state.is_quitting.load(Ordering::SeqCst) || state.pin_manager.has_warm_slot() {
            return;
        }
        let warm_id = state.pin_manager.next_pin_id();
        state.pin_manager.set_warm_slot(warm_id.clone());

        let (theme, locale) = read_theme_and_locale(&app);
        let url = format!(
            "index.html?view=pin&warm=1&theme={theme}&lang={}",
            locale.as_bcp47()
        );
        if let Err(err) = build_pin_window(&app, &warm_id, url, locale, 200.0, 100.0, None) {
            eprintln!("[SnapTrans] 预热贴图槽创建失败: {err}");
            state.pin_manager.remove_session(&warm_id);
        }
    });
}

/// 重置 5 分钟闲置回收定时器；到期后若无新截图则销毁隐藏预热槽释放内存
pub fn reset_idle_reclaim_timer(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let expected_gen = state.pin_manager.bump_idle_gen();
    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(IDLE_RECLAIM_DURATION).await;
        let should_reclaim = app_clone
            .try_state::<AppState>()
            .map(|s| s.pin_manager.should_reclaim_warm_slot(expected_gen))
            .unwrap_or(false);
        if !should_reclaim {
            return;
        }
        if let Some(state) = app_clone.try_state::<AppState>() {
            if let Some(warm_id) = state.pin_manager.take_warm_slot() {
                if let Some(win) = app_clone.get_webview_window(&warm_id) {
                    let _ = win.hide();
                    let _ = win.destroy();
                }
            }
        }
        destroy_warm_capture_window(&app_clone);
    });
}

/// 显示并聚焦指定贴图窗口（在非 Windows 端顺带隐藏仍显示的遮罩）
pub fn present_pin_window(app: &AppHandle, pin_id: &str) {
    if let Some(win) = app.get_webview_window(pin_id) {
        let _ = win.show();
        let _ = win.set_focus();
    }
    #[cfg(not(target_os = "windows"))]
    {
        if let Some(cap_win) = app.get_webview_window("capture") {
            let _ = cap_win.hide();
        }
    }
}

/// 设置贴图整窗透明度（0.3–1.0）；返回 `true` 表示已由平台原生层处理，前端无需再叠加 CSS opacity
pub fn set_pin_opacity(app: &AppHandle, pin_id: &str, opacity: f64) -> Result<bool, String> {
    let clamped = opacity.clamp(0.3, 1.0);
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetWindowLongW, SetLayeredWindowAttributes, SetWindowLongW, GWL_EXSTYLE, LWA_ALPHA,
            WS_EX_LAYERED,
        };
        let Some(win) = app.get_webview_window(pin_id) else {
            return Ok(true);
        };
        if let Ok(hwnd) = win.hwnd() {
            let raw_hwnd = hwnd.0 as windows_sys::Win32::Foundation::HWND;
            let alpha = (clamped * 255.0).round().clamp(1.0, 255.0) as u8;
            unsafe {
                let ex_style = GetWindowLongW(raw_hwnd, GWL_EXSTYLE);
                if (ex_style & (WS_EX_LAYERED as i32)) == 0 {
                    SetWindowLongW(raw_hwnd, GWL_EXSTYLE, ex_style | (WS_EX_LAYERED as i32));
                }
                SetLayeredWindowAttributes(raw_hwnd, 0, alpha, LWA_ALPHA);
            }
        }
        return Ok(true);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, pin_id, clamped);
        Ok(false)
    }
}

/// 按显示器工作区夹紧后的逻辑尺寸调整贴图大小（滚轮缩放使用）
pub fn resize_pin_window(app: &AppHandle, pin_id: &str, width: f64, height: f64) -> Result<(), String> {
    let Some(win) = app.get_webview_window(pin_id) else {
        return Ok(());
    };
    let (max_w, max_h) = current_monitor_logical_size(&win).unwrap_or((1920.0, 1080.0));
    let clamped_w = width.clamp(MIN_PIN_EDGE, (max_w - 24.0).max(MIN_PIN_EDGE));
    let clamped_h = height.clamp(MIN_PIN_EDGE, (max_h - 24.0).max(MIN_PIN_EDGE));
    let _ = win.set_size(LogicalSize::new(clamped_w, clamped_h));
    Ok(())
}

/// 调整贴图物理位置与逻辑尺寸（用于文本对照/异常态自动展开及跨屏混合 DPI 精确恢复）
pub fn set_pin_geometry(
    app: &AppHandle,
    pin_id: &str,
    x: Option<f64>,
    y: Option<f64>,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let Some(win) = app.get_webview_window(pin_id) else {
        return Ok(());
    };
    let mut target_w = width.max(MIN_PIN_EDGE);
    let mut target_h = height.max(MIN_PIN_EDGE);
    let mut target_phys_pos: Option<(i32, i32)> = None;

    if let Ok(Some(monitor)) = win.current_monitor() {
        let sf = monitor.scale_factor();
        let mon_pos = monitor.position();
        let mon_size = monitor.size();
        let mon_lw = f64::from(mon_size.width) / sf;
        let mon_lh = f64::from(mon_size.height) / sf;

        target_w = target_w.min((mon_lw - 24.0).max(MIN_PIN_EDGE));
        target_h = target_h.min((mon_lh - 48.0).max(MIN_PIN_EDGE));

        let target_pw = (target_w * sf).round() as i32;
        let target_ph = (target_h * sf).round() as i32;
        let cur_phys = win
            .outer_position()
            .ok()
            .map(|p| (p.x, p.y))
            .unwrap_or((mon_pos.x, mon_pos.y));
        let desired_px = x.map(|v| v.round() as i32).unwrap_or(cur_phys.0);
        let desired_py = y.map(|v| v.round() as i32).unwrap_or(cur_phys.1);
        let min_px = mon_pos.x + 4;
        let min_py = mon_pos.y + 4;
        let max_px = (mon_pos.x + mon_size.width as i32 - target_pw - 4).max(min_px);
        let max_py = (mon_pos.y + mon_size.height as i32 - target_ph - 4).max(min_py);
        target_phys_pos = Some((desired_px.clamp(min_px, max_px), desired_py.clamp(min_py, max_py)));
    } else if let (Some(px), Some(py)) = (x, y) {
        target_phys_pos = Some((px.round() as i32, py.round() as i32));
    }

    let _ = win.set_size(LogicalSize::new(target_w, target_h));
    if let Some((px, py)) = target_phys_pos {
        let _ = win.set_position(PhysicalPosition::new(px, py));
    }
    Ok(())
}

/// 读取窗口当前所在显示器的逻辑宽高
fn current_monitor_logical_size(win: &tauri::WebviewWindow) -> Option<(f64, f64)> {
    let monitor = win.current_monitor().ok()??;
    let sf = monitor.scale_factor();
    let size = monitor.size();
    Some((f64::from(size.width) / sf, f64::from(size.height) / sf))
}

/// 关闭指定贴图并释放其独立缓存
pub fn close_pin_window(app: &AppHandle, pin_id: &str) {
    if let Some(state) = app.try_state::<AppState>() {
        state.pin_manager.remove_session(pin_id);
    }
    if let Some(win) = app.get_webview_window(pin_id) {
        let _ = win.hide();
        let _ = win.close();
    }
    tray::refresh_close_all_pins(app);
}

/// 关闭当前全部活跃贴图并刷新托盘状态（保留预热槽以备后续快速截图）
pub fn close_all_active_pins(app: &AppHandle) {
    let ids = app
        .try_state::<AppState>()
        .map(|s| s.pin_manager.active_pin_ids())
        .unwrap_or_default();
    for pin_id in ids {
        close_pin_window(app, &pin_id);
    }
    tray::refresh_close_all_pins(app);
}

/// 应用退出时彻底销毁全部活跃贴图与隐藏预热槽
pub fn destroy_all_pins_and_warm_slots(app: &AppHandle) {
    close_all_active_pins(app);
    if let Some(state) = app.try_state::<AppState>() {
        if let Some(warm_id) = state.pin_manager.take_warm_slot() {
            if let Some(win) = app.get_webview_window(&warm_id) {
                let _ = win.hide();
                let _ = win.destroy();
            }
        }
    }
    destroy_warm_capture_window(app);
}

/// 弹出不受小贴图边界裁剪的原生操作系统右键菜单
pub fn show_pin_context_menu(
    app: &AppHandle,
    pin_id: &str,
    hit_block_index: Option<usize>,
    snapshot: PinContextMenuSnapshot,
) -> Result<(), String> {
    let Some(win) = app.get_webview_window(pin_id) else {
        return Ok(());
    };
    let locale = crate::current_locale(app);
    let menu = Menu::new(app).map_err(|e| e.to_string())?;

    if let Some(idx) = hit_block_index {
        if snapshot.has_translation {
            let item = MenuItem::with_id(
                app,
                format!("pin_ctx|{pin_id}|copy_block|{idx}"),
                i18n::ctx_copy_block(locale),
                true,
                None::<&str>,
            )
            .map_err(|e| e.to_string())?;
            menu.append(&item).map_err(|e| e.to_string())?;
        }
    }

    let copy_all = MenuItem::with_id(
        app,
        format!("pin_ctx|{pin_id}|copy_all"),
        i18n::ctx_copy_all(locale),
        snapshot.has_translation,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    menu.append(&copy_all).map_err(|e| e.to_string())?;

    let is_overlay = snapshot.view_mode == "overlay";
    let peek_item = MenuItem::with_id(
        app,
        format!("pin_ctx|{pin_id}|toggle_peek"),
        i18n::ctx_peek_original(locale, snapshot.peeking_original),
        snapshot.can_use_overlay && is_overlay,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    menu.append(&peek_item).map_err(|e| e.to_string())?;

    let switch_view = MenuItem::with_id(
        app,
        format!("pin_ctx|{pin_id}|switch_view"),
        i18n::ctx_switch_view(locale, is_overlay),
        snapshot.has_translation && (is_overlay || snapshot.can_use_overlay),
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    menu.append(&switch_view).map_err(|e| e.to_string())?;

    let lang_submenu = Submenu::new(app, i18n::ctx_target_language(locale), true)
        .map_err(|e| e.to_string())?;
    for code in MENU_TARGET_LANGS {
        let lang_item = CheckMenuItem::with_id(
            app,
            format!("pin_ctx|{pin_id}|lang|{code}"),
            i18n::language_label_for_menu(locale, code),
            true,
            code == snapshot.target_lang,
            None::<&str>,
        )
        .map_err(|e| e.to_string())?;
        lang_submenu.append(&lang_item).map_err(|e| e.to_string())?;
    }
    menu.append(&lang_submenu).map_err(|e| e.to_string())?;

    let fav_item = MenuItem::with_id(
        app,
        format!("pin_ctx|{pin_id}|toggle_favorite"),
        i18n::ctx_toggle_favorite(locale, snapshot.is_favorite),
        snapshot.has_history,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    menu.append(&fav_item).map_err(|e| e.to_string())?;

    let top_item = CheckMenuItem::with_id(
        app,
        format!("pin_ctx|{pin_id}|toggle_topmost|{}", if snapshot.is_pinned { 1 } else { 0 }),
        i18n::ctx_always_on_top(locale),
        true,
        snapshot.is_pinned,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    menu.append(&top_item).map_err(|e| e.to_string())?;

    let sep = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    menu.append(&sep).map_err(|e| e.to_string())?;

    let close_one = MenuItem::with_id(
        app,
        format!("pin_ctx|{pin_id}|close_pin"),
        i18n::ctx_close_pin(locale),
        true,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    menu.append(&close_one).map_err(|e| e.to_string())?;

    let close_all = MenuItem::with_id(
        app,
        format!("pin_ctx|{pin_id}|close_all"),
        i18n::ctx_close_all_pins(locale),
        true,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    menu.append(&close_all).map_err(|e| e.to_string())?;

    win.popup_menu(&menu).map_err(|e| e.to_string())?;
    Ok(())
}

/// 统一处理贴图原生右键菜单点击事件（由 `app.on_menu_event` 分发）
pub fn handle_context_menu_event(app: &AppHandle, menu_id: &str) -> bool {
    let mut parts = menu_id.split('|');
    if parts.next() != Some("pin_ctx") {
        return false;
    }
    let Some(pin_id) = parts.next() else {
        return true;
    };
    let Some(action) = parts.next() else {
        return true;
    };

    match action {
        "close_pin" => {
            close_pin_window(app, pin_id);
        }
        "close_all" => {
            close_all_active_pins(app);
        }
        "toggle_topmost" => {
            let currently_pinned = parts.next() == Some("1");
            let next_pinned = !currently_pinned;
            if let Some(win) = app.get_webview_window(pin_id) {
                let _ = win.set_always_on_top(next_pinned);
            }
            let _ = app.emit_to(
                pin_id,
                EVENT_PIN_MENU_ACTION,
                PinMenuActionPayload {
                    action: "sync_topmost".to_string(),
                    block_index: None,
                    target_lang: None,
                    is_pinned: Some(next_pinned),
                },
            );
        }
        "copy_block" => {
            let block_index = parts.next().and_then(|s| s.parse::<usize>().ok());
            let _ = app.emit_to(
                pin_id,
                EVENT_PIN_MENU_ACTION,
                PinMenuActionPayload {
                    action: "copy_block".to_string(),
                    block_index,
                    target_lang: None,
                    is_pinned: None,
                },
            );
        }
        "lang" => {
            if let Some(code) = parts.next() {
                let _ = app.emit_to(
                    pin_id,
                    EVENT_PIN_MENU_ACTION,
                    PinMenuActionPayload {
                        action: "change_lang".to_string(),
                        block_index: None,
                        target_lang: Some(code.to_string()),
                        is_pinned: None,
                    },
                );
            }
        }
        other @ ("copy_all" | "toggle_peek" | "switch_view" | "toggle_favorite") => {
            let _ = app.emit_to(
                pin_id,
                EVENT_PIN_MENU_ACTION,
                PinMenuActionPayload {
                    action: other.to_string(),
                    block_index: None,
                    target_lang: None,
                    is_pinned: None,
                },
            );
        }
        _ => {}
    }

    true
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dummy_session(tag: u8) -> PinSession {
        PinSession {
            crop: CroppedCapture {
                jpeg_bytes: vec![tag, 1, 2],
                jpeg_base64: format!("b64-{tag}"),
                width: 100,
                height: 60,
            },
            scale_factor: 1.0,
        }
    }

    #[test]
    fn pin_ids_increment_monotonically() {
        let mgr = PinManager::new();
        assert_eq!(mgr.next_pin_id(), "pin-1");
        assert_eq!(mgr.next_pin_id(), "pin-2");
        assert_eq!(mgr.next_pin_id(), "pin-3");
    }

    #[test]
    fn multiple_pin_sessions_are_isolated_and_cleaned_independently() {
        let mgr = PinManager::new();
        mgr.insert_session("pin-1".to_string(), dummy_session(1));
        mgr.insert_session("pin-2".to_string(), dummy_session(2));
        mgr.set_warm_slot("pin-3".to_string());

        // 活跃计数不应包含尚未激活的预热空槽
        assert_eq!(mgr.active_count(), 2);
        assert_eq!(mgr.get_jpeg_bytes("pin-1"), Some(vec![1, 1, 2]));
        assert_eq!(mgr.get_jpeg_bytes("pin-2"), Some(vec![2, 1, 2]));

        assert!(mgr.remove_session("pin-1"));
        assert_eq!(mgr.active_count(), 1);
        assert_eq!(mgr.get_jpeg_bytes("pin-1"), None);
        assert_eq!(mgr.get_jpeg_base64("pin-2"), Some("b64-2".to_string()));
        assert!(mgr.has_warm_slot());

        // 销毁预热槽标签时应自动清空登记
        mgr.remove_session("pin-3");
        assert!(!mgr.has_warm_slot());
    }

    #[test]
    fn idle_reclaim_generation_prevents_stale_cleanup() {
        let mgr = PinManager::new();
        let g1 = mgr.bump_idle_gen();
        assert!(mgr.should_reclaim_warm_slot(g1));

        let g2 = mgr.bump_idle_gen();
        assert!(!mgr.should_reclaim_warm_slot(g1));
        assert!(mgr.should_reclaim_warm_slot(g2));
    }
}
