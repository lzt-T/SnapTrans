pub mod error;
pub mod screenshot;
pub mod storage;
pub mod translator;
pub mod types;
pub mod voice;

pub use error::CoreError;
pub use screenshot::{
    join_blocks_text, sanitize_blocks, GeminiScreenshotTranslator, NormalizedRect,
    ScreenshotTranslateRequest, ScreenshotTranslateResult, ScreenshotTranslator, TranslatedBlock,
};
pub use storage::Storage;
pub use translator::{GeminiTranslator, DEFAULT_GEMINI_MODEL};
pub use types::{
    resolve_translate_mode, AppSettings, HistoryRecord, TranslateMode, TranslateRequest,
    TranslateStreamEvent, DEFAULT_SHORTCUT_SCREENSHOT, DEFAULT_SHORTCUT_TOGGLE_MAIN,
};
pub use voice::{
    to_live_language_code, GeminiLiveTranslator, VoiceCommand, VoiceSessionHandle,
    VoiceTranslateConfig, VoiceTranslateEvent, DEFAULT_LIVE_TRANSLATE_MODEL,
};
