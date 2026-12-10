/** Records one voice note with the browser's MediaRecorder. The microphone is released after each note. */
export interface VoiceClip {
  mimeType: string;
  bytes: ArrayBuffer;
  durationMs: number;
}

export interface VoiceRecorderLike {
  start(): Promise<void>;
  stop(): Promise<VoiceClip | null>;
}

const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

export class VoiceRecorder implements VoiceRecorderLike {
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;

  public async start(): Promise<void> {
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Voice recording is not available on this device');
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    try {
      const mimeType = TYPES.find(t => MediaRecorder.isTypeSupported(t));
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32000 });
      this.chunks = [];
      recorder.ondataavailable = e => { if (e.data.size) this.chunks.push(e.data); };
      recorder.start(1000);
      this.recorder = recorder;
      this.startedAt = Date.now();
    } catch (err) {
      stream.getTracks().forEach(t => t.stop());
      throw err;
    }
  }

  public stop(): Promise<VoiceClip | null> {
    const recorder = this.recorder;
    this.recorder = null;
    if (!recorder) return Promise.resolve(null);
    const durationMs = Date.now() - this.startedAt;
    return new Promise(resolve => {
      const finish = async () => {
        recorder.stream.getTracks().forEach(t => t.stop());
        const type = recorder.mimeType || 'audio/webm';
        const blob = new Blob(this.chunks, { type });
        this.chunks = [];
        resolve(blob.size ? { mimeType: type, bytes: await blob.arrayBuffer(), durationMs } : null);
      };
      recorder.onstop = () => { void finish(); };
      if (recorder.state === 'inactive') void finish();
      else recorder.stop();
    });
  }
}
