use std::time::Duration;

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::sync::{mpsc, watch};
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message;

use crate::error::CoreError;
use crate::i18n::{messages, AppLocale};
use crate::voice::{
    to_live_language_code, VoiceCommand, VoiceSessionHandle, VoiceTranslateConfig,
    VoiceTranslateEvent, DEFAULT_LIVE_TRANSLATE_MODEL,
};

/// Gemini Live API Raw WebSocket 端点（v1beta）
const GEMINI_LIVE_WS_URL: &str =
    "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

/// 默认译文输出音频采样率
const DEFAULT_OUTPUT_SAMPLE_RATE: u32 = 24_000;

/// 基于 Gemini 4 Live Translate WebSocket 的实时语音翻译实现
pub struct GeminiLiveTranslator;

impl GeminiLiveTranslator {
    /// 启动实时双向语音翻译会话，通过回调实时分发统一事件
    pub async fn start_session<F>(
        api_key: String,
        config: VoiceTranslateConfig,
        on_event: F,
    ) -> Result<VoiceSessionHandle, CoreError>
    where
        F: Fn(VoiceTranslateEvent) + Send + Sync + 'static,
    {
        let trimmed_key = api_key.trim().to_string();
        if trimmed_key.is_empty() {
            return Err(CoreError::MissingApiKey);
        }

        let locale = config.locale;

        // 幂等安装 rustls ring 加密提供者，避免无默认 provider 时 TLS 握手 panic
        let _ = rustls::crypto::ring::default_provider().install_default();

        let mut request = GEMINI_LIVE_WS_URL
            .into_client_request()
            .map_err(|e| CoreError::Network(messages::voice_build_request_failed(locale, &e.to_string())))?;

        let header_val = HeaderValue::from_str(&trimmed_key)
            .map_err(|_| CoreError::InvalidInput(messages::api_key_invalid_chars(locale).to_string()))?;
        request.headers_mut().insert("x-goog-api-key", header_val);

        let (ws_stream, _) = connect_async(request)
            .await
            .map_err(|e| CoreError::Network(messages::voice_connect_failed(locale, &e.to_string())))?;

        let (mut ws_sink, mut ws_source) = ws_stream.split();
        let setup_payload = build_setup_payload(&config);

        ws_sink
            .send(Message::Text(setup_payload.to_string().into()))
            .await
            .map_err(|e| CoreError::Network(messages::voice_send_config_failed(locale, &e.to_string())))?;

        let (cmd_tx, mut cmd_rx) = mpsc::channel::<VoiceCommand>(64);
        let (setup_tx, mut setup_rx) = watch::channel(false);

        tokio::spawn(async move {
            let mut setup_done = false;
            let mut sent_stream_end = false;
            let close_reason;

            loop {
                tokio::select! {
                    maybe_cmd = cmd_rx.recv() => {
                        match maybe_cmd {
                            Some(VoiceCommand::AudioChunk(pcm)) => {
                                if !setup_done {
                                    continue;
                                }
                                let b64 = BASE64_STANDARD.encode(&pcm);
                                let msg = json!({
                                    "realtimeInput": {
                                        "audio": {
                                            "data": b64,
                                            "mimeType": "audio/pcm;rate=16000"
                                        }
                                    }
                                });
                                if let Err(err) = ws_sink.send(Message::Text(msg.to_string().into())).await {
                                    on_event(VoiceTranslateEvent::Error {
                                        message: messages::voice_send_audio_failed(locale, &err.to_string()),
                                    });
                                    close_reason = messages::voice_audio_interrupted(locale).to_string();
                                    break;
                                }
                            }
                            Some(VoiceCommand::AudioStreamEnd) => {
                                if setup_done && !sent_stream_end {
                                    sent_stream_end = true;
                                    let end_msg = json!({ "realtimeInput": { "audioStreamEnd": true } });
                                    let _ = ws_sink.send(Message::Text(end_msg.to_string().into())).await;
                                }
                            }
                            Some(VoiceCommand::Stop) | None => {
                                if setup_done && !sent_stream_end {
                                    let end_msg = json!({ "realtimeInput": { "audioStreamEnd": true } });
                                    let _ = ws_sink.send(Message::Text(end_msg.to_string().into())).await;
                                }
                                tokio::time::sleep(Duration::from_millis(200)).await;
                                let _ = ws_sink.send(Message::Close(None)).await;
                                close_reason = messages::voice_stopped(locale).to_string();
                                break;
                            }
                        }
                    }
                    _ = setup_rx.changed(), if !setup_done => {
                        setup_done = *setup_rx.borrow();
                    }
                    incoming = ws_source.next() => {
                        match incoming {
                            Some(Ok(Message::Text(text))) => {
                                let (is_ready, events) = parse_server_message_localized(&text, locale);
                                if is_ready && !setup_done {
                                    setup_done = true;
                                    let _ = setup_tx.send(true);
                                    on_event(VoiceTranslateEvent::Connected);
                                }
                                for evt in events {
                                    on_event(evt);
                                }
                            }
                            Some(Ok(Message::Binary(bytes))) => {
                                if let Ok(text) = String::from_utf8(bytes.to_vec()) {
                                    let (is_ready, events) = parse_server_message_localized(&text, locale);
                                    if is_ready && !setup_done {
                                        setup_done = true;
                                        let _ = setup_tx.send(true);
                                        on_event(VoiceTranslateEvent::Connected);
                                    }
                                    for evt in events {
                                        on_event(evt);
                                    }
                                }
                            }
                            Some(Ok(Message::Close(frame))) => {
                                close_reason = frame
                                    .map(|f| {
                                        if f.reason.is_empty() {
                                            messages::voice_closed_with_code(locale, f.code)
                                        } else {
                                            messages::voice_closed_with_reason(locale, f.code, &f.reason)
                                        }
                                    })
                                    .unwrap_or_else(|| messages::voice_closed_by_server(locale).to_string());
                                break;
                            }
                            Some(Ok(Message::Ping(payload))) => {
                                let _ = ws_sink.send(Message::Pong(payload)).await;
                            }
                            Some(Ok(_)) => {}
                            Some(Err(err)) => {
                                on_event(VoiceTranslateEvent::Error {
                                    message: messages::voice_connection_error(locale, &err.to_string()),
                                });
                                close_reason = messages::voice_disconnected_unexpectedly(locale).to_string();
                                break;
                            }
                            None => {
                                close_reason = messages::voice_server_disconnected(locale).to_string();
                                break;
                            }
                        }
                    }
                }
            }

            on_event(VoiceTranslateEvent::Closed {
                reason: close_reason,
            });
        });

        Ok(VoiceSessionHandle::new(cmd_tx))
    }
}

