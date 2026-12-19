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

/** 触发桌面截图捕获并拉起框选遮罩 */
export function triggerScreenshot(): Promise<void> {
  return invoke('trigger_screenshot');
}

/** 获取冻结遮罩使用的二进制 JPEG 预览字节 */
export function getCapturePreview(): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>('get_capture_preview');
}

/** 提交相对比例框选区域，裁剪后弹出结果浮窗 */
export function commitCaptureCrop(
  ratio: CropRatio,
  anchorX: number,
  anchorY: number,
): Promise<void> {
  return invoke('commit_capture_crop', { ratio, anchorX, anchorY });
}

/** 取消当前截图框选并释放内存缓存 */
export function cancelCapture(): Promise<void> {
  return invoke('cancel_capture');
}

/** 原子显示已就绪的结果浮窗并关闭背后的遮罩窗 */
export function presentPopupWindow(): Promise<void> {
  return invoke('present_popup_window');
}

/** 获取结果浮窗使用的裁剪图二进制 JPEG 字节 */
export function getPopupImage(): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>('get_popup_image');
}

/** 发起段落级截图识别与翻译 */
export function translateScreenshot(
  targetLang?: string,
): Promise<ScreenshotTranslateResult> {
  return invoke<ScreenshotTranslateResult>('translate_screenshot', {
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
