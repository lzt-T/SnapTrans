pub mod gemini;

use std::future::Future;
use std::pin::Pin;

use serde::{Deserialize, Serialize};

use crate::error::CoreError;
use crate::i18n::AppLocale;

pub use gemini::GeminiScreenshotTranslator;

/// 归一化矩形坐标（0–1000），与具体模型和图片物理分辨率解耦
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NormalizedRect {
    pub y_min: f32,
    pub x_min: f32,
    pub y_max: f32,
    pub x_max: f32,
}

impl NormalizedRect {
    /// 从模型返回的 `[ymin, xmin, ymax, xmax]` 归一化数组构造并修正越界坐标
    /// 若宽高小于 2（即小于画面 0.2%），视为无效框返回 `None`
    pub fn from_box_2d(coords: [f32; 4]) -> Option<Self> {
        let [raw_y1, raw_x1, raw_y2, raw_x2] = coords;
        if coords.iter().any(|v| !v.is_finite()) {
            return None;
        }
        let y_min = raw_y1.min(raw_y2).clamp(0.0, 1000.0);
        let y_max = raw_y1.max(raw_y2).clamp(0.0, 1000.0);
        let x_min = raw_x1.min(raw_x2).clamp(0.0, 1000.0);
        let x_max = raw_x1.max(raw_x2).clamp(0.0, 1000.0);

        if (y_max - y_min) < 2.0 || (x_max - x_min) < 2.0 {
            return None;
        }

        Some(Self {
            y_min,
            x_min,
            y_max,
            x_max,
        })
    }
}

fn default_line_count() -> u32 {
    1
}

/// 统一的段落级截图翻译结果块，展示层据此决定原图贴字或文本对照降级
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslatedBlock {
    pub bbox: Option<NormalizedRect>,
    pub source: String,
    pub translation: String,
    #[serde(default = "default_line_count")]
    pub line_count: u32,
    #[serde(default)]
    pub is_heading: bool,
}

/// 截图翻译输入参数
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenshotTranslateRequest {
    pub image_jpeg_base64: String,
    pub source_lang: String,
    pub target_lang: String,
    /// 当前界面语言（仅用于错误文案本地化，不影响翻译提示词）
    #[serde(default)]
    pub locale: AppLocale,
}

/// 返回给前端的完整截图翻译结果
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenshotTranslateResult {
    pub blocks: Vec<TranslatedBlock>,
    pub model: String,
    pub history_id: Option<i64>,
    #[serde(default)]
    pub is_favorite: bool,
}

/// 模型无关的截图翻译策略接口，后续可扩展 Qwen-VL 或「本地 OCR + 文本模型」
pub trait ScreenshotTranslator: Send + Sync {
    fn translate_screenshot<'a>(
        &'a self,
        api_key: &'a str,
        model: &'a str,
        request: &'a ScreenshotTranslateRequest,
    ) -> Pin<Box<dyn Future<Output = Result<Vec<TranslatedBlock>, CoreError>> + Send + 'a>>;
}

/// 清洗模型返回块：去除首尾空白、兜底行数并过滤原文与译文均为空的条目
pub fn sanitize_blocks(blocks: Vec<TranslatedBlock>) -> Vec<TranslatedBlock> {
    blocks
        .into_iter()
        .filter_map(|mut block| {
            block.source = block.source.trim().to_string();
            block.translation = block.translation.trim().to_string();
            block.line_count = block.line_count.max(1);
            if block.source.is_empty() && block.translation.is_empty() {
                None
            } else {
                Some(block)
            }
        })
        .collect()
}

/// 将段落块汇总为原文/译文纯文本，供历史记录归档与全量复制复用
pub fn join_blocks_text(blocks: &[TranslatedBlock]) -> (String, String) {
    let sources: Vec<&str> = blocks
        .iter()
        .map(|b| b.source.as_str())
        .filter(|s| !s.is_empty())
        .collect();
    let translations: Vec<&str> = blocks
        .iter()
        .map(|b| b.translation.as_str())
        .filter(|s| !s.is_empty())
        .collect();
    (sources.join("\n\n"), translations.join("\n\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalized_rect_clamps_and_orders() {
        let rect = NormalizedRect::from_box_2d([1050.0, -20.0, 120.0, 880.0]).unwrap();
        assert_eq!(rect.y_min, 120.0);
        assert_eq!(rect.y_max, 1000.0);
        assert_eq!(rect.x_min, 0.0);
        assert_eq!(rect.x_max, 880.0);
    }

    #[test]
    fn normalized_rect_rejects_tiny_or_nan_boxes() {
        assert_eq!(NormalizedRect::from_box_2d([10.0, 10.0, 11.5, 100.0]), None);
        assert_eq!(NormalizedRect::from_box_2d([0.0, f32::NAN, 100.0, 100.0]), None);
    }

    #[test]
    fn sanitize_and_join_blocks() {
        let raw = vec![
            TranslatedBlock {
                bbox: None,
                source: "  First paragraph  ".to_string(),
                translation: " 第一段 ".to_string(),
                line_count: 0,
                is_heading: false,
            },
            TranslatedBlock {
                bbox: None,
                source: "   ".to_string(),
                translation: "\n".to_string(),
                line_count: 1,
                is_heading: false,
            },
            TranslatedBlock {
                bbox: NormalizedRect::from_box_2d([10.0, 20.0, 200.0, 300.0]),
                source: "Second".to_string(),
                translation: "第二段".to_string(),
                line_count: 2,
                is_heading: true,
            },
        ];
        let cleaned = sanitize_blocks(raw);
        assert_eq!(cleaned.len(), 2);
        assert_eq!(cleaned[0].line_count, 1);
        assert_eq!(cleaned[1].line_count, 2);
        assert!(cleaned[1].is_heading);
        let (src, dst) = join_blocks_text(&cleaned);
        assert_eq!(src, "First paragraph\n\nSecond");
        assert_eq!(dst, "第一段\n\n第二段");
    }
}
