import { useEffect, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Eye, EyeOff, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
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

/** 设置弹窗：配置访问密钥、翻译偏好、外观主题与全局快捷键 */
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

  /** 支持按 Esc 关闭弹窗 */
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/35 p-4 backdrop-blur-xs transition-opacity dark:bg-black/55"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="设置"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white shadow-xl ring-1 ring-zinc-200/80 dark:bg-zinc-900 dark:ring-zinc-800"
      >
        <div className="flex items-center justify-between px-6 pb-3 pt-5">
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">设置</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设置"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-5 overflow-y-auto px-6 py-2">
          {/* API 密钥 */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="gemini-api-key"
              className="text-xs font-medium text-zinc-600 dark:text-zinc-400"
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
                className="w-full rounded-xl bg-zinc-50 py-2.5 pl-3.5 pr-10 text-sm text-zinc-900 ring-1 ring-zinc-200/80 outline-none transition-shadow placeholder:text-zinc-400 focus:bg-white focus:ring-indigo-400 dark:bg-zinc-950 dark:text-zinc-100 dark:ring-zinc-800 dark:focus:bg-zinc-950 dark:focus:ring-indigo-500"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-full p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* 全局快捷键 */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
              快捷键（点击输入框后按下组合键录制）
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="shortcut-screenshot"
                  className="text-[11px] text-zinc-500 dark:text-zinc-400"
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
                  className="w-full cursor-pointer rounded-xl bg-zinc-50 px-3 py-2 text-center text-xs font-medium text-zinc-800 ring-1 ring-zinc-200/80 outline-none transition-shadow focus:bg-white focus:ring-indigo-400 dark:bg-zinc-950 dark:text-zinc-100 dark:ring-zinc-800 dark:focus:bg-zinc-950 dark:focus:ring-indigo-500"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="shortcut-toggle-main"
                  className="text-[11px] text-zinc-500 dark:text-zinc-400"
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
                  className="w-full cursor-pointer rounded-xl bg-zinc-50 px-3 py-2 text-center text-xs font-medium text-zinc-800 ring-1 ring-zinc-200/80 outline-none transition-shadow focus:bg-white focus:ring-indigo-400 dark:bg-zinc-950 dark:text-zinc-100 dark:ring-zinc-800 dark:focus:bg-zinc-950 dark:focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>

          {/* 翻译偏好 */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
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
                    className={`cursor-pointer rounded-xl p-3 text-left transition-all ring-1 ${
                      selected
                        ? 'bg-indigo-50/70 ring-indigo-400/80 dark:bg-indigo-500/15 dark:ring-indigo-500/70'
                        : 'bg-zinc-50/70 ring-zinc-200/70 hover:bg-zinc-100/70 dark:bg-zinc-950/60 dark:ring-zinc-800 dark:hover:bg-zinc-800/60'
                    }`}
                  >
                    <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {model.name}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                      {model.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 默认目标语言 */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="default-target-lang"
              className="text-xs font-medium text-zinc-600 dark:text-zinc-400"
            >
              默认目标语言
            </label>
            <select
              id="default-target-lang"
              value={draft.defaultTargetLang}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, defaultTargetLang: e.target.value }))
              }
              className="w-full cursor-pointer rounded-xl bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 ring-1 ring-zinc-200/80 outline-none focus:ring-indigo-400 dark:bg-zinc-950 dark:text-zinc-100 dark:ring-zinc-800"
            >
              {TARGET_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code} className="bg-white dark:bg-zinc-900">
                  {lang.label}
                </option>
              ))}
            </select>
          </div>

          {/* 外观主题 */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
              外观
            </span>
            <div className="grid grid-cols-3 gap-1 rounded-full bg-zinc-100 p-1 dark:bg-zinc-950">
              {THEME_OPTIONS.map((item) => {
                const active = draft.theme === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, theme: item.value }))
                    }
                    className={`cursor-pointer rounded-full py-1.5 text-xs font-medium transition-all ${
                      active
                        ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                        : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 软件更新 */}
          <div className="flex flex-col gap-2.5 rounded-2xl bg-zinc-50/80 p-3.5 ring-1 ring-zinc-200/70 dark:bg-zinc-950/70 dark:ring-zinc-800">
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-col">
                <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  软件更新
                </span>
                <span className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  {updateSnapshot.currentVersion
                    ? `当前版本 v${updateSnapshot.currentVersion}`
                    : '自动检查并提示可用更新'}
                  {updateSnapshot.availableVersion && hasAvailableUpdate
                    ? ` · 新版本 v${updateSnapshot.availableVersion}`
                    : ''}
                </span>
              </div>
              <button
                type="button"
                disabled={isCheckingUpdate}
                onClick={() => void handleCheckUpdate()}
                className="flex cursor-pointer items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-800 shadow-xs ring-1 ring-zinc-200/80 transition-all hover:bg-zinc-100 active:scale-[0.98] disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-100 dark:ring-zinc-700 dark:hover:bg-zinc-700"
              >
                {isCheckingUpdate && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {hasAvailableUpdate ? '查看新版本' : '检查更新'}
              </button>
            </div>

            <label className="flex cursor-pointer items-center justify-between pt-1 text-xs text-zinc-600 dark:text-zinc-400">
              <span>自动检查更新</span>
              <button
                type="button"
                role="switch"
                aria-checked={draft.autoCheckUpdates}
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    autoCheckUpdates: !prev.autoCheckUpdates,
                  }))
                }
                className={`relative h-5 w-9 cursor-pointer rounded-full transition-colors ${
                  draft.autoCheckUpdates
                    ? 'bg-indigo-600 dark:bg-indigo-500'
                    : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                    draft.autoCheckUpdates ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </label>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-end gap-2 px-6 pb-5 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-full px-4 py-2 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={isSaving}
            className="flex cursor-pointer items-center gap-1.5 rounded-full bg-indigo-600 px-5 py-2 text-sm font-medium text-white transition-all hover:bg-indigo-500 active:scale-[0.98] disabled:opacity-50 dark:bg-indigo-500 dark:hover:bg-indigo-400"
          >
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            保存
          </button>
        </div>
      </div>
    </div>
  );
}