/// 构建 Gemini Live Translate 首帧 `setup` JSON 载荷
fn build_setup_payload(config: &VoiceTranslateConfig) -> Value {
    let target_code = to_live_language_code(&config.target_lang);
    let mut gen_config = json!({
        "responseModalities": ["AUDIO"],
        "translationConfig": {
            "targetLanguageCode": target_code,
            "echoTargetLanguage": false
        }
    });

    if let Some(voice_name) = config.voice_name.as_deref().filter(|s| !s.trim().is_empty()) {
        gen_config["speechConfig"] = json!({
            "voiceConfig": {
                "prebuiltVoiceConfig": {
                    "voiceName": voice_name.trim()
                }
            }
        });
    }

    json!({
        "setup": {
            "model": DEFAULT_LIVE_TRANSLATE_MODEL,
            "generationConfig": gen_config,
            "inputAudioTranscription": {},
            "outputAudioTranscription": {}
        }
    })
}

/// 从 `audio/pcm;rate=24000` 等 MIME 字符串中解析采样率
fn parse_sample_rate(mime_type: Option<&str>) -> u32 {
    mime_type
        .and_then(|mime| mime.split("rate=").nth(1))
        .and_then(|rest| rest.split(';').next())
        .and_then(|num| num.trim().parse::<u32>().ok())
        .unwrap_or(DEFAULT_OUTPUT_SAMPLE_RATE)
}

/// 解析单条服务端 WebSocket JSON 消息，返回 `(是否收到 setupComplete, 统一事件列表)`
/// 同一事件可能同时携带转写文本、译文文本与音频分块，因此逐字段完整提取
pub fn parse_server_message(raw: &str) -> (bool, Vec<VoiceTranslateEvent>) {
    parse_server_message_localized(raw, AppLocale::ZhCn)
}

