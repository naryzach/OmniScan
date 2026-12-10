/**
 * What a mark does: press marks the moment straight away; still holding after HOLD_MS records a
 * voice note until release. Everything it needs from the outside is passed in, so it can be tested.
 */
import { DriveEvent, EventReadings, EventSource, EventStorage } from '../services/events/eventStorage';
import { audioStore } from '../services/events/audioStore';
import { VoiceRecorderLike } from '../services/events/voiceRecorder';
import { FeedbackKind } from '../services/events/triggers';
import { TelemetrySample } from '../services/storage/sessionStorage';

export const HOLD_MS = 600;
export const MIN_GAP_MS = 1000;
export const MAX_VOICE_MS = 120_000;
export const BEFORE_MS = 60_000;
export const AFTER_MS = 30_000;
const CONTEXT_SPACING_MS = 1000;

/** The car as it is right now. `samples` is the running drive recording. */
export interface CarMoment {
  driveId?: string;
  vehicleName?: string;
  carState: string;
  readings: EventReadings;
  codes?: string[];
  samples: TelemetrySample[];
}

export interface MarkerDeps {
  moment(): CarMoment;
  recorder(): VoiceRecorderLike;
  feedback(kind: FeedbackKind): void;
  notify(kind: 'success' | 'error', text: string): void;
}

export interface MarkerState {
  phase: 'idle' | 'pressed' | 'recording';
  /** 0 until the microphone is really listening */
  recordingSince: number;
  lastEventId: string | null;
  lastMarkAt: number;
}

/** Samples around a mark, at most one a second, merged with what was already kept. */
export function contextAround(samples: TelemetrySample[], at: number, existing: TelemetrySample[] = []): TelemetrySample[] {
  const near = samples.filter(s => s.timestamp >= at - BEFORE_MS && s.timestamp <= at + AFTER_MS);
  const all = [...existing, ...near].sort((a, b) => a.timestamp - b.timestamp);
  const out: TelemetrySample[] = [];
  for (const s of all) {
    if (!out.length || s.timestamp - out[out.length - 1].timestamp >= CONTEXT_SPACING_MS) out.push(s);
  }
  return out;
}

export class EventMarker {
  private state: MarkerState = { phase: 'idle', recordingSince: 0, lastEventId: null, lastMarkAt: 0 };
  private listeners = new Set<() => void>();
  private pressSource: EventSource | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private maxTimer: ReturnType<typeof setTimeout> | null = null;
  private voice: { recorder: VoiceRecorderLike; eventId: string; ready: boolean; released: boolean } | null = null;
  /** events still waiting for the readings that follow them */
  private pending = new Map<string, { at: number; timer: ReturnType<typeof setTimeout> }>();

  constructor(private deps: MarkerDeps) {}

