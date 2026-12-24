use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use futures_util::StreamExt;
use serde_json::{json, Value};

use crate::error::CoreError;
use crate::i18n::{messages, AppLocale};
use crate::tts::cache::TtsAudioCache;
use crate::tts::{pcm24k_to_wav, TtsChunkCallback, TtsSynthesizer, DEFAULT_TTS_MODEL, TTS_SAMPLE_RATE};
use crate::types::normalize_tts_voice;

/// Gemini Interactions API 流式端点
const GEMINI_INTERACTIONS_SSE_URL: &str =
    "https://generativelanguage.googleapis.com/v1beta/interactions?alt=sse";

/// Gemini Interactions API 修订版本号
const GEMINI_API_REVISION: &str = "2026-05-20";

/// 命中缓存回放时的单块 PCM 字节数（约 0.5 秒 24kHz 16-bit LE 单声道音频）
const CACHED_CHUNK_BYTES: usize = 24_000;

/// 基于 Gemini 3.8 TTS Interactions API 的流式语音合成客户端
pub struct GeminiTtsSynthesizer {
    client: reqwest::Client,
    cache: Arc<TtsAudioCache>,
}

impl GeminiTtsSynthesizer {
    /// 使用共享 HTTP 客户端与默认独立缓存创建实例
    pub fn new(client: reqwest::Client) -> Self {
        Self {
            client,
            cache: Arc::new(TtsAudioCache::default()),
        }
    }

    /// 使用共享 HTTP 客户端与外部托管缓存创建实例，供桌面/FFI 跨调用复用
    pub fn new_with_cache(client: reqwest::Client, cache: Arc<TtsAudioCache>) -> Self {
        Self { client, cache }
    }

    /// 合成并返回完整 24kHz RIFF/WAV 字节（供移动端零 WebView 原生划词扩展播放）
    pub async fn synthesize_wav(
        &self,
        api_key: &str,
        voice: &str,
        text: &str,
        locale: AppLocale,
    ) -> Result<Vec<u8>, CoreError> {
        let trimmed = text.trim();
        if trimmed.is_empty() {
            return Err(CoreError::InvalidInput(
                messages::empty_tts_input(locale).to_string(),
            ));
        }
        let api_key = api_key.trim();
        if api_key.is_empty() {
            return Err(CoreError::MissingApiKey);
        }
        let resolved_voice = normalize_tts_voice(voice);
        if let Some(cached) = self.cache.get(resolved_voice, trimmed) {
            return Ok(pcm24k_to_wav(&cached));
        }

        let mut pcm_bytes = Vec::new();
        self.fetch_and_stream(api_key, resolved_voice, trimmed, locale, &mut |b64, _| {
            if let Ok(decoded) = BASE64.decode(b64) {
                pcm_bytes.extend_from_slice(&decoded);
            }
        })
        .await?;

        Ok(pcm24k_to_wav(&pcm_bytes))
    }

