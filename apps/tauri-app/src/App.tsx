import { useCallback, useEffect, useState } from 'react';
import { ArrowUpCircle, History, Languages, Mic, ScanText, Settings } from 'lucide-react';
import { toast, Toaster } from 'sonner';
import SettingsDialog from '@/components/SettingsDialog';
import UpdateDialog from '@/components/UpdateDialog';
import HistoryPage from '@/pages/history';
import TranslatePage from '@/pages/translate';
import VoicePage from '@/pages/voice';
import { triggerScreenshot } from '@/services/translateService';
import { applyTheme, useSettingsStore } from '@/stores/useSettingsStore';
import { useUpdateStore } from '@/stores/useUpdateStore';
import type { HistoryRecord } from '@/types/translate';
import { isMobilePlatform } from '@/utils/platform';

type ActiveTab = 'translate' | 'voice' | 'history';

/** 应用根组件：极简顶部导航 + 翻译/记录视图切换 + 全局设置弹窗 */
export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('translate');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [restoredRecord, setRestoredRecord] = useState<HistoryRecord | null>(null);

  const loadSettings = useSettingsStore((s) => s.loadSettings);
  const theme = useSettingsStore((s) => s.settings.theme);
  const updateSnapshot = useUpdateStore((s) => s.snapshot);
  const initUpdateBridge = useUpdateStore((s) => s.initUpdateBridge);
  const setUpdateDialogOpen = useUpdateStore((s) => s.setDialogOpen);
  const isMobile = isMobilePlatform();

  const showUpdateBadge =
    updateSnapshot.status === 'available' ||
    updateSnapshot.status === 'downloading' ||
    updateSnapshot.status === 'installing' ||
    updateSnapshot.status === 'needsPermission';

  const updateBadgeText = (() => {
    if (updateSnapshot.status === 'downloading') {
      const pct =
        updateSnapshot.totalBytes && updateSnapshot.totalBytes > 0
          ? Math.min(
              100,
              Math.round((updateSnapshot.downloadedBytes / updateSnapshot.totalBytes) * 100),
            )
          : null;
      return pct !== null ? `${pct}%` : '下载中';
    }
    if (updateSnapshot.status === 'installing') return '安装中';
    if (updateSnapshot.status === 'needsPermission') return '待授权';
    return updateSnapshot.availableVersion ? `v${updateSnapshot.availableVersion}` : '新版本';
  })();

  const handleRestoreRecord = (record: HistoryRecord) => {
    setRestoredRecord(record);
    setActiveTab('translate');
  };

  const handleRestoredHandled = useCallback(() => {
    setRestoredRecord(null);
  }, []);

  const handleQuickScreenshot = async () => {
    try {
      await triggerScreenshot();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '启动截图失败');
    }
  };

  /** 启动时加载持久化设置 */
  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  /** 订阅后端更新状态并恢复待展示的更新弹窗 */
  useEffect(() => {
    return initUpdateBridge();
  }, [initUpdateBridge]);

  /** 跟随系统主题时监听系统配色变化 */
  useEffect(() => {
    if (theme !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme('system');
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [theme]);

  return (
    <div className="flex h-full flex-col overflow-x-hidden bg-stone-50 text-zinc-900 transition-colors dark:bg-zinc-950 dark:text-zinc-100">
      {/* 极简顶部导航栏 */}
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-2 px-3 pt-3 pb-1 sm:px-6 sm:pt-4">
        <div className="flex shrink-0 items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-sky-500 text-sm font-bold text-white shadow-xs">
            S
          </div>
          <span className="hidden text-[15px] font-semibold tracking-tight text-zinc-900 sm:inline dark:text-zinc-100">
            SnapTrans
          </span>
        </div>

        <nav
          aria-label="主导航"
          className="flex shrink-0 items-center gap-0.5 rounded-full bg-zinc-200/60 p-1 dark:bg-zinc-900"
        >
          <button
            type="button"
            onClick={() => setActiveTab('translate')}
            className={`flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs font-medium transition-all sm:gap-1.5 sm:px-3.5 ${
              activeTab === 'translate'
                ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            <Languages className="h-3.5 w-3.5 shrink-0" />
            翻译
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('voice')}
            className={`flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs font-medium transition-all sm:gap-1.5 sm:px-3.5 ${
              activeTab === 'voice'
                ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            <Mic className="h-3.5 w-3.5 shrink-0" />
            语音
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs font-medium transition-all sm:gap-1.5 sm:px-3.5 ${
              activeTab === 'history'
                ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            <History className="h-3.5 w-3.5 shrink-0" />
            记录
          </button>
        </nav>

        <div className="flex shrink-0 items-center gap-1">
          {showUpdateBadge && (
            <button
              type="button"
              onClick={() => setUpdateDialogOpen(true)}
              aria-label="查看新版本更新"
              title="发现新版本，点击查看"
              className="mr-0.5 flex h-8 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-indigo-50 px-2 text-xs font-medium text-indigo-700 ring-1 ring-indigo-200/80 transition-all hover:bg-indigo-100 active:scale-95 sm:mr-1 sm:gap-1.5 sm:px-2.5 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/40 dark:hover:bg-indigo-500/25"
            >
              <ArrowUpCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="max-w-14 truncate sm:max-w-none">{updateBadgeText}</span>
            </button>
          )}

          {!isMobile && (
            <button
              type="button"
              onClick={() => void handleQuickScreenshot()}
              aria-label="截图翻译"
              title="截图翻译"
              className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-zinc-500 transition-all hover:bg-zinc-200/70 hover:text-zinc-900 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
            >
              <ScanText className="h-[18px] w-[18px]" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="打开设置"
            title="设置"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-zinc-500 transition-all hover:bg-zinc-200/70 hover:text-zinc-900 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
          >
            <Settings className="h-[18px] w-[18px]" />
          </button>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-hidden">
        {activeTab === 'translate' ? (
          <TranslatePage
            restoredRecord={restoredRecord}
            onRestoredHandled={handleRestoredHandled}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        ) : activeTab === 'voice' ? (
          <VoicePage onOpenSettings={() => setSettingsOpen(true)} />
        ) : (
          <HistoryPage onRestore={handleRestoreRecord} />
        )}
      </main>

      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <UpdateDialog />
      <Toaster position="top-center" richColors closeButton={false} />
    </div>
  );
}
