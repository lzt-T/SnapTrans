#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod capture;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod capture_overlay;
mod i18n;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod pin;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod tray;
mod tts;
mod updater;

use std::fs;
use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::sync::Mutex;
use std::time::Duration;

use snaptrans_core::i18n::messages as core_messages;
use snaptrans_core::{
    join_blocks_text, resolve_translate_mode, AppLocale, AppSettings, CoreError,
    GeminiLiveTranslator, GeminiScreenshotTranslator, GeminiTranslator, HistoryRecord,
    ScreenshotTranslateRequest, ScreenshotTranslateResult, ScreenshotTranslator, Storage,
    TranslateMode, TranslateRequest, TranslateStreamEvent, VoiceSessionHandle,
    VoiceTranslateConfig, VoiceTranslateEvent, DEFAULT_LIVE_TRANSLATE_MODEL,
};
use tauri::ipc::{Channel, InvokeBody, Request, Response};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};
use tokio::task::AbortHandle;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
use capture::{CropRatio, PendingCapture};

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
    pub active_translate_abort: tokio::sync::Mutex<Option<AbortHandle>>,
    pub active_voice: tokio::sync::Mutex<Option<VoiceSessionHandle>>,
    pub tts: tts::TtsManager,
    pub updater: updater::UpdaterManager,
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    pub tray_menu_items: Mutex<Option<tray::TrayMenuItems>>,
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    pub pending_capture: Mutex<Option<PendingCapture>>,
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    pub pin_manager: pin::PinManager,
}

impl AppState {
    /// 主动取消当前正在进行的流式翻译任务
    pub async fn cancel_active_translate(&self) {
        let mut guard = self.active_translate_abort.lock().await;
        if let Some(handle) = guard.take() {
            handle.abort();
        }
    }

    /// 非阻塞取消当前流式翻译任务（供退出清理或窗口销毁事件使用）
    pub fn cancel_active_translate_nonblocking(&self) {
        if let Ok(mut guard) = self.active_translate_abort.try_lock() {
            if let Some(handle) = guard.take() {
                handle.abort();
            }
        }
    }

    /// 替换并记录新的在途流式翻译任务句柄，同时中止上一条未完成的请求
    async fn replace_translate_abort(&self, handle: AbortHandle) {
        let mut guard = self.active_translate_abort.lock().await;
        if let Some(prev) = guard.take() {
            prev.abort();
        }
        *guard = Some(handle);
    }

