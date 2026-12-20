import { useEffect, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Check, Eye, EyeOff, Loader2 } from 'lucide-react';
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
  GEMINI_MODELS,
  TARGET_LANGUAGES,
  THEME_OPTIONS,
} from '@/constants/languages';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useUpdateStore } from '@/stores/useUpdateStore';
import type { AppSettings } from '@/types/translate';

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
}

/** 将浏览器按键事件格式化为 Tauri 全局快捷键字符串（如 Alt+S、Ctrl+Shift+A） */
function formatShortcutEvent(event: ReactKeyboardEvent<HTMLInputElement>): string | null {
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) {
    return null;
  }

  const modifiers: string[] = [];
  if (event.ctrlKey) modifiers.push('Ctrl');
  if (event.altKey) modifiers.push('Alt');
  if (event.shiftKey) modifiers.push('Shift');
  if (event.metaKey) modifiers.push('Super');

  if (modifiers.length === 0) {
    return null;
  }

  const rawKey = event.key.length === 1 ? event.key.toUpperCase() : event.key;
  return [...modifiers, rawKey].join('+');
}

/** 设置弹窗：基于 shadcn/ui Dialog / Select / Switch / Button 的极简墨白设置面板 */
export default function SettingsDialog({ open, onClose }: SettingsDialogProps) {
  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const updateSnapshot = useUpdateStore((s) => s.snapshot);
  const checkUpdateManual = useUpdateStore((s) => s.checkUpdateManual);
  const setUpdateDialogOpen = useUpdateStore((s) => s.setDialogOpen);

  const [draft, setDraft] = useState<AppSettings>(settings);
  const [showKey, setShowKey] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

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
        toast.success('当前已是最新版本');
      } else if (next.status === 'available') {
        onClose();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '检查更新失败，请稍后重试');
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
        toast.warning(`设置已保存，但快捷键存在冲突：${warnings.join('；')}`);
      } else {
        toast.success('设置已保存');
      }
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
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

  /** 弹窗打开时同步最新已保存设置 */
  useEffect(() => {
    if (open) {
      setDraft(settings);
      setShowKey(false);
    }
  }, [open, settings]);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>设置</DialogTitle>
          <DialogDescription className="sr-only">
            配置访问密钥、全局快捷键、翻译风格、默认目标语言与外观主题
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-5 overflow-y-auto px-5 py-4">
          {/* API 密钥 */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="gemini-api-key"
              className="text-xs font-medium text-[var(--color-ink-secondary)]"
            >
              Gemini 访问密钥
            </label>
            <div className="relative">
              <input
                id="gemini-api-key"
                type={showKey ? 'text' : 'password'}
                value={draft.geminiApiKey}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, geminiApiKey: e.target.value }))
                }
                placeholder="粘贴你的密钥（仅保存在本机）"
                className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] py-2 pl-3 pr-10 text-sm text-[var(--color-ink)] outline-none transition-colors placeholder:text-[var(--color-ink-muted)] focus:border-[var(--color-border-strong)] focus:bg-[var(--color-surface)]"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-full p-1 text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* 全局快捷键 */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-[var(--color-ink-secondary)]">
              快捷键（点击输入框后按下组合键录制）
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="shortcut-screenshot"
                  className="text-[11px] text-[var(--color-ink-muted)]"
                >
                  截图翻译
                </label>
                <input
                  id="shortcut-screenshot"
                  type="text"
                  readOnly
                  value={draft.shortcutScreenshot}
                  onKeyDown={handleShortcutKeyDown('shortcutScreenshot')}
                  placeholder="未设置"
                  className="w-full cursor-pointer rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-center text-xs font-medium text-[var(--color-ink)] outline-none transition-colors focus:border-[var(--color-ink)] focus:bg-[var(--color-surface)]"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="shortcut-toggle-main"
                  className="text-[11px] text-[var(--color-ink-muted)]"
                >
                  呼出主窗口
                </label>
                <input
                  id="shortcut-toggle-main"
                  type="text"
                  readOnly
                  value={draft.shortcutToggleMain}
                  onKeyDown={handleShortcutKeyDown('shortcutToggleMain')}
                  placeholder="未设置"
                  className="w-full cursor-pointer rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-center text-xs font-medium text-[var(--color-ink)] outline-none transition-colors focus:border-[var(--color-ink)] focus:bg-[var(--color-surface)]"
                />
              </div>
            </div>
          </div>

          {/* 翻译偏好 */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-[var(--color-ink-secondary)]">
              翻译风格
            </span>
            <div className="grid grid-cols-1 gap-2">
              {GEMINI_MODELS.map((model) => {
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
              默认目标语言
            </span>
            <Select
              value={draft.defaultTargetLang}
              onValueChange={(value) =>
                setDraft((prev) => ({ ...prev, defaultTargetLang: value }))
              }
            >
              <SelectTrigger
                aria-label="默认目标语言"
                className="h-9 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 text-sm hover:border-[var(--color-border-strong)] focus-visible:bg-[var(--color-surface)]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TARGET_LANGUAGES.map((lang) => (
                  <SelectItem key={lang.code} value={lang.code}>
                    {lang.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 外观主题 */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-[var(--color-ink-secondary)]">外观</span>
            <div className="grid grid-cols-3 gap-1 rounded-full bg-[var(--color-surface-muted)] p-1">
              {THEME_OPTIONS.map((item) => {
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

          {/* 软件更新 */}
          <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-col">
                <span className="text-xs font-medium text-[var(--color-ink)]">软件更新</span>
                <span className="mt-0.5 text-[11px] text-[var(--color-ink-muted)]">
                  {updateSnapshot.currentVersion
                    ? `当前版本 v${updateSnapshot.currentVersion}`
                    : '自动检查并提示可用更新'}
                  {updateSnapshot.availableVersion && hasAvailableUpdate
                    ? ` · 新版本 v${updateSnapshot.availableVersion}`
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
                {hasAvailableUpdate ? '查看新版本' : '检查更新'}
              </Button>
            </div>

            <div className="flex items-center justify-between pt-1 text-xs text-[var(--color-ink-secondary)]">
              <label htmlFor="auto-check-updates" className="cursor-pointer">
                自动检查更新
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
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button type="button" onClick={() => void handleSave()} disabled={isSaving}>
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
