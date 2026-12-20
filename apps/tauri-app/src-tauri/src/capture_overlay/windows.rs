//! Windows 原生 Win32 全虚拟桌面冻结框选遮罩
//!
//! 通过 `GetSystemMetrics` 获取完整虚拟桌面边界并用 `BitBlt(..., SRCCOPY | CAPTUREBLT)`
//! 一次性抓取所有显示器画面到内存 BGRA `DIBSection`（零整屏 JPEG 编码），
//! 支持鼠标在任意显示器间自由移动与跨屏拖拽选区，并按光标所在屏独立 DPI 缩放坐标与翻转放大镜。

use std::ffi::c_void;
use std::mem::size_of;
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::thread;

use image::RgbaImage;
use snaptrans_core::AppLocale;
use tauri::AppHandle;
use windows_sys::Win32::Foundation::{COLORREF, HINSTANCE, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows_sys::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_TRANSITIONS_FORCEDISABLED};
use windows_sys::Win32::Graphics::Gdi::{
    BeginPaint, BitBlt, CreateCompatibleDC, CreateDIBSection, CreateFontW, CreatePen,
    CreateSolidBrush, DeleteDC, DeleteObject, DrawTextW, EndPaint, EnumDisplayMonitors, FillRect,
    GetDC, GetMonitorInfoW, InvalidateRect, MonitorFromPoint, ReleaseDC, SelectObject, SetBkMode,
    SetStretchBltMode, SetTextColor, StretchBlt, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
    COLORONCOLOR, DIB_RGB_COLORS, DT_CENTER, DT_NOCLIP, DT_SINGLELINE, DT_VCENTER, HBITMAP,
    HBRUSH, HDC, HFONT, HGDIOBJ, HMONITOR, MONITORINFO, PS_SOLID, SRCCOPY, TRANSPARENT,
};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{ReleaseCapture, SetCapture, VK_ESCAPE};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetCursorPos,
    GetSystemMetrics, GetWindowLongPtrW, LoadCursorW, PostQuitMessage, RegisterClassW,
    SetForegroundWindow, SetWindowLongPtrW, SetWindowPos, ShowWindow, TranslateMessage,
    GWLP_USERDATA, IDC_CROSS, MSG, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN,
    SM_YVIRTUALSCREEN, SWP_SHOWWINDOW, SW_SHOW, WM_DESTROY, WM_ERASEBKGND, WM_KEYDOWN,
    WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MOUSEMOVE, WM_PAINT, WM_RBUTTONDOWN, WM_RBUTTONUP,
    WNDCLASSW, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP,
};

use super::{CaptureSelection, MIN_SELECTION_LOGICAL_PX};
use crate::capture::encode_cropped_rgba;
use crate::{i18n, pin};

/// 避免并发重复拉起原生遮罩窗
static CAPTURE_ACTIVE: AtomicBool = AtomicBool::new(false);

/// 窗体类注册只执行一次
static CLASS_REGISTERED: OnceLock<bool> = OnceLock::new();

/// 包含分层/透明窗口的抓屏光栅操作码
const CAPTUREBLT: u32 = 0x4000_0000;
/// 置顶窗口句柄常量
const HWND_TOPMOST: HWND = -1isize as HWND;
/// DPI 变化通知消息（拦截以免 Windows 在跨 DPI 屏时自动缩放遮罩窗）
const WM_DPICHANGED: u32 = 0x02E0;
/// 选框青蓝色 `#00A2FF`（Win32 COLORREF 为 `0x00BBGGRR`）
const ACCENT_COLORREF: COLORREF = 0x00FF_A200;
/// 尺寸标签与放大镜底栏深炭灰 `#18181B`
const BADGE_BG_COLORREF: COLORREF = 0x001B_1818;
/// 放大镜外框浅灰 `#52525B`
const LOUPE_BORDER_COLORREF: COLORREF = 0x005B_5252;
/// 文本纯白
const WHITE_COLORREF: COLORREF = 0x00FF_FFFF;
/// 放大镜采样窗口边长（物理像素）
const LOUPE_SAMPLE_PX: i32 = 16;
/// 放大镜像素放大倍率
const LOUPE_ZOOM: i32 = 8;
/// 放大镜底栏高度（物理像素）
const LOUPE_FOOTER_H: i32 = 28;
/// 放大镜相对光标的偏移距离
const LOUPE_OFFSET: i32 = 18;
/// 暗色遮罩亮度系数（150/256 ≈ 58.6%，相当于约 41% 黑遮罩）
const DIM_FACTOR_NUM: u16 = 150;

/// 整数矩形（物理像素）
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct PixelRect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

/// 单个显示器相对于虚拟桌面原点的物理区域与 DPI 缩放系数
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct MonitorRegion {
    pub bounds: PixelRect,
    pub scale_factor: f64,
}

/// 保证 `CAPTURE_ACTIVE` 在任何返回/异常路径复位
struct CaptureActiveGuard;

impl Drop for CaptureActiveGuard {
    fn drop(&mut self) {
        CAPTURE_ACTIVE.store(false, Ordering::SeqCst);
    }
}

