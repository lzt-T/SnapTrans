use std::path::Path;
use std::sync::Mutex;

use chrono::Utc;
use rusqlite::{params, Connection};

use crate::error::CoreError;
use crate::translator::DEFAULT_GEMINI_MODEL;
use crate::types::{AppSettings, HistoryRecord, TranslateMode};

/// 应用设置存储键名
const KEY_GEMINI_API_KEY: &str = "gemini_api_key";
const KEY_GEMINI_MODEL: &str = "gemini_model";
const KEY_DEFAULT_SOURCE_LANG: &str = "default_source_lang";
const KEY_DEFAULT_TARGET_LANG: &str = "default_target_lang";
const KEY_THEME: &str = "theme";
const KEY_SHORTCUT_SCREENSHOT: &str = "shortcut_screenshot";
const KEY_SHORTCUT_TOGGLE_MAIN: &str = "shortcut_toggle_main";
const KEY_AUTO_CHECK_UPDATES: &str = "auto_check_updates";
const KEY_IGNORED_UPDATE_VERSION: &str = "ignored_update_version";

/// 基于 SQLite 的本地持久化存储，管理设置、翻译历史与生词本
pub struct Storage {
    conn: Mutex<Connection>,
}

impl Storage {
    /// 打开指定路径的 SQLite 数据库，启用 WAL 与等待超时以支持主 App 和划词扩展并发共享
    pub fn open(path: &Path) -> Result<Self, CoreError> {
        let conn = Connection::open(path)?;
        conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;")?;
        let storage = Self {
            conn: Mutex::new(conn),
        };
        storage.init_schema()?;
        Ok(storage)
    }

    /// 打开内存数据库（用于单元测试）
    pub fn open_in_memory() -> Result<Self, CoreError> {
        let conn = Connection::open_in_memory()?;
        let storage = Self {
            conn: Mutex::new(conn),
        };
        storage.init_schema()?;
        Ok(storage)
    }

