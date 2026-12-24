use std::sync::Arc;

use snaptrans_core::i18n::messages as core_messages;
use snaptrans_core::{
    detect_speech_language as core_detect_speech_language, normalize_tts_voice, AppLocale,
    CoreError, GeminiTtsSynthesizer, TtsAudioCache, TtsStreamEvent, TtsSynthesizer,
};
use tauri::ipc::Channel;
use tauri::{AppHandle, State};
use tokio::task::AbortHandle;

use crate::AppState;

/// 桌面端系统语音播报结束广播事件
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub const EVENT_TTS_SYSTEM_FINISHED: &str = "tts:system-finished";
/// 朗读设置变更广播事件（供主窗与贴图子窗口实时同步）
pub const EVENT_SETTINGS_TTS_CHANGED: &str = "settings:tts-changed";

/// 缺省密钥错误码（与展示文案解耦）
const ERROR_CODE_MISSING_API_KEY: &str = "missing_api_key";

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsSettingsChangedPayload {
    pub tts_engine: String,
    pub tts_voice: String,
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SystemTtsFinishedPayload {
    session_id: u64,
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
enum SystemTtsCmd {
    Speak {
        text: String,
        lang: String,
        session_id: u64,
        app: AppHandle,
        locale: AppLocale,
        reply: tokio::sync::oneshot::Sender<Result<(), String>>,
    },
    Stop,
}

/// 跨调用复用的 TTS 控制器：托管 AI 音频 LRU 缓存、可取消的在途流任务与桌面系统 TTS 线程
pub struct TtsManager {
    pub cache: Arc<TtsAudioCache>,
    active_ai_abort: tokio::sync::Mutex<Option<AbortHandle>>,
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    system_tx: std::sync::Mutex<Option<std::sync::mpsc::Sender<SystemTtsCmd>>>,
}

impl Default for TtsManager {
    fn default() -> Self {
        Self::new()
    }
}

impl TtsManager {
    pub fn new() -> Self {
        Self {
            cache: Arc::new(TtsAudioCache::default()),
            active_ai_abort: tokio::sync::Mutex::new(None),
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            system_tx: std::sync::Mutex::new(None),
        }
    }

    /// 停止全部在途朗读（AI 流与桌面系统 TTS）
    pub async fn stop_all(&self) {
        let mut guard = self.active_ai_abort.lock().await;
        if let Some(handle) = guard.take() {
            handle.abort();
        }
        drop(guard);
        self.stop_system_nonblocking();
    }

    /// 非阻塞停止全部朗读（供退出清理或窗口关闭事件使用）
    pub fn stop_all_nonblocking(&self) {
        if let Ok(mut guard) = self.active_ai_abort.try_lock() {
            if let Some(handle) = guard.take() {
                handle.abort();
            }
        }
        self.stop_system_nonblocking();
    }

    /// 替换并记录新的在途 AI 合成任务句柄
    async fn replace_ai_abort(&self, handle: AbortHandle) {
        let mut guard = self.active_ai_abort.lock().await;
        if let Some(prev) = guard.take() {
            prev.abort();
        }
        *guard = Some(handle);
    }

    /// 仅在当前句柄仍匹配时清空，防止旧任务结束误删新任务句柄
    async fn clear_ai_abort_if_same(&self, id: tokio::task::Id) {
        let mut guard = self.active_ai_abort.lock().await;
        if let Some(current) = guard.as_ref() {
            if current.id() == id {
                guard.take();
            }
        }
    }

    fn stop_system_nonblocking(&self) {
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            if let Ok(guard) = self.system_tx.lock() {
                if let Some(tx) = guard.as_ref() {
                    let _ = tx.send(SystemTtsCmd::Stop);
                }
            }
        }
    }

    /// 懒启动桌面系统 TTS 专用后台线程（保证 Windows COM/WinRT 等平台线程亲和性）
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    fn ensure_system_sender(&self) -> std::sync::mpsc::Sender<SystemTtsCmd> {
        let mut guard = self.system_tx.lock().expect("system_tx lock poisoned");
        if let Some(tx) = guard.as_ref() {
            return tx.clone();
        }

        let (tx, rx) = std::sync::mpsc::channel::<SystemTtsCmd>();
        std::thread::Builder::new()
            .name("snaptrans-system-tts".to_string())
            .spawn(move || run_system_tts_worker(rx))
            .expect("启动系统 TTS 线程失败");
        *guard = Some(tx.clone());
        tx
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn run_system_tts_worker(rx: std::sync::mpsc::Receiver<SystemTtsCmd>) {
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{Duration, Instant};
    use tauri::Emitter;

    let mut engine: Option<tts::Tts> = None;
    let active_session = Arc::new(AtomicU64::new(0));
    let mut speaking_since: Option<(u64, AppHandle, Instant, Duration)> = None;

    loop {
        let recv_result = if speaking_since.is_some() {
            rx.recv_timeout(Duration::from_millis(120))
        } else {
            rx.recv().map_err(|_| std::sync::mpsc::RecvTimeoutError::Disconnected)
        };

        match recv_result {
            Ok(SystemTtsCmd::Stop) => {
                active_session.store(0, Ordering::SeqCst);
                speaking_since = None;
                if let Some(tts_inst) = engine.as_mut() {
                    let _ = tts_inst.stop();
                }
            }
            Ok(SystemTtsCmd::Speak {
                text,
                lang,
                session_id,
                app,
                locale,
                reply,
            }) => {
                // 懒初始化系统 TTS 实例，避免启动阶段额外内存与耗时
                if engine.is_none() {
                    match tts::Tts::default() {
                        Ok(created) => {
                            engine = Some(created);
                        }
                        Err(err) => {
                            let _ = reply.send(Err(core_messages::tts_system_unavailable(
                                locale,
                                &err.to_string(),
                            )));
                            continue;
                        }
                    }
                }

                let tts_inst = engine.as_mut().expect("TTS engine initialized");
                let _ = tts_inst.stop();
                select_best_voice(tts_inst, &lang);

                let supported_callbacks = tts_inst.supported_features().utterance_callbacks;
                if supported_callbacks {
                    let app_cb = app.clone();
                    let active_cb = active_session.clone();
                    let _ = tts_inst.on_utterance_end(Some(Box::new(move |_| {
                        let current = active_cb.load(Ordering::SeqCst);
                        if current == session_id {
                            active_cb.store(0, Ordering::SeqCst);
                            let _ = app_cb.emit(
                                EVENT_TTS_SYSTEM_FINISHED,
                                SystemTtsFinishedPayload { session_id },
                            );
                        }
                    })));
                    let app_stop_cb = app.clone();
                    let active_stop_cb = active_session.clone();
                    let _ = tts_inst.on_utterance_stop(Some(Box::new(move |_| {
                        let current = active_stop_cb.load(Ordering::SeqCst);
                        if current == session_id {
                            active_stop_cb.store(0, Ordering::SeqCst);
                            let _ = app_stop_cb.emit(
                                EVENT_TTS_SYSTEM_FINISHED,
                                SystemTtsFinishedPayload { session_id },
                            );
                        }
                    })));
                }

                active_session.store(session_id, Ordering::SeqCst);
                let char_len = text.chars().count();
                match tts_inst.speak(text, true) {
                    Ok(_) => {
                        let max_wait = Duration::from_secs(((char_len as u64) / 2).clamp(15, 180));
                        speaking_since = Some((session_id, app, Instant::now(), max_wait));
                        let _ = reply.send(Ok(()));
                    }
                    Err(err) => {
                        active_session.store(0, Ordering::SeqCst);
                        speaking_since = None;
                        let _ = reply.send(Err(core_messages::tts_system_speak_failed(
                            locale,
                            &err.to_string(),
                        )));
                    }
                }
            }
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                if let Some((session_id, ref app, started_at, max_wait)) = speaking_since {
                    if active_session.load(Ordering::SeqCst) != session_id {
                        speaking_since = None;
                        continue;
                    }
                    let still_speaking = engine
                        .as_ref()
                        .and_then(|t| t.is_speaking().ok())
                        .unwrap_or(false);
                    let elapsed = started_at.elapsed();
                    // 给予极短启动宽限，避免后端刚入队尚未置位 is_speaking 就误判完成
                    if (!still_speaking && elapsed >= Duration::from_millis(450))
                        || elapsed >= max_wait
                    {
                        active_session.store(0, Ordering::SeqCst);
                        let _ = app.emit(
                            EVENT_TTS_SYSTEM_FINISHED,
                            SystemTtsFinishedPayload { session_id },
                        );
                        speaking_since = None;
                    }
                }
            }
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
}

/// 按 BCP-47 语种标签或主前缀从系统可用发音人中选择最匹配的一位
#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn select_best_voice(engine: &mut tts::Tts, target_bcp47: &str) {
    let Ok(voices) = engine.voices() else {
        return;
    };
    let target_lower = target_bcp47.trim().to_ascii_lowercase();
    let target_prefix = target_lower
        .split(['-', '_'])
        .next()
        .unwrap_or(target_lower.as_str());

    let matched = voices
        .iter()
        .find(|voice| {
            let lang = voice.language().to_string().to_ascii_lowercase();
            lang == target_lower || lang.replace('_', "-") == target_lower
        })
        .or_else(|| {
            voices.iter().find(|voice| {
                let lang = voice.language().to_string().to_ascii_lowercase();
                let prefix = lang.split(['-', '_']).next().unwrap_or("");
                prefix == target_prefix
            })
        });

    if let Some(voice) = matched {
        let _ = engine.set_voice(voice);
    }
}

/// 发起 AI 语音流式合成并通过 Tauri Channel 实时推送 24kHz PCM 片段
#[tauri::command]
pub async fn tts_speak_ai_stream(
    text: String,
    voice: Option<String>,
    on_event: Channel<TtsStreamEvent>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let settings = state
        .storage
        .get_settings()
        .map_err(|e| e.localized(AppLocale::detect_system()))?;
    let locale = AppLocale::resolve(&settings.language);

    let api_key = settings.gemini_api_key.trim().to_string();
    if api_key.is_empty() {
        let message = core_messages::tts_missing_api_key(locale).to_string();
        let _ = on_event.send(TtsStreamEvent::Error {
            code: Some(ERROR_CODE_MISSING_API_KEY.to_string()),
            message: message.clone(),
        });
        return Err(message);
    }

    let trimmed = text.trim().to_string();
    if trimmed.is_empty() {
        let message = core_messages::empty_tts_input(locale).to_string();
        let _ = on_event.send(TtsStreamEvent::Error {
            code: None,
            message: message.clone(),
        });
        return Err(message);
    }

    let resolved_voice = normalize_tts_voice(
        voice
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&settings.tts_voice),
    )
    .to_string();

    // 启动新朗读前先停止任何在途 AI 流或桌面系统 TTS
    state.tts.stop_all().await;

    let http_client = state.http_client.clone();
    let cache = state.tts.cache.clone();
    let channel = on_event.clone();

    let (done_tx, done_rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    let join_handle = tokio::spawn(async move {
        let synthesizer = GeminiTtsSynthesizer::new_with_cache(http_client, cache);
        let res = synthesizer
            .synthesize_stream(
                &api_key,
                &resolved_voice,
                &trimmed,
                locale,
                &mut |pcm_base64, sample_rate| {
                    let _ = channel.send(TtsStreamEvent::AudioChunk {
                        pcm_base64,
                        sample_rate,
                    });
                },
            )
            .await;

        match res {
            Ok(()) => {
                let _ = channel.send(TtsStreamEvent::Completed);
                let _ = done_tx.send(Ok(()));
            }
            Err(err) => {
                let code = match err {
                    CoreError::MissingApiKey => Some(ERROR_CODE_MISSING_API_KEY.to_string()),
                    _ => None,
                };
                let message = match err {
                    CoreError::MissingApiKey => core_messages::tts_missing_api_key(locale).to_string(),
                    other => other.localized(locale),
                };
                let _ = channel.send(TtsStreamEvent::Error {
                    code,
                    message: message.clone(),
                });
                let _ = done_tx.send(Err(message));
            }
        }
    });

    let task_id = join_handle.id();
    state.tts.replace_ai_abort(join_handle.abort_handle()).await;

    let outcome = match done_rx.await {
        Ok(res) => res,
        // 被新的朗读请求或 stop_all 主动取消时视为正常中断，不报错
        Err(_) => Ok(()),
    };

    state.tts.clear_ai_abort_if_same(task_id).await;
    outcome
}

/// 调用平台原生系统语音朗读文本（仅桌面端执行，移动端通过原生桥接调用）
#[tauri::command]
pub async fn tts_speak_system(
    text: String,
    lang_hint: String,
    session_id: u64,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let settings = state
        .storage
        .get_settings()
        .map_err(|e| e.localized(AppLocale::detect_system()))?;
    let locale = AppLocale::resolve(&settings.language);
    let trimmed = text.trim().to_string();
    if trimmed.is_empty() {
        return Err(core_messages::empty_tts_input(locale).to_string());
    }

    state.tts.stop_all().await;

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let lang = core_detect_speech_language(&trimmed, &lang_hint).to_string();
        let tx = state.tts.ensure_system_sender();
        let (reply_tx, reply_rx) = tokio::sync::oneshot::channel();
        tx.send(SystemTtsCmd::Speak {
            text: trimmed,
            lang,
            session_id,
            app,
            locale,
            reply: reply_tx,
        })
        .map_err(|e| core_messages::tts_system_unavailable(locale, &e.to_string()))?;
        reply_rx
            .await
            .map_err(|e| core_messages::tts_system_unavailable(locale, &e.to_string()))?
    }

    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (lang_hint, session_id, app);
        Err(core_messages::tts_system_mobile_only(locale).to_string())
    }
}

/// 停止当前正在进行的全部文字朗读（AI 流式合成与桌面系统语音）
#[tauri::command]
pub async fn tts_stop(state: State<'_, AppState>) -> Result<(), String> {
    state.tts.stop_all().await;
    Ok(())
}

/// 对外暴露核心层轻量语种检测，供前端移动端原生 TTS 选用发音人
#[tauri::command]
pub fn detect_speech_language(text: String, lang_hint: String) -> String {
    core_detect_speech_language(&text, &lang_hint).to_string()
}
