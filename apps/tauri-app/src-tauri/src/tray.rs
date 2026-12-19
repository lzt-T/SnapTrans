use std::sync::atomic::Ordering;

use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::AppState;

/// 系统托盘菜单项标识
const MENU_OPEN_MAIN: &str = "open_main";
const MENU_SCREENSHOT: &str = "screenshot";
const MENU_QUIT: &str = "quit";

/// 初始化系统托盘图标与菜单（「打开主窗口」「截图翻译」「退出」）
pub fn setup_tray(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let open_main = MenuItem::with_id(app, MENU_OPEN_MAIN, "打开主窗口", true, None::<&str>)?;
    let screenshot = MenuItem::with_id(app, MENU_SCREENSHOT, "截图翻译", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, MENU_QUIT, "退出", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open_main, &screenshot, &quit])?;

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
            MENU_QUIT => {
                if let Some(state) = app.try_state::<AppState>() {
                    state.is_quitting.store(true, Ordering::SeqCst);
                    if let Ok(mut guard) = state.active_voice.try_lock() {
                        if let Some(handle) = guard.take() {
                            handle.stop_nonblocking();
                        }
                    }
                }
                let _ = app.global_shortcut().unregister_all();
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

    let win = WebviewWindowBuilder::new(
        app,
        "main",
        WebviewUrl::App("index.html?view=main".into()),
    )
    .title("SnapTrans")
    .inner_size(920.0, 640.0)
    .min_inner_size(380.0, 520.0)
    .center()
    .build()
    .map_err(|e| format!("创建主窗口失败：{e}"))?;

    let _ = win.set_focus();
    Ok(())
}

/// 重新注册全局快捷键，返回冲突或解析失败的中文提示列表（不阻塞应用运行）
pub fn register_shortcuts(
    app: &AppHandle,
    screenshot_key: &str,
    toggle_main_key: &str,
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
                    warnings.push(format!("截图快捷键「{shot_key}」注册失败或已被占用：{err}"));
                }
            }
            Err(err) => {
                warnings.push(format!("截图快捷键「{shot_key}」格式无效：{err}"));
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
                    warnings.push(format!("主窗口快捷键「{main_key}」注册失败或已被占用：{err}"));
                }
            }
            Err(err) => {
                warnings.push(format!("主窗口快捷键「{main_key}」格式无效：{err}"));
            }
        }
    }

    warnings
}
