use std::future::Future;
use std::pin::Pin;

use serde::Deserialize;
use serde_json::{json, Value};

use crate::error::CoreError;
use crate::i18n::{messages, AppLocale};
use crate::screenshot::{
    sanitize_blocks, NormalizedRect, ScreenshotTranslateRequest, ScreenshotTranslator,
    TranslatedBlock,
};
use crate::translator::language_label;

/// Gemini Interactions API 非流式端点
const GEMINI_INTERACTIONS_URL: &str =
    "https://generativelanguage.googleapis.com/v1beta/interactions";

/// Gemini Interactions API 修订版本号
const GEMINI_API_REVISION: &str = "2026-05-20";

/// 单个模型输出块的反序列化结构
#[derive(Debug, Deserialize)]
struct RawBlock {
    #[serde(default)]
    box_2d: Option<[f32; 4]>,
    #[serde(default)]
    source: String,
    #[serde(default)]
    translation: String,
    #[serde(default = "default_raw_line_count")]
    line_count: u32,
    #[serde(default)]
    is_heading: bool,
}

fn default_raw_line_count() -> u32 {
    1
}

#[derive(Debug, Deserialize)]
struct RawBlocksEnvelope {
    #[serde(default)]
    blocks: Vec<RawBlock>,
}

/// 基于 Gemini Interactions API 结构化输出的段落级截图翻译实现
pub struct GeminiScreenshotTranslator {
    client: reqwest::Client,
}

impl GeminiScreenshotTranslator {
    /// 使用共享 HTTP 客户端创建实例
    pub fn new(client: reqwest::Client) -> Self {
        Self { client }
    }
}

impl ScreenshotTranslator for GeminiScreenshotTranslator {
    fn translate_screenshot<'a>(
        &'a self,
        api_key: &'a str,
        model: &'a str,
        request: &'a ScreenshotTranslateRequest,
    ) -> Pin<Box<dyn Future<Output = Result<Vec<TranslatedBlock>, CoreError>> + Send + 'a>> {
        Box::pin(async move {
            let api_key = api_key.trim();
            if api_key.is_empty() {
                return Err(CoreError::MissingApiKey);
            }
            if request.image_jpeg_base64.trim().is_empty() {
                return Err(CoreError::InvalidInput(
                    messages::screenshot_data_empty(request.locale).to_string(),
                ));
            }

            let system_instruction =
                build_screenshot_instruction(&request.source_lang, &request.target_lang);
            let target_name = language_label(&request.target_lang);

            let payload = json!({
                "model": model.trim(),
                "system_instruction": system_instruction,
                "input": [
                    {
                        "type": "text",
                        "text": format!("请按自然段识别图中文字，合并同一段落的多行，返回归一化坐标与{target_name}整段译文。")
                    },
                    {
                        "type": "image",
                        "data": request.image_jpeg_base64,
                        "mime_type": "image/jpeg"
                    }
                ],
                "response_format": {
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": {
                        "type": "object",
                        "properties": {
                            "blocks": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "box_2d": {
                                            "type": "array",
                                            "items": { "type": "number" },
                                            "minItems": 4,
                                            "maxItems": 4
                                        },
                                        "source": { "type": "string" },
                                        "translation": { "type": "string" },
                                        "line_count": { "type": "integer", "minimum": 1 },
                                        "is_heading": { "type": "boolean" }
                                    },
                                    "required": ["box_2d", "source", "translation", "line_count", "is_heading"]
                                }
                            }
                        },
                        "required": ["blocks"]
                    }
                },
                "store": false
            });

            let response = self
                .client
                .post(GEMINI_INTERACTIONS_URL)
                .header("x-goog-api-key", api_key)
                .header("Content-Type", "application/json")
                .header("Api-Revision", GEMINI_API_REVISION)
                .json(&payload)
                .send()
                .await?;

            if !response.status().is_success() {
                let status = response.status();
                let body = response.text().await.unwrap_or_default();
                let message = extract_error_message(&body)
                    .unwrap_or_else(|| messages::screenshot_http_failed(request.locale, status));
                return Err(CoreError::Provider(message));
            }

            let body = response.text().await?;
            parse_interactions_blocks_localized(&body, request.locale)
        })
    }
}

/// 构建段落级截图识译系统指令
fn build_screenshot_instruction(source_lang: &str, target_lang: &str) -> String {
    let target = language_label(target_lang);
    let source_hint = if source_lang == "auto" {
        "自动识别图中文字语言。".to_string()
    } else {
        format!("图中主要文字语言为{}。", language_label(source_lang))
    };

    format!(
        "你是高精度的视觉文档翻译引擎。{source_hint}请识别图片中的文字并翻译为{target}，严格遵守以下规则：\n\
        1. 按视觉自然段（Paragraph / 独立标题 / 按钮 / 列表项）分组，必须将属于同一自然段的多行文字合并为单一 block，不要按单行拆分。\n\
        2. 不同栏、不同标题、独立按钮或气泡之间必须分开为不同 block。\n\
        3. 每个 block 的 box_2d 为包围该完整段落的归一化坐标 [ymin, xmin, ymax, xmax]，范围 0 到 1000。box_2d 必须完整包住该段最左端（包含列表序号如 1. / 2. / •）到最右端最后一个字符及末尾标点（如 , such as: / . / )），宁可四周多留 1% 富余，绝不能切掉首尾字符或序号。\n\
        4. source 填入该段落合并后的完整原文；translation 填入自然通顺的{target}整段译文，保持原意。\n\
        5. line_count 填入该段原文在原图中实际占用的行数（整数，>= 1）。\n\
        6. is_heading 标识该块是否为标题（主标题/小节标题为 true，正文与列表项为 false）。\n\
        7. 如果图片中没有可翻译文字，返回 {{\"blocks\": []}}。"
    )
}

