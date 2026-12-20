#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod capture;
mod i18n;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod tray;
mod updater;

use std::fs;
use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::sync::Mutex;
use std::time::Duration;

use snaptrans_core::i18n::messages as core_messages;
use snaptrans_core::{
    join_blocks_text, resolve_translate_mode, AppLocale, AppSettings, GeminiLiveTranslator,
    GeminiScreenshotTranslator, GeminiTranslator, HistoryRecord, ScreenshotTranslateRequest,
    ScreenshotTranslateResult, ScreenshotTranslator, Storage, TranslateMode, TranslateRequest,
    TranslateStreamEvent, VoiceSessionHandle, VoiceTranslateConfig, VoiceTranslateEvent,
    DEFAULT_LIVE_TRANSLATE_MODEL,
};
use tauri::ipc::{Channel, InvokeBody, Request, Response};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WebviewUrl, WebviewWindowBuilder};

#[cfg(not(any(target_os = "android", target_os = "ios")))]
use capture::{crop_pending_capture, CropRatio, CroppedCapture, PendingCapture, ScreenCapturer, XcapCapturer};

/// 移动端占位裁剪比例类型（桌面截图命令在移动端仅返回不支持错误）
#[cfg(any(target_os = "android", target_os = "ios"))]
#[derive(serde::Deserialize)]
struct CropRatio {
    _rx: Option<f64>,
    _ry: Option<f64>,
    _rw: Option<f64>,
    _rh: Option<f64>,
}

/// 界面语言变更广播事件名称（用于多窗口实时同步）
pub const EVENT_SETTINGS_LANGUAGE_CHANGED: &str = "settings:language-changed";

/// 应用共享运行时状态，集中管理存储、HTTP 连接池、截图缓存、活跃语音会话、更新状态与退出标记
pub struct AppState {
    pub storage: Storage,
    pub http_client: reqwest::Client,
    pub is_quitting: AtomicBool,
    pub active_voice: tokio::sync::Mutex<Option<VoiceSessionHandle>>,
    pub updater: updater::UpdaterManager,
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    pub tray_menu_items: Mutex<Option<tray::TrayMenuItems>>,
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    pub pending_capture: Mutex<Option<PendingCapture>>,
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    pub last_crop: Mutex<Option<CroppedCapture>>,
}

/// 从 `AppState` 读取当前生效的界面语言
fn locale_from_state(state: &AppState) -> AppLocale {
    state
        .storage
        .get_settings()
        .map(|s| AppLocale::resolve(&s.language))
        .unwrap_or_else(|_| AppLocale::detect_system())
}

/// 从 `AppHandle` 读取当前生效的界面语言
pub(crate) fn current_locale(app: &AppHandle) -> AppLocale {
    app.try_state::<AppState>()
        .map(|s| locale_from_state(&s))
        .unwrap_or_else(AppLocale::detect_system)
}

/// 桌面端退出前统一清理：停止活跃语音会话、注销全局快捷键并解除驻留退出拦截
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn prepare_for_quit(app: &AppHandle) {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;

    if let Some(state) = app.try_state::<AppState>() {
        state.is_quitting.store(true, Ordering::SeqCst);
        if let Ok(mut guard) = state.active_voice.try_lock() {
            if let Some(handle) = guard.take() {
                handle.stop_nonblocking();
            }
        }
    }
    let _ = app.global_shortcut().unregister_all();
}

