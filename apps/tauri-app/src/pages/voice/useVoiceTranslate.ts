import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  pushVoiceAudio,
  saveVoiceHistory,
  startVoiceSession,
  stopVoiceSession,
  toggleFavorite,
} from '@/services/translateService';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useTtsStore } from '@/stores/useTtsStore';
import type { VoiceTranscriptItem, VoiceTranslateEvent } from '@/types/translate';
import { PcmAudioPlayer, VoiceRecorder } from './audioEngine';

export type VoiceStatus = 'idle' | 'connecting' | 'recording';

/** 封装实时录音翻译页面状态、音频采集/播报引擎与会话生命周期 */
export function useVoiceTranslate(onOpenSettings: () => void) {
  const { t } = useTranslation();
  const settings = useSettingsStore((s) => s.settings);
  const settingsLoaded = useSettingsStore((s) => s.loaded);

  const [status, setStatus] = useState<VoiceStatus>('idle');
  const [targetLang, setTargetLang] = useState(settings.defaultTargetLang || 'zh-CN');
  const [speakEnabled, setSpeakEnabled] = useState(false);
  const [items, setItems] = useState<VoiceTranscriptItem[]>([]);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');
  const [historyId, setHistoryId] = useState<number | null>(null);
  const [isFavorite, setIsFavorite] = useState(false);

  const levelRef = useRef(0);
  const recorderRef = useRef<VoiceRecorder | null>(null);
  const playerRef = useRef<PcmAudioPlayer | null>(null);
  const speakEnabledRef = useRef(false);
  const itemsRef = useRef<VoiceTranscriptItem[]>([]);
  const sessionReadyRef = useRef(false);
  const hasSyncedLangRef = useRef(false);
  const prevDefaultTargetLangRef = useRef(settings.defaultTargetLang);
  const targetLangRef = useRef(targetLang);
  const historyIdRef = useRef<number | null>(null);
  const statusRef = useRef<VoiceStatus>(status);
  const nextItemIdRef = useRef(1);
  const isStoppingRef = useRef(false);

  const hasApiKey = settings.geminiApiKey.trim().length > 0;
  const fullSourceText = items
    .map((i) => i.source.trim())
    .filter(Boolean)
    .join('\n');
  const fullTranslatedText = items
    .map((i) => i.translation.trim())
    .filter(Boolean)
    .join('\n');
  const hasTranscript = fullSourceText.length > 0 || fullTranslatedText.length > 0;

  /** 同步更新字幕列表与 ref，便于停止回调读取最新值 */
  const updateItems = (updater: (prev: VoiceTranscriptItem[]) => VoiceTranscriptItem[]) => {
    setItems((prev) => {
      const next = updater(prev);
      itemsRef.current = next;
      return next;
    });
  };

  /** 释放本地采集器与播报器资源 */
  const cleanupAudio = () => {
    sessionReadyRef.current = false;
    levelRef.current = 0;
    recorderRef.current?.stop();
    recorderRef.current = null;
    playerRef.current?.clear();
  };

  /** 若存在有效字幕则归档为 voice 历史记录 */
  const archiveIfNeeded = async (lang: string) => {
    const src = itemsRef.current
      .map((i) => i.source.trim())
      .filter(Boolean)
      .join('\n');
    const dst = itemsRef.current
      .map((i) => i.translation.trim())
      .filter(Boolean)
      .join('\n');
    if (!src && !dst) return;
    try {
      const id = await saveVoiceHistory(src, dst, lang);
      historyIdRef.current = id;
      setHistoryId(id);
      setIsFavorite(false);
    } catch {
      // 归档失败不阻断界面使用
    }
  };

  /** 处理 Rust 推送的实时语音翻译事件 */
  const handleServerEvent = (event: VoiceTranslateEvent, lang: string) => {
    if (event.type === 'connected') {
      sessionReadyRef.current = true;
      setStatus('recording');
      setErrorMessage('');
    } else if (event.type === 'inputTranscript') {
      updateItems((prev) => {
        const last = prev[prev.length - 1];
        if (last && !last.finalized) {
          return [
            ...prev.slice(0, -1),
            { ...last, source: last.source + event.text },
          ];
        }
        return [
          ...prev,
          {
            id: nextItemIdRef.current++,
            source: event.text,
            translation: '',
            finalized: false,
          },
        ];
      });
    } else if (event.type === 'outputTranscript') {
      updateItems((prev) => {
        const last = prev[prev.length - 1];
        if (last && !last.finalized) {
          return [
            ...prev.slice(0, -1),
            { ...last, translation: last.translation + event.text },
          ];
        }
        return [
          ...prev,
          {
            id: nextItemIdRef.current++,
            source: '',
            translation: event.text,
            finalized: false,
          },
        ];
      });
    } else if (event.type === 'outputAudio') {
      if (speakEnabledRef.current) {
        if (!playerRef.current) {
          playerRef.current = new PcmAudioPlayer();
        }
        playerRef.current.enqueue(event.pcm_base64, event.sample_rate || 24000);
      }
    } else if (event.type === 'turnComplete') {
      updateItems((prev) => {
        const last = prev[prev.length - 1];
        if (!last || last.finalized) return prev;
        return [...prev.slice(0, -1), { ...last, finalized: true }];
      });
    } else if (event.type === 'interrupted') {
      playerRef.current?.clear();
    } else if (event.type === 'error') {
      setErrorMessage(event.message);
    } else if (event.type === 'closed') {
      cleanupAudio();
      setStatus('idle');
      if (!isStoppingRef.current) {
        const isNormalStop =
          event.reason === '已停止录音' || event.reason === 'Recording stopped';
        if (event.reason && !isNormalStop) {
          setErrorMessage(event.reason);
        }
        void archiveIfNeeded(lang);
      }
    }
  };

  /** 一键启动麦克风采集与实时翻译会话 */
  const handleStart = async () => {
    if (status !== 'idle') return;
    if (!hasApiKey) {
      setErrorMessage(t('voice.missingKeyError'));
      onOpenSettings();
      return;
    }

    isStoppingRef.current = false;
    useTtsStore.getState().stop();
    setErrorMessage('');
    setElapsedSec(0);
    historyIdRef.current = null;
    setHistoryId(null);
    setIsFavorite(false);
    updateItems(() => []);
    setStatus('connecting');

    const recorder = new VoiceRecorder();
    recorderRef.current = recorder;

    try {
      await recorder.start({
        onLevel: (level) => {
          levelRef.current = level;
        },
        onChunk: (pcm) => {
          if (sessionReadyRef.current) {
            void pushVoiceAudio(pcm);
          }
        },
      });
    } catch (err) {
      cleanupAudio();
      setStatus('idle');
      setErrorMessage(err instanceof Error ? err.message : String(err));
      return;
    }

    try {
      const lang = targetLang;
      await startVoiceSession(lang, (event) => handleServerEvent(event, lang));
    } catch (err) {
      cleanupAudio();
      setStatus('idle');
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  /** 停止录音并优雅收尾、归档有效字幕 */
  const handleStop = async () => {
    if (status === 'idle') return;
    isStoppingRef.current = true;
    cleanupAudio();
    updateItems((prev) => prev.map((it) => (it.finalized ? it : { ...it, finalized: true })));
    setStatus('idle');

    try {
      await stopVoiceSession();
    } catch {
      // 忽略关闭瞬间的错误
    }
    await archiveIfNeeded(targetLang);
  };

  /** 切换译文语音播报开关（默认关闭以防无耳机回声） */
  const handleToggleSpeak = () => {
    const next = !speakEnabledRef.current;
    speakEnabledRef.current = next;
    setSpeakEnabled(next);
    if (next) {
      toast.info(t('voice.speakEnabledToast'));
    } else {
      playerRef.current?.clear();
    }
  };

  /** 复制全部双语字幕或译文 */
  const handleCopyAll = async () => {
    if (!fullTranslatedText && !fullSourceText) return;
    const text = fullTranslatedText || fullSourceText;
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t('common.copiedTranslation'));
    } catch {
      toast.error(t('common.copyFailed'));
    }
  };

  /** 切换归档记录在生词本中的收藏状态 */
  const handleToggleFavorite = async () => {
    if (historyId === null) return;
    try {
      const next = await toggleFavorite(historyId);
      setIsFavorite(next);
      toast.success(next ? t('common.addedToFavorites') : t('common.removedFromFavorites'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.operationFailed'));
    }
  };

  /** 清空当前字幕面板 */
  const handleClear = () => {
    if (status !== 'idle') return;
    updateItems(() => []);
    setErrorMessage('');
    setElapsedSec(0);
    historyIdRef.current = null;
    setHistoryId(null);
    setIsFavorite(false);
  };

  /** 同步最新目标语言与录音状态到 ref，供卸载自动归档使用 */
  useEffect(() => {
    targetLangRef.current = targetLang;
  }, [targetLang]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  /** 首次读取及后续设置变更时同步默认目标语言（录音进行中不覆盖当前会话语言） */
  useEffect(() => {
    if (!settingsLoaded) return;
    const nextLang = settings.defaultTargetLang || 'zh-CN';
    if (!hasSyncedLangRef.current) {
      hasSyncedLangRef.current = true;
      prevDefaultTargetLangRef.current = settings.defaultTargetLang;
      setTargetLang(nextLang);
      return;
    }

    if (settings.defaultTargetLang !== prevDefaultTargetLangRef.current) {
      prevDefaultTargetLangRef.current = settings.defaultTargetLang;
      if (statusRef.current === 'idle') {
        setTargetLang(nextLang);
      }
    }
  }, [settingsLoaded, settings.defaultTargetLang]);

  /** 录音计时器 */
  useEffect(() => {
    if (status !== 'recording') return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  /** 卸载组件时释放麦克风与上游连接，并自动归档尚未保存的有效字幕 */
  useEffect(() => {
    return () => {
      isStoppingRef.current = true;
      sessionReadyRef.current = false;
      recorderRef.current?.stop();
      recorderRef.current = null;
      playerRef.current?.dispose();
      playerRef.current = null;
      void stopVoiceSession();

      if (historyIdRef.current === null) {
        const src = itemsRef.current
          .map((i) => i.source.trim())
          .filter(Boolean)
          .join('\n');
        const dst = itemsRef.current
          .map((i) => i.translation.trim())
          .filter(Boolean)
          .join('\n');
        if (src || dst) {
          void saveVoiceHistory(src, dst, targetLangRef.current).catch(() => undefined);
        }
      }
    };
  }, []);

  return {
    status,
    targetLang,
    setTargetLang,
    speakEnabled,
    items,
    elapsedSec,
    errorMessage,
    historyId,
    isFavorite,
    hasApiKey,
    hasTranscript,
    levelRef,
    handleStart,
    handleStop,
    handleToggleSpeak,
    handleCopyAll,
    handleToggleFavorite,
    handleClear,
  };
}
