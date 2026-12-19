/** 应用内更新状态 */
export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'upToDate'
  | 'available'
  | 'downloading'
  | 'installing'
  | 'needsPermission'
  | 'error';

/** 后端推送的更新状态快照 */
export interface UpdateStateSnapshot {
  status: UpdateStatus;
  currentVersion: string;
  availableVersion: string | null;
  notes: string;
  pubDate: string | null;
  downloadedBytes: number;
  totalBytes: number | null;
  errorMessage: string | null;
  lastCheckedAt: string | null;
  pendingOpenDialog: boolean;
}