/// 发起词句流式翻译，通过 Tauri Channel 实时推送状态与增量文本
#[tauri::command]
async fn translate_stream(
    request: TranslateRequest,
    on_event: Channel<TranslateStreamEvent>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let settings = state
        .storage
        .get_settings()
        .map_err(|e| e.localized(AppLocale::detect_system()))?;
    let locale = AppLocale::resolve(&settings.language);
    let api_key = settings.gemini_api_key.trim().to_string();
    if api_key.is_empty() {
        let message = core_messages::missing_api_key(locale).to_string();
        let _ = on_event.send(TranslateStreamEvent::Error {
            message: message.clone(),
        });
        return Err(message);
    }

    let trimmed_text = request.text.trim().to_string();
    if trimmed_text.is_empty() {
        let message = core_messages::empty_translate_input(locale).to_string();
        let _ = on_event.send(TranslateStreamEvent::Error {
            message: message.clone(),
        });
        return Err(message);
    }

    let resolved_mode = resolve_translate_mode(&trimmed_text, request.mode);
    let _ = on_event.send(TranslateStreamEvent::Started { resolved_mode });

    let translator = GeminiTranslator::new(state.http_client.clone());
    let model = settings.gemini_model.clone();

    let result = translator
        .translate_stream(
            &api_key,
            &model,
            &trimmed_text,
            &request.source_lang,
            &request.target_lang,
            resolved_mode,
            locale,
            |delta| {
                let _ = on_event.send(TranslateStreamEvent::Delta { text: delta });
            },
        )
        .await;

    match result {
        Ok(full_text) => {
            let (history_id, is_favorite) = state
                .storage
                .upsert_history(
                    &trimmed_text,
                    &full_text,
                    &request.source_lang,
                    &request.target_lang,
                    resolved_mode,
                    &model,
                )
                .map_err(|e| e.localized(locale))?;

            let _ = on_event.send(TranslateStreamEvent::Completed {
                full_text,
                history_id,
                is_favorite,
            });
            Ok(())
        }
        Err(err) => {
            let message = err.localized(locale);
            let _ = on_event.send(TranslateStreamEvent::Error {
                message: message.clone(),
            });
            Err(message)
        }
    }
}

/// 读取当前应用设置
#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    state
        .storage
        .get_settings()
        .map_err(|e| e.localized(AppLocale::detect_system()))
}

/// 保存应用设置、同步刷新桌面托盘与窗口标题并广播语言变更事件
#[tauri::command]
fn save_settings(
    settings: AppSettings,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    let locale = AppLocale::resolve(&settings.language);
    state
        .storage
        .save_settings(&settings)
        .map_err(|e| e.localized(locale))?;

    let _ = app.emit(EVENT_SETTINGS_LANGUAGE_CHANGED, locale.as_bcp47());

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        tray::refresh_tray_labels(&app, locale);
        if let Some(win) = app.get_webview_window("capture") {
            let _ = win.set_title(i18n::window_title_capture(locale));
        }
        if let Some(win) = app.get_webview_window("popup") {
            let _ = win.set_title(i18n::window_title_popup(locale));
        }
        let warnings = tray::register_shortcuts(
            &app,
            &settings.shortcut_screenshot,
            &settings.shortcut_toggle_main,
            locale,
        );
        return Ok(warnings);
    }

    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        Ok(Vec::new())
    }
}

/// 打开或聚焦主窗口（异步派发避免在 Windows 主线程重建 WebView2 死锁）
#[tauri::command]
async fn open_main_window(app: AppHandle) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        return tray::open_or_focus_main_window(&app);
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        Ok(())
    }
}

/// 查询翻译历史或生词本列表
#[tauri::command]
fn list_history(
    keyword: Option<String>,
    only_favorites: bool,
    limit: Option<usize>,
    state: State<'_, AppState>,
) -> Result<Vec<HistoryRecord>, String> {
    let locale = locale_from_state(&state);
    state
        .storage
        .list_history(keyword.as_deref(), only_favorites, limit.unwrap_or(100))
        .map_err(|e| e.localized(locale))
}

/// 切换历史记录收藏状态
#[tauri::command]
fn toggle_favorite(id: i64, state: State<'_, AppState>) -> Result<bool, String> {
    let locale = locale_from_state(&state);
    state
        .storage
        .toggle_favorite(id)
        .map_err(|e| e.localized(locale))
}

/// 删除单条历史记录
#[tauri::command]
fn delete_history(id: i64, state: State<'_, AppState>) -> Result<(), String> {
    let locale = locale_from_state(&state);
    state
        .storage
        .delete_history(id)
        .map_err(|e| e.localized(locale))
}

/// 清空历史记录，可选择保留已收藏生词
#[tauri::command]
fn clear_history(keep_favorites: bool, state: State<'_, AppState>) -> Result<(), String> {
    let locale = locale_from_state(&state);
    state
        .storage
        .clear_history(keep_favorites)
        .map_err(|e| e.localized(locale))
}

/// 禁用 Windows DWM 窗口打开放大/关闭缩小系统动画，避免全屏遮罩出现缩放重影跳动
#[cfg(target_os = "windows")]
fn disable_window_transitions(win: &tauri::WebviewWindow) {
    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmSetWindowAttribute(
            hwnd: isize,
            dw_attribute: u32,
            pv_attribute: *const std::ffi::c_void,
            cb_attribute: u32,
        ) -> i32;
    }

    const DWMWA_TRANSITIONS_FORCEDISABLED: u32 = 3;
    if let Ok(hwnd) = win.hwnd() {
        let disabled: i32 = 1;
        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd.0 as isize,
                DWMWA_TRANSITIONS_FORCEDISABLED,
                &disabled as *const i32 as *const std::ffi::c_void,
                std::mem::size_of::<i32>() as u32,
            );
        }
    }
}

