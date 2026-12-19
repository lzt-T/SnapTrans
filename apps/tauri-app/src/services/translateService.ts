import { Channel, invoke } from '@tauri-apps/api/core';
import type {
  AppSettings,
  HistoryRecord,
  TranslateRequest,
  TranslateStreamEvent,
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

/** 保存应用设置到本地 */
export function saveSettings(settings: AppSettings): Promise<void> {
  return invoke('save_settings', { settings });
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
