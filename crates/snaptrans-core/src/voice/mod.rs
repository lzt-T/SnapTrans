pub mod gemini_live;

use serde::{Deserialize, Serialize};
use tokio::sync::mpsc;

use crate::i18n::AppLocale;

pub use gemini_live::GeminiLiveTranslator;

/// Gemini 实时语音翻译默认模型
pub const DEFAULT_LIVE_TRANSLATE_MODEL: &str = "models/gemini-4-live-translate";

/// 实时语音翻译会话配置
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceTranslateConfig {
    pub target_lang: String,
    #[serde(default)]
    pub voice_name: Option<String>,
    /// 当前界面语言（仅用于错误与断开原因文案本地化）
    #[serde(default)]
    pub locale: AppLocale,
}

/// 推送给前端的统一实时语音翻译事件（模型无关）
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum VoiceTranslateEvent {
    /// 上游实时会话已建立并完成初始化
    Connected,
    /// 原文语音实时转写片段
    InputTranscript { text: String },
    /// 目标语言译文实时转写片段
    OutputTranscript { text: String },
    /// 目标语言译文语音 PCM 分块（base64 编码）
    OutputAudio { pcm_base64: String, sample_rate: u32 },
    /// 当前对话轮次输出完成
    TurnComplete,
    /// 上游打断信号，前端应立即清空播报队列
    Interrupted,
    /// 会话错误提示
    Error { message: String },
    /// 会话已关闭
    Closed { reason: String },
}

/// 控制活跃实时语音会话的内部指令
#[derive(Debug)]
pub enum VoiceCommand {
    /// 推送一段 16kHz 16-bit LE 单声道 PCM 音频帧
    AudioChunk(Vec<u8>),
    /// 冲刷尾部音频缓冲
    AudioStreamEnd,
    /// 优雅停止并关闭上游连接
    Stop,
}

/// 模型无关的实时语音会话句柄
#[derive(Clone)]
pub struct VoiceSessionHandle {
    tx: mpsc::Sender<VoiceCommand>,
}

impl VoiceSessionHandle {
    /// 使用内部控制通道创建会话句柄
    pub fn new(tx: mpsc::Sender<VoiceCommand>) -> Self {
        Self { tx }
    }

    /// 异步推送一帧 16kHz PCM 音频数据，缓冲满时丢弃防止阻塞采集线程
    pub fn send_audio(&self, pcm: Vec<u8>) {
        if pcm.is_empty() {
            return;
        }
        let _ = self.tx.try_send(VoiceCommand::AudioChunk(pcm));
    }

    /// 优雅停止会话：冲刷尾部音频并请求关闭上游连接
    pub async fn stop(&self) {
        let _ = self.tx.send(VoiceCommand::AudioStreamEnd).await;
        let _ = self.tx.send(VoiceCommand::Stop).await;
    }

    /// 非阻塞触发停止（用于托盘退出等同步上下文）
    pub fn stop_nonblocking(&self) {
        let _ = self.tx.try_send(VoiceCommand::Stop);
    }
}

/// 将内部语种代码映射为 Gemini Live Translate 支持的 BCP-47 语言代码
pub fn to_live_language_code(code: &str) -> &'static str {
    match code {
        "zh-CN" | "zh" | "zh-Hans" => "zh-Hans",
        "en" => "en",
        "ja" => "ja",
        "ko" => "ko",
        "fr" => "fr",
        "de" => "de",
        "es" => "es",
        _ => "zh-Hans",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_language_codes_for_live_api() {
        assert_eq!(to_live_language_code("zh-CN"), "zh-Hans");
        assert_eq!(to_live_language_code("zh"), "zh-Hans");
        assert_eq!(to_live_language_code("zh-Hans"), "zh-Hans");
        assert_eq!(to_live_language_code("en"), "en");
        assert_eq!(to_live_language_code("ja"), "ja");
        assert_eq!(to_live_language_code("unknown"), "zh-Hans");
    }
}