    /// 执行 SSE 流式合成并按需写入内存缓存
    async fn fetch_and_stream(
        &self,
        api_key: &str,
        resolved_voice: &str,
        trimmed_text: &str,
        locale: AppLocale,
        on_chunk: TtsChunkCallback<'_>,
    ) -> Result<(), CoreError> {
        let payload = json!({
            "model": DEFAULT_TTS_MODEL,
            "input": [{
                "type": "user_input",
                "content": [{
                    "type": "text",
                    "text": trimmed_text
                }]
            }],
            "response_format": {
                "type": "audio",
                "mime_type": "audio/l16",
                "sample_rate": TTS_SAMPLE_RATE
            },
            "generation_config": {
                "speech_config": [{
                    "voice": resolved_voice
                }]
            },
            "store": false,
            "stream": true
        });

        let response = self
            .client
            .post(GEMINI_INTERACTIONS_SSE_URL)
            .header("x-goog-api-key", api_key)
            .header("Content-Type", "application/json")
            .header("Accept", "text/event-stream")
            .header("Api-Revision", GEMINI_API_REVISION)
            .json(&payload)
            .send()
            .await?;

        if !response.status().is_success() {
            let status = response.status();
            let body = response.text().await.unwrap_or_default();
            let message = extract_error_message(&body)
                .unwrap_or_else(|| messages::tts_http_failed(locale, status));
            return Err(CoreError::Provider(message));
        }

        let mut raw_pcm = Vec::<u8>::new();
        let mut byte_buf = Vec::<u8>::new();
        let mut line_buf = String::new();
        let mut byte_stream = response.bytes_stream();
        let mut completed = false;
        let mut saw_audio = false;

        while let Some(chunk_result) = byte_stream.next().await {
            let chunk = chunk_result?;
            byte_buf.extend_from_slice(&chunk);

            while let Some(newline_pos) = byte_buf.iter().position(|&b| b == b'\n') {
                let line_bytes: Vec<u8> = byte_buf.drain(..=newline_pos).collect();
                line_buf.push_str(&String::from_utf8_lossy(&line_bytes));
                let trimmed_line = line_buf.trim_end_matches(&['\r', '\n'][..]);

                if let Some(done) = process_tts_sse_line(
                    trimmed_line,
                    &mut raw_pcm,
                    &mut saw_audio,
                    on_chunk,
                )? {
                    if done {
                        completed = true;
                        break;
                    }
                }
                line_buf.clear();
            }

            if completed {
                break;
            }
        }

        if !completed && !byte_buf.is_empty() {
            let tail = String::from_utf8_lossy(&byte_buf);
            let _ = process_tts_sse_line(
                tail.trim_end_matches(&['\r', '\n'][..]),
                &mut raw_pcm,
                &mut saw_audio,
                on_chunk,
            )?;
        }

        if !saw_audio || raw_pcm.is_empty() {
            return Err(CoreError::Provider(
                messages::tts_empty_audio(locale).to_string(),
            ));
        }

        self.cache.insert(resolved_voice, trimmed_text, raw_pcm);
        Ok(())
    }
}

impl TtsSynthesizer for GeminiTtsSynthesizer {
    fn synthesize_stream<'a>(
        &'a self,
        api_key: &'a str,
        voice: &'a str,
        text: &'a str,
        locale: AppLocale,
        on_chunk: TtsChunkCallback<'a>,
    ) -> Pin<Box<dyn Future<Output = Result<(), CoreError>> + Send + 'a>> {
        Box::pin(async move {
            let api_key = api_key.trim();
            if api_key.is_empty() {
                return Err(CoreError::MissingApiKey);
            }
            let trimmed_text = text.trim();
            if trimmed_text.is_empty() {
                return Err(CoreError::InvalidInput(
                    messages::empty_tts_input(locale).to_string(),
                ));
            }

            let resolved_voice = normalize_tts_voice(voice);
            if let Some(cached_pcm) = self.cache.get(resolved_voice, trimmed_text) {
                for slice in cached_pcm.chunks(CACHED_CHUNK_BYTES) {
                    on_chunk(BASE64.encode(slice), TTS_SAMPLE_RATE);
                }
                return Ok(());
            }

            self.fetch_and_stream(api_key, resolved_voice, trimmed_text, locale, on_chunk)
                .await
        })
    }
}

/// 处理单行 TTS SSE 数据；返回 `Ok(Some(true))` 表示流已收到完成事件
fn process_tts_sse_line(
    line: &str,
    raw_pcm: &mut Vec<u8>,
    saw_audio: &mut bool,
    on_chunk: TtsChunkCallback<'_>,
) -> Result<Option<bool>, CoreError> {
    let Some(data) = line.strip_prefix("data:").map(str::trim) else {
        return Ok(None);
    };
    if data.is_empty() || data == "[DONE]" {
        return Ok(Some(false));
    }

    if let Some(err_msg) = extract_sse_error_message(data) {
        return Err(CoreError::Provider(err_msg));
    }

    if let Some(chunks) = extract_sse_audio_chunks(data) {
        for b64 in chunks {
            if let Ok(decoded) = BASE64.decode(&b64) {
                if !decoded.is_empty() {
                    *saw_audio = true;
                    raw_pcm.extend_from_slice(&decoded);
                    on_chunk(b64, TTS_SAMPLE_RATE);
                }
            }
        }
    }

    let is_completed = serde_json::from_str::<Value>(data)
        .ok()
        .and_then(|v| {
            v.get("event_type")
                .and_then(Value::as_str)
                .map(|t| t == "interaction.completed")
        })
        .unwrap_or(false);

    Ok(Some(is_completed))
}

