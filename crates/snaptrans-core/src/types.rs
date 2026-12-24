use serde::{Deserialize, Serialize};

/// 翻译模式：自动识别、词典释义、整句翻译、截图翻译或实时语音翻译
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TranslateMode {
    Auto,
    Word,
    Sentence,
    Screenshot,
    Voice,
}

impl TranslateMode {
    /// 转换为持久化存储使用的字符串标识
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Auto => "auto",
            Self::Word => "word",
            Self::Sentence => "sentence",
            Self::Screenshot => "screenshot",
            Self::Voice => "voice",
        }
    }

    /// 从持久化存储的字符串标识恢复模式
    pub fn from_storage_str(value: &str) -> Self {
        match value {
            "word" => Self::Word,
            "sentence" => Self::Sentence,
            "screenshot" => Self::Screenshot,
            "voice" => Self::Voice,
            _ => Self::Auto,
        }
    }
}

/// 发起词句翻译的请求参数
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslateRequest {
    pub text: String,
    pub source_lang: String,
    pub target_lang: String,
    pub mode: TranslateMode,
}

/// 推送给前端的流式翻译事件
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum TranslateStreamEvent {
    /// 已解析最终模式并开始请求
    Started { resolved_mode: TranslateMode },
    /// 模型增量输出的译文片段
    Delta { text: String },
    /// 翻译完成并已写入历史记录（含是否继承已有收藏状态）
    Completed {
        full_text: String,
        history_id: i64,
        is_favorite: bool,
    },
    /// 翻译过程中发生错误
    Error { message: String },
}

/// 翻译历史与生词本记录
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryRecord {
    pub id: i64,
    pub source_text: String,
    pub translated_text: String,
    pub source_lang: String,
    pub target_lang: String,
    pub mode: TranslateMode,
    pub model: String,
    pub is_favorite: bool,
    pub created_at: String,
}

/// 默认界面语言偏好（跟随系统）
pub const DEFAULT_LANGUAGE: &str = "system";
/// 默认朗读引擎（系统语音）
pub const DEFAULT_TTS_ENGINE: &str = "system";
/// 默认 AI 朗读音色（清晰沉稳）
pub const DEFAULT_TTS_VOICE: &str = "Kore";
/// 支持的精选 AI 朗读音色列表
pub const SUPPORTED_TTS_VOICES: &[&str] = &["Kore", "Zephyr", "Puck", "Charon", "Sulafat"];
/// 默认全局截图翻译快捷键
pub const DEFAULT_SHORTCUT_SCREENSHOT: &str = "F2";
/// 默认全局呼出主窗口快捷键
pub const DEFAULT_SHORTCUT_TOGGLE_MAIN: &str = "Alt+Q";

/// 规范化朗读引擎设置值：仅 `"ai"` 生效，其余一律回退为 `"system"`
pub fn normalize_tts_engine(value: &str) -> &'static str {
    if value.trim().eq_ignore_ascii_case("ai") {
        "ai"
    } else {
        DEFAULT_TTS_ENGINE
    }
}

/// 规范化 AI 朗读音色设置值：匹配精选音色集合，否则回退为 `"Kore"`
pub fn normalize_tts_voice(value: &str) -> &'static str {
    let trimmed = value.trim();
    SUPPORTED_TTS_VOICES
        .iter()
        .copied()
        .find(|voice| *voice == trimmed)
        .unwrap_or(DEFAULT_TTS_VOICE)
}

/// 朗读引擎类型
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TtsEngine {
    #[default]
    System,
    Ai,
}

impl TtsEngine {
    /// 从存储字符串解析朗读引擎
    pub fn from_storage_str(value: &str) -> Self {
        if normalize_tts_engine(value) == "ai" {
            Self::Ai
        } else {
            Self::System
        }
    }

    /// 转换为持久化存储字符串
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::System => "system",
            Self::Ai => "ai",
        }
    }
}

