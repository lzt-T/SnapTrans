pub mod error;
pub mod i18n;
pub mod screenshot;
pub mod storage;
pub mod translator;
pub mod tts;
pub mod types;
pub mod voice;

pub use error::CoreError;
pub use i18n::{default_target_lang_for_locale, default_target_lang_for_system, AppLocale};
pub use screenshot::{
    join_blocks_text, sanitize_blocks, GeminiScreenshotTranslator, NormalizedRect,
    ScreenshotTranslateRequest, ScreenshotTranslateResult, ScreenshotTranslator, TranslatedBlock,
};
pub use storage::Storage;
pub use translator::{GeminiTranslator, DEFAULT_GEMINI_MODEL};
pub use tts::{
    detect_speech_language, pcm24k_to_wav, GeminiTtsSynthesizer, TtsAudioCache, TtsSynthesizer,
    DEFAULT_TTS_MODEL, TTS_SAMPLE_RATE,
};
pub use types::{
    normalize_tts_engine, normalize_tts_voice, resolve_translate_mode, AppSettings, HistoryRecord,
    TranslateMode, TranslateRequest, TranslateStreamEvent, TtsEngine, TtsRequest, TtsStreamEvent,
    DEFAULT_LANGUAGE, DEFAULT_SHORTCUT_SCREENSHOT, DEFAULT_SHORTCUT_TOGGLE_MAIN,
    DEFAULT_TTS_ENGINE, DEFAULT_TTS_VOICE, SUPPORTED_TTS_VOICES,
};
pub use voice::{
    to_live_language_code, GeminiLiveTranslator, VoiceCommand, VoiceSessionHandle,
    VoiceTranslateConfig, VoiceTranslateEvent, DEFAULT_LIVE_TRANSLATE_MODEL,
};