/// 持有 Win32 内存 DC 与 top-down BGRA DIBSection 的 RAII 守卫
struct DibSurface {
    dc: HDC,
    bitmap: HBITMAP,
    old_obj: HGDIOBJ,
    bits: *mut u8,
    width: i32,
    height: i32,
}

impl DibSurface {
    /// 创建指定尺寸的 32-bit top-down BGRA 内存位图
    unsafe fn new(width: i32, height: i32) -> Option<Self> {
        let dc = CreateCompatibleDC(null_mut());
        if dc.is_null() {
            return None;
        }
        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                // 负高度表示自顶向下排列，方便直接切片裁剪
                biHeight: -height,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB,
                biSizeImage: 0,
                biXPelsPerMeter: 0,
                biYPelsPerMeter: 0,
                biClrUsed: 0,
                biClrImportant: 0,
            },
            bmiColors: [std::mem::zeroed()],
        };
        let mut bits_ptr: *mut c_void = null_mut();
        let bitmap = CreateDIBSection(dc, &mut bmi, DIB_RGB_COLORS, &mut bits_ptr, null_mut(), 0);
        if bitmap.is_null() || bits_ptr.is_null() {
            DeleteDC(dc);
            return None;
        }
        let old_obj = SelectObject(dc, bitmap as HGDIOBJ);
        Some(Self {
            dc,
            bitmap,
            old_obj,
            bits: bits_ptr as *mut u8,
            width,
            height,
        })
    }

    /// 获取只读 BGRA 字节切片
    unsafe fn as_bytes(&self) -> &[u8] {
        let len = (self.width as usize) * (self.height as usize) * 4;
        std::slice::from_raw_parts(self.bits, len)
    }

    /// 获取可写 BGRA 字节切片
    unsafe fn as_bytes_mut(&mut self) -> &mut [u8] {
        let len = (self.width as usize) * (self.height as usize) * 4;
        std::slice::from_raw_parts_mut(self.bits, len)
    }
}

impl Drop for DibSurface {
    fn drop(&mut self) {
        unsafe {
            if !self.old_obj.is_null() {
                SelectObject(self.dc, self.old_obj);
            }
            if !self.bitmap.is_null() {
                DeleteObject(self.bitmap as HGDIOBJ);
            }
            if !self.dc.is_null() {
                DeleteDC(self.dc);
            }
        }
    }
}

/// 轻量 GDI 对象 RAII 守卫（Pen / Brush / Font）
struct GdiObj(HGDIOBJ);

impl Drop for GdiObj {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                DeleteObject(self.0);
            }
        }
    }
}

/// 原生遮罩窗运行期状态（通过 `GWLP_USERDATA` 挂载到 HWND）
struct OverlayState {
    orig: DibSurface,
    dim: DibSurface,
    back: DibSurface,
    font: HFONT,
    virt_x: i32,
    virt_y: i32,
    monitors: Vec<MonitorRegion>,
    fallback_scale: f64,
    cursor_x: i32,
    cursor_y: i32,
    is_dragging: bool,
    drag_start: (i32, i32),
    drag_current: (i32, i32),
    result: Option<PixelRect>,
}

impl Drop for OverlayState {
    fn drop(&mut self) {
        if !self.font.is_null() {
            unsafe {
                DeleteObject(self.font as HGDIOBJ);
            }
        }
    }
}

/// 规范化任意两点围成的矩形（钳制在 `[0, max_w] x [0, max_h]`）
pub(crate) fn normalize_selection_rect(
    start: (i32, i32),
    end: (i32, i32),
    max_w: i32,
    max_h: i32,
) -> PixelRect {
    let x1 = start.0.min(end.0).clamp(0, max_w);
    let y1 = start.1.min(end.1).clamp(0, max_h);
    let x2 = start.0.max(end.0).clamp(0, max_w);
    let y2 = start.1.max(end.1).clamp(0, max_h);
    PixelRect {
        x: x1,
        y: y1,
        w: (x2 - x1).max(0),
        h: (y2 - y1).max(0),
    }
}

/// 判断物理选区换算为逻辑像素后是否达到最小有效阈值
pub(crate) fn is_selection_valid(rect: PixelRect, scale_factor: f64) -> bool {
    let sf = if scale_factor.is_finite() && scale_factor > 0.0 {
        scale_factor
    } else {
        1.0
    };
    (f64::from(rect.w) / sf) >= MIN_SELECTION_LOGICAL_PX
        && (f64::from(rect.h) / sf) >= MIN_SELECTION_LOGICAL_PX
}

/// 查找包含虚拟桌面相对坐标 `(x, y)` 的显示器区域
pub(crate) fn find_monitor_for_point(
    monitors: &[MonitorRegion],
    x: i32,
    y: i32,
) -> Option<&MonitorRegion> {
    monitors.iter().find(|m| {
        x >= m.bounds.x
            && x < m.bounds.x + m.bounds.w
            && y >= m.bounds.y
            && y < m.bounds.y + m.bounds.h
    })
}

