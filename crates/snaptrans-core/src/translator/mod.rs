pub mod gemini;

pub use gemini::GeminiTranslator;

use crate::types::TranslateMode;

/// 默认使用的 Gemini 模型
pub const DEFAULT_GEMINI_MODEL: &str = "gemini-4-hydrogen";

/// 将内部语言代码转换为提示词使用的语言名称
pub fn language_label(code: &str) -> &'static str {
    match code {
        "auto" => "自动检测",
        "zh-CN" => "简体中文",
        "en" => "英语",
        "ja" => "日语",
        "ko" => "韩语",
        "fr" => "法语",
        "de" => "德语",
        "es" => "西班牙语",
        _ => "目标语言",
    }
}

/// 根据源/目标语言与模式构建系统指令
pub fn build_system_instruction(source_lang: &str, target_lang: &str, mode: TranslateMode) -> String {
    let target = language_label(target_lang);
    let source_hint = if source_lang == "auto" {
        "请自动识别原文语言。".to_string()
    } else {
        format!("原文语言为{}。", language_label(source_lang))
    };

    match mode {
        TranslateMode::Word => format!(
            "你是一本简洁精准的多语词典。{source_hint}请将用户输入翻译并解析为{target}，按以下精简格式输出：\n\
            1. 音标/读音（仅在适用时给出）\n\
            2. 词性与核心释义（每行一条，不超过 4 条）\n\
            3. 1~2 句简短地道的双语例句\n\
            不要输出开场白、客套话或额外总结。"
        ),
        TranslateMode::Sentence
        | TranslateMode::Auto
        | TranslateMode::Screenshot
        | TranslateMode::Voice => format!(
            "你是一名专业翻译。{source_hint}请将用户输入准确、自然地翻译为{target}，完整保留原文语气、格式与换行。\n\
            仅输出译文正文，不要添加解释、引号包裹或多余寒暄。"
        ),
    }
}
