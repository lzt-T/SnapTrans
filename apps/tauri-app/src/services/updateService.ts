import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { UnlistenFn } from '@tauri-apps/api/event';
import type { UpdateStateSnapshot } from '@/types/update';

const EVENT_UPDATE_STATE_CHANGED = 'update://state-changed';
const EVENT_UPDATE_OPEN_DIALOG = 'update://open-dialog';

/** 读取后端缓存的更新状态快照 */
export function getUpdateState(): Promise<UpdateStateSnapshot> {
  return invoke<UpdateStateSnapshot>('get_update_state');
}

/** 消费托盘点击留下的待打开更新弹窗标记 */
export function consumePendingUpdateDialog(): Promise<boolean> {
  return invoke<boolean>('consume_pending_update_dialog');
}

/** 执行更新检查（manual 为 true 时返回明确的检查结果或错误） */
export function checkForUpdate(manual: boolean): Promise<UpdateStateSnapshot> {
  return invoke<UpdateStateSnapshot>('check_for_update', { manual });
}

/** 下载并安装当前可用的新版本 */
export function downloadAndInstallUpdate(): Promise<void> {
  return invoke('download_and_install_update');
}

/** 忽略指定更新版本 */
export function ignoreUpdateVersion(version: string): Promise<UpdateStateSnapshot> {
  return invoke<UpdateStateSnapshot>('ignore_update_version', { version });
}

/** 订阅后端推送的更新状态变更事件 */
export function listenUpdateStateChanged(
  onUpdate: (snapshot: UpdateStateSnapshot) => void,
): Promise<UnlistenFn> {
  return listen<UpdateStateSnapshot>(EVENT_UPDATE_STATE_CHANGED, (event) => {
    onUpdate(event.payload);
  });
}

/** 订阅托盘请求打开更新详情弹窗事件 */
export function listenOpenUpdateDialog(onOpen: () => void): Promise<UnlistenFn> {
  return listen(EVENT_UPDATE_OPEN_DIALOG, () => {
    onOpen();
  });
}