/// 在指定显示器物理边界内计算放大镜矩形，避免异形多屏布局下溢出到屏幕外死区
pub(crate) fn compute_loupe_rect_in_bounds(
    cursor_x: i32,
    cursor_y: i32,
    bounds: PixelRect,
    loupe_w: i32,
    loupe_h: i32,
) -> PixelRect {
    let min_x = bounds.x + 4;
    let min_y = bounds.y + 4;
    let max_x = (bounds.x + bounds.w - loupe_w - 4).max(min_x);
    let max_y = (bounds.y + bounds.h - loupe_h - 4).max(min_y);

    let mut x = cursor_x + LOUPE_OFFSET;
    let mut y = cursor_y + LOUPE_OFFSET;
    if x + loupe_w > bounds.x + bounds.w - 4 {
        x = cursor_x - LOUPE_OFFSET - loupe_w;
    }
    if y + loupe_h > bounds.y + bounds.h - 4 {
        y = cursor_y - LOUPE_OFFSET - loupe_h;
    }
    PixelRect {
        x: x.clamp(min_x, max_x),
        y: y.clamp(min_y, max_y),
        w: loupe_w,
        h: loupe_h,
    }
}

/// 从 top-down 32-bit BGRA 整屏缓冲直接切片并转换为 RGBA 图像
pub(crate) fn slice_bgra_to_rgba(
    bgra: &[u8],
    stride_w: usize,
    rect: PixelRect,
) -> Option<RgbaImage> {
    if rect.w <= 0 || rect.h <= 0 || rect.x < 0 || rect.y < 0 {
        return None;
    }
    let rx = rect.x as usize;
    let ry = rect.y as usize;
    let rw = rect.w as usize;
    let rh = rect.h as usize;
    let total_rows = bgra.len() / (stride_w * 4);
    if rx.checked_add(rw)? > stride_w || ry.checked_add(rh)? > total_rows {
        return None;
    }

    let mut rgba = Vec::with_capacity(rw * rh * 4);
    for row in 0..rh {
        let src_start = ((ry + row) * stride_w + rx) * 4;
        let src_end = src_start + rw * 4;
        for px in bgra[src_start..src_end].chunks_exact(4) {
            // BGRA -> RGBA（Alpha 固定为 255）
            rgba.push(px[2]);
            rgba.push(px[1]);
            rgba.push(px[0]);
            rgba.push(255);
        }
    }
    RgbaImage::from_raw(rw as u32, rh as u32, rgba)
}

/// 将 UTF-8 字符串编码为以 `\0` 结尾的 UTF-16 切片
fn to_wide_null(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// 查询指定显示器句柄的 DPI 缩放系数
unsafe fn query_monitor_scale(hmonitor: HMONITOR) -> f64 {
    let mut dpi_x: u32 = 96;
    let mut dpi_y: u32 = 96;
    if GetDpiForMonitor(hmonitor, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y) == 0 && dpi_x > 0 {
        f64::from(dpi_x) / 96.0
    } else {
        1.0
    }
}

/// 枚举所有显示器回调上下文
struct MonitorEnumCtx {
    virt_x: i32,
    virt_y: i32,
    regions: Vec<MonitorRegion>,
}

/// `EnumDisplayMonitors` 回调函数：记录相对虚拟桌面原点的物理区域与 DPI
unsafe extern "system" fn enum_monitor_proc(
    hmonitor: HMONITOR,
    _hdc: HDC,
    _rect: *mut RECT,
    lparam: LPARAM,
) -> i32 {
    let ctx = &mut *(lparam as *mut MonitorEnumCtx);
    let mut mon_info = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        rcMonitor: RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        },
        rcWork: RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        },
        dwFlags: 0,
    };
    if GetMonitorInfoW(hmonitor, &mut mon_info) != 0 {
        let rc = mon_info.rcMonitor;
        let w = (rc.right - rc.left).max(0);
        let h = (rc.bottom - rc.top).max(0);
        if w > 0 && h > 0 {
            ctx.regions.push(MonitorRegion {
                bounds: PixelRect {
                    x: rc.left - ctx.virt_x,
                    y: rc.top - ctx.virt_y,
                    w,
                    h,
                },
                scale_factor: query_monitor_scale(hmonitor),
            });
        }
    }
    1
}

/// 从物理桌面光标位置换算为相对虚拟桌面原点的裁剪坐标
unsafe fn current_cursor_virtual(state: &OverlayState) -> (i32, i32) {
    let mut pt = POINT { x: 0, y: 0 };
    GetCursorPos(&mut pt);
    (
        (pt.x - state.virt_x).clamp(0, state.orig.width - 1),
        (pt.y - state.virt_y).clamp(0, state.orig.height - 1),
    )
}

/// 解析选区对应的 DPI 缩放系数（优先左上角所在屏，其次中心所在屏，最后兜底主屏系数）
fn resolve_selection_scale(state: &OverlayState, rect: PixelRect) -> f64 {
    if let Some(m) = find_monitor_for_point(&state.monitors, rect.x, rect.y) {
        return m.scale_factor;
    }
    let cx = rect.x + rect.w / 2;
    let cy = rect.y + rect.h / 2;
    if let Some(m) = find_monitor_for_point(&state.monitors, cx, cy) {
        return m.scale_factor;
    }
    state.fallback_scale
}