#[cfg(all(not(target_os = "windows"), not(any(target_os = "android", target_os = "ios"))))]
fn disable_window_transitions(_win: &tauri::WebviewWindow) {}

/// 触发桌面端截图捕获并拉起全屏冻结框选遮罩
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn start_screenshot_capture(app: &AppHandle) -> Result<(), String> {
    let locale = current_locale(app);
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

    if let Some(old_capture) = app.get_webview_window("capture") {
        let _ = old_capture.hide();
        let _ = old_capture.close();
    }

    // 先以透明隐藏态创建遮罩窗，禁用 DWM 动画并按物理像素 1:1 对齐真实显示器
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

    disable_window_transitions(&win);
    let _ = win.set_position(tauri::PhysicalPosition::new(phys_x, phys_y));
    let _ = win.set_size(tauri::PhysicalSize::new(phys_w, phys_h));

    Ok(())
}

/// 桌面端创建或更新独立紧凑截图翻译浮窗（必须在非主线程调用）
#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn open_popup_window(
    app: &AppHandle,
    anchor_x: f64,
    anchor_y: f64,
    crop_w: u32,
    crop_h: u32,
) -> Result<(), String> {
    if let Some(old_popup) = app.get_webview_window("popup") {
        let _ = old_popup.close();
    }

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

    let popup_bg = match theme.as_str() {
        "light" => tauri::window::Color(250, 250, 249, 255),
        _ => tauri::window::Color(9, 9, 11, 255),
    };

    let win_w = (f64::from(crop_w) + 32.0).clamp(440.0, 720.0);
    let win_h = (f64::from(crop_h) + 110.0).clamp(320.0, 620.0);

    let popup_url = format!("index.html?view=popup&theme={theme}&lang={}", locale.as_bcp47());
    let mut builder = WebviewWindowBuilder::new(app, "popup", WebviewUrl::App(popup_url.into()))
        .title(i18n::window_title_popup(locale))
        .inner_size(win_w, win_h)
        .min_inner_size(340.0, 240.0)
        .decorations(false)
        .background_color(popup_bg)
        .always_on_top(true);

    if anchor_x <= 0.0 && anchor_y <= 0.0 {
        builder = builder.center();
    } else {
        builder = builder.position(anchor_x.max(0.0), anchor_y.max(0.0));
    }

    // 先以隐藏态创建浮窗并禁用 DWM 系统动画，避免与 CSS 动效叠加重影
    let win = builder
        .visible(false)
        .build()
        .map_err(|e| i18n::create_popup_window_failed(locale, &e.to_string()))?;

    disable_window_transitions(&win);

    Ok(())
}

/// 供主窗口按钮手动触发截图翻译
#[tauri::command]
async fn trigger_screenshot(app: AppHandle) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        return start_screenshot_capture(&app);
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let locale = current_locale(&app);
        Err(i18n::platform_screenshot_unsupported(locale).to_string())
    }
}

/// 返回冻结遮罩使用的轻量 JPEG 预览字节（避免 base64 膨胀）
#[tauri::command]
fn get_capture_preview(state: State<'_, AppState>) -> Result<Response, String> {
    let locale = locale_from_state(&state);
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let guard = state
            .pending_capture
            .lock()
            .map_err(|e| i18n::capture_state_lock_error(locale, &e.to_string()))?;
        let pending = guard
            .as_ref()
            .ok_or_else(|| i18n::no_pending_capture(locale).to_string())?;
        return Ok(Response::new(pending.preview_jpeg.clone()));
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        Err(i18n::platform_unsupported(locale).to_string())
    }
}

