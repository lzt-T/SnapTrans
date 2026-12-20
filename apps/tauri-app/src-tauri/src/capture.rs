use std::io::Cursor;

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{ColorType, RgbaImage};
use serde::{Deserialize, Serialize};
use snaptrans_core::AppLocale;
use xcap::Monitor;

use crate::i18n;

/// 裁剪图发往视觉模型前的最大长边像素
const MAX_CROP_EDGE: u32 = 2048;

/// 冻结遮罩预览图 JPEG 质量（偏轻量化以加速传输）
const PREVIEW_JPEG_QUALITY: u8 = 80;

/// 送入模型与结果浮窗展示的裁剪图 JPEG 质量
const CROP_JPEG_QUALITY: u8 = 85;

/// 暂存在内存中的当前整屏截图与显示器几何信息
pub struct PendingCapture {
    pub raw_image: RgbaImage,
    pub preview_jpeg: Vec<u8>,
    pub monitor_x: i32,
    pub monitor_y: i32,
    pub logical_width: f64,
    pub logical_height: f64,
    pub scale_factor: f64,
}

/// 裁剪并压缩后的截图结果，同时供浮窗展示与模型识别复用
pub struct CroppedCapture {
    pub jpeg_bytes: Vec<u8>,
    pub jpeg_base64: String,
    pub width: u32,
    pub height: u32,
}

/// 前端提交的相对比例裁剪框（各分量取值 0.0–1.0），天然免疫混合 DPI 缩放偏移
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CropRatio {
    pub rx: f64,
    pub ry: f64,
    pub rw: f64,
    pub rh: f64,
}

/// 跨平台截屏抽象，后续可在 Linux Wayland 下替换为 XDG Desktop Portal 实现
pub trait ScreenCapturer: Send + Sync {
    fn capture_at_cursor(
        &self,
        cursor_pos: Option<(i32, i32)>,
        locale: AppLocale,
    ) -> Result<PendingCapture, String>;
}

/// 基于 `xcap` 的默认桌面截屏实现
pub struct XcapCapturer;

impl ScreenCapturer for XcapCapturer {
    fn capture_at_cursor(
        &self,
        cursor_pos: Option<(i32, i32)>,
        locale: AppLocale,
    ) -> Result<PendingCapture, String> {
        let monitor = pick_monitor(cursor_pos, locale)?;
        let raw_image = monitor
            .capture_image()
            .map_err(|err| format_capture_error(err, locale))?;

        let monitor_x = monitor.x().unwrap_or(0);
        let monitor_y = monitor.y().unwrap_or(0);
        let scale_factor = monitor
            .scale_factor()
            .map(|s| if s.is_finite() && s > 0.0 { f64::from(s) } else { 1.0 })
            .unwrap_or(1.0);

        let logical_width = f64::from(raw_image.width()) / scale_factor;
        let logical_height = f64::from(raw_image.height()) / scale_factor;
        let preview_jpeg = encode_rgba_to_jpeg(&raw_image, PREVIEW_JPEG_QUALITY, locale)?;

        Ok(PendingCapture {
            raw_image,
            preview_jpeg,
            monitor_x,
            monitor_y,
            logical_width,
            logical_height,
            scale_factor,
        })
    }
}

/// 按鼠标位置选择目标显示器，失败时回退主屏或第一块屏
fn pick_monitor(cursor_pos: Option<(i32, i32)>, locale: AppLocale) -> Result<Monitor, String> {
    if let Some((x, y)) = cursor_pos {
        if let Ok(monitor) = Monitor::from_point(x, y) {
            return Ok(monitor);
        }
    }

    let monitors = Monitor::all().map_err(|err| format_capture_error(err, locale))?;
    if let Some(primary) = monitors.iter().find(|m| m.is_primary().unwrap_or(false)) {
        return Ok(primary.clone());
    }
    monitors
        .into_iter()
        .next()
        .ok_or_else(|| i18n::no_monitor_detected(locale).to_string())
}