    /// 仅当当前句柄仍与 `id` 匹配时移除并返回 `true`，防止被取消或被替换的旧任务写入历史或推送错误
    async fn take_translate_abort_if_same(&self, id: tokio::task::Id) -> bool {
        let mut guard = self.active_translate_abort.lock().await;
        if let Some(current) = guard.as_ref() {
            if current.id() == id {
                guard.take();
                return true;
            }
        }
        false
    }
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

/// 桌面端退出前统一清理：停止活跃语音会话、销毁全部贴图与预热槽、注销全局快捷键并解除退出拦截
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn prepare_for_quit(app: &AppHandle) {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;

    if let Some(state) = app.try_state::<AppState>() {
        state.is_quitting.store(true, Ordering::SeqCst);
        state.cancel_active_translate_nonblocking();
        if let Ok(mut guard) = state.active_voice.try_lock() {
            if let Some(handle) = guard.take() {
                handle.stop_nonblocking();
            }
        }
        state.tts.stop_all_nonblocking();
    }
    pin::destroy_all_pins_and_warm_slots(app);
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
    state.cancel_active_translate().await;
    let _ = on_event.send(TranslateStreamEvent::Started { resolved_mode });

    let http_client = state.http_client.clone();
    let channel = on_event.clone();
    let model = settings.gemini_model.clone();
    let task_api_key = api_key.clone();
    let task_model = model.clone();
    let task_text = trimmed_text.clone();
    let task_source_lang = request.source_lang.clone();
    let task_target_lang = request.target_lang.clone();

    let (done_tx, done_rx) = tokio::sync::oneshot::channel::<Result<String, CoreError>>();
    let join_handle = tokio::spawn(async move {
        let translator = GeminiTranslator::new(http_client);
        let res = translator
            .translate_stream(
                &task_api_key,
                &task_model,
                &task_text,
                &task_source_lang,
                &task_target_lang,
                resolved_mode,
                locale,
                |delta| {
                    let _ = channel.send(TranslateStreamEvent::Delta { text: delta });
                },
            )
            .await;
        let _ = done_tx.send(res);
    });

    let task_id = join_handle.id();
    state
        .replace_translate_abort(join_handle.abort_handle())
        .await;

    let result = match done_rx.await {
        Ok(res) => res,
        // 被取消或被新翻译请求替代时直接正常返回，不写历史也不推送错误
        Err(_) => {
            let _ = state.take_translate_abort_if_same(task_id).await;
            return Ok(());
        }
    };

    if !state.take_translate_abort_if_same(task_id).await {
        return Ok(());
    }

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

/// 主动取消当前正在进行的流式词句翻译任务
#[tauri::command]
async fn cancel_translate(state: State<'_, AppState>) -> Result<(), String> {
    state.cancel_active_translate().await;
    Ok(())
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
    let _ = app.emit(
        tts::EVENT_SETTINGS_TTS_CHANGED,
        tts::TtsSettingsChangedPayload {
            tts_engine: snaptrans_core::normalize_tts_engine(&settings.tts_engine).to_string(),
            tts_voice: snaptrans_core::normalize_tts_voice(&settings.tts_voice).to_string(),
        },
    );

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

/// 禁用 Windows DWM 窗口打开放大/关闭缩小系统动画，避免全屏遮罩与无边框贴图出现缩放重影跳动
#[cfg(target_os = "windows")]
pub(crate) fn disable_window_transitions(win: &tauri::WebviewWindow) {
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
pub(crate) fn disable_window_transitions(_win: &tauri::WebviewWindow) {}

/// 触发桌面端截图捕获并拉起平台对应的全屏冻结框选遮罩
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn start_screenshot_capture(app: &AppHandle) -> Result<(), String> {
    capture_overlay::start_capture_overlay(app)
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

/// 提交 WebView 框选比例区域（非 Windows 端使用）：裁剪并激活无边框贴图
#[tauri::command]
async fn commit_capture_crop(
    ratio: CropRatio,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let locale = locale_from_state(&state);
    #[cfg(all(not(target_os = "windows"), not(any(target_os = "android", target_os = "ios"))))]
    {
        return capture_overlay::commit_webview_crop(&app, ratio);
    }
    #[cfg(any(target_os = "windows", target_os = "android", target_os = "ios"))]
    {
        let _ = (ratio, app);
        Err(i18n::platform_unsupported(locale).to_string())
    }
}

/// 取消 WebView 框选：立即释放整屏缓存并隐藏遮罩槽（非 Windows 端使用）
#[tauri::command]
async fn cancel_capture(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    #[cfg(all(not(target_os = "windows"), not(any(target_os = "android", target_os = "ios"))))]
    {
        capture_overlay::cancel_webview_capture(&app);
        let _ = state;
    }
    #[cfg(any(target_os = "windows", target_os = "android", target_os = "ios"))]
    {
        let _ = (app, state);
    }
    Ok(())
}

/// 返回指定贴图 ID 的裁剪图 JPEG 二进制字节
#[tauri::command]
fn get_pin_image(pin_id: String, state: State<'_, AppState>) -> Result<Response, String> {
    let locale = locale_from_state(&state);
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let bytes = state
            .pin_manager
            .get_jpeg_bytes(&pin_id)
            .ok_or_else(|| i18n::pin_not_found(locale).to_string())?;
        return Ok(Response::new(bytes));
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = pin_id;
        Err(i18n::platform_unsupported(locale).to_string())
    }
}

/// 显示并聚焦已就绪的指定贴图窗口
#[tauri::command]
async fn present_pin_window(pin_id: String, app: AppHandle) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        pin::present_pin_window(&app, &pin_id);
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (pin_id, app);
    }
    Ok(())
}

/// 设置指定贴图透明度（0.3–1.0），返回值指示是否已由平台原生层处理
#[tauri::command]
async fn set_pin_opacity(
    pin_id: String,
    opacity: f64,
    app: AppHandle,
) -> Result<bool, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        return pin::set_pin_opacity(&app, &pin_id, opacity);
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (pin_id, opacity, app);
        Ok(false)
    }
}

/// 按显示器工作区夹紧后的逻辑尺寸调整指定贴图大小（滚轮缩放）
#[tauri::command]
async fn resize_pin_window(
    pin_id: String,
    width: f64,
    height: f64,
    app: AppHandle,
) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        return pin::resize_pin_window(&app, &pin_id, width, height);
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (pin_id, width, height, app);
        Ok(())
    }
}

/// 调整指定贴图逻辑位置与尺寸（用于文本对照/异常态自动展开及精确恢复原 1:1 几何）
#[tauri::command]
async fn set_pin_geometry(
    pin_id: String,
    x: Option<f64>,
    y: Option<f64>,
    width: f64,
    height: f64,
    app: AppHandle,
) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        return pin::set_pin_geometry(&app, &pin_id, x, y, width, height);
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (pin_id, x, y, width, height, app);
        Ok(())
    }
}

/// 关闭指定贴图窗口并释放其独立裁剪缓存
#[tauri::command]
async fn close_pin(pin_id: String, app: AppHandle) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        pin::close_pin_window(&app, &pin_id);
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (pin_id, app);
    }
    Ok(())
}

/// 关闭全部活跃贴图窗口并释放缓存
#[tauri::command]
async fn close_all_pins(app: AppHandle) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        pin::close_all_active_pins(&app);
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
    }
    Ok(())
}

