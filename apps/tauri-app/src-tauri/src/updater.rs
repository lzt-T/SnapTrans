#[cfg(any(target_os = "android", test))]
use std::fs::{self, File};
#[cfg(any(target_os = "android", test))]
use std::io::Read;
#[cfg(any(target_os = "android", test))]
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use chrono::Utc;
use semver::Version;
use serde::{Deserialize, Serialize};
#[cfg(any(target_os = "android", test))]
use sha2::{Digest, Sha256};
use snaptrans_core::AppLocale;
use tauri::{AppHandle, Emitter, Manager};

use crate::{i18n, AppState};

/// 桌面端与 Android 更新清单静态地址（走 GitHub Release 资产下载，避免 REST API 限流）
#[cfg(target_os = "android")]
const ANDROID_MANIFEST_URL: &str =
    "https://github.com/lzt-T/SnapTrans/releases/latest/download/android-latest.json";

/// 更新状态变更事件名称
pub const EVENT_UPDATE_STATE_CHANGED: &str = "update://state-changed";
/// 请求前端打开更新详情弹窗事件名称
pub const EVENT_UPDATE_OPEN_DIALOG: &str = "update://open-dialog";

/// 启动后延迟静默检查时间（避免抢占首屏启动资源）
const STARTUP_CHECK_DELAY: Duration = Duration::from_secs(5);
/// 桌面端托盘后台常驻时的自动检查周期
#[cfg(not(any(target_os = "android", target_os = "ios")))]
const PERIODIC_CHECK_INTERVAL: Duration = Duration::from_secs(24 * 60 * 60);
/// 下载进度事件节流间隔
const PROGRESS_EMIT_INTERVAL: Duration = Duration::from_millis(120);

/// 统一更新状态枚举
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum UpdateStatus {
    Idle,
    Checking,
    UpToDate,
    Available,
    Downloading,
    Installing,
    NeedsPermission,
    Error,
}

/// 推送给前端与托盘的更新状态快照
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStateSnapshot {
    pub status: UpdateStatus,
    pub current_version: String,
    pub available_version: Option<String>,
    pub notes: String,
    pub pub_date: Option<String>,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub error_message: Option<String>,
    pub last_checked_at: Option<String>,
    pub pending_open_dialog: bool,
}

impl UpdateStateSnapshot {
    /// 创建初始空闲状态快照
    pub fn initial(current_version: String) -> Self {
        Self {
            status: UpdateStatus::Idle,
            current_version,
            available_version: None,
            notes: String::new(),
            pub_date: None,
            downloaded_bytes: 0,
            total_bytes: None,
            error_message: None,
            last_checked_at: None,
            pending_open_dialog: false,
        }
    }
}

/// Android 静态更新清单格式（`android-latest.json`）
#[cfg(any(target_os = "android", test))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AndroidUpdateManifest {
    pub version: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub pub_date: Option<String>,
    pub url: String,
    pub sha256: String,
}

/// 统一更新管理器，缓存状态快照与各端待安装对象（跨窗口销毁生命周期持久存在）
pub struct UpdaterManager {
    snapshot: Mutex<UpdateStateSnapshot>,
    pending_open_dialog: AtomicBool,
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    pending_desktop_update: tokio::sync::Mutex<Option<tauri_plugin_updater::Update>>,
    #[cfg(target_os = "android")]
    pending_android_manifest: tokio::sync::Mutex<Option<AndroidUpdateManifest>>,
    #[cfg(target_os = "android")]
    downloaded_apk_path: tokio::sync::Mutex<Option<std::path::PathBuf>>,
}

impl UpdaterManager {
    /// 使用当前应用版本号构造更新管理器
    pub fn new(current_version: String) -> Self {
        Self {
            snapshot: Mutex::new(UpdateStateSnapshot::initial(current_version)),
            pending_open_dialog: AtomicBool::new(false),
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            pending_desktop_update: tokio::sync::Mutex::new(None),
            #[cfg(target_os = "android")]
            pending_android_manifest: tokio::sync::Mutex::new(None),
            #[cfg(target_os = "android")]
            downloaded_apk_path: tokio::sync::Mutex::new(None),
        }
    }

