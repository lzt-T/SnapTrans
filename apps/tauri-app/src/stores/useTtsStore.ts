import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { create } from 'zustand';
import { toast } from 'sonner';
import i18n from '@/i18n';
import {
  detectSpeechLanguage,
  EVENT_ANDROID_TTS_DONE,
  EVENT_SETTINGS_TTS_CHANGED,
  EVENT_TTS_SYSTEM_FINISHED,
  speakDesktopSystemTts,
  stopBackendTts,
  streamAiTts,
  type SystemTtsFinishedPayload,
  type TtsSettingsChangedPayload,
} from '@/services/ttsService';
import { useSettingsStore } from '@/stores/useSettingsStore';
import type { TtsEngine, TtsVoiceId } from '@/types/translate';
import { PcmAudioPlayer } from '@/utils/pcmAudioPlayer';
import {
  hasAndroidNativeTts,
  isIosPlatform,
  speakAndroidSystemText,
  stopAndroidSystemSpeech,
} from '@/utils/platform';

export type TtsStatus = 'idle' | 'loading' | 'playing';

interface TtsState {
  /** 当前正在加载或播放朗读的条目唯一键 */
  activeId: string | null;
  /** 当前朗读状态 */
  status: TtsStatus;
  /** 切换朗读：点同条立即停止，点新条先打断旧条再播放新条 */
  toggleSpeak: (id: string, text: string, langHint?: string) => Promise<void>;
  /** 立即停止全部朗读并清空状态 */
  stop: () => void;
}

const pcmPlayer = new PcmAudioPlayer();
let sessionSeq = 0;
let listenersBound = false;
let unlistenSystemDone: UnlistenFn | null = null;
let unlistenSettingsChanged: UnlistenFn | null = null;

function stopWebSpeech(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // 忽略嵌入式 WebView 异常
    }
  }
}

/** 绑定全局播完通知、多窗口设置同步与页面关闭清理 */
function ensureGlobalListeners(): void {
  if (listenersBound || typeof window === 'undefined') return;
  listenersBound = true;

  // 桌面端系统 TTS 完成事件
  void listen<SystemTtsFinishedPayload>(EVENT_TTS_SYSTEM_FINISHED, (event) => {
    if (event.payload.sessionId === sessionSeq) {
      useTtsStore.setState({ activeId: null, status: 'idle' });
    }
  })
    .then((fn) => {
      unlistenSystemDone = fn;
    })
    .catch(() => {
      // 非 Tauri 环境忽略
    });

  // 跨窗口同步朗读方式与音色
  void listen<TtsSettingsChangedPayload>(EVENT_SETTINGS_TTS_CHANGED, (event) => {
    const { ttsEngine, ttsVoice } = event.payload;
    useSettingsStore.getState().patchTtsSettings(ttsEngine as TtsEngine, ttsVoice as TtsVoiceId);
  })
    .then((fn) => {
      unlistenSettingsChanged = fn;
    })
    .catch(() => {
      // 非 Tauri 环境忽略
    });

  // Android 原生系统 TTS 完成事件
  window.addEventListener(EVENT_ANDROID_TTS_DONE, (event: Event) => {
    const custom = event as CustomEvent<{ sessionId?: string | number } | string>;
    const rawDetail = custom.detail;
    const finishedId =
      typeof rawDetail === 'object' && rawDetail !== null
        ? Number(rawDetail.sessionId)
        : Number(rawDetail);
    if (!Number.isNaN(finishedId) && finishedId === sessionSeq) {
      useTtsStore.setState({ activeId: null, status: 'idle' });
    }
  });

  // 关窗/刷新页面前自动停播
  window.addEventListener('beforeunload', () => {
    useTtsStore.getState().stop();
    unlistenSystemDone?.();
    unlistenSettingsChanged?.();
  });
}

