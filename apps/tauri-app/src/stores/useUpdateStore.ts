import { create } from 'zustand';
import {
  checkForUpdate,
  consumePendingUpdateDialog,
  downloadAndInstallUpdate,
  getUpdateState,
  ignoreUpdateVersion,
  listenOpenUpdateDialog,
  listenUpdateStateChanged,
} from '@/services/updateService';
import type { UpdateStateSnapshot } from '@/types/update';

const INITIAL_SNAPSHOT: UpdateStateSnapshot = {
  status: 'idle',
  currentVersion: '',
  availableVersion: null,
  notes: '',
  pubDate: null,
  downloadedBytes: 0,
  totalBytes: null,
  errorMessage: null,
  lastCheckedAt: null,
  pendingOpenDialog: false,
};

interface UpdateStoreState {
  snapshot: UpdateStateSnapshot;
  dialogOpen: boolean;
  setDialogOpen: (open: boolean) => void;
  initUpdateBridge: () => () => void;
  checkUpdateManual: () => Promise<UpdateStateSnapshot>;
  startDownloadAndInstall: () => Promise<void>;
  ignoreAvailableVersion: () => Promise<void>;
}

/** 管理跨窗口重建同步的应用更新状态与弹窗开关 */
export const useUpdateStore = create<UpdateStoreState>((set, get) => ({
  snapshot: INITIAL_SNAPSHOT,
  dialogOpen: false,

  setDialogOpen: (open) => {
    set({ dialogOpen: open });
  },

  initUpdateBridge: () => {
    let disposed = false;
    const unlisteners: Array<() => void> = [];

    void (async () => {
      try {
        const snapshot = await getUpdateState();
        if (!disposed) {
          set({ snapshot });
        }
        const shouldOpen = await consumePendingUpdateDialog();
        if (!disposed && shouldOpen) {
          set({ dialogOpen: true });
        }
      } catch {
        // 浏览器预览环境或初始化前忽略异常
      }

      try {
        const unlistenState = await listenUpdateStateChanged((nextSnapshot) => {
          if (!disposed) {
            set({ snapshot: nextSnapshot });
          }
        });
        if (disposed) {
          unlistenState();
        } else {
          unlisteners.push(unlistenState);
        }

        const unlistenOpen = await listenOpenUpdateDialog(() => {
          if (!disposed) {
            set({ dialogOpen: true });
            void consumePendingUpdateDialog().catch(() => undefined);
          }
        });
        if (disposed) {
          unlistenOpen();
        } else {
          unlisteners.push(unlistenOpen);
        }
      } catch {
        // 忽略事件订阅失败
      }
    })();

    return () => {
      disposed = true;
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  },

  checkUpdateManual: async () => {
    const next = await checkForUpdate(true);
    set({ snapshot: next });
    if (next.status === 'available') {
      set({ dialogOpen: true });
    }
    return next;
  },

  startDownloadAndInstall: async () => {
    await downloadAndInstallUpdate();
  },

  ignoreAvailableVersion: async () => {
    const targetVersion = get().snapshot.availableVersion;
    if (!targetVersion) {
      set({ dialogOpen: false });
      return;
    }
    const next = await ignoreUpdateVersion(targetVersion);
    set({ snapshot: next, dialogOpen: false });
  },
}));