/// 入口：在独立线程中拉起覆盖整个虚拟桌面的 Windows 原生冻结框选遮罩
pub fn start_capture_overlay(app: &AppHandle) -> Result<(), String> {
    if CAPTURE_ACTIVE
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Ok(());
    }

    let app_clone = app.clone();
    let locale = crate::current_locale(app);
    thread::Builder::new()
        .name("snaptrans-native-capture".to_string())
        .spawn(move || {
            let _guard = CaptureActiveGuard;
            if let Err(err) = run_overlay_thread(&app_clone, locale) {
                eprintln!("[SnapTrans] 原生截图遮罩异常: {err}");
            }
        })
        .map_err(|e| {
            CAPTURE_ACTIVE.store(false, Ordering::SeqCst);
            format!("{}: {e}", i18n::native_capture_window_failed(locale))
        })?;

    Ok(())
}

/// 独立线程执行：全虚拟桌面抓屏 -> 建窗 -> 消息循环 -> 切片编码 -> 激活多贴图
fn run_overlay_thread(app: &AppHandle, locale: AppLocale) -> Result<(), String> {
    let selection = unsafe { capture_and_select_rect(locale)? };
    if let Some(sel) = selection {
        pin::open_or_activate_pin(app, sel)?;
    }
    Ok(())
}

