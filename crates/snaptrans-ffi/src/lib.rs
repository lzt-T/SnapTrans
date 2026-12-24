use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use snaptrans_core::i18n::messages;
use snaptrans_core::{
    detect_speech_language as core_detect_speech_language, resolve_translate_mode, AppLocale,
    CoreError, GeminiTranslator, GeminiTtsSynthesizer, Storage, TranslateMode, TtsAudioCache,
};
use thiserror::Error;

uniffi::setup_scaffolding!();

/// 导出给 Kotlin / Swift 原生端的统一错误类型
#[derive(Debug, Error, uniffi::Error)]
pub enum FfiError {
    #[error("{detail}")]
    Message { detail: String },
}

impl FfiError {
    fn from_msg(message: impl Into<String>) -> Self {
        Self::Message {
            detail: message.into(),
        }
    }
}

/// 暴露给原生划词扩展的精简设置快照（不直接暴露明文 API Key）
#[derive(Debug, Clone, uniffi::Record)]
pub struct FfiSettings {
    pub has_api_key: bool,
    pub default_target_lang: String,
    pub gemini_model: String,
    /// 界面语言偏好（`"system"` / `"zh-CN"` / `"en"`）
    pub language: String,
    /// 外观主题偏好（`"system"` / `"light"` / `"dark"`）
    pub theme: String,
    /// 朗读引擎偏好（`"system"` / `"ai"`）
    pub tts_engine: String,
    /// AI 朗读音色偏好（默认 `"Kore"`）
    pub tts_voice: String,
}

/// 单次划词翻译完成后的返回结果
#[derive(Debug, Clone, uniffi::Record)]
pub struct FfiTranslateResult {
    pub resolved_mode: String,
    pub full_text: String,
    pub history_id: i64,
}

/// 原生端流式接收译文的回调接口
#[uniffi::export(callback_interface)]
pub trait FfiStreamCallback: Send + Sync {
    /// 已判定词/句模式并开始请求
    fn on_started(&self, resolved_mode: String);
    /// 收到新的译文增量片段
    fn on_delta(&self, text: String);
    /// 翻译完成并已归档至共享 SQLite
    fn on_completed(&self, full_text: String, history_id: i64);
    /// 翻译过程中发生错误
    fn on_error(&self, message: String);
}

/// 供 Android ACTION_PROCESS_TEXT 与 iOS Share Extension 直调的线程安全客户端
#[derive(uniffi::Object)]
pub struct SnapTransClient {
    storage: Storage,
    http_client: reqwest::Client,
    runtime: tokio::runtime::Runtime,
    tts_cache: Arc<TtsAudioCache>,
}