  public subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };

  public getState = () => this.state;

  private set(patch: Partial<MarkerState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(l => l());
  }

  /** Marks a moment (all a momentary button can do). Returns the new event's id. */
  public mark(source: EventSource, at = Date.now()): string | null {
    if (at - this.state.lastMarkAt < MIN_GAP_MS) return null;
    const m = this.deps.moment();
    const event: DriveEvent = {
      id: `evt_${at}`,
      timestamp: at,
      source,
      note: '',
      driveId: m.driveId,
      vehicleName: m.vehicleName,
      carState: m.carState,
      readings: m.readings,
      codes: m.codes,
      context: contextAround(m.samples, at),
    };
    if (!EventStorage.save(event)) {
      this.deps.feedback('error');
      this.deps.notify('error', 'Could not save the event: storage is full.');
      return null;
    }
    this.deps.feedback('mark');
    this.deps.notify('success', 'Event marked.');
    this.pending.set(event.id, { at, timer: setTimeout(() => this.finalize(event.id), AFTER_MS) });
    this.set({ lastEventId: event.id, lastMarkAt: at });
    return event.id;
  }

  /** A button that can be held went down. `canRecord` is false when the microphone is out of reach. */
  public press(source: EventSource, at = Date.now(), canRecord = true): string | null {
    if (this.state.phase !== 'idle') return null;
    const id = this.mark(source, at);
    // without a microphone there is nothing to wait for, so a lost release cannot leave it stuck
    if (!id || !canRecord) return id;
    this.pressSource = source;
    this.set({ phase: 'pressed' });
    this.holdTimer = setTimeout(() => { void this.startVoice(id); }, HOLD_MS);
    return id;
  }

  public release(source: EventSource): void {
    if (this.pressSource !== source) return;
    if (this.state.phase === 'pressed') {
      this.reset();
    } else if (this.voice) {
      this.voice.released = true;
      if (this.voice.ready) void this.stopVoice();
    }
  }

  /** Takes back a mark made by accident. */
  public undo(id: string): void {
    if (this.voice?.eventId === id) {
      const { recorder } = this.voice;
      this.voice = null;
      void recorder.stop().catch(() => {});
      this.reset();
    }
    this.clearPending(id);
    EventStorage.delete(id);
    if (this.state.lastEventId === id) this.set({ lastEventId: null, lastMarkAt: 0 });
  }

  /** Completes the readings after each recent mark now (the drive ended or the app is closing). */
  public finalizeAll(): void {
    [...this.pending.keys()].forEach(id => this.finalize(id));
  }

  private finalize(id: string) {
    const p = this.pending.get(id);
    if (!p) return;
    this.clearPending(id);
    const event = EventStorage.get(id);
    if (!event) return;
    EventStorage.update(id, { context: contextAround(this.deps.moment().samples, p.at, event.context) });
  }

  private clearPending(id: string) {
    const p = this.pending.get(id);
    if (p) clearTimeout(p.timer);
    this.pending.delete(id);
  }

  private async startVoice(eventId: string) {
    this.holdTimer = null;
    const voice = { recorder: this.deps.recorder(), eventId, ready: false, released: false };
    this.voice = voice;
    this.set({ phase: 'recording', recordingSince: 0 });
    try {
      await voice.recorder.start();
    } catch (err: any) {
      if (this.voice !== voice) return;
      this.voice = null;
      this.deps.feedback('error');
      this.deps.notify('error', `Marked, but no voice note: ${err?.name === 'NotAllowedError' ? 'microphone access is off' : err?.message || 'microphone unavailable'}.`);
      this.reset();
      return;
    }
    if (this.voice !== voice) { void voice.recorder.stop().catch(() => {}); return; }
    voice.ready = true;
    if (voice.released) {
      // let go before the microphone was listening: there is nothing to keep
      this.voice = null;
      await voice.recorder.stop().catch(() => null);
      this.reset();
      return;
    }
    this.deps.feedback('recordStart');
    this.set({ recordingSince: Date.now() });
    this.maxTimer = setTimeout(() => { void this.stopVoice(); }, MAX_VOICE_MS);
  }

  private async stopVoice() {
    const voice = this.voice;
    if (!voice) return;
    this.voice = null;
    if (this.maxTimer) { clearTimeout(this.maxTimer); this.maxTimer = null; }
    try {
      const clip = await voice.recorder.stop();
      if (!clip) throw new Error('empty recording');
      await audioStore.put(voice.eventId, { mimeType: clip.mimeType, bytes: clip.bytes });
      EventStorage.update(voice.eventId, { audio: { durationMs: clip.durationMs, mimeType: clip.mimeType } });
      this.deps.feedback('recordStop');
      this.deps.notify('success', 'Voice note saved.');
    } catch (err) {
      console.warn('Voice note failed', err);
      this.deps.feedback('error');
      this.deps.notify('error', 'The voice note could not be saved.');
    }
    this.reset();
  }

  private reset() {
    if (this.holdTimer) { clearTimeout(this.holdTimer); this.holdTimer = null; }
    if (this.maxTimer) { clearTimeout(this.maxTimer); this.maxTimer = null; }
    this.pressSource = null;
    this.set({ phase: 'idle', recordingSince: 0 });
  }
}
