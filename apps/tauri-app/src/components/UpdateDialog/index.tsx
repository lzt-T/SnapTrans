import { useEffect } from 'react';
import { ArrowUpCircle, CheckCircle2, Loader2, ShieldAlert, X } from 'lucide-react';
import { toast } from 'sonner';
import { useUpdateStore } from '@/stores/useUpdateStore';

/** 将字节数格式化为易读的 MB 文本 */
function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 计算下载进度百分比（0–100） */
function computeProgressPercent(downloaded: number, total: number | null): number | null {
  if (!total || total <= 0) return null;
  return Math.min(100, Math.round((downloaded / total) * 100));
}

/** 软件更新详情弹窗：展示新版本信息、下载进度与安装操作 */
export default function UpdateDialog() {
  const snapshot = useUpdateStore((s) => s.snapshot);
  const open = useUpdateStore((s) => s.dialogOpen);
  const setDialogOpen = useUpdateStore((s) => s.setDialogOpen);
  const startDownloadAndInstall = useUpdateStore((s) => s.startDownloadAndInstall);
  const ignoreAvailableVersion = useUpdateStore((s) => s.ignoreAvailableVersion);
  const checkUpdateManual = useUpdateStore((s) => s.checkUpdateManual);

  const isBusy = snapshot.status === 'downloading' || snapshot.status === 'installing';
  const isChecking = snapshot.status === 'checking';
  const progressPercent = computeProgressPercent(
    snapshot.downloadedBytes,
    snapshot.totalBytes,
  );

  const handleClose = () => {
    if (isBusy) return;
    setDialogOpen(false);
  };

  const handleInstall = async () => {
    try {
      await startDownloadAndInstall();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '更新失败，请稍后重试');
    }
  };

  const handleIgnore = async () => {
    try {
      await ignoreAvailableVersion();
      toast.success('已忽略此版本');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  const handleRetryCheck = async () => {
    try {
      const next = await checkUpdateManual();
      if (next.status === 'upToDate') {
        toast.success('当前已是最新版本');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '检查更新失败');
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isBusy) {
        setDialogOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isBusy, setDialogOpen]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/35 p-4 backdrop-blur-xs transition-opacity dark:bg-black/55"
      onClick={handleClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="软件更新"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white shadow-xl ring-1 ring-zinc-200/80 dark:bg-zinc-900 dark:ring-zinc-800"
      >
        <div className="flex items-center justify-between px-6 pb-3 pt-5">
          <div className="flex items-center gap-2">
            <ArrowUpCircle className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              软件更新
            </h2>
          </div>
          {!isBusy && (
            <button
              type="button"
              onClick={handleClose}
              aria-label="关闭更新窗口"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex flex-col gap-4 overflow-y-auto px-6 py-2">
          {snapshot.status === 'checking' && (
            <div className="flex items-center gap-3 rounded-2xl bg-zinc-50 px-4 py-5 text-sm text-zinc-600 dark:bg-zinc-950 dark:text-zinc-300">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
              正在检查最新版本…
            </div>
          )}

          {snapshot.status === 'upToDate' && (
            <div className="flex items-center gap-3 rounded-2xl bg-emerald-50/80 px-4 py-5 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              当前已是最新版本（v{snapshot.currentVersion}）
            </div>
          )}

          {snapshot.availableVersion &&
            snapshot.status !== 'upToDate' &&
            snapshot.status !== 'checking' && (
              <>
                <div className="flex items-baseline justify-between">
                  <span className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                    发现新版本 v{snapshot.availableVersion}
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    当前 v{snapshot.currentVersion}
                  </span>
                </div>

                <div className="max-h-48 overflow-y-auto rounded-2xl bg-zinc-50 p-4 text-sm leading-relaxed whitespace-pre-wrap text-zinc-700 ring-1 ring-zinc-200/70 dark:bg-zinc-950 dark:text-zinc-300 dark:ring-zinc-800">
                  {snapshot.notes.trim() || '包含体验优化与问题修复，推荐升级至最新版本。'}
                </div>
              </>
            )}

          {snapshot.status === 'downloading' && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs text-zinc-600 dark:text-zinc-400">
                <span>正在下载更新…</span>
                <span>
                  {progressPercent !== null ? `${progressPercent}% · ` : ''}
                  {formatMegabytes(snapshot.downloadedBytes)}
                  {snapshot.totalBytes ? ` / ${formatMegabytes(snapshot.totalBytes)}` : ''}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                <div
                  className={`h-full rounded-full bg-indigo-600 transition-all duration-150 dark:bg-indigo-500 ${
                    progressPercent === null ? 'w-1/2 animate-pulse' : ''
                  }`}
                  style={
                    progressPercent !== null ? { width: `${progressPercent}%` } : undefined
                  }
                />
              </div>
            </div>
          )}

          {snapshot.status === 'installing' && (
            <div className="flex items-center gap-2.5 rounded-2xl bg-indigo-50/70 px-4 py-3 text-sm text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-200">
              <Loader2 className="h-4 w-4 animate-spin" />
              正在准备安装更新，请稍候…
            </div>
          )}

          {snapshot.status === 'needsPermission' && (
            <div className="flex items-start gap-2.5 rounded-2xl bg-amber-50/80 px-4 py-3 text-sm text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>请在系统设置中允许 SnapTrans 安装应用，返回后点击「继续安装」。</span>
            </div>
          )}

          {snapshot.status === 'error' && (
            <div className="rounded-2xl bg-rose-50/80 px-4 py-3 text-sm text-rose-700 dark:bg-rose-500/15 dark:text-rose-200">
              {snapshot.errorMessage || '检查或下载更新失败，请检查网络后重试'}
            </div>
          )}
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 px-6 pb-5 pt-3">
          {snapshot.status === 'available' ? (
            <button
              type="button"
              onClick={() => void handleIgnore()}
              className="cursor-pointer rounded-full px-3 py-2 text-xs font-medium text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            >
              忽略此版本
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            {!isBusy && (
              <button
                type="button"
                onClick={handleClose}
                className="cursor-pointer rounded-full px-4 py-2 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                {snapshot.status === 'available' ? '暂不更新' : '关闭'}
              </button>
            )}

            {snapshot.status === 'available' && (
              <button
                type="button"
                onClick={() => void handleInstall()}
                className="cursor-pointer rounded-full bg-indigo-600 px-5 py-2 text-sm font-medium text-white transition-all hover:bg-indigo-500 active:scale-[0.98] dark:bg-indigo-500 dark:hover:bg-indigo-400"
              >
                立即更新
              </button>
            )}

            {snapshot.status === 'needsPermission' && (
              <button
                type="button"
                onClick={() => void handleInstall()}
                className="cursor-pointer rounded-full bg-indigo-600 px-5 py-2 text-sm font-medium text-white transition-all hover:bg-indigo-500 active:scale-[0.98] dark:bg-indigo-500 dark:hover:bg-indigo-400"
              >
                继续安装
              </button>
            )}

            {snapshot.status === 'error' && (
              <button
                type="button"
                disabled={isChecking}
                onClick={() =>
                  void (snapshot.availableVersion ? handleInstall() : handleRetryCheck())
                }
                className="cursor-pointer rounded-full bg-indigo-600 px-5 py-2 text-sm font-medium text-white transition-all hover:bg-indigo-500 active:scale-[0.98] disabled:opacity-50 dark:bg-indigo-500 dark:hover:bg-indigo-400"
              >
                重试
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
