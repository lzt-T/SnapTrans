import { useEffect, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Check, Eye, EyeOff, Loader2 } from 'lucide-react';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  getGeminiModels,
  getLanguagePreferenceOptions,
  getTargetLanguages,
  getThemeOptions,
  getTtsEngineOptions,
  getTtsVoiceOptions,
} from '@/constants/languages';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useUpdateStore } from '@/stores/useUpdateStore';
import type { AppLanguage, AppSettings, TtsEngine, TtsVoiceId } from '@/types/translate';
import {
  getAndroidFloatingBubbleState,
  hasAndroidFloatingBubble,
  isIosPlatform,
  isMobilePlatform,
  openAndroidOverlayPermissionSettings,
  setAndroidFloatingBubbleEnabled,
  subscribeAndroidFloatingBubbleState,
} from '@/utils/platform';
import type { AndroidFloatingBubbleState } from '@/utils/platform';

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
}

/** 允许不搭配修饰键单独录制的功能键（如 F1–F24、PrintScreen） */
const STANDALONE_SHORTCUT_KEY = /^(?:F(?:[1-9]|1\d|2[0-4])|PrintScreen)$/;

/** 将浏览器按键事件格式化为 Tauri 全局快捷键字符串（如 Alt+S、Ctrl+Shift+A、F2） */
function formatShortcutEvent(event: ReactKeyboardEvent<HTMLInputElement>): string | null {
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) {
    return null;
  }

  const modifiers: string[] = [];
  if (event.ctrlKey) modifiers.push('Ctrl');
  if (event.altKey) modifiers.push('Alt');
  if (event.shiftKey) modifiers.push('Shift');
  if (event.metaKey) modifiers.push('Super');

  const rawKey = event.key.length === 1 ? event.key.toUpperCase() : event.key;
  if (modifiers.length === 0) {
    return STANDALONE_SHORTCUT_KEY.test(rawKey) ? rawKey : null;
  }

  return [...modifiers, rawKey].join('+');
}