/// Win32 全虚拟桌面抓屏与模态框选核心流程
unsafe fn capture_and_select_rect(locale: AppLocale) -> Result<Option<CaptureSelection>, String> {
    // 1. 获取完整虚拟桌面物理矩形（支持负坐标与任意多屏排布）
    let mut cursor = POINT { x: 0, y: 0 };
    GetCursorPos(&mut cursor);

    let mut virt_x = GetSystemMetrics(SM_XVIRTUALSCREEN);
    let mut virt_y = GetSystemMetrics(SM_YVIRTUALSCREEN);
    let mut virt_w = GetSystemMetrics(SM_CXVIRTUALSCREEN);
    let mut virt_h = GetSystemMetrics(SM_CYVIRTUALSCREEN);

    const MONITOR_DEFAULTTONEAREST: u32 = 2;
    let cursor_monitor = MonitorFromPoint(cursor, MONITOR_DEFAULTTONEAREST);
    let fallback_scale = if !cursor_monitor.is_null() {
        query_monitor_scale(cursor_monitor)
    } else {
        1.0
    };

    if virt_w <= 0 || virt_h <= 0 {
        if cursor_monitor.is_null() {
            return Err(i18n::no_monitor_detected(locale).to_string());
        }
        let mut mon_info = MONITORINFO {
            cbSize: size_of::<MONITORINFO>() as u32,
            rcMonitor: RECT {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            },
            rcWork: RECT {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            },
            dwFlags: 0,
        };
        if GetMonitorInfoW(cursor_monitor, &mut mon_info) == 0 {
            return Err(i18n::no_monitor_detected(locale).to_string());
        }
        virt_x = mon_info.rcMonitor.left;
        virt_y = mon_info.rcMonitor.top;
        virt_w = (mon_info.rcMonitor.right - mon_info.rcMonitor.left).max(1);
        virt_h = (mon_info.rcMonitor.bottom - mon_info.rcMonitor.top).max(1);
    }

    // 枚举所有显示器相对边界与各自 DPI
    let mut enum_ctx = MonitorEnumCtx {
        virt_x,
        virt_y,
        regions: Vec::new(),
    };
    EnumDisplayMonitors(
        null_mut(),
        null(),
        Some(enum_monitor_proc),
        &mut enum_ctx as *mut MonitorEnumCtx as LPARAM,
    );
    if enum_ctx.regions.is_empty() {
        enum_ctx.regions.push(MonitorRegion {
            bounds: PixelRect {
                x: 0,
                y: 0,
                w: virt_w,
                h: virt_h,
            },
            scale_factor: fallback_scale,
        });
    }

    // 2. 一次性抓取完整虚拟桌面至内存 BGRA DIBSection，并预生成暗化背景层与双缓冲画布
    let orig = DibSurface::new(virt_w, virt_h)
        .ok_or_else(|| i18n::native_capture_window_failed(locale).to_string())?;
    let mut dim = DibSurface::new(virt_w, virt_h)
        .ok_or_else(|| i18n::native_capture_window_failed(locale).to_string())?;
    let back = DibSurface::new(virt_w, virt_h)
        .ok_or_else(|| i18n::native_capture_window_failed(locale).to_string())?;

    let screen_dc = GetDC(null_mut());
    if screen_dc.is_null() {
        return Err(i18n::native_capture_window_failed(locale).to_string());
    }
    BitBlt(
        orig.dc,
        0,
        0,
        virt_w,
        virt_h,
        screen_dc,
        virt_x,
        virt_y,
        SRCCOPY | CAPTUREBLT,
    );
    ReleaseDC(null_mut(), screen_dc);

    // 直接在 BGRA 字节上按系数压暗作为冻结蒙层
    let src_bytes = orig.as_bytes();
    let dst_bytes = dim.as_bytes_mut();
    for (src_px, dst_px) in src_bytes.chunks_exact(4).zip(dst_bytes.chunks_exact_mut(4)) {
        dst_px[0] = ((u16::from(src_px[0]) * DIM_FACTOR_NUM) >> 8) as u8;
        dst_px[1] = ((u16::from(src_px[1]) * DIM_FACTOR_NUM) >> 8) as u8;
        dst_px[2] = ((u16::from(src_px[2]) * DIM_FACTOR_NUM) >> 8) as u8;
        dst_px[3] = 255;
    }

    // 创建紧凑无衬线 UI 字体（随起始屏 DPI 缩放）
    let font_height = -((12.0 * fallback_scale).round() as i32);
    let font_name = to_wide_null("Segoe UI");
    let font = CreateFontW(
        font_height,
        0,
        0,
        0,
        600,
        0,
        0,
        0,
        1,
        0,
        0,
        5,
        0,
        font_name.as_ptr(),
    );

    let mut state = Box::new(OverlayState {
        orig,
        dim,
        back,
        font,
        virt_x,
        virt_y,
        monitors: enum_ctx.regions,
        fallback_scale,
        cursor_x: (cursor.x - virt_x).clamp(0, virt_w - 1),
        cursor_y: (cursor.y - virt_y).clamp(0, virt_h - 1),
        is_dragging: false,
        drag_start: (0, 0),
        drag_current: (0, 0),
        result: None,
    });

    // 3. 注册窗体类并创建覆盖整个虚拟桌面的无边框置顶工具窗
    let hinstance: HINSTANCE = GetModuleHandleW(null());
    let class_name = to_wide_null("SnapTransCaptureOverlayClass");
    CLASS_REGISTERED.get_or_init(|| {
        let wc = WNDCLASSW {
            style: 0x0003, // CS_HREDRAW | CS_VREDRAW
            lpfnWndProc: Some(overlay_wnd_proc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: hinstance,
            hIcon: null_mut(),
            hCursor: LoadCursorW(null_mut(), IDC_CROSS),
            hbrBackground: null_mut(),
            lpszMenuName: null(),
            lpszClassName: class_name.as_ptr(),
        };
        RegisterClassW(&wc) != 0
    });

    let title = to_wide_null("SnapTrans Capture");
    let hwnd = CreateWindowExW(
        WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
        class_name.as_ptr(),
        title.as_ptr(),
        WS_POPUP,
        virt_x,
        virt_y,
        virt_w,
        virt_h,
        null_mut(),
        null_mut(),
        hinstance,
        null_mut(),
    );
    if hwnd.is_null() {
        return Err(i18n::native_capture_window_failed(locale).to_string());
    }

    // 禁用 DWM 窗口打开/关闭动画，保证瞬间定格
    let disabled: i32 = 1;
    let _ = DwmSetWindowAttribute(
        hwnd,
        DWMWA_TRANSITIONS_FORCEDISABLED as u32,
        &disabled as *const i32 as *const c_void,
        size_of::<i32>() as u32,
    );

    SetWindowLongPtrW(hwnd, GWLP_USERDATA, &mut *state as *mut OverlayState as isize);
    // 显式通过 SetWindowPos 强制拉伸至全虚拟桌面，防止 Windows 钳制在单屏内
    SetWindowPos(
        hwnd,
        HWND_TOPMOST,
        virt_x,
        virt_y,
        virt_w,
        virt_h,
        SWP_SHOWWINDOW,
    );
    ShowWindow(hwnd, SW_SHOW);
    SetForegroundWindow(hwnd);
    InvalidateRect(hwnd, null(), 0);

    // 4. 运行独立消息循环直至松手提交或取消销毁
    let mut msg: MSG = std::mem::zeroed();
    while windows_sys::Win32::UI::WindowsAndMessaging::GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }

    // 5. 若产生有效选区，则直接内存切片裁剪并释放整屏 DIB
    let Some(rect) = state.result else {
        return Ok(None);
    };
    let scale_factor = resolve_selection_scale(&state, rect);
    let rgba = slice_bgra_to_rgba(state.orig.as_bytes(), virt_w as usize, rect)
        .ok_or_else(|| i18n::invalid_capture_size(locale).to_string())?;
    let anchor_x = state.virt_x + rect.x;
    let anchor_y = state.virt_y + rect.y;
    let phys_w = rect.w as u32;
    let phys_h = rect.h as u32;
    let logical_w = (f64::from(rect.w) / scale_factor).max(1.0);
    let logical_h = (f64::from(rect.h) / scale_factor).max(1.0);
    // 尽早 drop 整屏位图，降低编码阶段峰值内存
    drop(state);

    let crop = encode_cropped_rgba(rgba, locale)?;
    Ok(Some(CaptureSelection {
        anchor_x,
        anchor_y,
        phys_w,
        phys_h,
        logical_w,
        logical_h,
        scale_factor,
        crop,
    }))
}

