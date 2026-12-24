use serde::{Deserialize, Serialize};

/// 应用当前生效的界面语言枚举（首批支持简体中文与英文，非中文统一回退为英文）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum AppLocale {
    #[default]
    #[serde(rename = "zh-CN")]
    ZhCn,
    #[serde(rename = "en")]
    En,
}

impl AppLocale {
    /// 返回标准 BCP-47 语言标识
    pub fn as_bcp47(&self) -> &'static str {
        match self {
            Self::ZhCn => "zh-CN",
            Self::En => "en",
        }
    }

    /// 根据操作系统语言标签解析有效语言：以 `zh` 开头（忽略大小写）归为简体中文，其余回退为英文
    pub fn from_system_tag(tag: Option<&str>) -> Self {
        let Some(raw) = tag.map(str::trim).filter(|s| !s.is_empty()) else {
            return Self::En;
        };
        let lower = raw.to_ascii_lowercase();
        if lower == "zh" || lower.starts_with("zh-") || lower.starts_with("zh_") {
            Self::ZhCn
        } else {
            Self::En
        }
    }

    /// 检测当前操作系统语言
    pub fn detect_system() -> Self {
        Self::from_system_tag(sys_locale::get_locale().as_deref())
    }

    /// 将设置项中的语言偏好（`"system"` / `"zh-CN"` / `"en"`）解析为有效语言
    pub fn resolve(pref: &str) -> Self {
        match pref.trim() {
            "zh-CN" => Self::ZhCn,
            "en" => Self::En,
            _ => Self::detect_system(),
        }
    }
}

/// 根据有效语言推导新用户的默认目标翻译语言
pub fn default_target_lang_for_locale(locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::ZhCn => "zh-CN",
        AppLocale::En => "en",
    }
}

/// 根据当前操作系统语言推导新用户的默认目标翻译语言
pub fn default_target_lang_for_system() -> &'static str {
    default_target_lang_for_locale(AppLocale::detect_system())
}

/// 统一的核心层错误与状态文案本地化函数集
pub mod messages {
    use super::AppLocale;

    pub fn invalid_input(locale: AppLocale, detail: &str) -> String {
        match locale {
            AppLocale::ZhCn => format!("输入内容无效：{detail}"),
            AppLocale::En => format!("Invalid input: {detail}"),
        }
    }

