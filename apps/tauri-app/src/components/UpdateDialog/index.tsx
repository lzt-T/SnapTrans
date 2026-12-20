import { ArrowUpCircle, CheckCircle2, Loader2, ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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

/** 软件更新详情弹窗：基于 shadcn/ui Dialog / Button 展示新版本信息与下载进度 */
export default function UpdateDialog() {
  const { t } = useTranslation();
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
      toast.error(err instanceof Error ? err.message : t('update.updateFailed'));
    }
  };

  const handleIgnore = async () => {
    try {
      await ignoreAvailableVersion();
      toast.success(t('update.ignoredToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.operationFailed'));
    }
  };

  const handleRetryCheck = async () => {
    try {
      const next = await checkUpdateManual();
      if (next.status === 'upToDate') {
        toast.success(t('settings.upToDateToast'));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('update.checkUpdateFailed'));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && handleClose()}>
      <DialogContent
        showCloseButton={!isBusy}
        className="max-h-[85vh]"
        onEscapeKeyDown={(event) => {
          if (isBusy) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (isBusy) event.preventDefault();
        }}
      >
        <DialogHeader>
          <div className="flex items-center gap-2">
            <ArrowUpCircle className="h-[18px] w-[18px] text-[var(--color-ink)]" />
            <DialogTitle>{t('update.title')}</DialogTitle>
          </div>
          <DialogDescription className="sr-only">
            {t('update.srDescription')}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 overflow-y-auto px-5 py-4">
          {snapshot.status === 'checking' && (
            <div className="flex items-center gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-4 py-4 text-sm text-[var(--color-ink-secondary)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--color-ink)]" />
              {t('update.checking')}
            </div>
          )}

          {snapshot.status === 'upToDate' && (
            <div className="flex items-center gap-3 rounded-xl bg-[var(--color-success-bg)] px-4 py-4 text-sm text-[var(--color-success)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {t('update.upToDate', { version: snapshot.currentVersion })}
            </div>
          )}

          {snapshot.availableVersion &&
            snapshot.status !== 'upToDate' &&
            snapshot.status !== 'checking' && (
              <>
                <div className="flex items-baseline justify-between">
                  <span className="text-base font-semibold tracking-tight text-[var(--color-ink)]">
                    {t('update.foundNewVersion', { version: snapshot.availableVersion })}
                  </span>
                  <span className="text-xs text-[var(--color-ink-muted)] tabular-nums">
                    {t('update.currentVersionShort', { version: snapshot.currentVersion })}
                  </span>
                </div>

                <div className="max-h-48 overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3.5 text-sm leading-relaxed whitespace-pre-wrap text-[var(--color-ink-secondary)]">
                  {snapshot.notes.trim() || t('update.defaultNotes')}
                </div>
              </>
            )}

          {snapshot.status === 'downloading' && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs text-[var(--color-ink-secondary)] tabular-nums">
                <span>{t('update.downloading')}</span>
                <span>
                  {progressPercent !== null ? `${progressPercent}% · ` : ''}
                  {formatMegabytes(snapshot.downloadedBytes)}
                  {snapshot.totalBytes ? ` / ${formatMegabytes(snapshot.totalBytes)}` : ''}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-surface-muted)]">
                <div
                  className={`h-full rounded-full bg-[var(--color-accent)] transition-all duration-150 ${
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
            <div className="flex items-center gap-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-4 py-3 text-sm text-[var(--color-ink)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t('update.installing')}
            </div>
          )}

          {snapshot.status === 'needsPermission' && (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--color-star-bg)] px-4 py-3 text-sm text-[var(--color-star)]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t('update.needsPermission')}</span>
            </div>
          )}

          {snapshot.status === 'error' && (
            <div className="rounded-xl bg-[var(--color-danger-bg)] px-4 py-3 text-sm text-[var(--color-danger)]">
              {snapshot.errorMessage || t('update.defaultError')}
            </div>
          )}
        </div>

        <DialogFooter className="justify-between">
          {snapshot.status === 'available' ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void handleIgnore()}
              className="text-[var(--color-ink-muted)]"
            >
              {t('update.ignoreVersion')}
            </Button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            {!isBusy && (
              <Button type="button" variant="ghost" onClick={handleClose}>
                {snapshot.status === 'available' ? t('update.notNow') : t('common.close')}
              </Button>
            )}

            {snapshot.status === 'available' && (
              <Button type="button" onClick={() => void handleInstall()}>
                {t('update.installNow')}
              </Button>
            )}

            {snapshot.status === 'needsPermission' && (
              <Button type="button" onClick={() => void handleInstall()}>
                {t('update.continueInstall')}
              </Button>
            )}

            {snapshot.status === 'error' && (
              <Button
                type="button"
                disabled={isChecking}
                onClick={() =>
                  void (snapshot.availableVersion ? handleInstall() : handleRetryCheck())
                }
              >
                {t('common.retry')}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