/** 设置弹窗：基于 shadcn/ui Dialog / Select / Switch / Button 的极简墨白设置面板 */
export default function SettingsDialog({ open, onClose }: SettingsDialogProps) {
  const { t } = useTranslation();
  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const updateSnapshot = useUpdateStore((s) => s.snapshot);
  const checkUpdateManual = useUpdateStore((s) => s.checkUpdateManual);
  const setUpdateDialogOpen = useUpdateStore((s) => s.setDialogOpen);

  const [draft, setDraft] = useState<AppSettings>(settings);
  const [showKey, setShowKey] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const isMobile = isMobilePlatform();
  const isIos = isIosPlatform();
  const supportsFloatingBubble = hasAndroidFloatingBubble();
  const [bubbleState, setBubbleState] = useState<AndroidFloatingBubbleState>(() =>
    getAndroidFloatingBubbleState(),
  );

  const geminiModels = getGeminiModels();
  const targetLanguages = getTargetLanguages();
  const languageOptions = getLanguagePreferenceOptions();
  const themeOptions = getThemeOptions();
  const ttsEngineOptions = getTtsEngineOptions();
  const ttsVoiceOptions = getTtsVoiceOptions();

  const hasAvailableUpdate =
    updateSnapshot.status === 'available' ||
    updateSnapshot.status === 'downloading' ||
    updateSnapshot.status === 'installing' ||
    updateSnapshot.status === 'needsPermission';
  const isCheckingUpdate = updateSnapshot.status === 'checking';

  const handleCheckUpdate = async () => {
    if (hasAvailableUpdate) {
      setUpdateDialogOpen(true);
      onClose();
      return;
    }
    try {
      const next = await checkUpdateManual();
      if (next.status === 'upToDate') {
        toast.success(t('settings.upToDateToast'));
      } else if (next.status === 'available') {
        onClose();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('settings.checkUpdateFailed'));
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const warnings = await updateSettings({
        ...draft,
        geminiApiKey: draft.geminiApiKey.trim(),
        shortcutScreenshot: draft.shortcutScreenshot.trim(),
        shortcutToggleMain: draft.shortcutToggleMain.trim(),
      });
      if (warnings.length > 0) {
        toast.warning(t('settings.savedWithWarnings', { warnings: warnings.join('；') }));
      } else {
        toast.success(t('settings.saved'));
      }
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('settings.saveFailed'));
    } finally {
      setIsSaving(false);
    }
  };

  /** 在快捷键输入框按下组合键时自动录制 */
  const handleShortcutKeyDown =
    (field: 'shortcutScreenshot' | 'shortcutToggleMain') =>
    (event: ReactKeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Backspace' || event.key === 'Delete') {
        event.preventDefault();
        setDraft((prev) => ({ ...prev, [field]: '' }));
        return;
      }
      if (event.key === 'Tab' || event.key === 'Escape') {
        return;
      }
      event.preventDefault();
      const formatted = formatShortcutEvent(event);
      if (formatted) {
        setDraft((prev) => ({ ...prev, [field]: formatted }));
      }
    };

  /** 弹窗打开时同步最新已保存设置与 Android 悬浮球实时状态 */
  useEffect(() => {
    if (!open) return;
    setDraft(settings);
    setShowKey(false);
    if (!supportsFloatingBubble) return;
    setBubbleState(getAndroidFloatingBubbleState());
    return subscribeAndroidFloatingBubbleState((next) => {
      setBubbleState(next);
    });
  }, [open, settings, supportsFloatingBubble]);

  const handleToggleFloatingBubble = (checked: boolean) => {
    if (!checked) {
      setAndroidFloatingBubbleEnabled(false);
      setBubbleState((prev) => ({ ...prev, running: false }));
      toast.success(t('settings.floatingBubbleDisabledToast'));
      return;
    }

    const latest = getAndroidFloatingBubbleState();
    if (!latest.hasPermission) {
      setBubbleState(latest);
      toast.info(t('settings.floatingBubblePermissionToast'));
      openAndroidOverlayPermissionSettings();
      return;
    }

    const running = setAndroidFloatingBubbleEnabled(true);
    setBubbleState({ hasPermission: true, running });
    if (running) {
      toast.success(t('settings.floatingBubbleEnabledToast'));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('settings.title')}</DialogTitle>
          <DialogDescription className="sr-only">
            {t('settings.srDescription')}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-5 overflow-y-auto px-5 py-4">
          {/* API 密钥 */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="gemini-api-key"
              className="text-xs font-medium text-[var(--color-ink-secondary)]"
            >
              {t('settings.apiKeyLabel')}
            </label>
            <div className="relative">
              <input
                id="gemini-api-key"
                type={showKey ? 'text' : 'password'}
                value={draft.geminiApiKey}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, geminiApiKey: e.target.value }))
                }
                placeholder={t('settings.apiKeyPlaceholder')}
                className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] py-2 pl-3 pr-10 text-sm text-[var(--color-ink)] outline-none transition-colors placeholder:text-[var(--color-ink-muted)] focus:border-[var(--color-border-strong)] focus:bg-[var(--color-surface)]"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                aria-label={showKey ? t('settings.hideKeyAria') : t('settings.showKeyAria')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-full p-1 text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* 全局快捷键（仅桌面端展示，移动端不支持全局组合键与桌面截图） */}
          {!isMobile && (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-[var(--color-ink-secondary)]">
                {t('settings.shortcutsLabel')}
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="shortcut-screenshot"
                    className="text-[11px] text-[var(--color-ink-muted)]"
                  >
                    {t('settings.shortcutScreenshotLabel')}
                  </label>
                  <input
                    id="shortcut-screenshot"
                    type="text"
                    readOnly
                    value={draft.shortcutScreenshot}
                    onKeyDown={handleShortcutKeyDown('shortcutScreenshot')}
                    placeholder={t('settings.shortcutUnsetPlaceholder')}
                    className="w-full cursor-pointer rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-center text-xs font-medium text-[var(--color-ink)] outline-none transition-colors focus:border-[var(--color-ink)] focus:bg-[var(--color-surface)]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="shortcut-toggle-main"
                    className="text-[11px] text-[var(--color-ink-muted)]"
                  >
                    {t('settings.shortcutToggleMainLabel')}
                  </label>
                  <input
                    id="shortcut-toggle-main"
                    type="text"
                    readOnly
                    value={draft.shortcutToggleMain}
                    onKeyDown={handleShortcutKeyDown('shortcutToggleMain')}
                    placeholder={t('settings.shortcutUnsetPlaceholder')}
                    className="w-full cursor-pointer rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-center text-xs font-medium text-[var(--color-ink)] outline-none transition-colors focus:border-[var(--color-ink)] focus:bg-[var(--color-surface)]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 翻译偏好 */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-[var(--color-ink-secondary)]">
              {t('settings.modelStyleLabel')}
            </span>
            <div className="grid grid-cols-1 gap-2">
              {geminiModels.map((model) => {
                const selected = draft.geminiModel === model.id;
                return (
                  <button
                    key={model.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, geminiModel: model.id }))
                    }
                    className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 text-left transition-colors duration-150 ${
                      selected
                        ? 'border-[var(--color-ink)] bg-[var(--color-surface-subtle)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-subtle)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--color-ink)]">
                        {model.name}
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--color-ink-muted)]">
                        {model.description}
                      </div>
                    </div>
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                        selected
                          ? 'border-[var(--color-accent)] bg-[var(--color-accent)] text-[var(--color-accent-foreground)]'
                          : 'border-[var(--color-border-strong)]'
                      }`}
                    >
                      {selected && <Check className="h-3 w-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 默认目标语言 */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-[var(--color-ink-secondary)]">
              {t('settings.defaultTargetLangLabel')}
            </span>
            <Select
              value={draft.defaultTargetLang}
              onValueChange={(value) =>
                setDraft((prev) => ({ ...prev, defaultTargetLang: value }))
              }
            >
              <SelectTrigger
                aria-label={t('settings.defaultTargetLangLabel')}
                className="h-9 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 text-sm hover:border-[var(--color-border-strong)] focus-visible:bg-[var(--color-surface)]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {targetLanguages.map((lang) => (
                  <SelectItem key={lang.code} value={lang.code}>
                    {lang.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 朗读语音 */}
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[var(--color-ink-secondary)]">
                {t('settings.ttsEngineLabel')}
              </span>
              <Select
                value={draft.ttsEngine}
                onValueChange={(value) =>
                  setDraft((prev) => ({ ...prev, ttsEngine: value as TtsEngine }))
                }
              >
                <SelectTrigger
                  aria-label={t('settings.ttsEngineLabel')}
                  className="h-9 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 text-sm hover:border-[var(--color-border-strong)] focus-visible:bg-[var(--color-surface)]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ttsEngineOptions.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {draft.ttsEngine === 'ai' && (
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-[var(--color-ink-secondary)]">
                  {t('settings.ttsVoiceLabel')}
                </span>
                <Select
                  value={draft.ttsVoice}
                  onValueChange={(value) =>
                    setDraft((prev) => ({ ...prev, ttsVoice: value as TtsVoiceId }))
                  }
                >
                  <SelectTrigger
                    aria-label={t('settings.ttsVoiceLabel')}
                    className="h-9 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 text-sm hover:border-[var(--color-border-strong)] focus-visible:bg-[var(--color-surface)]"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ttsVoiceOptions.map((voice) => (
                      <SelectItem key={voice.id} value={voice.id}>
                        <span>{voice.name}</span>
                        <span className="ml-2 text-xs text-[var(--color-ink-muted)]">
                          {voice.description}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!draft.geminiApiKey.trim() && (
                  <p className="text-xs text-[var(--color-star)]">
                    {t('settings.ttsMissingKeyHint')}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* 界面语言 */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-[var(--color-ink-secondary)]">
              {t('settings.languageLabel')}
            </span>
            <Select
              value={draft.language}
              onValueChange={(value) =>
                setDraft((prev) => ({ ...prev, language: value as AppLanguage }))
              }
            >
              <SelectTrigger
                aria-label={t('settings.languageLabel')}
                className="h-9 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 text-sm hover:border-[var(--color-border-strong)] focus-visible:bg-[var(--color-surface)]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {languageOptions.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 外观主题 */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-[var(--color-ink-secondary)]">
              {t('settings.themeLabel')}
            </span>
            <div className="grid grid-cols-3 gap-1 rounded-full bg-[var(--color-surface-muted)] p-1">
              {themeOptions.map((item) => {
                const active = draft.theme === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, theme: item.value }))
                    }
                    className={`cursor-pointer rounded-full py-1.5 text-xs font-medium transition-all duration-150 ${
                      active
                        ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                        : 'text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 跨应用翻译悬浮球（仅 Android 支持，即时生效不写入 app_settings） */}
          {supportsFloatingBubble && (
            <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col">
                  <label
                    htmlFor="android-floating-bubble"
                    className="cursor-pointer text-xs font-medium text-[var(--color-ink)]"
                  >
                    {t('settings.floatingBubbleTitle')}
                  </label>
                  <span className="mt-1 text-[11px] leading-relaxed text-[var(--color-ink-muted)]">
                    {t('settings.floatingBubbleDescription')}
                  </span>
                </div>
                <Switch
                  id="android-floating-bubble"
                  checked={bubbleState.running}
                  onCheckedChange={handleToggleFloatingBubble}
                />
              </div>

              {!bubbleState.hasPermission && (
                <div className="flex items-center justify-between gap-2 border-t border-[var(--color-border)] pt-2.5">
                  <span className="text-[11px] text-[var(--color-star)]">
                    {t('settings.floatingBubblePermissionHint')}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openAndroidOverlayPermissionSettings()}
                  >
                    {t('settings.floatingBubbleGrantPermission')}
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* 软件更新（iOS 遵循 App Store 分发，不展示应用内自更新） */}
          {!isIos && (
            <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex flex-col">
                  <span className="text-xs font-medium text-[var(--color-ink)]">
                    {t('settings.updatesTitle')}
                  </span>
                  <span className="mt-0.5 text-[11px] text-[var(--color-ink-muted)]">
                    {updateSnapshot.currentVersion
                      ? t('settings.currentVersion', { version: updateSnapshot.currentVersion })
                      : t('settings.autoCheckHint')}
                    {updateSnapshot.availableVersion && hasAvailableUpdate
                      ? t('settings.newVersionSuffix', { version: updateSnapshot.availableVersion })
                      : ''}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isCheckingUpdate}
                  onClick={() => void handleCheckUpdate()}
                >
                  {isCheckingUpdate && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {hasAvailableUpdate ? t('settings.viewNewVersion') : t('settings.checkUpdates')}
                </Button>
              </div>

              <div className="flex items-center justify-between pt-1 text-xs text-[var(--color-ink-secondary)]">
                <label htmlFor="auto-check-updates" className="cursor-pointer">
                  {t('settings.autoCheckUpdatesLabel')}
                </label>
                <Switch
                  id="auto-check-updates"
                  checked={draft.autoCheckUpdates}
                  onCheckedChange={(checked) =>
                    setDraft((prev) => ({
                      ...prev,
                      autoCheckUpdates: checked,
                    }))
                  }
                />
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="button" onClick={() => void handleSave()} disabled={isSaving}>
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            {t('common.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
