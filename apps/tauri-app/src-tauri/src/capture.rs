use std::io::Cursor;

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{ColorType, RgbaImage};
use serde::{Deserialize, Serialize};
use xcap::Monitor;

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
    fn capture_at_cursor(&self, cursor_pos: Option<(i32, i32)>) -> Result<PendingCapture, String>;
}

/// 基于 `xcap` 的默认桌面截屏实现
pub struct XcapCapturer;

impl ScreenCapturer for XcapCapturer {
    fn capture_at_cursor(&self, cursor_pos: Option<(i32, i32)>) -> Result<PendingCapture, String> {
        let monitor = pick_monitor(cursor_pos)?;
        let raw_image = monitor.capture_image().map_err(format_capture_error)?;

        let monitor_x = monitor.x().unwrap_or(0);
        let monitor_y = monitor.y().unwrap_or(0);
        let scale_factor = monitor
            .scale_factor()
            .map(|s| if s.is_finite() && s > 0.0 { f64::from(s) } else { 1.0 })
            .unwrap_or(1.0);

        let logical_width = f64::from(raw_image.width()) / scale_factor;
        let logical_height = f64::from(raw_image.height()) / scale_factor;
        let preview_jpeg = encode_rgba_to_jpeg(&raw_image, PREVIEW_JPEG_QUALITY)?;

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
fn pick_monitor(cursor_pos: Option<(i32, i32)>) -> Result<Monitor, String> {
    if let Some((x, y)) = cursor_pos {
        if let Ok(monitor) = Monitor::from_point(x, y) {
            return Ok(monitor);
        }
    }

    let monitors = Monitor::all().map_err(format_capture_error)?;
    if let Some(primary) = monitors.iter().find(|m| m.is_primary().unwrap_or(false)) {
        return Ok(primary.clone());
    }
    monitors
        .into_iter()
        .next()
        .ok_or_else(|| "未检测到可用显示器".to_string())
}

/// 消费整屏缓存并按相对比例裁剪压缩，确保裁剪后立即释放整屏像素内存
pub fn crop_pending_capture(
    pending: PendingCapture,
    ratio: CropRatio,
) -> Result<CroppedCapture, String> {
    let img_w = pending.raw_image.width();
    let img_h = pending.raw_image.height();
    if img_w == 0 || img_h == 0 {
        return Err("截图尺寸无效".to_string());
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
        return Err("框选区域过小，请重新选择".to_string());
    }

    let mut cropped = image::imageops::crop_imm(&pending.raw_image, x, y, w, h).to_image();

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
    let jpeg_bytes = encode_rgba_to_jpeg(&cropped, CROP_JPEG_QUALITY)?;
    let jpeg_base64 = BASE64_STANDARD.encode(&jpeg_bytes);

    Ok(CroppedCapture {
        jpeg_bytes,
        jpeg_base64,
        width,
        height,
    })
}

/// 将 RGBA 图像编码为 RGB JPEG 字节数组
fn encode_rgba_to_jpeg(img: &RgbaImage, quality: u8) -> Result<Vec<u8>, String> {
    let rgb = image::DynamicImage::ImageRgba8(img.clone()).to_rgb8();
    let mut out = Vec::new();
    let mut cursor = Cursor::new(&mut out);
    let mut encoder = JpegEncoder::new_with_quality(&mut cursor, quality);
    encoder
        .encode(&rgb, rgb.width(), rgb.height(), ColorType::Rgb8.into())
        .map_err(|e| format!("图片编码失败：{e}"))?;
    Ok(out)
}

/// 将平台底层截屏错误转换为面向用户的中文提示
fn format_capture_error(err: xcap::XCapError) -> String {
    let raw = err.to_string();
    if cfg!(target_os = "macos") {
        format!("屏幕捕获失败，请在「系统设置 → 隐私与安全性 → 屏幕录制」中允许 SnapTrans（详情：{raw}）")
    } else if cfg!(target_os = "linux") {
        format!("屏幕捕获失败，若当前为 Wayland 会话可能暂不支持直接截取（详情：{raw}）")
    } else {
        format!("屏幕捕获失败：{raw}")
    }
}
