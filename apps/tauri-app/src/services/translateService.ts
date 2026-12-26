import { Channel, invoke } from '@tauri-apps/api/core';
import type {
  AppSettings,
  CropRatio,
  HistoryRecord,
  ScreenshotTranslateResult,
  TranslateRequest,
  TranslateStreamEvent,
  VoiceTranslateEvent,
} from '@/types/translate';

/** 发起流式翻译，通过回调接收状态与增量文本 */
export async function streamTranslate(
  request: TranslateRequest,
  onEvent: (event: TranslateStreamEvent) => void,
): Promise<void> {
  const channel = new Channel<TranslateStreamEvent>();
  channel.onmessage = onEvent;
  await invoke('translate_stream', {
    request,
    onEvent: channel,
  });
}

/** 取消当前正在进行的流式翻译 */
export function cancelTranslate(): Promise<void> {
  return invoke('cancel_translate');
}

/** 读取本地应用设置 */
export function getSettings(): Promise<AppSettings> {
  return invoke<AppSettings>('get_settings');
}

/** 保存应用设置并重注册桌面全局快捷键，返回冲突警告列表 */
export function saveSettings(settings: AppSettings): Promise<string[]> {
  return invoke<string[]>('save_settings', { settings });
}

/** 打开或聚焦主窗口 */
export function openMainWindow(): Promise<void> {
  return invoke('open_main_window');
}

/** 查询翻译历史或生词本 */
export function listHistory(
  keyword: string,
  onlyFavorites: boolean,
  limit = 100,
): Promise<HistoryRecord[]> {
  return invoke<HistoryRecord[]>('list_history', {
    keyword: keyword.trim() || null,
    onlyFavorites,
    limit,
  });
}

/** 切换记录的生词本收藏状态 */
export function toggleFavorite(id: number): Promise<boolean> {
  return invoke<boolean>('toggle_favorite', { id });
}

/** 删除单条历史记录 */
export function deleteHistory(id: number): Promise<void> {
  return invoke('delete_history', { id });
}

/** 清空历史记录，可选择保留已收藏生词 */
export function clearHistory(keepFavorites: boolean): Promise<void> {
  return invoke('clear_history', { keepFavorites });
}

/** 贴图原生右键菜单状态快照 */
export interface PinContextMenuSnapshot {
  viewMode: 'overlay' | 'text';
  peekingOriginal: boolean;
  isPinned: boolean;
  isFavorite: boolean;
  canUseOverlay: boolean;
  hasTranslation: boolean;
  hasHistory: boolean;
  targetLang: string;
}

/** 贴图几何更新参数（逻辑坐标与宽高） */
export interface PinGeometryUpdate {
  x?: number;
  y?: number;
  width: number;
  height: number;
}

/** 触发桌面截图捕获并拉起框选遮罩 */
export function triggerScreenshot(): Promise<void> {
  return invoke('trigger_screenshot');
}

/** 获取冻结遮罩使用的二进制 JPEG 预览字节（非 Windows 回退） */
export function getCapturePreview(): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>('get_capture_preview');
}

/** 提交相对比例框选区域，裁剪后弹出无边框贴图（非 Windows 回退） */
export function commitCaptureCrop(ratio: CropRatio): Promise<void> {
  return invoke('commit_capture_crop', { ratio });
}

/** 取消当前截图框选并释放内存缓存（非 Windows 回退） */
export function cancelCapture(): Promise<void> {
  return invoke('cancel_capture');
}

/** 显示并聚焦指定贴图窗口 */
export function presentPinWindow(pinId: string): Promise<void> {
  return invoke('present_pin_window', { pinId });
}

/** 获取指定贴图裁剪图的二进制 JPEG 字节 */
export function getPinImage(pinId: string): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>('get_pin_image', { pinId });
}

/** 设置指定贴图透明度（0.3–1.0），返回 true 表示已由原生窗口层接管 */
export function setPinOpacity(pinId: string, opacity: number): Promise<boolean> {
  return invoke<boolean>('set_pin_opacity', { pinId, opacity });
}

/** 调整指定贴图逻辑尺寸（滚轮缩放） */
export function resizePinWindow(pinId: string, width: number, height: number): Promise<void> {
  return invoke('resize_pin_window', { pinId, width, height });
}

/** 设置指定贴图逻辑位置与尺寸（用于文本对照展开与精确恢复） */
export function setPinGeometry(pinId: string, geometry: PinGeometryUpdate): Promise<void> {
  return invoke('set_pin_geometry', {
    pinId,
    x: geometry.x ?? null,
    y: geometry.y ?? null,
    width: geometry.width,
    height: geometry.height,
  });
}

/** 弹出不受小贴图裁切的原生操作系统右键菜单 */
export function showPinContextMenu(
  pinId: string,
  hitBlockIndex: number | null,
  snapshot: PinContextMenuSnapshot,
): Promise<void> {
  return invoke('show_pin_context_menu', {
    pinId,
    hitBlockIndex,
    snapshot,
  });
}

/** 关闭指定贴图并释放其缓存 */
export function closePin(pinId: string): Promise<void> {
  return invoke('close_pin', { pinId });
}

/** 发起指定贴图的段落级截图识别与翻译 */
export function translateScreenshot(
  pinId: string,
  targetLang?: string,
): Promise<ScreenshotTranslateResult> {
  return invoke<ScreenshotTranslateResult>('translate_screenshot', {
    pinId,
    targetLang: targetLang || null,
  });
}

/** 启动单实例实时语音翻译会话 */
export async function startVoiceSession(
  targetLang: string,
  onEvent: (event: VoiceTranslateEvent) => void,
): Promise<void> {
  const channel = new Channel<VoiceTranslateEvent>();
  channel.onmessage = onEvent;
  await invoke('start_voice_session', {
    targetLang,
    onEvent: channel,
  });
}

/** 二进制直传 16kHz PCM16 音频帧到 Rust 端 */
export function pushVoiceAudio(pcm: Uint8Array): Promise<void> {
  return invoke('push_voice_audio', pcm);
}

/** 优雅停止当前实时语音会话 */
export function stopVoiceSession(): Promise<void> {
  return invoke('stop_voice_session');
}

/** 归档有效的实时语音字幕至历史记录 */
export function saveVoiceHistory(
  sourceText: string,
  translatedText: string,
  targetLang: string,
): Promise<number> {
  return invoke<number>('save_voice_history', {
    sourceText,
    translatedText,
    targetLang,
  });
}