/// 提交比例选区：裁剪原始无损图、释放整屏缓存，并异步销毁遮罩窗、打开结果浮窗
#[tauri::command]
async fn commit_capture_crop(
    ratio: CropRatio,
    anchor_x: f64,
    anchor_y: f64,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let locale = locale_from_state(&state);
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let pending = {
            let mut guard = state
                .pending_capture
                .lock()
                .map_err(|e| i18n::capture_state_lock_error(locale, &e.to_string()))?;
            guard
                .take()
                .ok_or_else(|| i18n::no_pending_capture(locale).to_string())?
        };

        let cropped = crop_pending_capture(pending, ratio, locale)?;
        let crop_w = cropped.width;
        let crop_h = cropped.height;

        {
            let mut crop_guard = state
                .last_crop
                .lock()
                .map_err(|e| i18n::crop_cache_lock_error(locale, &e.to_string()))?;
            *crop_guard = Some(cropped);
        }

        // 先保持遮罩窗冻结定格，后台创建隐藏浮窗；待浮窗首帧就绪后由 present_popup_window 原子替换，消除松手断层闪烁
        let app_clone = app.clone();
        tauri::async_runtime::spawn(async move {
            if let Err(err) = open_popup_window(&app_clone, anchor_x, anchor_y, crop_w, crop_h) {
                eprintln!("[SnapTrans] {err}");
                if let Some(cap_win) = app_clone.get_webview_window("capture") {
                    let _ = cap_win.close();
                }
            }
        });
        return Ok(());
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (ratio, anchor_x, anchor_y, app);
        Err(i18n::platform_unsupported(locale).to_string())
    }
}

/// 原子切换窗口：在浮窗首帧准备完毕后立即显示浮窗并关闭背后的遮罩窗
#[tauri::command]
async fn present_popup_window(app: AppHandle) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        if let Some(popup_win) = app.get_webview_window("popup") {
            let _ = popup_win.show();
            let _ = popup_win.set_focus();
        }
        if let Some(cap_win) = app.get_webview_window("capture") {
            let _ = cap_win.hide();
            let _ = cap_win.close();
        }
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
    }
    Ok(())
}

/// 取消框选：立即释放整屏缓存并异步关闭遮罩窗
#[tauri::command]
async fn cancel_capture(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        if let Ok(mut guard) = state.pending_capture.lock() {
            let _ = guard.take();
        }
        let app_clone = app.clone();
        tauri::async_runtime::spawn(async move {
            if let Some(cap_win) = app_clone.get_webview_window("capture") {
                let _ = cap_win.hide();
                let _ = cap_win.close();
            }
        });
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (app, state);
    }
    Ok(())
}

/// 返回最近一次裁剪图的 JPEG 二进制供结果浮窗原图重绘使用
#[tauri::command]
fn get_popup_image(state: State<'_, AppState>) -> Result<Response, String> {
    let locale = locale_from_state(&state);
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let guard = state
            .last_crop
            .lock()
            .map_err(|e| i18n::crop_cache_lock_error(locale, &e.to_string()))?;
        let crop = guard
            .as_ref()
            .ok_or_else(|| i18n::crop_not_found(locale).to_string())?;
        return Ok(Response::new(crop.jpeg_bytes.clone()));
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        Err(i18n::platform_unsupported(locale).to_string())
    }
}

/// 调用模型无关截图翻译策略执行段落级识图翻译并归档到历史记录
#[tauri::command]
async fn translate_screenshot(
    target_lang: Option<String>,
    state: State<'_, AppState>,
) -> Result<ScreenshotTranslateResult, String> {
    let settings = state
        .storage
        .get_settings()
        .map_err(|e| e.localized(AppLocale::detect_system()))?;
    let locale = AppLocale::resolve(&settings.language);
    let api_key = settings.gemini_api_key.trim().to_string();
    if api_key.is_empty() {
        return Err(core_messages::missing_api_key(locale).to_string());
    }

    let image_jpeg_base64 = {
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            let guard = state
                .last_crop
                .lock()
                .map_err(|e| i18n::crop_cache_lock_error(locale, &e.to_string()))?;
            guard
                .as_ref()
                .ok_or_else(|| i18n::pending_crop_not_found(locale).to_string())?
                .jpeg_base64
                .clone()
        }
        #[cfg(any(target_os = "android", target_os = "ios"))]
        {
            return Err(i18n::platform_screenshot_translate_unsupported(locale).to_string());
        }
    };

    let resolved_target = target_lang
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| settings.default_target_lang.clone());
    let model = settings.gemini_model.clone();

    let request = ScreenshotTranslateRequest {
        image_jpeg_base64,
        source_lang: "auto".to_string(),
        target_lang: resolved_target.clone(),
        locale,
    };

    let translator = GeminiScreenshotTranslator::new(state.http_client.clone());
    let blocks = translator
        .translate_screenshot(&api_key, &model, &request)
        .await
        .map_err(|e| e.localized(locale))?;

    let (history_id, is_favorite) = if !blocks.is_empty() {
        let (source_text, translated_text) = join_blocks_text(&blocks);
        if !source_text.is_empty() || !translated_text.is_empty() {
            let (id, fav) = state
                .storage
                .upsert_history(
                    &source_text,
                    &translated_text,
                    "auto",
                    &resolved_target,
                    TranslateMode::Screenshot,
                    &model,
                )
                .map_err(|e| e.localized(locale))?;
            (Some(id), fav)
        } else {
            (None, false)
        }
    } else {
        (None, false)
    };

    Ok(ScreenshotTranslateResult {
        blocks,
        model,
        history_id,
        is_favorite,
    })
}