/// 弹出不受小贴图窗口边界裁剪的原生操作系统右键菜单
#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
fn show_pin_context_menu(
    pin_id: String,
    hit_block_index: Option<usize>,
    snapshot: pin::PinContextMenuSnapshot,
    app: AppHandle,
) -> Result<(), String> {
    pin::show_pin_context_menu(&app, &pin_id, hit_block_index, snapshot)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
fn show_pin_context_menu(
    _pin_id: String,
    _hit_block_index: Option<usize>,
    _snapshot: serde_json::Value,
    app: AppHandle,
) -> Result<(), String> {
    Err(i18n::platform_unsupported(current_locale(&app)).to_string())
}

/// 调用模型无关截图翻译策略执行指定贴图的段落级识图翻译并归档到历史记录
#[tauri::command]
async fn translate_screenshot(
    pin_id: String,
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
            state
                .pin_manager
                .get_jpeg_base64(&pin_id)
                .ok_or_else(|| i18n::pin_not_found(locale).to_string())?
        }
        #[cfg(any(target_os = "android", target_os = "ios"))]
        {
            let _ = pin_id;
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
                active_translate_abort: tokio::sync::Mutex::new(None),
                active_voice: tokio::sync::Mutex::new(None),
                tts: tts::TtsManager::new(),
                updater: updater::UpdaterManager::new(current_version),
                #[cfg(not(any(target_os = "android", target_os = "ios")))]
                tray_menu_items: Mutex::new(None),
                #[cfg(not(any(target_os = "android", target_os = "ios")))]
                pending_capture: Mutex::new(None),
                #[cfg(not(any(target_os = "android", target_os = "ios")))]
                pin_manager: pin::PinManager::new(),
            });

            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            app.on_menu_event(|app_handle, event| {
                let _ = pin::handle_context_menu_event(app_handle, event.id().as_ref());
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
            cancel_translate,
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
            cancel_capture,
            get_pin_image,
            present_pin_window,
            set_pin_opacity,
            resize_pin_window,
            set_pin_geometry,
            close_pin,
            close_all_pins,
            show_pin_context_menu,
            translate_screenshot,
            start_voice_session,
            push_voice_audio,
            stop_voice_session,
            save_voice_history,
            tts::tts_speak_ai_stream,
            tts::tts_speak_system,
            tts::tts_stop,
            tts::detect_speech_language,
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
        match event {
            RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::Destroyed,
                ..
            } if label == "main" => {
                if let Some(state) = app_handle.try_state::<AppState>() {
                    state.cancel_active_translate_nonblocking();
                    state.tts.stop_all_nonblocking();
                }
            }
            RunEvent::ExitRequested { api, .. } => {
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
            _ => {}
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_app_state() -> AppState {
        AppState {
            storage: Storage::open_in_memory().expect("open in-memory storage"),
            http_client: reqwest::Client::new(),
            is_quitting: AtomicBool::new(false),
            active_translate_abort: tokio::sync::Mutex::new(None),
            active_voice: tokio::sync::Mutex::new(None),
            tts: tts::TtsManager::new(),
            updater: updater::UpdaterManager::new("0.0.0".to_string()),
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            tray_menu_items: Mutex::new(None),
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            pending_capture: Mutex::new(None),
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            pin_manager: pin::PinManager::new(),
        }
    }

    #[tokio::test]
    async fn replace_translate_abort_aborts_previous_task() {
        let state = test_app_state();
        let (done_tx1, done_rx1) = tokio::sync::oneshot::channel::<()>();
        let task1 = tokio::spawn(async move {
            tokio::time::sleep(Duration::from_secs(60)).await;
            let _ = done_tx1.send(());
        });
        let id1 = task1.id();
        state.replace_translate_abort(task1.abort_handle()).await;

        let task2 = tokio::spawn(async move {
            tokio::time::sleep(Duration::from_secs(60)).await;
        });
        let id2 = task2.id();
        state.replace_translate_abort(task2.abort_handle()).await;

        assert!(done_rx1.await.is_err());
        assert!(!state.take_translate_abort_if_same(id1).await);
        assert!(state.take_translate_abort_if_same(id2).await);
        assert!(!state.take_translate_abort_if_same(id2).await);

        task2.abort();
    }

    #[tokio::test]
    async fn cancel_active_translate_aborts_and_prevents_commit() {
        let state = test_app_state();
        let task = tokio::spawn(async move {
            tokio::time::sleep(Duration::from_secs(60)).await;
        });
        let id = task.id();
        state.replace_translate_abort(task.abort_handle()).await;

        state.cancel_active_translate().await;

        let join_err = task.await.expect_err("task should be cancelled");
        assert!(join_err.is_cancelled());
        assert!(!state.take_translate_abort_if_same(id).await);
    }

    #[tokio::test]
    async fn take_translate_abort_if_same_matches_once() {
        let state = test_app_state();
        let task = tokio::spawn(async move {});
        let id = task.id();
        state.replace_translate_abort(task.abort_handle()).await;
        let _ = task.await;

        assert!(state.take_translate_abort_if_same(id).await);
        assert!(!state.take_translate_abort_if_same(id).await);
    }
}