/// 从单条 Interactions API TTS SSE 载荷中提取 base64 音频片段
/// 兼容 `step.delta`、`content.delta`、`step.start`（含 `model_output`）以及 `steps[].content[]`
pub fn extract_sse_audio_chunks(json_str: &str) -> Option<Vec<String>> {
    let value: Value = serde_json::from_str(json_str).ok()?;
    let event_type = value.get("event_type").and_then(Value::as_str);

    let mut chunks = Vec::new();
    match event_type {
        Some("step.delta") | Some("content.delta") => {
            if let Some(delta) = value.get("delta") {
                if delta.get("type").and_then(Value::as_str) == Some("audio") {
                    if let Some(data) = delta.get("data").and_then(Value::as_str) {
                        if !data.is_empty() {
                            chunks.push(data.to_string());
                        }
                    }
                }
            }
        }
        Some("step.start") => {
            if let Some(step) = value.get("step") {
                if step.get("type").and_then(Value::as_str) == Some("model_output") {
                    collect_audio_from_content(step.get("content"), &mut chunks);
                }
            }
        }
        _ => {
            if let Some(steps) = value.get("steps").and_then(Value::as_array) {
                for step in steps {
                    if step.get("type").and_then(Value::as_str) == Some("model_output") {
                        collect_audio_from_content(step.get("content"), &mut chunks);
                    }
                }
            }
        }
    }

    if chunks.is_empty() {
        None
    } else {
        Some(chunks)
    }
}

fn collect_audio_from_content(content: Option<&Value>, out: &mut Vec<String>) {
    let Some(items) = content.and_then(Value::as_array) else {
        return;
    };
    for item in items {
        if item.get("type").and_then(Value::as_str) == Some("audio") {
            if let Some(data) = item.get("data").and_then(Value::as_str) {
                if !data.is_empty() {
                    out.push(data.to_string());
                }
            }
        }
    }
}

/// 从 SSE 错误事件中提取错误消息
pub fn extract_sse_error_message(json_str: &str) -> Option<String> {
    let value: Value = serde_json::from_str(json_str).ok()?;
    if value.get("event_type").and_then(Value::as_str) == Some("error") {
        return value
            .get("error")
            .and_then(|e| e.get("message").or_else(|| e.get("code")))
            .and_then(Value::as_str)
            .or_else(|| value.get("message").and_then(Value::as_str))
            .map(ToString::to_string);
    }
    None
}

/// 解析 HTTP 错误响应体中的 message 字段
fn extract_error_message(body: &str) -> Option<String> {
    let value: Value = serde_json::from_str(body).ok()?;
    value
        .get("error")
        .and_then(|err| err.get("message"))
        .and_then(Value::as_str)
        .map(ToString::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_audio_from_step_delta_and_step_start() {
        let delta_payload = r#"{
            "event_type": "step.delta",
            "index": 0,
            "delta": { "type": "audio", "data": "AQIDBA==" }
        }"#;
        assert_eq!(
            extract_sse_audio_chunks(delta_payload),
            Some(vec!["AQIDBA==".to_string()])
        );

        let start_payload = r#"{
            "event_type": "step.start",
            "step": {
                "type": "model_output",
                "content": [{ "type": "audio", "data": "BQYHCA==" }]
            }
        }"#;
        assert_eq!(
            extract_sse_audio_chunks(start_payload),
            Some(vec!["BQYHCA==".to_string()])
        );

        let text_payload = r#"{
            "event_type": "step.delta",
            "delta": { "type": "text", "text": "ignored" }
        }"#;
        assert_eq!(extract_sse_audio_chunks(text_payload), None);
    }

    #[test]
    fn extracts_sse_error_event_message() {
        let err_payload = r#"{
            "event_type": "error",
            "error": { "message": "Quota exceeded" }
        }"#;
        assert_eq!(
            extract_sse_error_message(err_payload),
            Some("Quota exceeded".to_string())
        );

        let ok_payload = r#"{ "event_type": "step.delta", "delta": { "type": "audio", "data": "AA==" } }"#;
        assert_eq!(extract_sse_error_message(ok_payload), None);
    }
}