/// 从 Gemini Interactions API 响应体中解析段落级 `TranslatedBlock` 列表
pub fn parse_interactions_blocks(response_body: &str) -> Result<Vec<TranslatedBlock>, CoreError> {
    parse_interactions_blocks_localized(response_body, AppLocale::ZhCn)
}

/// 从 Gemini Interactions API 响应体中解析段落级 `TranslatedBlock` 列表（按指定界面语言输出错误）
pub fn parse_interactions_blocks_localized(
    response_body: &str,
    locale: AppLocale,
) -> Result<Vec<TranslatedBlock>, CoreError> {
    let root: Value = serde_json::from_str(response_body)
        .map_err(|e| CoreError::Provider(messages::response_json_parse_failed(locale, &e.to_string())))?;

    let text = extract_model_output_text(&root)
        .ok_or_else(|| CoreError::Provider(messages::model_no_ocr_result(locale).to_string()))?;

    let cleaned = strip_markdown_fence(text.trim());
    let envelope: RawBlocksEnvelope = serde_json::from_str(cleaned)
        .map_err(|e| CoreError::Provider(messages::blocks_parse_failed(locale, &e.to_string())))?;

    let blocks = envelope
        .blocks
        .into_iter()
        .map(|raw| TranslatedBlock {
            bbox: raw.box_2d.and_then(NormalizedRect::from_box_2d),
            source: raw.source,
            translation: raw.translation,
            line_count: raw.line_count.max(1),
            is_heading: raw.is_heading,
        })
        .collect();

    Ok(sanitize_blocks(blocks))
}

/// 提取 `steps` 数组中最后一个 `model_output` 步骤的合并文本
fn extract_model_output_text(root: &Value) -> Option<String> {
    let steps = root.get("steps")?.as_array()?;
    let output_step = steps
        .iter()
        .rev()
        .find(|step| step.get("type").and_then(Value::as_str) == Some("model_output"))?;
    let content = output_step.get("content")?.as_array()?;
    let mut joined = String::new();
    for item in content {
        if item.get("type").and_then(Value::as_str) == Some("text") {
            if let Some(t) = item.get("text").and_then(Value::as_str) {
                joined.push_str(t);
            }
        }
    }
    if joined.is_empty() {
        None
    } else {
        Some(joined)
    }
}

/// 剥离模型偶发包裹的 ```json ... ``` 围栏
fn strip_markdown_fence(text: &str) -> &str {
    let trimmed = text.trim();
    if let Some(rest) = trimmed.strip_prefix("```json") {
        return rest.trim().strip_suffix("```").unwrap_or(rest).trim();
    }
    if let Some(rest) = trimmed.strip_prefix("```") {
        return rest.trim().strip_suffix("```").unwrap_or(rest).trim();
    }
    trimmed
}

/// 提取 API 错误 JSON 中的 message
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
    fn parse_multiline_merged_paragraph_and_clamp_bbox() {
        let body = r#"{
            "steps": [
                {"type": "thought", "signature": "abc"},
                {
                    "type": "model_output",
                    "content": [{
                        "type": "text",
                        "text": "{\"blocks\":[{\"box_2d\":[-5,100,450,1020],\"source\":\"Hello world this is a long paragraph.\",\"translation\":\"你好，这是一整段合并后的译文。\",\"line_count\":2,\"is_heading\":false},{\"box_2d\":[500,100,501,105],\"source\":\"Tiny\",\"translation\":\"微小\",\"line_count\":1,\"is_heading\":true}]}"
                    }]
                }
            ]
        }"#;

        let blocks = parse_interactions_blocks(body).unwrap();
        assert_eq!(blocks.len(), 2);

        let first_box = blocks[0].bbox.unwrap();
        assert_eq!(first_box.y_min, 0.0);
        assert_eq!(first_box.x_max, 1000.0);
        assert_eq!(blocks[0].translation, "你好，这是一整段合并后的译文。");
        assert_eq!(blocks[0].line_count, 2);
        assert!(!blocks[0].is_heading);

        // 过小无效框降级为 None，展示层自动走文本对照兜底
        assert_eq!(blocks[1].bbox, None);
        assert_eq!(blocks[1].line_count, 1);
        assert!(blocks[1].is_heading);
    }

    #[test]
    fn parse_empty_blocks_when_no_text() {
        let body = r#"{
            "steps": [{
                "type": "model_output",
                "content": [{
                    "type": "text",
                    "text": "```json\n{\"blocks\": []}\n```"
                }]
            }]
        }"#;

        let blocks = parse_interactions_blocks(body).unwrap();
        assert!(blocks.is_empty());
    }
}
