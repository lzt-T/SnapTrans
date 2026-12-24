pub mod cache;
pub mod gemini;
pub mod lang_detect;

use std::future::Future;
use std::pin::Pin;

use crate::error::CoreError;
use crate::i18n::AppLocale;

pub use cache::{TtsAudioCache, TTS_CACHE_MAX_ENTRIES, TTS_CACHE_MAX_TOTAL_BYTES};
pub use gemini::GeminiTtsSynthesizer;
pub use lang_detect::detect_speech_language;

/// 默认 AI 语音合成模型（支持全部应用语种，低延迟与低成本）
pub const DEFAULT_TTS_MODEL: &str = "gemini-3.8-flash-lite-tts";

/// 语音合成默认采样率：24kHz 单声道 16-bit LE PCM
pub const TTS_SAMPLE_RATE: u32 = 24_000;

/// 音频块流式回调类型：`(pcm_base64, sample_rate)`
pub type TtsChunkCallback<'a> = &'a mut (dyn FnMut(String, u32) + Send);

/// 模型无关的语音合成策略接口，便于未来扩展其他 TTS 供应商
pub trait TtsSynthesizer: Send + Sync {
    fn synthesize_stream<'a>(
        &'a self,
        api_key: &'a str,
        voice: &'a str,
        text: &'a str,
        locale: AppLocale,
        on_chunk: TtsChunkCallback<'a>,
    ) -> Pin<Box<dyn Future<Output = Result<(), CoreError>> + Send + 'a>>;
}

/// 为 24kHz 16-bit LE 单声道裸 PCM 字节添加标准 44 字节 RIFF/WAVE 头，供原生端直接播放
pub fn pcm24k_to_wav(pcm: &[u8]) -> Vec<u8> {
    let channels: u16 = 1;
    let bits_per_sample: u16 = 16;
    let sample_rate: u32 = TTS_SAMPLE_RATE;
    let byte_rate: u32 = sample_rate * u32::from(channels) * u32::from(bits_per_sample) / 8;
    let block_align: u16 = channels * bits_per_sample / 8;
    let data_len: u32 = pcm.len().min(u32::MAX as usize - 36) as u32;
    let riff_size: u32 = 36 + data_len;

    let mut wav = Vec::with_capacity(44 + pcm.len());
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&riff_size.to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(&1u16.to_le_bytes()); // PCM format
    wav.extend_from_slice(&channels.to_le_bytes());
    wav.extend_from_slice(&sample_rate.to_le_bytes());
    wav.extend_from_slice(&byte_rate.to_le_bytes());
    wav.extend_from_slice(&block_align.to_le_bytes());
    wav.extend_from_slice(&bits_per_sample.to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data_len.to_le_bytes());
    wav.extend_from_slice(pcm);
    wav
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pcm24k_to_wav_builds_valid_riff_header() {
        let pcm = vec![0x01u8, 0x02, 0x03, 0x04];
        let wav = pcm24k_to_wav(&pcm);
        assert_eq!(wav.len(), 48);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(u32::from_le_bytes(wav[4..8].try_into().unwrap()), 40);
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(&wav[12..16], b"fmt ");
        assert_eq!(u32::from_le_bytes(wav[16..20].try_into().unwrap()), 16);
        assert_eq!(u16::from_le_bytes(wav[20..22].try_into().unwrap()), 1);
        assert_eq!(u16::from_le_bytes(wav[22..24].try_into().unwrap()), 1);
        assert_eq!(u32::from_le_bytes(wav[24..28].try_into().unwrap()), 24_000);
        assert_eq!(u32::from_le_bytes(wav[28..32].try_into().unwrap()), 48_000);
        assert_eq!(u16::from_le_bytes(wav[32..34].try_into().unwrap()), 2);
        assert_eq!(u16::from_le_bytes(wav[34..36].try_into().unwrap()), 16);
        assert_eq!(&wav[36..40], b"data");
        assert_eq!(u32::from_le_bytes(wav[40..44].try_into().unwrap()), 4);
        assert_eq!(&wav[44..], &pcm[..]);
    }
}