    /// 初始化设置表与历史记录表
    fn init_schema(&self) -> Result<(), CoreError> {
        let conn = self.conn.lock().map_err(|e| CoreError::Storage(e.to_string()))?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS translate_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source_text TEXT NOT NULL,
                translated_text TEXT NOT NULL,
                source_lang TEXT NOT NULL,
                target_lang TEXT NOT NULL,
                mode TEXT NOT NULL,
                model TEXT NOT NULL,
                is_favorite INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );",
        )?;
        Ok(())
    }

    /// 读取全部应用设置，缺失字段使用默认值兜底
    pub fn get_settings(&self) -> Result<AppSettings, CoreError> {
        let conn = self.conn.lock().map_err(|e| CoreError::Storage(e.to_string()))?;
        let mut stmt = conn.prepare("SELECT key, value FROM app_settings")?;
        let rows = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?;

        let mut settings = AppSettings::default();
        for row in rows {
            let (key, value) = row?;
            match key.as_str() {
                KEY_GEMINI_API_KEY => settings.gemini_api_key = value,
                KEY_GEMINI_MODEL if !value.trim().is_empty() => settings.gemini_model = value,
                KEY_DEFAULT_SOURCE_LANG => settings.default_source_lang = value,
                KEY_DEFAULT_TARGET_LANG => settings.default_target_lang = value,
                KEY_THEME => settings.theme = value,
                KEY_SHORTCUT_SCREENSHOT => settings.shortcut_screenshot = value,
                KEY_SHORTCUT_TOGGLE_MAIN => settings.shortcut_toggle_main = value,
                KEY_AUTO_CHECK_UPDATES => {
                    settings.auto_check_updates = !matches!(value.trim(), "false" | "0");
                }
                KEY_IGNORED_UPDATE_VERSION => settings.ignored_update_version = value,
                _ => {}
            }
        }
        Ok(settings)
    }

    /// 原子保存全部应用设置
    pub fn save_settings(&self, settings: &AppSettings) -> Result<(), CoreError> {
        let mut conn = self.conn.lock().map_err(|e| CoreError::Storage(e.to_string()))?;
        let tx = conn.transaction()?;
        let model = if settings.gemini_model.trim().is_empty() {
            DEFAULT_GEMINI_MODEL
        } else {
            settings.gemini_model.trim()
        };

        let auto_check_value = if settings.auto_check_updates { "true" } else { "false" };
        let pairs = [
            (KEY_GEMINI_API_KEY, settings.gemini_api_key.trim()),
            (KEY_GEMINI_MODEL, model),
            (KEY_DEFAULT_SOURCE_LANG, settings.default_source_lang.as_str()),
            (KEY_DEFAULT_TARGET_LANG, settings.default_target_lang.as_str()),
            (KEY_THEME, settings.theme.as_str()),
            (KEY_SHORTCUT_SCREENSHOT, settings.shortcut_screenshot.trim()),
            (KEY_SHORTCUT_TOGGLE_MAIN, settings.shortcut_toggle_main.trim()),
            (KEY_AUTO_CHECK_UPDATES, auto_check_value),
            (KEY_IGNORED_UPDATE_VERSION, settings.ignored_update_version.trim()),
        ];

        for (key, value) in pairs {
            tx.execute(
                "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![key, value],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    /// 写入一条新的翻译历史记录并返回自增 ID
    pub fn insert_history(
        &self,
        source_text: &str,
        translated_text: &str,
        source_lang: &str,
        target_lang: &str,
        mode: TranslateMode,
        model: &str,
    ) -> Result<i64, CoreError> {
        let conn = self.conn.lock().map_err(|e| CoreError::Storage(e.to_string()))?;
        let created_at = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO translate_history
             (source_text, translated_text, source_lang, target_lang, mode, model, is_favorite, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7)",
            params![
                source_text,
                translated_text,
                source_lang,
                target_lang,
                mode.as_str(),
                model,
                created_at
            ],
        )?;
        Ok(conn.last_insert_rowid())
    }

    /// 查询历史记录或生词本，支持关键词模糊匹配
    pub fn list_history(
        &self,
        keyword: Option<&str>,
        only_favorites: bool,
        limit: usize,
    ) -> Result<Vec<HistoryRecord>, CoreError> {
        let conn = self.conn.lock().map_err(|e| CoreError::Storage(e.to_string()))?;
        let limit = limit.clamp(1, 500) as i64;
        let kw = keyword.map(str::trim).filter(|s| !s.is_empty());

        let (sql, like_pattern) = match (only_favorites, kw) {
            (true, Some(k)) => (
                "SELECT id, source_text, translated_text, source_lang, target_lang, mode, model, is_favorite, created_at
                 FROM translate_history
                 WHERE is_favorite = 1 AND (source_text LIKE ?1 OR translated_text LIKE ?1)
                 ORDER BY id DESC LIMIT ?2",
                Some(format!("%{k}%")),
            ),
            (true, None) => (
                "SELECT id, source_text, translated_text, source_lang, target_lang, mode, model, is_favorite, created_at
                 FROM translate_history
                 WHERE is_favorite = 1
                 ORDER BY id DESC LIMIT ?1",
                None,
            ),
            (false, Some(k)) => (
                "SELECT id, source_text, translated_text, source_lang, target_lang, mode, model, is_favorite, created_at
                 FROM translate_history
                 WHERE source_text LIKE ?1 OR translated_text LIKE ?1
                 ORDER BY id DESC LIMIT ?2",
                Some(format!("%{k}%")),
            ),
            (false, None) => (
                "SELECT id, source_text, translated_text, source_lang, target_lang, mode, model, is_favorite, created_at
                 FROM translate_history
                 ORDER BY id DESC LIMIT ?1",
                None,
            ),
        };

        let mut stmt = conn.prepare(sql)?;
        let map_row = |row: &rusqlite::Row<'_>| {
            let mode_str: String = row.get(5)?;
            let fav_int: i64 = row.get(7)?;
            Ok(HistoryRecord {
                id: row.get(0)?,
                source_text: row.get(1)?,
                translated_text: row.get(2)?,
                source_lang: row.get(3)?,
                target_lang: row.get(4)?,
                mode: TranslateMode::from_storage_str(&mode_str),
                model: row.get(6)?,
                is_favorite: fav_int != 0,
                created_at: row.get(8)?,
            })
        };

        let records = match like_pattern {
            Some(pattern) => stmt.query_map(params![pattern, limit], map_row)?.collect::<Result<Vec<_>, _>>()?,
            None => stmt.query_map(params![limit], map_row)?.collect::<Result<Vec<_>, _>>()?,
        };
        Ok(records)
    }

    /// 切换指定记录的收藏（生词本）状态，返回切换后的状态
    pub fn toggle_favorite(&self, id: i64) -> Result<bool, CoreError> {
        let conn = self.conn.lock().map_err(|e| CoreError::Storage(e.to_string()))?;
        let current: i64 = conn.query_row(
            "SELECT is_favorite FROM translate_history WHERE id = ?1",
            params![id],
            |row| row.get(0),
        )?;
        let next = if current == 0 { 1 } else { 0 };
        conn.execute(
            "UPDATE translate_history SET is_favorite = ?1 WHERE id = ?2",
            params![next, id],
        )?;
        Ok(next != 0)
    }

    /// 删除单条历史记录
    pub fn delete_history(&self, id: i64) -> Result<(), CoreError> {
        let conn = self.conn.lock().map_err(|e| CoreError::Storage(e.to_string()))?;
        conn.execute("DELETE FROM translate_history WHERE id = ?1", params![id])?;
        Ok(())
    }

    /// 清空历史记录，可选择保留已收藏生词
    pub fn clear_history(&self, keep_favorites: bool) -> Result<(), CoreError> {
        let conn = self.conn.lock().map_err(|e| CoreError::Storage(e.to_string()))?;
        if keep_favorites {
            conn.execute("DELETE FROM translate_history WHERE is_favorite = 0", [])?;
        } else {
            conn.execute("DELETE FROM translate_history", [])?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_roundtrip() {
        let storage = Storage::open_in_memory().unwrap();
        let initial = storage.get_settings().unwrap();
        assert_eq!(initial.gemini_model, DEFAULT_GEMINI_MODEL);
        assert_eq!(initial.theme, "system");
        assert_eq!(initial.shortcut_screenshot, "Alt+S");
        assert_eq!(initial.shortcut_toggle_main, "Alt+Q");
        assert!(initial.auto_check_updates);
        assert_eq!(initial.ignored_update_version, "");

        let updated = AppSettings {
            gemini_api_key: "  test-key  ".to_string(),
            gemini_model: "gemini-3.5-flash-lite".to_string(),
            default_source_lang: "en".to_string(),
            default_target_lang: "zh-CN".to_string(),
            theme: "dark".to_string(),
            shortcut_screenshot: "  Ctrl+Shift+S ".to_string(),
            shortcut_toggle_main: "Alt+W".to_string(),
            auto_check_updates: false,
            ignored_update_version: "  v0.2.0 ".to_string(),
        };
        storage.save_settings(&updated).unwrap();

        let loaded = storage.get_settings().unwrap();
        assert_eq!(loaded.gemini_api_key, "test-key");
        assert_eq!(loaded.gemini_model, "gemini-3.5-flash-lite");
        assert_eq!(loaded.theme, "dark");
        assert_eq!(loaded.shortcut_screenshot, "Ctrl+Shift+S");
        assert_eq!(loaded.shortcut_toggle_main, "Alt+W");
        assert!(!loaded.auto_check_updates);
        assert_eq!(loaded.ignored_update_version, "v0.2.0");
    }

    #[test]
    fn history_crud_and_favorites() {
        let storage = Storage::open_in_memory().unwrap();
        let id1 = storage
            .insert_history("ephemeral", "短暂的", "en", "zh-CN", TranslateMode::Word, DEFAULT_GEMINI_MODEL)
            .unwrap();
        let id2 = storage
            .insert_history("Good morning.", "早上好。", "en", "zh-CN", TranslateMode::Screenshot, DEFAULT_GEMINI_MODEL)
            .unwrap();

        let all = storage.list_history(None, false, 50).unwrap();
        assert_eq!(all.len(), 2);
        assert_eq!(all[0].mode, TranslateMode::Screenshot);
        assert_eq!(storage.list_history(Some("ephem"), false, 50).unwrap().len(), 1);

        let id_voice = storage
            .insert_history("Hello", "你好", "auto", "zh-CN", TranslateMode::Voice, "gemini-4-live-translate")
            .unwrap();
        let with_voice = storage.list_history(None, false, 50).unwrap();
        assert_eq!(with_voice[0].id, id_voice);
        assert_eq!(with_voice[0].mode, TranslateMode::Voice);
        storage.delete_history(id_voice).unwrap();

        assert!(storage.toggle_favorite(id1).unwrap());
        assert_eq!(storage.list_history(None, true, 50).unwrap().len(), 1);

        storage.clear_history(true).unwrap();
        let remaining = storage.list_history(None, false, 50).unwrap();
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].id, id1);

        storage.delete_history(id2).unwrap();
        storage.delete_history(id1).unwrap();
        assert!(storage.list_history(None, false, 50).unwrap().is_empty());
    }

    #[test]
    fn file_storage_wal_concurrent_access() {
        let unique = format!(
            "snaptrans-wal-test-{}-{}.db",
            std::process::id(),
            Utc::now().timestamp_nanos_opt().unwrap_or_default()
        );
        let db_path = std::env::temp_dir().join(unique);

        let writer = Storage::open(&db_path).unwrap();
        let reader = Storage::open(&db_path).unwrap();

        let id = writer
            .insert_history(
                "concurrent",
                "并发",
                "en",
                "zh-CN",
                TranslateMode::Word,
                DEFAULT_GEMINI_MODEL,
            )
            .unwrap();

        let list = reader.list_history(None, false, 10).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, id);

        drop(reader);
        drop(writer);
        let _ = std::fs::remove_file(&db_path);
        let _ = std::fs::remove_file(db_path.with_extension("db-wal"));
        let _ = std::fs::remove_file(db_path.with_extension("db-shm"));
    }
}
