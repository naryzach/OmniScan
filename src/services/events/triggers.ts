/**
 * The ways of marking an event, which of them are switched on, and the bridge to the small native
 * plugin (EventTriggersPlugin.java) that provides the hardware buttons, buzz/beep and screen-on.
 */
import { Capacitor, registerPlugin, PluginListenerHandle, PermissionState } from '@capacitor/core';
import { EventSource } from './eventStorage';
import { feel } from '../../ui/feel';

/** The extra buttons; the Drive tab itself always marks. */
export interface TriggerSettings {
  volume: boolean;
  notification: boolean;
  media: boolean;
}

/** The buttons that change what the phone or car does elsewhere are opt-in. */
export const DEFAULT_TRIGGERS: TriggerSettings = { volume: false, notification: false, media: false };

const KEY = 'omniscan_event_triggers';
const listeners = new Set<() => void>();
let cached: { raw: string | null; value: TriggerSettings } | null = null;

export const triggerSettings = {
  /** Same object until the settings change (for useSyncExternalStore). */
  get(): TriggerSettings {
    let raw: string | null = null;
    try { raw = localStorage.getItem(KEY); } catch { /* ignore */ }
    if (!cached || cached.raw !== raw) {
      let value = DEFAULT_TRIGGERS;
      try { value = { ...DEFAULT_TRIGGERS, ...(raw ? JSON.parse(raw) : {}) }; } catch { /* keep defaults */ }
      cached = { raw, value };
    }
    return cached.value;
  },
  set(patch: Partial<TriggerSettings>): void {
    try { localStorage.setItem(KEY, JSON.stringify({ ...this.get(), ...patch })); } catch { /* ignore */ }
    listeners.forEach(l => l());
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  },
};

export type FeedbackKind = 'mark' | 'recordStart' | 'recordStop' | 'error';

export interface NativeTriggerEvent {
  source: Exclude<EventSource, 'screen'>;
  action: 'press' | 'release' | 'tap';
  at: number;
  /** false when another app is in front: the microphone is not available then */
  appVisible: boolean;
}

interface EventTriggersPlugin {
  configure(options: { volume: boolean; notification: boolean; media: boolean }): Promise<void>;
  feedback(options: { kind: FeedbackKind; sound: boolean; buzz: boolean }): Promise<void>;
  keepScreenOn(options: { on: boolean }): Promise<void>;
  showStatus(options: { title: string; text: string }): Promise<void>;
  checkPermissions(): Promise<{ microphone: PermissionState }>;
  requestPermissions(): Promise<{ microphone: PermissionState }>;
  addListener(eventName: 'trigger', listener: (e: NativeTriggerEvent) => void): Promise<PluginListenerHandle>;
}

const Native = registerPlugin<EventTriggersPlugin>('EventTriggers');
const native = () => Capacitor.isNativePlatform();

export function configureTriggers(options: { volume: boolean; notification: boolean; media: boolean }): void {
  if (native()) void Native.configure(options).catch(err => console.warn('Could not set up event triggers', err));
}

export function onNativeTrigger(handler: (e: NativeTriggerEvent) => void): () => void {
  if (!native()) return () => {};
  const handle = Native.addListener('trigger', handler);
  return () => { void handle.then(h => h.remove()); };
}

/** Puts the car's details in the notification; null when there is nothing to report. */
export function showStatus(status: { title: string; text: string } | null): void {
  if (native()) void Native.showStatus(status ?? { title: '', text: '' }).catch(() => {});
}

export function keepScreenOn(on: boolean): void {
  if (native()) void Native.keepScreenOn({ on }).catch(() => {});
}

/** Asks for the microphone ahead of time, so the question does not appear in the middle of a drive. */
export async function ensureMicrophone(): Promise<boolean> {
  try {
    if (native()) {
      let state = (await Native.checkPermissions()).microphone;
      if (state !== 'granted') state = (await Native.requestPermissions()).microphone;
      return state === 'granted';
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach(t => t.stop());
    return true;
  } catch {
    return false;
  }
}

// short, distinct patterns so the result can be told apart without looking
const WEB_CUES: Record<FeedbackKind, { vibrate: number[]; tones: [number, number][] }> = {
  mark: { vibrate: [90], tones: [[880, 0.12]] },
  recordStart: { vibrate: [50, 60, 50], tones: [[660, 0.08], [990, 0.08]] },
  recordStop: { vibrate: [200], tones: [[990, 0.08], [660, 0.08]] },
  error: { vibrate: [300, 100, 300], tones: [[220, 0.35]] },
};

let audioCtx: AudioContext | null = null;

export function feedback(kind: FeedbackKind): void {
  const { markSound: sound, markBuzz: buzz } = feel.get();
  if (native()) {
    void Native.feedback({ kind, sound, buzz }).catch(() => {});
    return;
  }
  const cue = WEB_CUES[kind];
  try {
    if (buzz) navigator.vibrate?.(cue.vibrate);
    if (!sound) return;
    audioCtx ??= new AudioContext();
    let at = audioCtx.currentTime;
    for (const [freq, secs] of cue.tones) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.frequency.value = freq;
      gain.gain.value = 0.15;
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(at);
      osc.stop(at + secs);
      at += secs + 0.03;
    }
  } catch { /* feedback is best effort */ }
}
