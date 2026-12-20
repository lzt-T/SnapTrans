use snaptrans_core::AppLocale;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, Wry};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::i18n;
use crate::updater::{check_for_update_inner, UpdateStatus, EVENT_UPDATE_OPEN_DIALOG};
use crate::AppState;

/// 系统托盘菜单项标识
const MENU_OPEN_MAIN: &str = "open_main";
const MENU_SCREENSHOT: &str = "screenshot";
const MENU_CLOSE_ALL_PINS: &str = "close_all_pins";
const MENU_CHECK_UPDATE: &str = "check_update";
const MENU_QUIT: &str = "quit";

/// 持有桌面端托盘全部 5 个菜单项引用，便于语言切换与贴图计数变化时原地刷新
pub struct TrayMenuItems {
    pub open_main: MenuItem<Wry>,
    pub screenshot: MenuItem<Wry>,
    pub close_all_pins: MenuItem<Wry>,
    pub check_update: MenuItem<Wry>,
    pub quit: MenuItem<Wry>,
}

/// 根据更新状态快照判断当前是否应显示「发现新版本」文案
fn active_available_version(app: &AppHandle) -> Option<String> {
    let state = app.try_state::<AppState>()?;
    let snapshot = state.updater.get_snapshot();
    if matches!(
        snapshot.status,
        UpdateStatus::Available
            | UpdateStatus::Downloading
            | UpdateStatus::Installing
            | UpdateStatus::NeedsPermission
    ) {
        snapshot
            .available_version
            .filter(|ver| !ver.trim().is_empty())
    } else {
        None
    }
}

/// 根据是否存在可更新版本与当前界面语言动态更新托盘更新菜单项文案
pub fn set_update_menu_label(app: &AppHandle, available_version: Option<&str>) {
    let locale = crate::current_locale(app);
    let label = match available_version {
        Some(ver) if !ver.trim().is_empty() => i18n::tray_update_available(locale, ver),
        _ => i18n::tray_check_update(locale).to_string(),
    };
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(guard) = state.tray_menu_items.lock() {
            if let Some(items) = guard.as_ref() {
                let _ = items.check_update.set_text(label);
            }
        }
    }
}

/// 根据当前活跃贴图数量刷新托盘「关闭全部贴图」文案与启用状态
pub fn refresh_close_all_pins(app: &AppHandle) {
    let locale = crate::current_locale(app);
    let count = app
        .try_state::<AppState>()
        .map(|s| s.pin_manager.active_count())
        .unwrap_or(0);
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(guard) = state.tray_menu_items.lock() {
            if let Some(items) = guard.as_ref() {
                let _ = items
                    .close_all_pins
                    .set_text(i18n::tray_close_all_pins(locale, count));
                let _ = items.close_all_pins.set_enabled(count > 0);
            }
        }
    }
}

/// 按指定界面语言原地刷新全部 5 个托盘菜单项文案及动态贴图计数
pub fn refresh_tray_labels(app: &AppHandle, locale: AppLocale) {
    let available = active_available_version(app);
    let update_label = match available.as_deref() {
        Some(ver) => i18n::tray_update_available(locale, ver),
        None => i18n::tray_check_update(locale).to_string(),
    };
    let pin_count = app
        .try_state::<AppState>()
        .map(|s| s.pin_manager.active_count())
        .unwrap_or(0);
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(guard) = state.tray_menu_items.lock() {
            if let Some(items) = guard.as_ref() {
                let _ = items.open_main.set_text(i18n::tray_open_main(locale));
                let _ = items.screenshot.set_text(i18n::tray_screenshot(locale));
                let _ = items
                    .close_all_pins
                    .set_text(i18n::tray_close_all_pins(locale, pin_count));
                let _ = items.close_all_pins.set_enabled(pin_count > 0);
                let _ = items.check_update.set_text(update_label);
                let _ = items.quit.set_text(i18n::tray_quit(locale));
            }
        }
    }
}

