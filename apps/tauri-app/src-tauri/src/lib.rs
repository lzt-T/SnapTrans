use std::fs;
use std::time::Duration;

use snaptrans_core::{
    resolve_translate_mode, AppSettings, GeminiTranslator, HistoryRecord, Storage,
    TranslateRequest, TranslateStreamEvent,
};
use tauri::ipc::Channel;
use tauri::{Manager, State};

/// 应用共享运行时状态，集中管理 SQLite 存储与 HTTP 连接池
pub struct AppState {
    pub storage: Storage,
    pub http_client: reqwest::Client,
}

/// 发起词句流式翻译，通过 Tauri Channel 实时推送状态与增量文本
#[tauri::command]
async fn translate_stream(
    request: TranslateRequest,
    on_event: Channel<TranslateStreamEvent>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let settings = state.storage.get_settings().map_err(|e| e.to_string())?;
    let api_key = settings.gemini_api_key.trim().to_string();
    if api_key.is_empty() {
        let message = "请先在设置中填写 Gemini API Key".to_string();
        let _ = on_event.send(TranslateStreamEvent::Error {
            message: message.clone(),
        });
        return Err(message);
    }

    let trimmed_text = request.text.trim().to_string();
    if trimmed_text.is_empty() {
        let message = "请输入需要翻译的内容".to_string();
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
            |delta| {
                let _ = on_event.send(TranslateStreamEvent::Delta { text: delta });
            },
        )
        .await;

    match result {
        Ok(full_text) => {
            let history_id = state
                .storage
                .insert_history(
                    &trimmed_text,
                    &full_text,
                    &request.source_lang,
                    &request.target_lang,
                    resolved_mode,
                    &model,
                )
                .map_err(|e| e.to_string())?;

            let _ = on_event.send(TranslateStreamEvent::Completed {
                full_text,
                history_id,
            });
            Ok(())
        }
        Err(err) => {
            let message = err.to_string();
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
    state.storage.get_settings().map_err(|e| e.to_string())
}

/// 保存应用设置
#[tauri::command]
fn save_settings(settings: AppSettings, state: State<'_, AppState>) -> Result<(), String> {
    state
        .storage
        .save_settings(&settings)
        .map_err(|e| e.to_string())
}

/// 查询翻译历史或生词本列表
#[tauri::command]
fn list_history(
    keyword: Option<String>,
    only_favorites: bool,
    limit: Option<usize>,
    state: State<'_, AppState>,
) -> Result<Vec<HistoryRecord>, String> {
    state
        .storage
        .list_history(keyword.as_deref(), only_favorites, limit.unwrap_or(100))
        .map_err(|e| e.to_string())
}

/// 切换历史记录收藏状态
#[tauri::command]
fn toggle_favorite(id: i64, state: State<'_, AppState>) -> Result<bool, String> {
    state.storage.toggle_favorite(id).map_err(|e| e.to_string())
}

/// 删除单条历史记录
#[tauri::command]
fn delete_history(id: i64, state: State<'_, AppState>) -> Result<(), String> {
    state.storage.delete_history(id).map_err(|e| e.to_string())
}

/// 清空历史记录，可选择保留已收藏生词
#[tauri::command]
fn clear_history(keep_favorites: bool, state: State<'_, AppState>) -> Result<(), String> {
    state
        .storage
        .clear_history(keep_favorites)
        .map_err(|e| e.to_string())
}

/// 构建并启动 Tauri 应用，兼容桌面端与移动端入口
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let http_client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .build()
        .expect("初始化 HTTP 客户端失败");

    tauri::Builder::default()
        .setup(move |app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?;
            fs::create_dir_all(&data_dir)?;

            let db_path = data_dir.join("snaptrans.db");
            let storage = Storage::open(&db_path)?;

            app.manage(AppState {
                storage,
                http_client,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            translate_stream,
            get_settings,
            save_settings,
            list_history,
            toggle_favorite,
            delete_history,
            clear_history
        ])
        .run(tauri::generate_context!())
        .expect("启动 SnapTrans 失败");
}