/// 发起文字朗读的统一请求参数
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsRequest {
    pub text: String,
    #[serde(default)]
    pub voice: Option<String>,
    #[serde(default)]
    pub lang_hint: Option<String>,
}

/// 推送给前端的 AI 语音流式事件
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum TtsStreamEvent {
    /// 增量 24kHz 16-bit LE 单声道 PCM 音频片段
    AudioChunk {
        pcm_base64: String,
        sample_rate: u32,
    },
    /// 全部音频片段发送完成
    Completed,
    /// 合成失败（`code` 与展示文案解耦，便于前端精确识别缺密钥等状态）
    Error {
        code: Option<String>,
        message: String,
    },
}

fn default_language() -> String {
    DEFAULT_LANGUAGE.to_string()
}

fn default_tts_engine() -> String {
    DEFAULT_TTS_ENGINE.to_string()
}

fn default_tts_voice() -> String {
    DEFAULT_TTS_VOICE.to_string()
}

fn default_shortcut_screenshot() -> String {
    DEFAULT_SHORTCUT_SCREENSHOT.to_string()
}

fn default_shortcut_toggle_main() -> String {
    DEFAULT_SHORTCUT_TOGGLE_MAIN.to_string()
}

fn default_auto_check_updates() -> bool {
    true
}

/// 应用全局设置
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub gemini_api_key: String,
    pub gemini_model: String,
    pub default_source_lang: String,
    pub default_target_lang: String,
    pub theme: String,
    /// 界面语言偏好（`"system"` / `"zh-CN"` / `"en"`）
    #[serde(default = "default_language")]
    pub language: String,
    /// 朗读引擎偏好（`"system"` / `"ai"`）
    #[serde(default = "default_tts_engine")]
    pub tts_engine: String,
    /// AI 朗读音色偏好（精选 5 档音色之一，默认 `"Kore"`）
    #[serde(default = "default_tts_voice")]
    pub tts_voice: String,
    #[serde(default = "default_shortcut_screenshot")]
    pub shortcut_screenshot: String,
    #[serde(default = "default_shortcut_toggle_main")]
    pub shortcut_toggle_main: String,
    /// 启动或后台驻留时是否自动静默检查更新
    #[serde(default = "default_auto_check_updates")]
    pub auto_check_updates: bool,
    /// 用户主动忽略的更新版本号（空字符串表示未忽略）
    #[serde(default)]
    pub ignored_update_version: String,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            gemini_api_key: String::new(),
            gemini_model: crate::translator::DEFAULT_GEMINI_MODEL.to_string(),
            default_source_lang: "auto".to_string(),
            default_target_lang: "zh-CN".to_string(),
            theme: "system".to_string(),
            language: default_language(),
            tts_engine: default_tts_engine(),
            tts_voice: default_tts_voice(),
            shortcut_screenshot: default_shortcut_screenshot(),
            shortcut_toggle_main: default_shortcut_toggle_main(),
            auto_check_updates: default_auto_check_updates(),
            ignored_update_version: String::new(),
        }
    }
}

/// 句子分隔标点集合，用于自动判断输入是词组还是句子
const SENTENCE_PUNCTUATION: &[char] = &['.', '?', '!', ',', ';', '。', '？', '！', '，', '；'];

/// 根据文本长度、词数与标点解析实际翻译模式
pub fn resolve_translate_mode(text: &str, requested: TranslateMode) -> TranslateMode {
    if requested != TranslateMode::Auto {
        return requested;
    }

    let trimmed = text.trim();
    if trimmed.is_empty() || trimmed.contains('\n') {
        return TranslateMode::Sentence;
    }

    let char_count = trimmed.chars().count();
    let word_count = trimmed.split_whitespace().count();
    let has_sentence_punct = trimmed.chars().any(|ch| SENTENCE_PUNCTUATION.contains(&ch));

    if char_count <= 32 && word_count <= 3 && !has_sentence_punct {
        TranslateMode::Word
    } else {
        TranslateMode::Sentence
    }
}