/// 解析单条服务端 WebSocket JSON 消息并按指定界面语言生成到期提示
pub fn parse_server_message_localized(
    raw: &str,
    locale: AppLocale,
) -> (bool, Vec<VoiceTranslateEvent>) {
    let Ok(value) = serde_json::from_str::<Value>(raw) else {
        return (false, Vec::new());
    };

    let mut events = Vec::new();
    let is_setup_complete = value.get("setupComplete").is_some();

    if let Some(go_away) = value.get("goAway") {
        let left = go_away.get("timeLeft").and_then(Value::as_str);
        events.push(VoiceTranslateEvent::Error {
            message: messages::voice_session_expiring(locale, left),
        });
    }

    if let Some(content) = value.get("serverContent") {
        if let Some(text) = content
            .get("inputTranscription")
            .and_then(|t| t.get("text"))
            .and_then(Value::as_str)
        {
            if !text.is_empty() {
                events.push(VoiceTranslateEvent::InputTranscript {
                    text: text.to_string(),
                });
            }
        }

        if let Some(text) = content
            .get("outputTranscription")
            .and_then(|t| t.get("text"))
            .and_then(Value::as_str)
        {
            if !text.is_empty() {
                events.push(VoiceTranslateEvent::OutputTranscript {
                    text: text.to_string(),
                });
            }
        }

        if let Some(parts) = content
            .get("modelTurn")
            .and_then(|t| t.get("parts"))
            .and_then(Value::as_array)
        {
            for part in parts {
                if let Some(inline) = part.get("inlineData") {
                    if let Some(data) = inline.get("data").and_then(Value::as_str) {
                        if !data.is_empty() {
                            let sample_rate =
                                parse_sample_rate(inline.get("mimeType").and_then(Value::as_str));
                            events.push(VoiceTranslateEvent::OutputAudio {
                                pcm_base64: data.to_string(),
                                sample_rate,
                            });
                        }
                    }
                }
            }
        }

        if content.get("interrupted").and_then(Value::as_bool) == Some(true) {
            events.push(VoiceTranslateEvent::Interrupted);
        }

        if content.get("turnComplete").and_then(Value::as_bool) == Some(true) {
            events.push(VoiceTranslateEvent::TurnComplete);
        }
    }

    (is_setup_complete, events)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_setup_complete_event() {
        let (ready, events) = parse_server_message(r#"{"setupComplete":{}}"#);
        assert!(ready);
        assert!(events.is_empty());
    }

    #[test]
    fn parse_combined_transcript_and_audio() {
        let msg = r#"{
            "serverContent": {
                "inputTranscription": {"text": "Hello"},
                "outputTranscription": {"text": "你好"},
                "modelTurn": {
                    "parts": [
                        {"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": "AAAA"}}
                    ]
                },
                "turnComplete": true
            }
        }"#;
        let (ready, events) = parse_server_message(msg);
        assert!(!ready);
        assert_eq!(events.len(), 4);
        assert_eq!(
            events[0],
            VoiceTranslateEvent::InputTranscript {
                text: "Hello".to_string()
            }
        );
        assert_eq!(
            events[1],
            VoiceTranslateEvent::OutputTranscript {
                text: "你好".to_string()
            }
        );
        assert_eq!(
            events[2],
            VoiceTranslateEvent::OutputAudio {
                pcm_base64: "AAAA".to_string(),
                sample_rate: 24000
            }
        );
        assert_eq!(events[3], VoiceTranslateEvent::TurnComplete);
    }

    #[test]
    fn build_setup_payload_uses_zh_hans_for_simplified_chinese() {
        let payload = build_setup_payload(&VoiceTranslateConfig {
            target_lang: "zh-CN".to_string(),
            voice_name: None,
            locale: AppLocale::ZhCn,
        });
        assert_eq!(
            payload["setup"]["generationConfig"]["translationConfig"]["targetLanguageCode"],
            "zh-Hans"
        );
    }

    #[test]
    fn parse_interrupted_and_go_away() {
        let (_, events) = parse_server_message(
            r#"{"goAway":{"timeLeft":"50s"},"serverContent":{"interrupted":true}}"#,
        );
        assert_eq!(events.len(), 2);
        assert!(matches!(events[0], VoiceTranslateEvent::Error { .. }));
        assert_eq!(events[1], VoiceTranslateEvent::Interrupted);
    }
}