    pub fn missing_api_key(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "请先在设置中填写 Gemini API Key",
            AppLocale::En => "Please enter your Gemini API Key in Settings first",
        }
    }

    pub fn missing_api_key_main_app(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "请先在 SnapTrans 主应用中填写 Gemini API Key",
            AppLocale::En => "Please enter your Gemini API Key in the SnapTrans app first",
        }
    }

    pub fn network_error(locale: AppLocale, detail: &str) -> String {
        match locale {
            AppLocale::ZhCn => format!("网络请求失败：{detail}"),
            AppLocale::En => format!("Network request failed: {detail}"),
        }
    }

    pub fn provider_error(locale: AppLocale, detail: &str) -> String {
        match locale {
            AppLocale::ZhCn => format!("翻译服务返回错误：{detail}"),
            AppLocale::En => format!("Translation service error: {detail}"),
        }
    }

    pub fn storage_error(locale: AppLocale, detail: &str) -> String {
        match locale {
            AppLocale::ZhCn => format!("本地存储操作失败：{detail}"),
            AppLocale::En => format!("Local storage error: {detail}"),
        }
    }

    pub fn cancelled(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "操作已取消",
            AppLocale::En => "Operation cancelled",
        }
    }

    pub fn empty_translate_input(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "请输入需要翻译的内容",
            AppLocale::En => "Please enter text to translate",
        }
    }

    pub fn http_request_failed(locale: AppLocale, status: reqwest::StatusCode) -> String {
        match locale {
            AppLocale::ZhCn => format!("HTTP {status}：请求失败，请检查网络或 API Key"),
            AppLocale::En => {
                format!("HTTP {status}: Request failed. Please check your network or API Key")
            }
        }
    }

    pub fn empty_model_translation(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "模型未返回有效译文，请重试",
            AppLocale::En => "The model returned no valid translation. Please try again",
        }
    }

    pub fn screenshot_data_empty(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "截图数据为空",
            AppLocale::En => "Screenshot data is empty",
        }
    }

    pub fn screenshot_http_failed(locale: AppLocale, status: reqwest::StatusCode) -> String {
        match locale {
            AppLocale::ZhCn => format!("HTTP {status}：截图翻译请求失败"),
            AppLocale::En => format!("HTTP {status}: Screenshot translation request failed"),
        }
    }

    pub fn response_json_parse_failed(locale: AppLocale, detail: &str) -> String {
        match locale {
            AppLocale::ZhCn => format!("响应 JSON 解析失败：{detail}"),
            AppLocale::En => format!("Failed to parse response JSON: {detail}"),
        }
    }

    pub fn model_no_ocr_result(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "模型未返回有效识别结果",
            AppLocale::En => "The model returned no valid recognition result",
        }
    }

    pub fn blocks_parse_failed(locale: AppLocale, detail: &str) -> String {
        match locale {
            AppLocale::ZhCn => format!("翻译块结构解析失败：{detail}"),
            AppLocale::En => format!("Failed to parse translated blocks: {detail}"),
        }
    }

    pub fn voice_build_request_failed(locale: AppLocale, detail: &str) -> String {
        match locale {
            AppLocale::ZhCn => format!("构建语音连接请求失败：{detail}"),
            AppLocale::En => format!("Failed to build voice connection request: {detail}"),
        }
    }

    pub fn api_key_invalid_chars(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "API Key 包含非法字符",
            AppLocale::En => "API Key contains invalid characters",
        }
    }

    pub fn voice_connect_failed(locale: AppLocale, detail: &str) -> String {
        match locale {
            AppLocale::ZhCn => format!("连接实时语音服务失败：{detail}"),
            AppLocale::En => format!("Failed to connect to live voice service: {detail}"),
        }
    }

    pub fn voice_send_config_failed(locale: AppLocale, detail: &str) -> String {
        match locale {
            AppLocale::ZhCn => format!("发送语音会话配置失败：{detail}"),
            AppLocale::En => format!("Failed to send voice session config: {detail}"),
        }
    }

    pub fn voice_send_audio_failed(locale: AppLocale, detail: &str) -> String {
        match locale {
            AppLocale::ZhCn => format!("发送音频数据失败：{detail}"),
            AppLocale::En => format!("Failed to send audio data: {detail}"),
        }
    }

    pub fn voice_audio_interrupted(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "音频上传中断",
            AppLocale::En => "Audio upload interrupted",
        }
    }

    pub fn voice_stopped(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "已停止录音",
            AppLocale::En => "Recording stopped",
        }
    }

    pub fn voice_closed_with_code(locale: AppLocale, code: impl std::fmt::Display) -> String {
        match locale {
            AppLocale::ZhCn => format!("连接已关闭（{code}）"),
            AppLocale::En => format!("Connection closed ({code})"),
        }
    }

    pub fn voice_closed_with_reason(
        locale: AppLocale,
        code: impl std::fmt::Display,
        reason: &str,
    ) -> String {
        match locale {
            AppLocale::ZhCn => format!("连接已关闭（{code}）：{reason}"),
            AppLocale::En => format!("Connection closed ({code}): {reason}"),
        }
    }

    pub fn voice_closed_by_server(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "服务端已关闭连接",
            AppLocale::En => "Server closed the connection",
        }
    }

    pub fn voice_connection_error(locale: AppLocale, detail: &str) -> String {
        match locale {
            AppLocale::ZhCn => format!("实时语音连接异常：{detail}"),
            AppLocale::En => format!("Live voice connection error: {detail}"),
        }
    }

    pub fn voice_disconnected_unexpectedly(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "连接异常断开",
            AppLocale::En => "Connection dropped unexpectedly",
        }
    }

    pub fn voice_server_disconnected(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "服务端已断开连接",
            AppLocale::En => "Server disconnected",
        }
    }

    pub fn voice_session_expiring(locale: AppLocale, left: Option<&str>) -> String {
        match locale {
            AppLocale::ZhCn => {
                let remaining = left.unwrap_or("即将断开");
                format!("会话即将到期（{remaining}），请重新开始录音")
            }
            AppLocale::En => {
                let remaining = left.unwrap_or("soon");
                format!("Session expiring ({remaining}). Please start recording again")
            }
        }
    }

    pub fn ffi_create_db_dir_failed(locale: AppLocale, detail: &str) -> String {
        match locale {
            AppLocale::ZhCn => format!("创建数据库目录失败：{detail}"),
            AppLocale::En => format!("Failed to create database directory: {detail}"),
        }
    }

    pub fn ffi_init_http_failed(locale: AppLocale, detail: &str) -> String {
        match locale {
            AppLocale::ZhCn => format!("初始化 HTTP 客户端失败：{detail}"),
            AppLocale::En => format!("Failed to initialize HTTP client: {detail}"),
        }
    }

    pub fn ffi_init_runtime_failed(locale: AppLocale, detail: &str) -> String {
        match locale {
            AppLocale::ZhCn => format!("初始化异步运行时失败：{detail}"),
            AppLocale::En => format!("Failed to initialize async runtime: {detail}"),
        }
    }

    pub fn ffi_empty_selection(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "未检测到可翻译的选中文本",
            AppLocale::En => "No translatable selected text detected",
        }
    }

    pub fn empty_tts_input(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "没有可朗读的文本内容",
            AppLocale::En => "No text available to speak",
        }
    }

    pub fn tts_missing_api_key(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "请先在设置中填写 Gemini API Key 后再使用 AI 语音",
            AppLocale::En => "Please enter your Gemini API Key in Settings to use AI voice",
        }
    }

    pub fn tts_http_failed(locale: AppLocale, status: reqwest::StatusCode) -> String {
        match locale {
            AppLocale::ZhCn => format!("HTTP {status}：语音合成请求失败，请检查网络或 API Key"),
            AppLocale::En => format!(
                "HTTP {status}: Speech synthesis failed. Please check your network or API Key"
            ),
        }
    }

    pub fn tts_empty_audio(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "未收到有效音频数据，请重试",
            AppLocale::En => "No valid audio data was returned. Please try again",
        }
    }

    pub fn tts_system_unavailable(locale: AppLocale, detail: &str) -> String {
        match locale {
            AppLocale::ZhCn => format!("系统语音服务不可用：{detail}"),
            AppLocale::En => format!("System voice service is unavailable: {detail}"),
        }
    }

    pub fn tts_system_speak_failed(locale: AppLocale, detail: &str) -> String {
        match locale {
            AppLocale::ZhCn => format!("系统语音朗读失败：{detail}"),
            AppLocale::En => format!("System voice playback failed: {detail}"),
        }
    }

    pub fn tts_system_mobile_only(locale: AppLocale) -> &'static str {
        match locale {
            AppLocale::ZhCn => "当前平台系统语音请通过原生语音接口调用",
            AppLocale::En => "System voice on this platform must be invoked natively",
        }
    }

    pub fn tts_invalid_voice(locale: AppLocale, voice: &str) -> String {
        match locale {
            AppLocale::ZhCn => format!("不支持的音色：{voice}"),
            AppLocale::En => format!("Unsupported voice: {voice}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_system_tags_with_english_fallback() {
        assert_eq!(AppLocale::from_system_tag(Some("zh-CN")), AppLocale::ZhCn);
        assert_eq!(AppLocale::from_system_tag(Some("zh-Hans")), AppLocale::ZhCn);
        assert_eq!(AppLocale::from_system_tag(Some("zh-TW")), AppLocale::ZhCn);
        assert_eq!(AppLocale::from_system_tag(Some("zh_CN.UTF-8")), AppLocale::ZhCn);
        assert_eq!(AppLocale::from_system_tag(Some("ZH")), AppLocale::ZhCn);
        assert_eq!(AppLocale::from_system_tag(Some("en-US")), AppLocale::En);
        assert_eq!(AppLocale::from_system_tag(Some("ja-JP")), AppLocale::En);
        assert_eq!(AppLocale::from_system_tag(Some("")), AppLocale::En);
        assert_eq!(AppLocale::from_system_tag(None), AppLocale::En);
    }

    #[test]
    fn resolves_explicit_preference_and_default_target() {
        assert_eq!(AppLocale::resolve("zh-CN"), AppLocale::ZhCn);
        assert_eq!(AppLocale::resolve("en"), AppLocale::En);
        assert_eq!(AppLocale::resolve("system"), AppLocale::detect_system());
        assert_eq!(default_target_lang_for_locale(AppLocale::ZhCn), "zh-CN");
        assert_eq!(default_target_lang_for_locale(AppLocale::En), "en");
    }

    #[test]
    fn english_tts_messages_contain_no_cjk() {
        let samples = vec![
            messages::empty_tts_input(AppLocale::En).to_string(),
            messages::tts_missing_api_key(AppLocale::En).to_string(),
            messages::tts_http_failed(AppLocale::En, reqwest::StatusCode::UNAUTHORIZED),
            messages::tts_empty_audio(AppLocale::En).to_string(),
            messages::tts_system_unavailable(AppLocale::En, "missing backend"),
            messages::tts_system_speak_failed(AppLocale::En, "device busy"),
            messages::tts_system_mobile_only(AppLocale::En).to_string(),
            messages::tts_invalid_voice(AppLocale::En, "bad"),
        ];
        for msg in samples {
            assert!(
                !msg.chars().any(|ch| ('\u{4E00}'..='\u{9FFF}').contains(&ch)),
                "unexpected CJK character in English message: {msg}"
            );
        }
    }
}