#[uniffi::export]
impl SnapTransClient {
    /// 打开与主 App 共享的 SQLite 数据库路径并初始化异步运行时
    #[uniffi::constructor]
    pub fn new(db_path: String) -> Result<Arc<Self>, FfiError> {
        let locale = AppLocale::detect_system();
        let path = Path::new(&db_path);
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent)
                    .map_err(|e| FfiError::from_msg(messages::ffi_create_db_dir_failed(locale, &e.to_string())))?;
            }
        }

        let storage = Storage::open(path).map_err(|e| FfiError::from_msg(e.localized(locale)))?;
        let http_client = reqwest::Client::builder()
            .timeout(Duration::from_secs(60))
            .build()
            .map_err(|e| FfiError::from_msg(messages::ffi_init_http_failed(locale, &e.to_string())))?;
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .map_err(|e| FfiError::from_msg(messages::ffi_init_runtime_failed(locale, &e.to_string())))?;

        Ok(Arc::new(Self {
            storage,
            http_client,
            runtime,
            tts_cache: Arc::new(TtsAudioCache::default()),
        }))
    }

    /// 读取共享设置快照（是否已配置密钥、默认目标语言、模型、界面语言与朗读配置）
    pub fn get_settings(&self) -> Result<FfiSettings, FfiError> {
        let settings = self
            .storage
            .get_settings()
            .map_err(|e| FfiError::from_msg(e.localized(AppLocale::detect_system())))?;
        Ok(FfiSettings {
            has_api_key: !settings.gemini_api_key.trim().is_empty(),
            default_target_lang: settings.default_target_lang,
            gemini_model: settings.gemini_model,
            language: settings.language,
            theme: settings.theme,
            tts_engine: settings.tts_engine,
            tts_voice: settings.tts_voice,
        })
    }

    /// 面向系统语音的轻量语种检测（传入 `auto` 或空时基于文本自动推导）
    pub fn detect_speech_language(&self, text: String, lang_hint: String) -> String {
        core_detect_speech_language(&text, &lang_hint).to_string()
    }

    /// 使用共享密钥与精选音色合成 AI 语音，返回标准 24kHz RIFF/WAV 字节（复用内存 LRU 缓存）
    pub fn synthesize_speech(&self, text: String) -> Result<Vec<u8>, FfiError> {
        let system_locale = AppLocale::detect_system();
        let settings = self
            .storage
            .get_settings()
            .map_err(|e| FfiError::from_msg(e.localized(system_locale)))?;
        let locale = AppLocale::resolve(&settings.language);
        let api_key = settings.gemini_api_key.trim().to_string();
        if api_key.is_empty() {
            return Err(FfiError::from_msg(messages::missing_api_key_main_app(locale)));
        }
        let voice = settings.tts_voice.clone();
        let synthesizer =
            GeminiTtsSynthesizer::new_with_cache(self.http_client.clone(), self.tts_cache.clone());

        self.runtime
            .block_on(synthesizer.synthesize_wav(&api_key, &voice, &text, locale))
            .map_err(|err| match err {
                CoreError::MissingApiKey => {
                    FfiError::from_msg(messages::missing_api_key_main_app(locale))
                }
                other => FfiError::from_msg(other.localized(locale)),
            })
    }

    /// 预判选中文本应走词典释义（word）还是整句翻译（sentence）
    pub fn detect_mode(&self, text: String) -> String {
        resolve_translate_mode(&text, TranslateMode::Auto)
            .as_str()
            .to_string()
    }

    /// 执行流式选中字翻译并自动归档至共享历史记录（请在原生后台线程调用）
    pub fn translate_selection(
        &self,
        text: String,
        target_lang: Option<String>,
        callback: Box<dyn FfiStreamCallback>,
    ) -> Result<FfiTranslateResult, FfiError> {
        let system_locale = AppLocale::detect_system();
        let settings = self.storage.get_settings().map_err(|e| {
            let msg = e.localized(system_locale);
            callback.on_error(msg.clone());
            FfiError::from_msg(msg)
        })?;
        let locale = AppLocale::resolve(&settings.language);

        let trimmed = text.trim();
        if trimmed.is_empty() {
            let msg = messages::ffi_empty_selection(locale).to_string();
            callback.on_error(msg.clone());
            return Err(FfiError::from_msg(msg));
        }

        let api_key = settings.gemini_api_key.trim().to_string();
        if api_key.is_empty() {
            let msg = messages::missing_api_key_main_app(locale).to_string();
            callback.on_error(msg.clone());
            return Err(FfiError::from_msg(msg));
        }

        let resolved_target = target_lang
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| settings.default_target_lang.clone());
        let model = settings.gemini_model.clone();
        let resolved_mode = resolve_translate_mode(trimmed, TranslateMode::Auto);
        let mode_str = resolved_mode.as_str().to_string();

        callback.on_started(mode_str.clone());

        let translator = GeminiTranslator::new(self.http_client.clone());
        let result = self.runtime.block_on(translator.translate_stream(
            &api_key,
            &model,
            trimmed,
            "auto",
            &resolved_target,
            resolved_mode,
            locale,
            |delta| callback.on_delta(delta),
        ));

        match result {
            Ok(full_text) => {
                let history_id = self
                    .storage
                    .insert_history(
                        trimmed,
                        &full_text,
                        "auto",
                        &resolved_target,
                        resolved_mode,
                        &model,
                    )
                    .map_err(|e| {
                        let msg = e.localized(locale);
                        callback.on_error(msg.clone());
                        FfiError::from_msg(msg)
                    })?;

                callback.on_completed(full_text.clone(), history_id);
                Ok(FfiTranslateResult {
                    resolved_mode: mode_str,
                    full_text,
                    history_id,
                })
            }
            Err(err) => {
                let msg = err.localized(locale);
                callback.on_error(msg.clone());
                Err(FfiError::from_msg(msg))
            }
        }
    }

    /// 切换指定历史记录在生词本中的收藏状态
    pub fn toggle_favorite(&self, history_id: i64) -> Result<bool, FfiError> {
        let locale = self
            .storage
            .get_settings()
            .map(|s| AppLocale::resolve(&s.language))
            .unwrap_or_else(|_| AppLocale::detect_system());
        self.storage
            .toggle_favorite(history_id)
            .map_err(|e| FfiError::from_msg(e.localized(locale)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    struct RecordingCallback {
        errors: Arc<Mutex<Vec<String>>>,
    }

    impl FfiStreamCallback for RecordingCallback {
        fn on_started(&self, _resolved_mode: String) {}
        fn on_delta(&self, _text: String) {}
        fn on_completed(&self, _full_text: String, _history_id: i64) {}
        fn on_error(&self, message: String) {
            self.errors.lock().unwrap().push(message);
        }
    }

    #[test]
    fn shared_db_settings_mode_and_missing_key_callback() {
        let unique = format!("snaptrans-ffi-test-{}.db", std::process::id());
        let db_path = std::env::temp_dir().join(unique);
        let client = SnapTransClient::new(db_path.to_string_lossy().to_string()).unwrap();

        let settings = client.get_settings().unwrap();
        assert!(!settings.has_api_key);
        assert_eq!(settings.language, "system");
        assert_eq!(settings.theme, "system");
        assert_eq!(settings.tts_engine, "system");
        assert_eq!(settings.tts_voice, "Kore");

        assert_eq!(
            client.detect_speech_language("こんにちは".to_string(), "auto".to_string()),
            "ja"
        );
        assert_eq!(
            client.detect_speech_language("Hello".to_string(), "zh-CN".to_string()),
            "zh-CN"
        );

        assert_eq!(client.detect_mode("serendipity".to_string()), "word");
        assert_eq!(
            client.detect_mode("How are you doing today?".to_string()),
            "sentence"
        );

        let storage = Storage::open(&db_path).unwrap();
        let mut s = storage.get_settings().unwrap();
        s.language = "en".to_string();
        s.theme = "dark".to_string();
        s.tts_engine = "ai".to_string();
        s.tts_voice = "Zephyr".to_string();
        storage.save_settings(&s).unwrap();
        let updated_settings = client.get_settings().unwrap();
        assert_eq!(updated_settings.language, "en");
        assert_eq!(updated_settings.theme, "dark");
        assert_eq!(updated_settings.tts_engine, "ai");
        assert_eq!(updated_settings.tts_voice, "Zephyr");

        let tts_err = client.synthesize_speech("hello".to_string()).unwrap_err();
        assert_eq!(
            tts_err.to_string(),
            messages::missing_api_key_main_app(AppLocale::En)
        );

        let errors_en = Arc::new(Mutex::new(Vec::new()));
        let cb_en = Box::new(RecordingCallback {
            errors: errors_en.clone(),
        });
        assert!(client.translate_selection("hello".to_string(), None, cb_en).is_err());
        assert_eq!(
            errors_en.lock().unwrap().as_slice(),
            &[messages::missing_api_key_main_app(AppLocale::En).to_string()]
        );

        s.language = "zh-CN".to_string();
        storage.save_settings(&s).unwrap();
        let errors_zh = Arc::new(Mutex::new(Vec::new()));
        let cb_zh = Box::new(RecordingCallback {
            errors: errors_zh.clone(),
        });
        assert!(client.translate_selection("hello".to_string(), None, cb_zh).is_err());
        assert_eq!(
            errors_zh.lock().unwrap().as_slice(),
            &[messages::missing_api_key_main_app(AppLocale::ZhCn).to_string()]
        );

        // 模拟主 App 已写入一条记录，验证 FFI 侧可直接切换生词本收藏状态
        let id = storage
            .insert_history(
                "serendipity",
                "意外发现珍宝的运气",
                "en",
                "zh-CN",
                TranslateMode::Word,
                snaptrans_core::DEFAULT_GEMINI_MODEL,
            )
            .unwrap();
        assert!(client.toggle_favorite(id).unwrap());
        assert!(!client.toggle_favorite(id).unwrap());

        drop(storage);
        drop(client);
        let _ = fs::remove_file(&db_path);
        let _ = fs::remove_file(db_path.with_extension("db-wal"));
        let _ = fs::remove_file(db_path.with_extension("db-shm"));
    }
}