/// 消费整屏缓存并按相对比例裁剪压缩，确保裁剪后立即释放整屏像素内存
pub fn crop_pending_capture(
    pending: PendingCapture,
    ratio: CropRatio,
    locale: AppLocale,
) -> Result<CroppedCapture, String> {
    let img_w = pending.raw_image.width();
    let img_h = pending.raw_image.height();
    if img_w == 0 || img_h == 0 {
        return Err(i18n::invalid_capture_size(locale).to_string());
    }

    let rx = ratio.rx.clamp(0.0, 1.0);
    let ry = ratio.ry.clamp(0.0, 1.0);
    let rw = ratio.rw.clamp(0.0, 1.0 - rx);
    let rh = ratio.rh.clamp(0.0, 1.0 - ry);

    let x = (rx * f64::from(img_w)).floor() as u32;
    let y = (ry * f64::from(img_h)).floor() as u32;
    let w = ((rw * f64::from(img_w)).round() as u32).max(1).min(img_w.saturating_sub(x));
    let h = ((rh * f64::from(img_h)).round() as u32).max(1).min(img_h.saturating_sub(y));

    if w < 4 || h < 4 {
        return Err(i18n::selection_too_small(locale).to_string());
    }

    let cropped = image::imageops::crop_imm(&pending.raw_image, x, y, w, h).to_image();
    encode_cropped_rgba(cropped, locale)
}

/// 对已裁剪的 RGBA 图像执行等比上限缩放、JPEG 压缩与 Base64 编码，供原生与 WebView 遮罩复用
pub fn encode_cropped_rgba(mut cropped: RgbaImage, locale: AppLocale) -> Result<CroppedCapture, String> {
    if cropped.width() == 0 || cropped.height() == 0 {
        return Err(i18n::invalid_capture_size(locale).to_string());
    }

    // 长边超过上限时等比缩小，控制传输耗时与模型输入开销
    let max_edge = cropped.width().max(cropped.height());
    if max_edge > MAX_CROP_EDGE {
        let scale = f64::from(MAX_CROP_EDGE) / f64::from(max_edge);
        let new_w = (f64::from(cropped.width()) * scale).round().max(1.0) as u32;
        let new_h = (f64::from(cropped.height()) * scale).round().max(1.0) as u32;
        cropped = image::imageops::resize(&cropped, new_w, new_h, FilterType::Triangle);
    }

    let width = cropped.width();
    let height = cropped.height();
    let jpeg_bytes = encode_rgba_to_jpeg(&cropped, CROP_JPEG_QUALITY, locale)?;
    let jpeg_base64 = BASE64_STANDARD.encode(&jpeg_bytes);

    Ok(CroppedCapture {
        jpeg_bytes,
        jpeg_base64,
        width,
        height,
    })
}

/// 将 RGBA 图像直接切片转为 RGB 并编码 JPEG，避免整屏 `clone()` 带来的大内存拷贝
fn encode_rgba_to_jpeg(img: &RgbaImage, quality: u8, locale: AppLocale) -> Result<Vec<u8>, String> {
    let width = img.width();
    let height = img.height();
    let raw = img.as_raw();
    let mut rgb = Vec::with_capacity((width as usize) * (height as usize) * 3);
    for px in raw.chunks_exact(4) {
        rgb.extend_from_slice(&px[..3]);
    }
    let mut out = Vec::new();
    let mut cursor = Cursor::new(&mut out);
    let mut encoder = JpegEncoder::new_with_quality(&mut cursor, quality);
    encoder
        .encode(&rgb, width, height, ColorType::Rgb8.into())
        .map_err(|e| i18n::image_encode_failed(locale, &e.to_string()))?;
    Ok(out)
}

/// 将平台底层截屏错误转换为按界面语言本地化的提示
fn format_capture_error(err: xcap::XCapError, locale: AppLocale) -> String {
    let raw = err.to_string();
    if cfg!(target_os = "macos") {
        i18n::capture_failed_macos(locale, &raw)
    } else if cfg!(target_os = "linux") {
        i18n::capture_failed_linux(locale, &raw)
    } else {
        i18n::capture_failed_generic(locale, &raw)
    }
}
