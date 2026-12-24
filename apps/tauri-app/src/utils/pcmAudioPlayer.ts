/** 24kHz PCM16 队列播报器：支持无缝衔接播放、流结束空闲回调与瞬时打断清空 */
export class PcmAudioPlayer {
  private context: AudioContext | null = null;
  private sources = new Set<AudioBufferSourceNode>();
  private nextTime = 0;
  private streamCompleted = false;
  private onIdle: (() => void) | null = null;

  /** 设置全部音频播放完毕后的空闲回调 */
  setOnIdle(callback: (() => void) | null): void {
    this.onIdle = callback;
  }

  /** 重置流结束标记（在开始新一轮流式朗读前调用） */
  resetStream(): void {
    this.clear();
    this.streamCompleted = false;
  }

  /** 标记上游音频流已推送完毕；若当前已无待播节点则立即触发空闲回调 */
  markStreamCompleted(): void {
    this.streamCompleted = true;
    if (this.sources.size === 0) {
      this.onIdle?.();
    }
  }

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
      const removed = this.sources.delete(node);
      if (removed && this.streamCompleted && this.sources.size === 0) {
        this.onIdle?.();
      }
    };
  }

  /** 立即停止并清空全部待播报音频队列（不触发空闲回调，避免打断时误改新会话状态） */
  clear(): void {
    this.streamCompleted = false;
    for (const node of this.sources) {
      node.onended = null;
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
    this.onIdle = null;
    if (this.context) {
      void this.context.close().catch(() => undefined);
      this.context = null;
    }
  }
}
