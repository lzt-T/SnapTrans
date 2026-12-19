import { useCallback, useEffect, useState } from 'react';
import { History, Languages, Mic, ScanText, Settings } from 'lucide-react';
import { toast, Toaster } from 'sonner';
import SettingsDialog from '@/components/SettingsDialog';
import HistoryPage from '@/pages/history';
import TranslatePage from '@/pages/translate';
import VoicePage from '@/pages/voice';
import { triggerScreenshot } from '@/services/translateService';
import { applyTheme, useSettingsStore } from '@/stores/useSettingsStore';
import type { HistoryRecord } from '@/types/translate';

type ActiveTab = 'translate' | 'voice' | 'history';

/** 应用根组件：极简顶部导航 + 翻译/记录视图切换 + 全局设置弹窗 */
export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('translate');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [restoredRecord, setRestoredRecord] = useState<HistoryRecord | null>(null);

  const loadSettings = useSettingsStore((s) => s.loadSettings);
  const theme = useSettingsStore((s) => s.settings.theme);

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

  /** 跟随系统主题时监听系统配色变化 */
  useEffect(() => {
    if (theme !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme('system');
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [theme]);

  return (
    <div className="flex h-full flex-col bg-stone-50 text-zinc-900 transition-colors dark:bg-zinc-950 dark:text-zinc-100">
      {/* 极简顶部导航栏 */}
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 pt-4 pb-1 sm:px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-sky-500 text-sm font-bold text-white shadow-xs">
            S
          </div>
          <span className="text-[15px] font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            SnapTrans
          </span>
        </div>

        <nav
          aria-label="主导航"
          className="flex items-center gap-0.5 rounded-full bg-zinc-200/60 p-1 dark:bg-zinc-900"
        >
          <button
            type="button"
            onClick={() => setActiveTab('translate')}
            className={`flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all ${
              activeTab === 'translate'
                ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            <Languages className="h-3.5 w-3.5" />
            翻译
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('voice')}
            className={`flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all ${
              activeTab === 'voice'
                ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            <Mic className="h-3.5 w-3.5" />
            语音
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all ${
              activeTab === 'history'
                ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            记录
          </button>
        </nav>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void handleQuickScreenshot()}
            aria-label="截图翻译"
            title="截图翻译"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-zinc-500 transition-all hover:bg-zinc-200/70 hover:text-zinc-900 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
          >
            <ScanText className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="打开设置"
            title="设置"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-zinc-500 transition-all hover:bg-zinc-200/70 hover:text-zinc-900 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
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
      <Toaster position="top-center" richColors closeButton={false} />
    </div>
  );
}