    /// 读取当前状态快照
    pub fn get_snapshot(&self) -> UpdateStateSnapshot {
        let mut snap = self
            .snapshot
            .lock()
            .map(|guard| guard.clone())
            .unwrap_or_else(|_| UpdateStateSnapshot::initial(String::new()));
        snap.pending_open_dialog = self.pending_open_dialog.load(Ordering::SeqCst);
        snap
    }

    /// 标记需要在主窗口挂载或接收事件时打开更新弹窗
    pub fn mark_pending_open_dialog(&self) {
        self.pending_open_dialog.store(true, Ordering::SeqCst);
    }

    /// 读取并消费待打开更新弹窗标记
    pub fn consume_pending_open_dialog(&self) -> bool {
        self.pending_open_dialog.swap(false, Ordering::SeqCst)
    }

    /// 更新状态快照并广播事件，返回更新后的快照副本
    fn update_snapshot<F>(&self, app: &AppHandle, mutate: F) -> UpdateStateSnapshot
    where
        F: FnOnce(&mut UpdateStateSnapshot),
    {
        let next = {
            let mut guard = match self.snapshot.lock() {
                Ok(g) => g,
                Err(poisoned) => poisoned.into_inner(),
            };
            mutate(&mut guard);
            guard.pending_open_dialog = self.pending_open_dialog.load(Ordering::SeqCst);
            guard.clone()
        };
        let _ = app.emit(EVENT_UPDATE_STATE_CHANGED, &next);
        next
    }
}

/// 去掉版本号前导 `v` / `V` 后解析为 SemVer
fn parse_semver(raw: &str, locale: AppLocale) -> Result<Version, String> {
    let normalized = raw.trim().trim_start_matches(['v', 'V']);
    Version::parse(normalized)
        .map_err(|err| i18n::invalid_version_format(locale, raw, &err.to_string()))
}

/// 比较候选版本是否严格高于当前版本
#[cfg(any(target_os = "android", test))]
pub fn is_newer_version(current: &str, candidate: &str) -> Result<bool, String> {
    is_newer_version_localized(current, candidate, AppLocale::ZhCn)
}

/// 按指定语言比较候选版本是否严格高于当前版本
#[cfg(any(target_os = "android", test))]
pub fn is_newer_version_localized(
    current: &str,
    candidate: &str,
    locale: AppLocale,
) -> Result<bool, String> {
    Ok(parse_semver(candidate, locale)? > parse_semver(current, locale)?)
}

/// 判定本次发现的新版本是否因用户已忽略而跳过提醒
pub fn should_skip_ignored(manual: bool, candidate: &str, ignored: &str) -> bool {
    if manual {
        return false;
    }
    let trimmed_ignored = ignored.trim();
    if trimmed_ignored.is_empty() {
        return false;
    }
    match (
        parse_semver(candidate, AppLocale::ZhCn),
        parse_semver(trimmed_ignored, AppLocale::ZhCn),
    ) {
        (Ok(c), Ok(i)) => c <= i,
        _ => candidate.trim().trim_start_matches(['v', 'V'])
            == trimmed_ignored.trim_start_matches(['v', 'V']),
    }
}

/// 解析并校验 Android 静态更新清单 JSON
#[cfg(any(target_os = "android", test))]
pub fn parse_android_manifest(raw: &str) -> Result<AndroidUpdateManifest, String> {
    parse_android_manifest_localized(raw, AppLocale::ZhCn)
}