/// 启动单实例实时语音翻译会话（先关闭残留旧会话），通过 Tauri Channel 实时推送字幕与音频
#[tauri::command]
async fn start_voice_session(
    target_lang: String,
    on_event: Channel<VoiceTranslateEvent>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let settings = state
        .storage
        .get_settings()
        .map_err(|e| e.localized(AppLocale::detect_system()))?;
    let locale = AppLocale::resolve(&settings.language);
    let api_key = settings.gemini_api_key.trim().to_string();
    if api_key.is_empty() {
        return Err(core_messages::missing_api_key(locale).to_string());
    }

    // 启动新会话前强制优雅关闭可能残留的旧会话，防止连接泄漏
    let previous = {
        let mut guard = state.active_voice.lock().await;
        guard.take()
    };
    if let Some(prev) = previous {
        prev.stop().await;
    }

    let config = VoiceTranslateConfig {
        target_lang,
        voice_name: None,
        locale,
    };

    let handle = GeminiLiveTranslator::start_session(api_key, config, move |event| {
        let _ = on_event.send(event);
    })
    .await
    .map_err(|e| e.localized(locale))?;

    let mut guard = state.active_voice.lock().await;
    *guard = Some(handle);
    Ok(())
}

/// 接收前端推送的 16kHz PCM16 二进制音频帧并转发给活跃语音会话
#[tauri::command]
async fn push_voice_audio(
    request: Request<'_>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let bytes = match request.body() {
        InvokeBody::Raw(raw) => raw.clone(),
        InvokeBody::Json(val) => val
            .as_array()
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_u64().map(|n| n as u8))
                    .collect()
            })
            .unwrap_or_default(),
    };

    if bytes.is_empty() {
        return Ok(());
    }

    let guard = state.active_voice.lock().await;
    if let Some(handle) = guard.as_ref() {
        handle.send_audio(bytes);
    }
    Ok(())
}

/// 优雅停止活跃语音会话并释放上游 WebSocket
#[tauri::command]
async fn stop_voice_session(state: State<'_, AppState>) -> Result<(), String> {
    let handle = {
        let mut guard = state.active_voice.lock().await;
        guard.take()
    };
    if let Some(h) = handle {
        h.stop().await;
    }
    Ok(())
}

/// 将有效实时语音字幕归档为 `voice` 模式历史记录并返回记录 ID
#[tauri::command]
fn save_voice_history(
    source_text: String,
    translated_text: String,
    target_lang: String,
    state: State<'_, AppState>,
) -> Result<i64, String> {
    let locale = locale_from_state(&state);
    let src = source_text.trim();
    let dst = translated_text.trim();
    if src.is_empty() && dst.is_empty() {
        return Err(i18n::no_voice_transcript(locale).to_string());
    }
    let model = DEFAULT_LIVE_TRANSLATE_MODEL
        .strip_prefix("models/")
        .unwrap_or(DEFAULT_LIVE_TRANSLATE_MODEL);
    state
        .storage
        .insert_history(src, dst, "auto", &target_lang, TranslateMode::Voice, model)
        .map_err(|e| e.localized(locale))
}

/// 返回当前应用版本号
#[tauri::command]
fn get_app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

/// 读取当前更新状态快照（主窗口重建后用于恢复最新状态）
#[tauri::command]
fn get_update_state(state: State<'_, AppState>) -> updater::UpdateStateSnapshot {
    state.updater.get_snapshot()
}

