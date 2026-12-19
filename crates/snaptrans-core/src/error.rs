use thiserror::Error;

/// 核心层统一错误类型，错误文案可直接面向用户展示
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