/// 按指定语言解析并校验 Android 静态更新清单 JSON
#[cfg(any(target_os = "android", test))]
pub fn parse_android_manifest_localized(
    raw: &str,
    locale: AppLocale,
) -> Result<AndroidUpdateManifest, String> {
    let manifest: AndroidUpdateManifest = serde_json::from_str(raw)
        .map_err(|err| i18n::manifest_parse_failed(locale, &err.to_string()))?;
    let _ = parse_semver(&manifest.version, locale)?;
    if !manifest.url.starts_with("https://") {
        return Err(i18n::manifest_url_https_required(locale).to_string());
    }
    let hash = manifest.sha256.trim();
    if hash.len() != 64 || !hash.chars().all(|ch| ch.is_ascii_hexdigit()) {
        return Err(i18n::manifest_checksum_invalid(locale).to_string());
    }
    Ok(AndroidUpdateManifest {
        version: manifest.version.trim().trim_start_matches(['v', 'V']).to_string(),
        notes: manifest.notes,
        pub_date: manifest.pub_date,
        url: manifest.url,
        sha256: hash.to_ascii_lowercase(),
    })
}

/// 校验本地文件 SHA-256 摘要；校验失败时立即删除文件防止误安装损坏包
#[cfg(any(target_os = "android", test))]
pub fn verify_file_sha256(path: &Path, expected_hex: &str) -> Result<(), String> {
    verify_file_sha256_localized(path, expected_hex, AppLocale::ZhCn)
}

/// 按指定语言校验本地文件 SHA-256 摘要；校验失败时立即删除文件防止误安装损坏包
#[cfg(any(target_os = "android", test))]
pub fn verify_file_sha256_localized(
    path: &Path,
    expected_hex: &str,
    locale: AppLocale,
) -> Result<(), String> {
    let expected = expected_hex.trim().to_ascii_lowercase();
    let mut file = File::open(path)
        .map_err(|err| i18n::read_installer_failed(locale, &err.to_string()))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];

    loop {
        let count = file
            .read(&mut buffer)
            .map_err(|err| i18n::verify_installer_failed(locale, &err.to_string()))?;
        if count == 0 {
            break;
        }
        hasher.update(&buffer[..count]);
    }
    drop(file);

    let actual = hex::encode(hasher.finalize());
    if actual != expected {
        let _ = fs::remove_file(path);
        return Err(i18n::installer_integrity_failed(locale).to_string());
    }
    Ok(())
}

/// 在应用启动后派生后台检查任务（启动延迟检查 + 桌面端每 24 小时定时检查）
pub fn spawn_background_checker(app: AppHandle) {
    #[cfg(target_os = "ios")]
    {
        let _ = app;
        return;
    }

    #[cfg(not(target_os = "ios"))]
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(STARTUP_CHECK_DELAY).await;
        if should_auto_check(&app) {
            let _ = check_for_update_inner(&app, false).await;
        }

        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            let mut ticker = tokio::time::interval(PERIODIC_CHECK_INTERVAL);
            // 跳过立即触发的首次 tick，等待满 24 小时后再检查
            ticker.tick().await;
            loop {
                ticker.tick().await;
                if should_auto_check(&app) {
                    let _ = check_for_update_inner(&app, false).await;
                }
            }
        }
    });
}

#[cfg(not(target_os = "ios"))]
fn should_auto_check(app: &AppHandle) -> bool {
    app.try_state::<AppState>()
        .and_then(|s| s.storage.get_settings().ok())
        .map(|st| st.auto_check_updates)
        .unwrap_or(true)
}

