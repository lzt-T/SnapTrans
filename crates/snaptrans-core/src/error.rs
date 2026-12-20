use thiserror::Error;

use crate::i18n::{messages, AppLocale};

/// 核心层统一错误类型，支持按有效界面语言输出面向用户的本地化文案
#[derive(Debug, Error)]
pub enum CoreError {
    #[error("输入内容无效：{0}")]
    InvalidInput(String),

    #[error("请先在设置中填写 Gemini API Key")]
    MissingApiKey,

    #[error("网络请求失败：{0}")]
    Network(String),

    #[error("翻译服务返回错误：{0}")]
    Provider(String),

    #[error("本地存储操作失败：{0}")]
    Storage(String),

    #[error("操作已取消")]
    Cancelled,
}

impl CoreError {
    /// 按指定界面语言渲染面向用户的错误提示
    pub fn localized(&self, locale: AppLocale) -> String {
        match self {
            Self::InvalidInput(detail) => messages::invalid_input(locale, detail),
            Self::MissingApiKey => messages::missing_api_key(locale).to_string(),
            Self::Network(detail) => messages::network_error(locale, detail),
            Self::Provider(detail) => messages::provider_error(locale, detail),
            Self::Storage(detail) => messages::storage_error(locale, detail),
            Self::Cancelled => messages::cancelled(locale).to_string(),
        }
    }
}

impl From<reqwest::Error> for CoreError {
    fn from(err: reqwest::Error) -> Self {
        Self::Network(err.to_string())
    }
}

impl From<rusqlite::Error> for CoreError {
    fn from(err: rusqlite::Error) -> Self {
        Self::Storage(err.to_string())
    }
}