/// 消费托盘点击「检查更新 / 发现新版本」留下的待打开弹窗标记
#[tauri::command]
fn consume_pending_update_dialog(state: State<'_, AppState>) -> bool {
    state.updater.consume_pending_open_dialog()
}

/// 执行更新检查（支持手动与自动静默模式）
#[tauri::command]
async fn check_for_update(
    manual: bool,
    app: AppHandle,
) -> Result<updater::UpdateStateSnapshot, String> {
    updater::check_for_update_inner(&app, manual).await
}

/// 下载并安装当前可用的更新包
#[tauri::command]
async fn download_and_install_update(app: AppHandle) -> Result<(), String> {
    updater::download_and_install_inner(&app).await
}

/// 忽略指定更新版本，后续自动检查不再主动提醒
#[tauri::command]
async fn ignore_update_version(
    version: String,
    app: AppHandle,
) -> Result<updater::UpdateStateSnapshot, String> {
    updater::ignore_version_inner(&app, version).await
}

/// 解析应用数据目录；iOS 端优先读取 App Group 共享容器以便与 Share Extension 互通 snaptrans.db
fn resolve_data_dir(app: &tauri::App) -> Result<std::path::PathBuf, Box<dyn std::error::Error>> {
    #[cfg(target_os = "ios")]
    {
        if let Ok(group_dir) = std::env::var("SNAPTRANS_APP_GROUP_DIR") {
            let trimmed = group_dir.trim();
            if !trimmed.is_empty() {
                return Ok(std::path::PathBuf::from(trimmed));
            }
        }
    }

    let dir = app.path().app_data_dir()?;
    Ok(dir)
}

/// 构建并启动 Tauri 应用，桌面端关窗销毁 WebView 并保留托盘低内存驻留
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let http_client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .build()
        .expect("初始化 HTTP 客户端失败");

    let builder = tauri::Builder::default();

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());

    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri_plugin_apk_installer::init());

    let app = builder
        .setup(move |app| {
            let data_dir = resolve_data_dir(app)?;
            fs::create_dir_all(&data_dir)?;

            let db_path = data_dir.join("snaptrans.db");
            let storage = Storage::open(&db_path)?;
            let initial_settings = storage.get_settings().unwrap_or_default();
            let initial_locale = AppLocale::resolve(&initial_settings.language);
            let current_version = app.package_info().version.to_string();

            app.manage(AppState {
                storage,
                http_client,
                is_quitting: AtomicBool::new(false),
                active_voice: tokio::sync::Mutex::new(None),
                updater: updater::UpdaterManager::new(current_version),
                #[cfg(not(any(target_os = "android", target_os = "ios")))]
                tray_menu_items: Mutex::new(None),
                #[cfg(not(any(target_os = "android", target_os = "ios")))]
                pending_capture: Mutex::new(None),
                #[cfg(not(any(target_os = "android", target_os = "ios")))]
                last_crop: Mutex::new(None),
            });

            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            {
                tray::setup_tray(app.handle(), initial_locale)?;
                let warnings = tray::register_shortcuts(
                    app.handle(),
                    &initial_settings.shortcut_screenshot,
                    &initial_settings.shortcut_toggle_main,
                    initial_locale,
                );
                for warn in warnings {
                    eprintln!("[SnapTrans] {warn}");
                }
            }

            updater::spawn_background_checker(app.handle().clone());

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            translate_stream,
            get_settings,
            save_settings,
            open_main_window,
            list_history,
            toggle_favorite,
            delete_history,
            clear_history,
            trigger_screenshot,
            get_capture_preview,
            commit_capture_crop,
            present_popup_window,
            cancel_capture,
            get_popup_image,
            translate_screenshot,
            start_voice_session,
            push_voice_audio,
            stop_voice_session,
            save_voice_history,
            get_app_version,
            get_update_state,
            consume_pending_update_dialog,
            check_for_update,
            download_and_install_update,
            ignore_update_version
        ])
        .build(tauri::generate_context!())
        .expect("构建 SnapTrans 失败");

    app.run(|app_handle, event| {
        if let RunEvent::ExitRequested { api, .. } = event {
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            {
                let should_quit = app_handle
                    .try_state::<AppState>()
                    .map(|s| s.is_quitting.load(Ordering::SeqCst))
                    .unwrap_or(false);
                if !should_quit {
                    api.prevent_exit();
                }
            }
            #[cfg(any(target_os = "android", target_os = "ios"))]
            {
                let _ = (app_handle, api);
            }
        }
    });
}
