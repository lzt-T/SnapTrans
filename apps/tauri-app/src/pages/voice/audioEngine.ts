import i18n from '@/i18n';

/** 目標音频采样率：16kHz 16-bit LE 单声道 PCM */
const TARGET_SAMPLE_RATE = 16000;

/** 每帧上传采样点数（1600 samples = 100ms = 3200 bytes） */
const CHUNK_SAMPLES = 1600;

/** 内联 AudioWorkletProcessor 源码，在音频渲染线程完成重采样、Int16 量化与 RMS 音量计算 */
const WORKLET_CODE = `
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / ${TARGET_SAMPLE_RATE};
    this.buffer = new Int16Array(${CHUNK_SAMPLES});
    this.offset = 0;
    this.pos = 0;
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input || input.length === 0) return true;

    let sumSq = 0;
    for (let i = 0; i < input.length; i += 1) {
      sumSq += input[i] * input[i];
    }
    const rms = Math.min(1, Math.sqrt(sumSq / input.length) * 4.5);

    while (this.pos < input.length) {
      const idx = Math.floor(this.pos);
      const frac = this.pos - idx;
      const s0 = input[idx] || 0;
      const s1 = input[idx + 1] ?? s0;
      const sample = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
      this.buffer[this.offset] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      this.offset += 1;

      if (this.offset >= ${CHUNK_SAMPLES}) {
        const out = new Uint8Array(this.buffer.buffer.slice(0));
        this.port.postMessage({ pcm: out, level: rms }, [out.buffer]);
        this.offset = 0;
      }
      this.pos += this.ratio;
    }
    this.pos -= input.length;
    return true;
  }
}
registerProcessor('snaptrans-pcm-capture', PcmCaptureProcessor);
`;

export interface VoiceRecorderCallbacks {
  onChunk: (pcm: Uint8Array) => void;
  onLevel: (level: number) => void;
}

/** 跨五端 Web Audio 麦克风采集器：输出 16kHz 16-bit LE 单声道 PCM 与实时音量包络 */
export class VoiceRecorder {
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private isStopped = false;

  async start(callbacks: VoiceRecorderCallbacks): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(i18n.t('voice.micUnsupported'));
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        throw new Error(i18n.t('voice.micDenied'));
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        throw new Error(i18n.t('voice.micNotFound'));
      }
      throw new Error(
        i18n.t('voice.micStartFailed', {
          detail: err instanceof Error ? err.message : String(err),
        }),
      );
    }

    if (this.isStopped) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    const context = new AudioContext();
    if (context.state === 'suspended') {
      await context.resume().catch(() => undefined);
    }

    const source = context.createMediaStreamSource(stream);
    this.stream = stream;
    this.context = context;
    this.source = source;

    if (context.audioWorklet) {
      try {
        const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        try {
          await context.audioWorklet.addModule(url);
        } finally {
          URL.revokeObjectURL(url);
        }
        const node = new AudioWorkletNode(context, 'snaptrans-pcm-capture');
        node.port.onmessage = (event: MessageEvent<{ pcm: Uint8Array; level: number }>) => {
          if (this.isStopped) return;
          callbacks.onLevel(event.data.level);
          callbacks.onChunk(event.data.pcm);
        };
        source.connect(node);
        this.workletNode = node;
        return;
      } catch {
        // 个别嵌入式 WebView 禁用 Blob Worklet 时回退到 ScriptProcessorNode
      }
    }

    this.attachScriptProcessorFallback(context, source, callbacks);
  }

  /** ScriptProcessorNode 降级采集实现 */
  private attachScriptProcessorFallback(
    context: AudioContext,
    source: MediaStreamAudioSourceNode,
    callbacks: VoiceRecorderCallbacks,
  ): void {
    const ratio = context.sampleRate / TARGET_SAMPLE_RATE;
    const buffer = new Int16Array(CHUNK_SAMPLES);
    let offset = 0;
    let pos = 0;

    const processor = context.createScriptProcessor(4096, 1, 1);
    processor.onaudioprocess = (event) => {
      if (this.isStopped) return;
      const input = event.inputBuffer.getChannelData(0);
      let sumSq = 0;
      for (let i = 0; i < input.length; i += 1) {
        sumSq += input[i] * input[i];
      }
      callbacks.onLevel(Math.min(1, Math.sqrt(sumSq / input.length) * 4.5));

      while (pos < input.length) {
        const idx = Math.floor(pos);
        const frac = pos - idx;
        const s0 = input[idx] || 0;
        const s1 = input[idx + 1] ?? s0;
        const sample = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
        buffer[offset] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
        offset += 1;
        if (offset >= CHUNK_SAMPLES) {
          callbacks.onChunk(new Uint8Array(buffer.buffer.slice(0)));
          offset = 0;
        }
        pos += ratio;
      }
      pos -= input.length;
    };

    const mute = context.createGain();
    mute.gain.value = 0;
    source.connect(processor);
    processor.connect(mute);
    mute.connect(context.destination);
    this.scriptNode = processor;
  }

  /** 立即释放麦克风轨道、音频节点与 AudioContext */
  stop(): void {
    this.isStopped = true;
    try {
      this.workletNode?.disconnect();
      this.scriptNode?.disconnect();
      this.source?.disconnect();
    } catch {
      // 忽略已断开节点异常
    }
    this.workletNode = null;
    this.scriptNode = null;
    this.source = null;

    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }

    if (this.context) {
      void this.context.close().catch(() => undefined);
      this.context = null;
    }
  }
}

/** 24kHz PCM16 队列播报器：支持无缝衔接播放与瞬时打断清空 */
export class PcmAudioPlayer {
  private context: AudioContext | null = null;
  private sources = new Set<AudioBufferSourceNode>();
  private nextTime = 0;

  enqueue(pcmBase64: string, sampleRate = 24000): void {
    const binary = atob(pcmBase64);
    const len = binary.length;
    const sampleCount = Math.floor(len / 2);
    if (sampleCount === 0) return;

    if (!this.context || this.context.state === 'closed') {
      this.context = new AudioContext({ sampleRate });
      this.nextTime = 0;
    }
    if (this.context.state === 'suspended') {
      void this.context.resume().catch(() => undefined);
    }

    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const view = new DataView(bytes.buffer);
    const audioBuffer = this.context.createBuffer(1, sampleCount, sampleRate);
    const channel = audioBuffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i += 1) {
      channel[i] = view.getInt16(i * 2, true) / 0x8000;
    }

    const node = this.context.createBufferSource();
    node.buffer = audioBuffer;
    node.connect(this.context.destination);

    const startAt = Math.max(this.context.currentTime + 0.02, this.nextTime);
    node.start(startAt);
    this.nextTime = startAt + audioBuffer.duration;

    this.sources.add(node);
    node.onended = () => {
      this.sources.delete(node);
    };
  }

  /** 立即停止并清空全部待播报音频队列 */
  clear(): void {
    for (const node of this.sources) {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // 忽略已完成节点
      }
    }
    this.sources.clear();
    if (this.context) {
      this.nextTime = this.context.currentTime;
    }
  }

  /** 释放播放器底层 AudioContext */
  dispose(): void {
    this.clear();
    if (this.context) {
      void this.context.close().catch(() => undefined);
      this.context = null;
    }
  }
}
