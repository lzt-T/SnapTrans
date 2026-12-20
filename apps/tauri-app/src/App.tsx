import { useCallback, useEffect, useState } from 'react';
import { History, Languages, Mic, Moon, Settings, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast, Toaster } from 'sonner';
import BrandMark from '@/components/BrandMark';
import SettingsDialog from '@/components/SettingsDialog';
import UpdateDialog from '@/components/UpdateDialog';
import HistoryPage from '@/pages/history';
import TranslatePage from '@/pages/translate';
import VoicePage from '@/pages/voice';
import type { VoiceStatus } from '@/pages/voice/useVoiceTranslate';
import { triggerScreenshot } from '@/services/translateService';
import { applyTheme, useSettingsStore } from '@/stores/useSettingsStore';
import { useUpdateStore } from '@/stores/useUpdateStore';
import type { HistoryRecord, ThemeMode } from '@/types/translate';

type ActiveTab = 'translate' | 'voice' | 'history';

/** 顶部分段导航选项配置 */
const NAV_ITEMS: Array<{
  id: ActiveTab;
  labelKey: 'nav.translate' | 'nav.voice' | 'nav.history';
  icon: typeof Languages;
}> = [
  { id: 'translate', labelKey: 'nav.translate', icon: Languages },
  { id: 'voice', labelKey: 'nav.voice', icon: Mic },
  { id: 'history', labelKey: 'nav.history', icon: History },
];

/** 判断当前生效的主题是否为深色模式 */
function resolveIsDark(theme: ThemeMode): boolean {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** 应用根组件：52px 极简墨白顶栏 + 三视图分段切换 + 全局弹窗 */
export default function App() {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<ActiveTab>('translate');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [restoredRecord, setRestoredRecord] = useState<HistoryRecord | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('idle');
  const [isDark, setIsDark] = useState(() => resolveIsDark(useSettingsStore.getState().settings.theme));

  const settings = useSettingsStore((s) => s.settings);
  const loadSettings = useSettingsStore((s) => s.loadSettings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const updateSnapshot = useUpdateStore((s) => s.snapshot);
  const initUpdateBridge = useUpdateStore((s) => s.initUpdateBridge);
  const setUpdateDialogOpen = useUpdateStore((s) => s.setDialogOpen);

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
      return pct !== null ? `${pct}%` : t('nav.updateBadgeDownloading');
    }
    if (updateSnapshot.status === 'installing') return t('nav.updateBadgeInstalling');
    if (updateSnapshot.status === 'needsPermission') return t('nav.updateBadgeNeedsPermission');
    return updateSnapshot.availableVersion
      ? `v${updateSnapshot.availableVersion}`
      : t('nav.updateBadgeNewVersion');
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
      toast.error(err instanceof Error ? err.message : t('nav.screenshotStartFailed'));
    }
  };

  /** 一键切换浅色 / 深色主题并持久化 */
  const handleToggleTheme = async () => {
    const nextTheme: ThemeMode = isDark ? 'light' : 'dark';
    applyTheme(nextTheme);
    setIsDark(nextTheme === 'dark');
    try {
      await updateSettings({ ...settings, theme: nextTheme });
    } catch {
      // 保留当前视觉切换，避免离线或无后端环境中断操作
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

  /** 同步主题状态并监听系统配色变更 */
  useEffect(() => {
    setIsDark(resolveIsDark(settings.theme));
    if (settings.theme !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      applyTheme('system');
      setIsDark(media.matches);
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [settings.theme]);

  return (
    <div className="flex h-full flex-col overflow-x-hidden bg-[var(--color-canvas)] text-[var(--color-ink)] transition-colors duration-200">
      {/* 极简 52px 顶部导航栏：左品牌 / 中凹陷分段 / 右主题与设置 */}
      <header className="mx-auto flex h-13 w-full max-w-5xl shrink-0 items-center justify-between gap-2 px-3 sm:px-6">
        <div className="flex shrink-0 items-center gap-2.5">
          <BrandMark size={28} />
          <span className="hidden text-[15px] font-semibold tracking-tight text-[var(--color-ink)] sm:inline">
            SnapTrans
          </span>
        </div>

        <nav
          aria-label={t('nav.mainAriaLabel')}
          className="flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--color-surface-muted)] p-1"
        >
          {NAV_ITEMS.map(({ id, labelKey, icon: Icon }) => {
            const active = activeTab === id;
            const isVoiceLive = id === 'voice' && voiceStatus !== 'idle';
            const label = t(labelKey);
            const voiceStatusHint =
              voiceStatus === 'connecting' ? t('voice.connecting') : t('voice.liveBadge');
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                title={isVoiceLive ? voiceStatusHint : undefined}
                aria-label={isVoiceLive ? `${label} · ${voiceStatusHint}` : undefined}
                className={`flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-strong)] sm:px-3.5 ${
                  active
                    ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                    : 'text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)]'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isVoiceLive ? 'text-[var(--color-danger)]' : ''
                  }`}
                />
                {label}
                {isVoiceLive && (
                  <span
                    aria-hidden="true"
                    className="relative flex h-2 w-2 shrink-0 items-center justify-center"
                  >
                    <span className="absolute inline-flex h-full w-full rounded-full bg-[var(--color-danger)] opacity-75 motion-safe:animate-ping" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[var(--color-danger)]" />
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1">
          {showUpdateBadge && (
            <button
              type="button"
              onClick={() => setUpdateDialogOpen(true)}
              aria-label={t('nav.updateBadgeAria')}
              title={t('nav.updateBadgeTitle')}
              className="mr-0.5 flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-2.5 text-xs font-medium text-[var(--color-ink)] transition-colors duration-150 hover:bg-[var(--color-surface-subtle)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-strong)]"
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--color-success)]" />
              <span className="max-w-14 truncate sm:max-w-none">{updateBadgeText}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleToggleTheme()}
            aria-label={isDark ? t('nav.switchToLightAria') : t('nav.switchToDarkAria')}
            title={isDark ? t('nav.switchToLightTitle') : t('nav.switchToDarkTitle')}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-secondary)] transition-colors duration-150 hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-strong)]"
          >
            {isDark ? <Sun className="h-[17px] w-[17px]" /> : <Moon className="h-[17px] w-[17px]" />}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label={t('nav.openSettingsAria')}
            title={t('nav.openSettingsTitle')}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-secondary)] transition-colors duration-150 hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-strong)]"
          >
            <Settings className="h-[17px] w-[17px]" />
          </button>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-hidden">
        {/* 翻译与语音视图采用隐藏保活，避免切换标签时丢失输入、译文或中断实时录音 */}
        <div className={activeTab === 'translate' ? 'h-full' : 'hidden'}>
          <TranslatePage
            restoredRecord={restoredRecord}
            onRestoredHandled={handleRestoredHandled}
            onOpenSettings={() => setSettingsOpen(true)}
            shortcutScreenshot={settings.shortcutScreenshot}
            onQuickScreenshot={handleQuickScreenshot}
            isVisible={activeTab === 'translate'}
          />
        </div>
        <div className={activeTab === 'voice' ? 'h-full' : 'hidden'}>
          <VoicePage
            onOpenSettings={() => setSettingsOpen(true)}
            onStatusChange={setVoiceStatus}
          />
        </div>
        {activeTab === 'history' && <HistoryPage onRestore={handleRestoreRecord} />}
      </main>

      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <UpdateDialog />
      <Toaster position="top-center" richColors closeButton={false} />
    </div>
  );
}