/// 原生遮罩窗消息处理函数
unsafe extern "system" fn overlay_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    let state_ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut OverlayState;

    match msg {
        WM_ERASEBKGND | WM_DPICHANGED => {
            // WM_ERASEBKGND 防闪烁；WM_DPICHANGED 拦截以免跨 DPI 屏时系统篡改虚拟桌面窗尺寸
            if msg == WM_ERASEBKGND {
                return 1;
            }
            0
        }
        WM_PAINT => {
            let mut ps = std::mem::zeroed();
            let hdc = BeginPaint(hwnd, &mut ps);
            if !state_ptr.is_null() {
                paint_overlay(hdc, &*state_ptr);
            }
            EndPaint(hwnd, &ps);
            0
        }
        WM_LBUTTONDOWN => {
            if !state_ptr.is_null() {
                let state = &mut *state_ptr;
                let pt = current_cursor_virtual(state);
                state.is_dragging = true;
                state.drag_start = pt;
                state.drag_current = pt;
                state.cursor_x = pt.0;
                state.cursor_y = pt.1;
                SetCapture(hwnd);
                InvalidateRect(hwnd, null(), 0);
            }
            0
        }
        WM_MOUSEMOVE => {
            if !state_ptr.is_null() {
                let state = &mut *state_ptr;
                let pt = current_cursor_virtual(state);
                state.cursor_x = pt.0;
                state.cursor_y = pt.1;
                if state.is_dragging {
                    state.drag_current = pt;
                }
                InvalidateRect(hwnd, null(), 0);
            }
            0
        }
        WM_LBUTTONUP => {
            if !state_ptr.is_null() {
                let state = &mut *state_ptr;
                if state.is_dragging {
                    let pt = current_cursor_virtual(state);
                    state.drag_current = pt;
                    state.is_dragging = false;
                    ReleaseCapture();
                    let rect = normalize_selection_rect(
                        state.drag_start,
                        state.drag_current,
                        state.orig.width,
                        state.orig.height,
                    );
                    let sf = resolve_selection_scale(state, rect);
                    if is_selection_valid(rect, sf) {
                        state.result = Some(rect);
                    }
                    DestroyWindow(hwnd);
                }
            }
            0
        }
        WM_RBUTTONDOWN | WM_RBUTTONUP => {
            if !state_ptr.is_null() {
                ReleaseCapture();
                (*state_ptr).result = None;
            }
            DestroyWindow(hwnd);
            0
        }
        WM_KEYDOWN => {
            if wparam == VK_ESCAPE as WPARAM {
                if !state_ptr.is_null() {
                    ReleaseCapture();
                    (*state_ptr).result = None;
                }
                DestroyWindow(hwnd);
                return 0;
            }
            DefWindowProcW(hwnd, msg, wparam, lparam)
        }
        WM_DESTROY => {
            PostQuitMessage(0);
            0
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

/// 双缓冲绘制全虚拟桌面暗化底图、选区亮窗、青蓝边框、紧凑尺寸标签及所在屏放大镜
unsafe fn paint_overlay(hdc: HDC, state: &OverlayState) {
    let w = state.orig.width;
    let h = state.orig.height;
    let mem = state.back.dc;

    // 1. 先贴暗化全虚拟桌面图
    BitBlt(mem, 0, 0, w, h, state.dim.dc, 0, 0, SRCCOPY);

    let sel = if state.is_dragging {
        let r = normalize_selection_rect(state.drag_start, state.drag_current, w, h);
        if r.w > 0 && r.h > 0 {
            Some(r)
        } else {
            None
        }
    } else {
        None
    };

    // 2. 选区内贴回 1:1 清晰原图 + 青蓝色边框 + 紧凑尺寸标签
    if let Some(r) = sel {
        BitBlt(mem, r.x, r.y, r.w, r.h, state.orig.dc, r.x, r.y, SRCCOPY);

        let sel_mon = find_monitor_for_point(&state.monitors, r.x, r.y);
        let sf = sel_mon
            .map(|m| m.scale_factor)
            .unwrap_or(state.fallback_scale);
        let mon_bounds = sel_mon
            .map(|m| m.bounds)
            .unwrap_or(PixelRect { x: 0, y: 0, w, h });

        let pen_w = (1.5 * sf).round().max(1.0) as i32;
        let accent_pen = GdiObj(CreatePen(PS_SOLID, pen_w, ACCENT_COLORREF) as HGDIOBJ);
        let old_pen = SelectObject(mem, accent_pen.0);
        let accent_brush = GdiObj(CreateSolidBrush(ACCENT_COLORREF) as HGDIOBJ);
        let hbrush = accent_brush.0 as HBRUSH;
        FillRect(
            mem,
            &RECT {
                left: r.x,
                top: r.y,
                right: r.x + r.w,
                bottom: (r.y + pen_w).min(h),
            },
            hbrush,
        );
        FillRect(
            mem,
            &RECT {
                left: r.x,
                top: (r.y + r.h - pen_w).max(0),
                right: r.x + r.w,
                bottom: r.y + r.h,
            },
            hbrush,
        );
        FillRect(
            mem,
            &RECT {
                left: r.x,
                top: r.y,
                right: (r.x + pen_w).min(w),
                bottom: r.y + r.h,
            },
            hbrush,
        );
        FillRect(
            mem,
            &RECT {
                left: (r.x + r.w - pen_w).max(0),
                top: r.y,
                right: r.x + r.w,
                bottom: r.y + r.h,
            },
            hbrush,
        );
        SelectObject(mem, old_pen);

        // 左上角紧凑 W × H 标签（靠近当前显示器上边缘时翻入选区内侧）
        let lw = (f64::from(r.w) / sf).round() as i32;
        let lh = (f64::from(r.h) / sf).round() as i32;
        let label = format!("{lw} × {lh}");
        let badge_w = (76.0 * sf).round() as i32;
        let badge_h = (22.0 * sf).round() as i32;
        let badge_y = if r.y - mon_bounds.y >= badge_h + 6 {
            r.y - badge_h - 4
        } else {
            r.y + 4
        };
        let badge_x = r
            .x
            .clamp(mon_bounds.x + 4, (mon_bounds.x + mon_bounds.w - badge_w - 4).max(mon_bounds.x + 4));
        draw_text_pill(mem, state.font, badge_x, badge_y, badge_w, badge_h, &label);
    }

    // 3. 跟随光标的像素放大镜（限制在光标当前显示器边界内）
    draw_magnifier(mem, state, sel);

    // 4. 一次性提交双缓冲画面到屏幕
    BitBlt(hdc, 0, 0, w, h, mem, 0, 0, SRCCOPY);
}

/// 在指定矩形内绘制炭黑底色与居中白字
unsafe fn draw_text_pill(hdc: HDC, font: HFONT, x: i32, y: i32, w: i32, h: i32, text: &str) {
    let bg = GdiObj(CreateSolidBrush(BADGE_BG_COLORREF) as HGDIOBJ);
    let mut rc = RECT {
        left: x,
        top: y,
        right: x + w,
        bottom: y + h,
    };
    FillRect(hdc, &rc, bg.0 as HBRUSH);
    let old_font = if !font.is_null() {
        SelectObject(hdc, font as HGDIOBJ)
    } else {
        null_mut()
    };
    SetBkMode(hdc, TRANSPARENT as i32);
    SetTextColor(hdc, WHITE_COLORREF);
    let wide = to_wide_null(text);
    DrawTextW(
        hdc,
        wide.as_ptr(),
        (wide.len() - 1) as i32,
        &mut rc,
        DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOCLIP,
    );
    if !old_font.is_null() {
        SelectObject(hdc, old_font);
    }
}

/// 绘制跟随光标的像素放大镜（按光标所在显示器独立边界翻转与缩放坐标）
unsafe fn draw_magnifier(mem: HDC, state: &OverlayState, sel: Option<PixelRect>) {
    let cur_mon = find_monitor_for_point(&state.monitors, state.cursor_x, state.cursor_y);
    let sf = cur_mon
        .map(|m| m.scale_factor)
        .unwrap_or(state.fallback_scale);
    let bounds = cur_mon.map(|m| m.bounds).unwrap_or(PixelRect {
        x: 0,
        y: 0,
        w: state.orig.width,
        h: state.orig.height,
    });

    let preview_size = LOUPE_SAMPLE_PX * LOUPE_ZOOM;
    let footer_h = (f64::from(LOUPE_FOOTER_H) * sf.min(1.5)).round() as i32;
    let loupe_w = preview_size;
    let loupe_h = preview_size + footer_h;

    let loupe = compute_loupe_rect_in_bounds(
        state.cursor_x,
        state.cursor_y,
        bounds,
        loupe_w,
        loupe_h,
    );

    let half = LOUPE_SAMPLE_PX / 2;
    let src_x = (state.cursor_x - half).clamp(0, (state.orig.width - LOUPE_SAMPLE_PX).max(0));
    let src_y = (state.cursor_y - half).clamp(0, (state.orig.height - LOUPE_SAMPLE_PX).max(0));

    SetStretchBltMode(mem, COLORONCOLOR as i32);
    StretchBlt(
        mem,
        loupe.x,
        loupe.y,
        preview_size,
        preview_size,
        state.orig.dc,
        src_x,
        src_y,
        LOUPE_SAMPLE_PX,
        LOUPE_SAMPLE_PX,
        SRCCOPY,
    );

    // 中心青蓝十字准星
    let cross_brush = GdiObj(CreateSolidBrush(ACCENT_COLORREF) as HGDIOBJ);
    let cx = loupe.x + preview_size / 2;
    let cy = loupe.y + preview_size / 2;
    FillRect(
        mem,
        &RECT {
            left: loupe.x,
            top: cy,
            right: loupe.x + preview_size,
            bottom: cy + 1,
        },
        cross_brush.0 as HBRUSH,
    );
    FillRect(
        mem,
        &RECT {
            left: cx,
            top: loupe.y,
            right: cx + 1,
            bottom: loupe.y + preview_size,
        },
        cross_brush.0 as HBRUSH,
    );

    // 底栏显示实时尺寸（拖拽中）或当前屏逻辑坐标（移动中）
    let footer_text = if let Some(r) = sel {
        let sel_sf = resolve_selection_scale(state, r);
        let lw = (f64::from(r.w) / sel_sf).round() as i32;
        let lh = (f64::from(r.h) / sel_sf).round() as i32;
        format!("{lw} × {lh}")
    } else {
        let lx = (f64::from(state.cursor_x - bounds.x) / sf).round() as i32;
        let ly = (f64::from(state.cursor_y - bounds.y) / sf).round() as i32;
        format!("{lx}, {ly}")
    };
    draw_text_pill(
        mem,
        state.font,
        loupe.x,
        loupe.y + preview_size,
        loupe_w,
        footer_h,
        &footer_text,
    );

    // 外框描边
    let border_brush = GdiObj(CreateSolidBrush(LOUPE_BORDER_COLORREF) as HGDIOBJ);
    let hb = border_brush.0 as HBRUSH;
    FillRect(
        mem,
        &RECT {
            left: loupe.x,
            top: loupe.y,
            right: loupe.x + loupe_w,
            bottom: loupe.y + 1,
        },
        hb,
    );
    FillRect(
        mem,
        &RECT {
            left: loupe.x,
            top: loupe.y + loupe_h - 1,
            right: loupe.x + loupe_w,
            bottom: loupe.y + loupe_h,
        },
        hb,
    );
    FillRect(
        mem,
        &RECT {
            left: loupe.x,
            top: loupe.y,
            right: loupe.x + 1,
            bottom: loupe.y + loupe_h,
        },
        hb,
    );
    FillRect(
        mem,
        &RECT {
            left: loupe.x + loupe_w - 1,
            top: loupe.y,
            right: loupe.x + loupe_w,
            bottom: loupe.y + loupe_h,
        },
        hb,
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_selection_handles_cross_monitor_reverse_drag() {
        // 模拟双屏 3840x1440 虚拟桌面上的跨屏反向拖拽
        let r = normalize_selection_rect((2400, 500), (1600, 200), 3840, 1440);
        assert_eq!(
            r,
            PixelRect {
                x: 1600,
                y: 200,
                w: 800,
                h: 300
            }
        );
        // 虚拟桌面原点为负坐标（左侧副屏 -1920）时物理锚点应准确还原
        let virt_x = -1920;
        let anchor_x = virt_x + r.x;
        assert_eq!(anchor_x, -320);
    }

    #[test]
    fn selection_valid_respects_logical_threshold() {
        assert!(!is_selection_valid(PixelRect { x: 0, y: 0, w: 15, h: 100 }, 1.5));
        assert!(is_selection_valid(PixelRect { x: 0, y: 0, w: 18, h: 18 }, 1.5));
        assert!(!is_selection_valid(PixelRect { x: 0, y: 0, w: 8, h: 8 }, 1.0));
    }

    #[test]
    fn find_monitor_and_loupe_respect_asymmetric_dual_screen_bounds() {
        let monitors = vec![
            MonitorRegion {
                bounds: PixelRect {
                    x: 0,
                    y: 0,
                    w: 1920,
                    h: 1080,
                },
                scale_factor: 1.0,
            },
            MonitorRegion {
                bounds: PixelRect {
                    x: 1920,
                    y: 120,
                    w: 2560,
                    h: 1440,
                },
                scale_factor: 1.5,
            },
        ];

        let left = find_monitor_for_point(&monitors, 1890, 1040).unwrap();
        assert_eq!(left.scale_factor, 1.0);
        // 左屏较矮，放大镜应在左屏右下边缘翻转，不得跑出到右屏或底边死区
        let left_loupe = compute_loupe_rect_in_bounds(1890, 1040, left.bounds, 128, 156);
        assert!(left_loupe.x + left_loupe.w <= 1920 - 4);
        assert!(left_loupe.y + left_loupe.h <= 1080 - 4);

        let right = find_monitor_for_point(&monitors, 2000, 150).unwrap();
        assert_eq!(right.scale_factor, 1.5);
        // 右屏顶部偏移 120px，放大镜不得跑到 y < 124 的死区
        let right_loupe = compute_loupe_rect_in_bounds(2000, 150, right.bounds, 128, 156);
        assert!(right_loupe.x >= 1924 && right_loupe.y >= 124);
    }

    #[test]
    fn slice_bgra_to_rgba_converts_channels_accurately() {
        let bgra: Vec<u8> = vec![
            1, 2, 3, 255, 4, 5, 6, 255, // row 0
            7, 8, 9, 255, 10, 20, 30, 0, // row 1 (B=10, G=20, R=30)
        ];
        let img = slice_bgra_to_rgba(&bgra, 2, PixelRect { x: 1, y: 1, w: 1, h: 1 }).unwrap();
        let px = img.get_pixel(0, 0);
        assert_eq!(px.0, [30, 20, 10, 255]);
    }
}