/// 初始化系统托盘图标与菜单（「打开主窗口」「截图翻译」「关闭全部贴图」「检查更新」「退出」）
pub fn setup_tray(app: &AppHandle, locale: AppLocale) -> Result<(), Box<dyn std::error::Error>> {
    let open_main = MenuItem::with_id(app, MENU_OPEN_MAIN, i18n::tray_open_main(locale), true, None::<&str>)?;
    let screenshot = MenuItem::with_id(app, MENU_SCREENSHOT, i18n::tray_screenshot(locale), true, None::<&str>)?;
    let close_all_pins = MenuItem::with_id(
        app,
        MENU_CLOSE_ALL_PINS,
        i18n::tray_close_all_pins(locale, 0),
        false,
        None::<&str>,
    )?;
    let check_update = MenuItem::with_id(app, MENU_CHECK_UPDATE, i18n::tray_check_update(locale), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, MENU_QUIT, i18n::tray_quit(locale), true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open_main, &screenshot, &close_all_pins, &check_update, &quit])?;

    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut guard) = state.tray_menu_items.lock() {
            *guard = Some(TrayMenuItems {
                open_main: open_main.clone(),
                screenshot: screenshot.clone(),
                close_all_pins: close_all_pins.clone(),
                check_update: check_update.clone(),
                quit: quit.clone(),
            });
        }
    }

    let icon = Image::from_bytes(include_bytes!("../icons/32x32.png"))?;

    TrayIconBuilder::with_id("snaptrans-tray")
        .icon(icon)
        .tooltip("SnapTrans")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_OPEN_MAIN => {
                let app_clone = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = open_or_focus_main_window(&app_clone);
                });
            }
            MENU_SCREENSHOT => {
                let app_clone = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = crate::start_screenshot_capture(&app_clone);
                });
            }
            MENU_CLOSE_ALL_PINS => {
                let app_clone = app.clone();
                tauri::async_runtime::spawn(async move {
                    crate::pin::close_all_active_pins(&app_clone);
                });
            }
            MENU_CHECK_UPDATE => {
                let app_clone = app.clone();
                tauri::async_runtime::spawn(async move {
                    let has_active_update = app_clone
                        .try_state::<AppState>()
                        .map(|s| {
                            s.updater.mark_pending_open_dialog();
                            matches!(
                                s.updater.get_snapshot().status,
                                UpdateStatus::Available
                                    | UpdateStatus::Downloading
                                    | UpdateStatus::Installing
                                    | UpdateStatus::NeedsPermission
                            )
                        })
                        .unwrap_or(false);

                    let _ = open_or_focus_main_window(&app_clone);
                    let _ = app_clone.emit(EVENT_UPDATE_OPEN_DIALOG, ());

                    if !has_active_update {
                        let _ = check_for_update_inner(&app_clone, true).await;
                    }
                });
            }
            MENU_QUIT => {
                crate::prepare_for_quit(app);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app_clone = tray.app_handle().clone();
                tauri::async_runtime::spawn(async move {
                    let _ = open_or_focus_main_window(&app_clone);
                });
            }
        })
        .build(app)?;

    Ok(())
}

/// 打开或聚焦主窗口（若窗口已被销毁释放 WebView，则按需重建）
pub fn open_or_focus_main_window(app: &AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }

    let locale = crate::current_locale(app);
    let url = format!("index.html?view=main&lang={}", locale.as_bcp47());
    let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::App(url.into()))
        .title("SnapTrans")
        .inner_size(920.0, 640.0)
        .min_inner_size(380.0, 520.0)
        .center()
        .build()
        .map_err(|e| i18n::create_main_window_failed(locale, &e.to_string()))?;

    let _ = win.set_focus();
    Ok(())
}

/// 重新注册全局快捷键，返回冲突或解析失败的本地化提示列表（不阻塞应用运行）
pub fn register_shortcuts(
    app: &AppHandle,
    screenshot_key: &str,
    toggle_main_key: &str,
    locale: AppLocale,
) -> Vec<String> {
    let mut warnings = Vec::new();
    let global = app.global_shortcut();
    let _ = global.unregister_all();

    let shot_key = screenshot_key.trim();
    if !shot_key.is_empty() {
        match shot_key.parse::<Shortcut>() {
            Ok(shortcut) => {
                if let Err(err) = global.on_shortcut(shortcut, |app_handle, _sc, event| {
                    if event.state() == ShortcutState::Pressed {
                        let app_clone = app_handle.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = crate::start_screenshot_capture(&app_clone);
                        });
                    }
                }) {
                    warnings.push(i18n::shortcut_screenshot_occupied(
                        locale,
                        shot_key,
                        &err.to_string(),
                    ));
                }
            }
            Err(err) => {
                warnings.push(i18n::shortcut_screenshot_invalid(
                    locale,
                    shot_key,
                    &err.to_string(),
                ));
            }
        }
    }

    let main_key = toggle_main_key.trim();
    if !main_key.is_empty() {
        match main_key.parse::<Shortcut>() {
            Ok(shortcut) => {
                if let Err(err) = global.on_shortcut(shortcut, |app_handle, _sc, event| {
                    if event.state() == ShortcutState::Pressed {
                        let app_clone = app_handle.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = open_or_focus_main_window(&app_clone);
                        });
                    }
                }) {
                    warnings.push(i18n::shortcut_toggle_main_occupied(
                        locale,
                        main_key,
                        &err.to_string(),
                    ));
                }
            }
            Err(err) => {
                warnings.push(i18n::shortcut_toggle_main_invalid(
                    locale,
                    main_key,
                    &err.to_string(),
                ));
            }
        }
    }

    warnings
}