/** 全局单路互斥文字朗读状态机（复用现有 `PcmAudioPlayer` 并统一管理各端系统语音） */
export const useTtsStore = create<TtsState>((set, get) => ({
  activeId: null,
  status: 'idle',

  stop: () => {
    sessionSeq += 1;
    pcmPlayer.clear();
    stopWebSpeech();
    stopAndroidSystemSpeech();
    void stopBackendTts().catch(() => undefined);
    set({ activeId: null, status: 'idle' });
  },

  toggleSpeak: async (id: string, text: string, langHint = 'auto') => {
    ensureGlobalListeners();
    const trimmed = text.trim();
    if (!trimmed) return;

    const current = get();
    if (current.activeId === id && current.status !== 'idle') {
      current.stop();
      return;
    }

    // 打断前一条朗读并推进会话序号以隔离过期回调
    sessionSeq += 1;
    const mySeq = sessionSeq;
    pcmPlayer.resetStream();
    stopWebSpeech();
    stopAndroidSystemSpeech();
    void stopBackendTts().catch(() => undefined);

    const { settings } = useSettingsStore.getState();
    const engine: TtsEngine = settings.ttsEngine === 'ai' ? 'ai' : 'system';
    const voice: TtsVoiceId = settings.ttsVoice;

    const resetIfCurrent = () => {
      if (sessionSeq === mySeq) {
        set({ activeId: null, status: 'idle' });
      }
    };

    if (engine === 'ai') {
      // 显式校验密钥，不做静默降级至系统语音
      if (!settings.geminiApiKey.trim()) {
        toast.error(i18n.t('tts.missingKeyError'));
        resetIfCurrent();
        return;
      }

      set({ activeId: id, status: 'loading' });
      pcmPlayer.setOnIdle(() => resetIfCurrent());

      let sawError = false;
      try {
        await streamAiTts(trimmed, voice, (event) => {
          if (sessionSeq !== mySeq) return;
          if (event.type === 'audioChunk') {
            if (get().status !== 'playing') {
              set({ activeId: id, status: 'playing' });
            }
            pcmPlayer.enqueue(event.pcm_base64, event.sample_rate || 24000);
          } else if (event.type === 'completed') {
            pcmPlayer.markStreamCompleted();
          } else if (event.type === 'error') {
            sawError = true;
            pcmPlayer.clear();
            const message =
              event.code === 'missing_api_key'
                ? i18n.t('tts.missingKeyError')
                : event.message || i18n.t('tts.speakFailed');
            toast.error(message);
            resetIfCurrent();
          }
        });
      } catch (err) {
        if (sessionSeq !== mySeq) return;
        if (!sawError) {
          pcmPlayer.clear();
          const msg = err instanceof Error ? err.message : i18n.t('tts.speakFailed');
          toast.error(msg || i18n.t('tts.speakFailed'));
        }
        resetIfCurrent();
      }
      return;
    }

    // 系统语音：桌面走 Rust 原生 `tts` crate，Android 走原生 TextToSpeech，iOS 走内置 speechSynthesis
    set({ activeId: id, status: 'playing' });

    if (hasAndroidNativeTts()) {
      let resolvedLang = langHint;
      try {
        resolvedLang = await detectSpeechLanguage(trimmed, langHint);
      } catch {
        // 忽略探测异常，保留原提示
      }
      if (sessionSeq !== mySeq) return;
      const started = speakAndroidSystemText(trimmed, resolvedLang, String(mySeq));
      if (!started) {
        toast.error(i18n.t('tts.systemUnavailable'));
        resetIfCurrent();
      }
      return;
    }

    if (isIosPlatform()) {
      let resolvedLang = langHint;
      try {
        resolvedLang = await detectSpeechLanguage(trimmed, langHint);
      } catch {
        // 忽略探测异常
      }
      if (sessionSeq !== mySeq) return;
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        toast.error(i18n.t('tts.systemUnavailable'));
        resetIfCurrent();
        return;
      }
      try {
        const utterance = new SpeechSynthesisUtterance(trimmed);
        utterance.lang = resolvedLang === 'auto' ? 'en' : resolvedLang;
        utterance.onend = () => resetIfCurrent();
        utterance.onerror = () => resetIfCurrent();
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utterance);
      } catch {
        toast.error(i18n.t('tts.systemUnavailable'));
        resetIfCurrent();
      }
      return;
    }

    try {
      await speakDesktopSystemTts(trimmed, langHint, mySeq);
    } catch (err) {
      if (sessionSeq !== mySeq) return;
      const msg = err instanceof Error ? err.message : i18n.t('tts.systemUnavailable');
      toast.error(msg || i18n.t('tts.systemUnavailable'));
      resetIfCurrent();
    }
  },
}));