/// 执行一次更新检查（自动检查失败静默处理，手动检查按当前界面语言返回错误）
pub async fn check_for_update_inner(
    app: &AppHandle,
    manual: bool,
) -> Result<UpdateStateSnapshot, String> {
    let locale = crate::current_locale(app);
    let state = app
        .try_state::<AppState>()
        .ok_or_else(|| i18n::app_state_uninitialized(locale).to_string())?;

    let current_snapshot = state.updater.get_snapshot();
    if matches!(
        current_snapshot.status,
        UpdateStatus::Checking | UpdateStatus::Downloading | UpdateStatus::Installing
    ) {
        return Ok(current_snapshot);
    }

    let previous_status = current_snapshot.status;
    let ignored_version = state
        .storage
        .get_settings()
        .map(|s| s.ignored_update_version)
        .unwrap_or_default();
    let current_version = app.package_info().version.to_string();

    state.updater.update_snapshot(app, |snap| {
        snap.status = UpdateStatus::Checking;
        snap.current_version = current_version.clone();
        snap.error_message = None;
    });

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let check_result = check_desktop_update(app, &state, &ignored_version, manual, locale).await;

    #[cfg(target_os = "android")]
    let check_result =
        check_android_update(app, &state, &current_version, &ignored_version, manual, locale).await;

    #[cfg(target_os = "ios")]
    let check_result: Result<Option<String>, String> = Ok(None);

    let now_rfc3339 = Utc::now().to_rfc3339();
    match check_result {
        Ok(Some(available_ver)) => {
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            crate::tray::set_update_menu_label(app, Some(&available_ver));
            #[cfg(any(target_os = "android", target_os = "ios"))]
            let _ = available_ver;

            Ok(state.updater.get_snapshot())
        }
        Ok(None) => {
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            crate::tray::set_update_menu_label(app, None);

            let snap = state.updater.update_snapshot(app, |s| {
                s.status = if manual {
                    UpdateStatus::UpToDate
                } else {
                    UpdateStatus::Idle
                };
                s.available_version = None;
                s.notes.clear();
                s.pub_date = None;
                s.downloaded_bytes = 0;
                s.total_bytes = None;
                s.error_message = None;
                s.last_checked_at = Some(now_rfc3339);
            });
            Ok(snap)
        }
        Err(err_message) => {
            if manual {
                let _ = state.updater.update_snapshot(app, |s| {
                    s.status = UpdateStatus::Error;
                    s.error_message = Some(err_message.clone());
                    s.last_checked_at = Some(now_rfc3339);
                });
                Err(err_message)
            } else {
                // 后台自动检查失败静默恢复原状态，不覆盖已有可更新提示
                let snap = state.updater.update_snapshot(app, |s| {
                    s.status = if previous_status == UpdateStatus::Available {
                        UpdateStatus::Available
                    } else {
                        UpdateStatus::Idle
                    };
                    s.error_message = None;
                    s.last_checked_at = Some(now_rfc3339);
                });
                Ok(snap)
            }
        }
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
async fn check_desktop_update(
    app: &AppHandle,
    state: &AppState,
    ignored_version: &str,
    manual: bool,
    locale: AppLocale,
) -> Result<Option<String>, String> {
    use tauri_plugin_updater::UpdaterExt;

    let updater = app
        .updater()
        .map_err(|err| i18n::updater_init_failed(locale, &err.to_string()))?;
    let maybe_update = updater
        .check()
        .await
        .map_err(|err| i18n::updater_check_failed(locale, &err.to_string()))?;

    let Some(update) = maybe_update else {
        let mut slot = state.updater.pending_desktop_update.lock().await;
        *slot = None;
        return Ok(None);
    };

    let candidate_version = update.version.trim().trim_start_matches(['v', 'V']).to_string();
    if should_skip_ignored(manual, &candidate_version, ignored_version) {
        let mut slot = state.updater.pending_desktop_update.lock().await;
        *slot = None;
        return Ok(None);
    }

    let notes = update.body.clone().unwrap_or_default();
    let pub_date = update.date.map(|d| d.to_string());
    {
        let mut slot = state.updater.pending_desktop_update.lock().await;
        *slot = Some(update);
    }

    let now_rfc3339 = Utc::now().to_rfc3339();
    state.updater.update_snapshot(app, |s| {
        s.status = UpdateStatus::Available;
        s.available_version = Some(candidate_version.clone());
        s.notes = notes;
        s.pub_date = pub_date;
        s.downloaded_bytes = 0;
        s.total_bytes = None;
        s.error_message = None;
        s.last_checked_at = Some(now_rfc3339);
    });

    Ok(Some(candidate_version))
}

#[cfg(target_os = "android")]
async fn check_android_update(
    app: &AppHandle,
    state: &AppState,
    current_version: &str,
    ignored_version: &str,
    manual: bool,
    locale: AppLocale,
) -> Result<Option<String>, String> {
    let response = state
        .http_client
        .get(ANDROID_MANIFEST_URL)
        .send()
        .await
        .map_err(|err| i18n::updater_check_failed(locale, &err.to_string()))?;

    if !response.status().is_success() {
        return Err(i18n::updater_fetch_status(locale, response.status().as_u16()));
    }

    let body = response
        .text()
        .await
        .map_err(|err| i18n::updater_read_info_failed(locale, &err.to_string()))?;
    let manifest = parse_android_manifest_localized(&body, locale)?;

    if !is_newer_version_localized(current_version, &manifest.version, locale)? {
        let mut slot = state.updater.pending_android_manifest.lock().await;
        *slot = None;
        return Ok(None);
    }

    if should_skip_ignored(manual, &manifest.version, ignored_version) {
        let mut slot = state.updater.pending_android_manifest.lock().await;
        *slot = None;
        return Ok(None);
    }

    let candidate_version = manifest.version.clone();
    let notes = manifest.notes.clone();
    let pub_date = manifest.pub_date.clone();

    {
        let mut slot = state.updater.pending_android_manifest.lock().await;
        *slot = Some(manifest);
    }
    {
        let mut apk_slot = state.updater.downloaded_apk_path.lock().await;
        *apk_slot = None;
    }

    let now_rfc3339 = Utc::now().to_rfc3339();
    state.updater.update_snapshot(app, |s| {
        s.status = UpdateStatus::Available;
        s.available_version = Some(candidate_version.clone());
        s.notes = notes;
        s.pub_date = pub_date;
        s.downloaded_bytes = 0;
        s.total_bytes = None;
        s.error_message = None;
        s.last_checked_at = Some(now_rfc3339);
    });

    Ok(Some(candidate_version))
}

/// 下载并执行安装（桌面端验签后安全退出重启，Android 端校验 SHA-256 后拉起系统安装器）
pub async fn download_and_install_inner(app: &AppHandle) -> Result<(), String> {
    let locale = crate::current_locale(app);
    let state = app
        .try_state::<AppState>()
        .ok_or_else(|| i18n::app_state_uninitialized(locale).to_string())?;

    let current = state.updater.get_snapshot();
    if matches!(current.status, UpdateStatus::Downloading | UpdateStatus::Installing) {
        return Ok(());
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        return download_and_install_desktop(app, &state, locale).await;
    }

    #[cfg(target_os = "android")]
    {
        return download_and_install_android(app, &state, locale).await;
    }

    #[cfg(target_os = "ios")]
    {
        Err(i18n::updater_ios_store_hint(locale).to_string())
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
async fn download_and_install_desktop(
    app: &AppHandle,
    state: &AppState,
    locale: AppLocale,
) -> Result<(), String> {
    let update = {
        let mut slot = state.updater.pending_desktop_update.lock().await;
        slot.take()
    };

    let update = match update {
        Some(item) => item,
        None => {
            let _ = check_for_update_inner(app, true).await?;
            let mut slot = state.updater.pending_desktop_update.lock().await;
            slot.take()
                .ok_or_else(|| i18n::updater_no_installable(locale).to_string())?
        }
    };

    let target_version = update.version.trim().trim_start_matches(['v', 'V']).to_string();
    state.updater.update_snapshot(app, |s| {
        s.status = UpdateStatus::Downloading;
        s.available_version = Some(target_version.clone());
        s.downloaded_bytes = 0;
        s.total_bytes = None;
        s.error_message = None;
    });

    let app_for_chunk = app.clone();
    let app_for_finish = app.clone();
    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now();

    let result = update
        .download_and_install(
            move |chunk_length, content_length| {
                downloaded = downloaded.saturating_add(chunk_length as u64);
                let should_emit = last_emit.elapsed() >= PROGRESS_EMIT_INTERVAL
                    || content_length.is_some_and(|total| downloaded >= total);
                if should_emit {
                    last_emit = Instant::now();
                    if let Some(st) = app_for_chunk.try_state::<AppState>() {
                        st.updater.update_snapshot(&app_for_chunk, |s| {
                            s.status = UpdateStatus::Downloading;
                            s.downloaded_bytes = downloaded;
                            s.total_bytes = content_length;
                        });
                    }
                }
            },
            move || {
                if let Some(st) = app_for_finish.try_state::<AppState>() {
                    st.updater.update_snapshot(&app_for_finish, |s| {
                        s.status = UpdateStatus::Installing;
                    });
                }
                // 安装器接管进程退出前，先停止语音会话、注销热键并解除驻留退出拦截
                crate::prepare_for_quit(&app_for_finish);
            },
        )
        .await;

    match result {
        Ok(()) => {
            app.restart();
        }
        Err(err) => {
            // 若下载或签名校验失败，恢复退出拦截与全局快捷键，保持当前版本正常运行
            state.is_quitting.store(false, Ordering::SeqCst);
            if let Ok(settings) = state.storage.get_settings() {
                let _ = crate::tray::register_shortcuts(
                    app,
                    &settings.shortcut_screenshot,
                    &settings.shortcut_toggle_main,
                    locale,
                );
            }
            let message = i18n::updater_failed(locale, &err.to_string());
            state.updater.update_snapshot(app, |s| {
                s.status = UpdateStatus::Error;
                s.error_message = Some(message.clone());
            });
            Err(message)
        }
    }
}

#[cfg(target_os = "android")]
async fn download_and_install_android(
    app: &AppHandle,
    state: &AppState,
    locale: AppLocale,
) -> Result<(), String> {
    use futures_util::StreamExt;
    use std::io::Write;
    use tauri_plugin_apk_installer::ApkInstallerExt;

    // 若上次已下载并通过校验（例如用户刚返回授权未知来源权限），直接重试拉起安装器
    let cached_apk = {
        let slot = state.updater.downloaded_apk_path.lock().await;
        slot.clone()
    };
    if let Some(path) = cached_apk {
        if path.exists() {
            let path_str = path.to_string_lossy().to_string();
            let result = app.apk_installer().install_apk(&path_str)?;
            if result.needs_permission {
                state.updater.update_snapshot(app, |s| {
                    s.status = UpdateStatus::NeedsPermission;
                    s.error_message = None;
                });
            } else {
                state.updater.update_snapshot(app, |s| {
                    s.status = UpdateStatus::Installing;
                    s.error_message = None;
                });
            }
            return Ok(());
        }
    }

    let manifest = {
        let slot = state.updater.pending_android_manifest.lock().await;
        slot.clone()
    }
    .ok_or_else(|| i18n::updater_no_installable_android(locale).to_string())?;

    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|err| i18n::updater_cache_dir_failed(locale, &err.to_string()))?
        .join("updates");
    fs::create_dir_all(&cache_dir)
        .map_err(|err| i18n::updater_create_dir_failed(locale, &err.to_string()))?;

    let apk_path = cache_dir.join(format!("SnapTrans-{}.apk", manifest.version));
    let _ = fs::remove_file(&apk_path);

    state.updater.update_snapshot(app, |s| {
        s.status = UpdateStatus::Downloading;
        s.available_version = Some(manifest.version.clone());
        s.downloaded_bytes = 0;
        s.total_bytes = None;
        s.error_message = None;
    });

    let response = match state.http_client.get(&manifest.url).send().await {
        Ok(resp) if resp.status().is_success() => resp,
        Ok(resp) => {
            let message = i18n::updater_download_status(locale, resp.status().as_u16());
            state.updater.update_snapshot(app, |s| {
                s.status = UpdateStatus::Error;
                s.error_message = Some(message.clone());
            });
            return Err(message);
        }
        Err(err) => {
            let message = i18n::updater_download_network(locale, &err.to_string());
            state.updater.update_snapshot(app, |s| {
                s.status = UpdateStatus::Error;
                s.error_message = Some(message.clone());
            });
            return Err(message);
        }
    };

    let total_bytes = response.content_length();
    let mut file = File::create(&apk_path)
        .map_err(|err| i18n::updater_create_file_failed(locale, &err.to_string()))?;
    let mut stream = response.bytes_stream();
    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now();

    while let Some(chunk_res) = stream.next().await {
        let chunk = match chunk_res {
            Ok(bytes) => bytes,
            Err(err) => {
                let _ = fs::remove_file(&apk_path);
                let message = i18n::updater_download_interrupted(locale, &err.to_string());
                state.updater.update_snapshot(app, |s| {
                    s.status = UpdateStatus::Error;
                    s.error_message = Some(message.clone());
                });
                return Err(message);
            }
        };

        if let Err(err) = file.write_all(&chunk) {
            let _ = fs::remove_file(&apk_path);
            let message = i18n::updater_save_file_failed(locale, &err.to_string());
            state.updater.update_snapshot(app, |s| {
                s.status = UpdateStatus::Error;
                s.error_message = Some(message.clone());
            });
            return Err(message);
        }

        downloaded = downloaded.saturating_add(chunk.len() as u64);
        let should_emit = last_emit.elapsed() >= PROGRESS_EMIT_INTERVAL
            || total_bytes.is_some_and(|total| downloaded >= total);
        if should_emit {
            last_emit = Instant::now();
            state.updater.update_snapshot(app, |s| {
                s.status = UpdateStatus::Downloading;
                s.downloaded_bytes = downloaded;
                s.total_bytes = total_bytes;
            });
        }
    }
    drop(file);

    state.updater.update_snapshot(app, |s| {
        s.status = UpdateStatus::Installing;
        s.downloaded_bytes = downloaded;
        s.total_bytes = total_bytes.or(Some(downloaded));
    });

    if let Err(err) = verify_file_sha256_localized(&apk_path, &manifest.sha256, locale) {
        state.updater.update_snapshot(app, |s| {
            s.status = UpdateStatus::Error;
            s.error_message = Some(err.clone());
        });
        return Err(err);
    }

    {
        let mut apk_slot = state.updater.downloaded_apk_path.lock().await;
        *apk_slot = Some(apk_path.clone());
    }

    let path_str = apk_path.to_string_lossy().to_string();
    let result = match app.apk_installer().install_apk(&path_str) {
        Ok(res) => res,
        Err(err) => {
            state.updater.update_snapshot(app, |s| {
                s.status = UpdateStatus::Error;
                s.error_message = Some(err.clone());
            });
            return Err(err);
        }
    };

    if result.needs_permission {
        state.updater.update_snapshot(app, |s| {
            s.status = UpdateStatus::NeedsPermission;
            s.error_message = None;
        });
    } else {
        state.updater.update_snapshot(app, |s| {
            s.status = UpdateStatus::Installing;
            s.error_message = None;
        });
    }

    Ok(())
}

/// 持久化忽略指定版本并重置当前可更新提醒状态
pub async fn ignore_version_inner(
    app: &AppHandle,
    version: String,
) -> Result<UpdateStateSnapshot, String> {
    let locale = crate::current_locale(app);
    let state = app
        .try_state::<AppState>()
        .ok_or_else(|| i18n::app_state_uninitialized(locale).to_string())?;

    let mut settings = state
        .storage
        .get_settings()
        .map_err(|e| e.localized(locale))?;
    settings.ignored_update_version = version.trim().trim_start_matches(['v', 'V']).to_string();
    state
        .storage
        .save_settings(&settings)
        .map_err(|e| e.localized(locale))?;

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        {
            let mut slot = state.updater.pending_desktop_update.lock().await;
            *slot = None;
        }
        // 先释放异步锁，再同步刷新托盘菜单，避免持锁跨主线程派发
        crate::tray::set_update_menu_label(app, None);
    }

    #[cfg(target_os = "android")]
    {
        let mut slot = state.updater.pending_android_manifest.lock().await;
        *slot = None;
        let mut apk_slot = state.updater.downloaded_apk_path.lock().await;
        if let Some(old_path) = apk_slot.take() {
            let _ = fs::remove_file(old_path);
        }
    }

    let snap = state.updater.update_snapshot(app, |s| {
        s.status = UpdateStatus::Idle;
        s.available_version = None;
        s.notes.clear();
        s.pub_date = None;
        s.downloaded_bytes = 0;
        s.total_bytes = None;
        s.error_message = None;
    });
    Ok(snap)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn compares_semver_with_optional_v_prefix() {
        assert!(is_newer_version("0.1.0", "0.2.0").unwrap());
        assert!(is_newer_version("v0.1.0", "v0.1.1").unwrap());
        assert!(!is_newer_version("0.2.0", "0.2.0").unwrap());
        assert!(!is_newer_version("0.2.0", "0.1.9").unwrap());
        assert!(is_newer_version("0.1.0", "not-semver").is_err());
    }

    #[test]
    fn skip_ignored_respects_manual_and_higher_version() {
        assert!(!should_skip_ignored(true, "0.2.0", "0.2.0"));
        assert!(should_skip_ignored(false, "0.2.0", "v0.2.0"));
        assert!(should_skip_ignored(false, "0.1.9", "0.2.0"));
        assert!(!should_skip_ignored(false, "0.3.0", "0.2.0"));
        assert!(!should_skip_ignored(false, "0.2.0", ""));
    }

    #[test]
    fn parses_valid_and_rejects_invalid_android_manifest() {
        let valid_hash = "a".repeat(64);
        let raw = format!(
            r#"{{"version":"v0.2.0","notes":"修复若干问题","pub_date":"2026-12-20T00:00:00Z","url":"https://github.com/lzt-T/SnapTrans/releases/download/v0.2.0/SnapTrans-0.2.0-arm64.apk","sha256":"{}"}}"#,
            valid_hash.to_uppercase()
        );
        let parsed = parse_android_manifest(&raw).unwrap();
        assert_eq!(parsed.version, "0.2.0");
        assert_eq!(parsed.sha256, valid_hash);

        let insecure = raw.replace("https://", "http://");
        assert!(parse_android_manifest(&insecure).is_err());

        let bad_hash = raw.replace(&valid_hash.to_uppercase(), "1234");
        assert!(parse_android_manifest(&bad_hash).is_err());
    }

    #[test]
    fn verify_sha256_accepts_match_and_deletes_corrupted_file() {
        let unique = format!(
            "snaptrans-sha256-test-{}-{}.apk",
            std::process::id(),
            Utc::now().timestamp_nanos_opt().unwrap_or_default()
        );
        let path = std::env::temp_dir().join(unique);
        let payload = b"snaptrans-test-apk-bytes";
        {
            let mut file = File::create(&path).unwrap();
            file.write_all(payload).unwrap();
        }
        let expected = hex::encode(Sha256::digest(payload));
        assert!(verify_file_sha256(&path, &expected).is_ok());
        assert!(path.exists());

        let wrong_hash = "0".repeat(64);
        assert!(verify_file_sha256(&path, &wrong_hash).is_err());
        assert!(!path.exists());
    }
}
