use futures_util::StreamExt;
use serde_json::{json, Value};

use crate::error::CoreError;
use crate::i18n::{messages, AppLocale};
use crate::translator::build_system_instruction;
use crate::types::TranslateMode;

/// Gemini Interactions API 流式端点
const GEMINI_INTERACTIONS_SSE_URL: &str =
    "https://generativelanguage.googleapis.com/v1beta/interactions?alt=sse";

/// Gemini Interactions API 修订版本号
const GEMINI_API_REVISION: &str = "2026-05-20";

/// 基于 Gemini Interactions API 的流式翻译客户端
pub struct GeminiTranslator {
    client: reqwest::Client,
}

impl GeminiTranslator {
    /// 使用共享 HTTP 客户端创建实例，避免重复建立连接池
    pub fn new(client: reqwest::Client) -> Self {
        Self { client }
    }

    /// 发起流式翻译，每收到增量文本即调用 `on_delta`，完成后返回完整译文
    #[allow(clippy::too_many_arguments)]
    pub async fn translate_stream<F>(
        &self,
        api_key: &str,
        model: &str,
        text: &str,
        source_lang: &str,
        target_lang: &str,
        mode: TranslateMode,
        locale: AppLocale,
        mut on_delta: F,
    ) -> Result<String, CoreError>
    where
        F: FnMut(String),
    {
        let api_key = api_key.trim();
        if api_key.is_empty() {
            return Err(CoreError::MissingApiKey);
        }

        let trimmed_text = text.trim();
        if trimmed_text.is_empty() {
            return Err(CoreError::InvalidInput(
                messages::empty_translate_input(locale).to_string(),
            ));
        }

        let system_instruction = build_system_instruction(source_lang, target_lang, mode);
        let payload = json!({
            "model": model.trim(),
            "system_instruction": system_instruction,
            "input": trimmed_text,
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
                .unwrap_or_else(|| messages::http_request_failed(locale, status));
            return Err(CoreError::Provider(message));
        }

        let mut full_text = String::new();
        let mut buffer = String::new();
        let mut byte_buf = Vec::<u8>::new();
        let mut byte_stream = response.bytes_stream();
        let mut completed = false;

        while let Some(chunk_result) = byte_stream.next().await {
            let chunk = chunk_result?;
            // 按字节累积并在遇到换行时统一解码，防止多字节 UTF-8 字符被 chunk 边界截断
            byte_buf.extend_from_slice(&chunk);

            while let Some(newline_pos) = byte_buf.iter().position(|&b| b == b'\n') {
                let line_bytes: Vec<u8> = byte_buf.drain(..=newline_pos).collect();
                let line = String::from_utf8_lossy(&line_bytes);
                buffer.push_str(&line);

                let trimmed_line = buffer.trim_end_matches(&['\r', '\n'][..]);
                if let Some(done) = process_sse_line(trimmed_line, &mut full_text, &mut on_delta) {
                    if done {
                        completed = true;
                        break;
                    }
                }
                buffer.clear();
            }

            if completed {
                break;
            }
        }

        // 处理流末尾未以换行结束的最后一行
        if !completed && !byte_buf.is_empty() {
            let tail = String::from_utf8_lossy(&byte_buf);
            let _ = process_sse_line(tail.trim_end_matches(&['\r', '\n'][..]), &mut full_text, &mut on_delta);
        }

        if full_text.is_empty() {
            return Err(CoreError::Provider(
                messages::empty_model_translation(locale).to_string(),
            ));
        }

        Ok(full_text)
    }
}

/// 处理单行 SSE 数据，返回 `Some(true)` 表示流已收到完成事件
fn process_sse_line<F>(line: &str, full_text: &mut String, on_delta: &mut F) -> Option<bool>
where
    F: FnMut(String),
{
    let data = line.strip_prefix("data:")?.trim();
    if data.is_empty() || data == "[DONE]" {
        return Some(false);
    }

    if let Some(texts) = extract_sse_text_deltas(data) {
        for piece in texts {
            if !piece.is_empty() {
                full_text.push_str(&piece);
                on_delta(piece);
            }
        }
    }

    let is_completed = serde_json::from_str::<Value>(data)
        .ok()
        .and_then(|v| v.get("event_type").and_then(Value::as_str).map(|t| t == "interaction.completed"))
        .unwrap_or(false);

    Some(is_completed)
}

/// 从单条 Interactions API SSE JSON 载荷中提取可展示的文本片段
/// 兼容 `step.start`（含 `model_output` 首块文本）与 `step.delta`，忽略思考过程 `thought`
pub fn extract_sse_text_deltas(json_str: &str) -> Option<Vec<String>> {
    let value: Value = serde_json::from_str(json_str).ok()?;
    let event_type = value.get("event_type").and_then(Value::as_str)?;

    match event_type {
        "step.start" => {
            let step = value.get("step")?;
            if step.get("type").and_then(Value::as_str) != Some("model_output") {
                return None;
            }
            let content = step.get("content")?.as_array()?;
            let mut texts = Vec::new();
            for item in content {
                if item.get("type").and_then(Value::as_str) == Some("text") {
                    if let Some(text) = item.get("text").and_then(Value::as_str) {
                        if !text.is_empty() {
                            texts.push(text.to_string());
                        }
                    }
                }
            }
            if texts.is_empty() {
                None
            } else {
                Some(texts)
            }
        }
        "step.delta" => {
            let delta = value.get("delta")?;
            if delta.get("type").and_then(Value::as_str) != Some("text") {
                return None;
            }
            let text = delta.get("text").and_then(Value::as_str)?;
            if text.is_empty() {
                None
            } else {
                Some(vec![text.to_string()])
            }
        }
        _ => None,
    }
}

/// 解析 Gemini API 错误响应体中的 message 字段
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
    use crate::types::resolve_translate_mode;

    #[test]
    fn extract_step_start_initial_text() {
        let payload = r#"{
            "event_type": "step.start",
            "index": 1,
            "step": {
                "type": "model_output",
                "content": [{"type": "text", "text": "你好，"}]
            }
        }"#;
        assert_eq!(extract_sse_text_deltas(payload), Some(vec!["你好，".to_string()]));
    }

    #[test]
    fn extract_step_delta_text() {
        let payload = r#"{
            "event_type": "step.delta",
            "index": 1,
            "delta": {"type": "text", "text": "世界！"}
        }"#;
        assert_eq!(extract_sse_text_deltas(payload), Some(vec!["世界！".to_string()]));
    }

    #[test]
    fn ignore_thought_step() {
        let payload = r#"{
            "event_type": "step.start",
            "index": 0,
            "step": {"type": "thought", "signature": "abc"}
        }"#;
        assert_eq!(extract_sse_text_deltas(payload), None);
    }

    #[test]
    fn resolve_mode_auto_cases() {
        assert_eq!(resolve_translate_mode("serendipity", TranslateMode::Auto), TranslateMode::Word);
        assert_eq!(resolve_translate_mode("take off", TranslateMode::Auto), TranslateMode::Word);
        assert_eq!(resolve_translate_mode("你好世界", TranslateMode::Auto), TranslateMode::Word);
        assert_eq!(
            resolve_translate_mode("Hello, how are you?", TranslateMode::Auto),
            TranslateMode::Sentence
        );
        assert_eq!(
            resolve_translate_mode("line1\nline2", TranslateMode::Auto),
            TranslateMode::Sentence
        );
        assert_eq!(
            resolve_translate_mode("apple", TranslateMode::Sentence),
            TranslateMode::Sentence
        );
    }
}
