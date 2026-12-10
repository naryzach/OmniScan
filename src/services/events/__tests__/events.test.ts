import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventMarker, CarMoment, MarkerDeps, HOLD_MS, MAX_VOICE_MS, AFTER_MS } from '../../../state/eventMarker';
import { EventStorage } from '../eventStorage';
import { audioStore } from '../audioStore';
import { SessionStorage, TelemetrySample } from '../../storage/sessionStorage';
import { eventMarkers } from '../eventExport';

function memoryStorage() {
  let store: Record<string, string> = {};
  return {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => { store[k] = String(v); },
    removeItem: (k: string) => { delete store[k]; },
    clear: () => { store = {}; },
    key: (i: number) => Object.keys(store)[i] ?? null,
    get length() { return Object.keys(store).length; },
  };
}

const T0 = 1_700_000_000_000;
const sample = (offsetMs: number, coolant: number) => ({ timestamp: T0 + offsetMs, coolantTempF: coolant, rpm: 1500, speedMph: 40 } as TelemetrySample);

function setup(over: { start?: () => Promise<void> } = {}) {
  const cues: string[] = [];
  const messages: string[] = [];
  const moment: CarMoment = {
    driveId: 'rec_1', carState: 'Engine running', readings: { coolantTempF: 190 }, samples: [sample(-90_000, 180), sample(-5_000, 188), sample(-4_800, 188), sample(0, 190)],
  };
  const recorder = {
    start: vi.fn(over.start ?? (async () => {})),
    stop: vi.fn(async () => ({ mimeType: 'audio/webm', bytes: new Uint8Array([1, 2, 3]).buffer, durationMs: 4000 })),
  };
  const deps: MarkerDeps = { moment: () => moment, recorder: () => recorder, feedback: k => cues.push(k), notify: (_k, t) => messages.push(t) };
  return { marker: new EventMarker(deps), cues, messages, moment, recorder };
}

describe('marking events', () => {
  beforeEach(async () => {
    Object.defineProperty(globalThis, 'localStorage', { value: memoryStorage(), writable: true, configurable: true });
    await audioStore.clear();
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('a short press only marks, with the readings around that moment', async () => {
    const { marker, cues, recorder } = setup();
    const id = marker.press('screen', T0)!;
    await vi.advanceTimersByTimeAsync(HOLD_MS - 100);
    marker.release('screen');
    await vi.advanceTimersByTimeAsync(5000);

    const [event] = EventStorage.getAll();
    expect(event.id).toBe(id);
    expect(event.note).toBe('');
    expect(event.readings.coolantTempF).toBe(190);
    expect(event.driveId).toBe('rec_1');
    expect(event.audio).toBeUndefined();
    // the sample from 90 s ago is too old, and two within a second are thinned to one
    expect(event.context.map(s => s.timestamp - T0)).toEqual([-5000, 0]);
    expect(recorder.start).not.toHaveBeenCalled();
    expect(cues).toEqual(['mark']);
    expect(marker.getState().phase).toBe('idle');
    expect(EventStorage.needsNote(event)).toBe(true);
  });

  it('holding records a voice note until release', async () => {
    const { marker, cues, recorder } = setup();
    const id = marker.press('volume', T0)!;
    await vi.advanceTimersByTimeAsync(HOLD_MS);
    expect(marker.getState().phase).toBe('recording');
    await vi.advanceTimersByTimeAsync(4000);
    marker.release('screen'); // some other button must not stop it
    expect(recorder.stop).not.toHaveBeenCalled();
    marker.release('volume');
    await vi.advanceTimersByTimeAsync(10);

    expect(EventStorage.get(id)!.audio).toEqual({ durationMs: 4000, mimeType: 'audio/webm' });
    expect((await audioStore.get(id))!.bytes.byteLength).toBe(3);
    expect(cues).toEqual(['mark', 'recordStart', 'recordStop']);
    expect(marker.getState().phase).toBe('idle');
  });

  it('adds the readings that follow the mark', async () => {
    const { marker, moment } = setup();
    const id = marker.mark('notification', T0)!;
    moment.samples.push(sample(10_000, 150), sample(AFTER_MS + 5000, 120));
    await vi.advanceTimersByTimeAsync(AFTER_MS);
    expect(EventStorage.get(id)!.context.map(s => s.coolantTempF)).toEqual([188, 190, 150]);
  });

  it('keeps the mark when the microphone is refused', async () => {
    const refused = Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    const { marker, cues, messages } = setup({ start: async () => { throw refused; } });
    marker.press('screen', T0);
    await vi.advanceTimersByTimeAsync(HOLD_MS + 10);
    expect(EventStorage.getAll()).toHaveLength(1);
    expect(cues).toEqual(['mark', 'error']);
    expect(messages[messages.length - 1]).toContain('microphone access is off');
    expect(marker.getState().phase).toBe('idle');
  });

  it('keeps nothing when released before the microphone is ready', async () => {
    let ready!: () => void;
    const { marker, recorder } = setup({ start: () => new Promise<void>(r => { ready = r; }) });
    const id = marker.press('screen', T0)!;
    await vi.advanceTimersByTimeAsync(HOLD_MS);
    marker.release('screen');
    ready();
    await vi.advanceTimersByTimeAsync(10);
    expect(recorder.stop).toHaveBeenCalled();
    expect(EventStorage.get(id)!.audio).toBeUndefined();
    expect(marker.getState().phase).toBe('idle');
  });

  it('stops by itself if the release never arrives, and never records without a microphone', async () => {
    const { marker, recorder } = setup();
    marker.press('media', T0);
    await vi.advanceTimersByTimeAsync(HOLD_MS + MAX_VOICE_MS + 10);
    expect(recorder.stop).toHaveBeenCalledTimes(1);
    expect(marker.getState().phase).toBe('idle');

    marker.press('media', Date.now(), false);
    await vi.advanceTimersByTimeAsync(HOLD_MS * 2);
    expect(recorder.start).toHaveBeenCalledTimes(1);
    marker.release('media');
    expect(marker.getState().phase).toBe('idle');
  });

  it('ignores a bounce and can undo a mistake', () => {
    const { marker } = setup();
    const id = marker.mark('screen', T0)!;
    expect(marker.mark('screen', T0 + 300)).toBeNull();
    expect(EventStorage.getAll()).toHaveLength(1);
    marker.undo(id);
    expect(EventStorage.getAll()).toHaveLength(0);
    expect(marker.mark('screen', T0 + 400)).not.toBeNull();
  });

  it('keeps every note and drops old sensor context first', () => {
    const events = Array.from({ length: 80 }, (_, i) => ({
      id: `evt_${i}`, timestamp: T0 + i, source: 'screen' as const, note: `note ${i}`, carState: 'Engine running', readings: {}, context: [sample(i, 100)],
    }));
    EventStorage.saveAll(events);
    const all = EventStorage.getAll();
    expect(all).toHaveLength(80);
    expect(all[0].id).toBe('evt_79');
    expect(all[0].context).toHaveLength(1);
    expect(all[79].context).toHaveLength(0);
    expect(all[79].note).toBe('note 0');
  });

  it('finds the events of a drive by id or by time', () => {
    const base = { source: 'screen' as const, note: '', carState: '', readings: {}, context: [] };
    EventStorage.saveAll([
      { ...base, id: 'a', timestamp: T0 + 10, driveId: 'rec_1' },
      { ...base, id: 'b', timestamp: T0 + 20 },
      { ...base, id: 'c', timestamp: T0 + 30, driveId: 'rec_2' },
      { ...base, id: 'd', timestamp: T0 + 999_999 },
    ]);
    expect(EventStorage.forDrive({ id: 'rec_1', startTime: T0, endTime: T0 + 1000 }).map(e => e.id)).toEqual(['a', 'b']);
  });

  it('gives each mark to exactly one drive and keeps the rest aside', () => {
    const base = { source: 'screen' as const, note: '', carState: '', readings: {}, context: [] };
    const records = [
      { id: 'rec_1', startTime: T0, endTime: T0 + 60_000 },
      { id: 'rec_2', startTime: T0 + 200_000, endTime: T0 + 260_000 },
    ];
    const events = [
      { ...base, id: 'justBefore2', timestamp: T0 + 190_000 },
      { ...base, id: 'in1', timestamp: T0 + 5_000, driveId: 'rec_1' },
      { ...base, id: 'unsavedDrive', timestamp: T0 + 70_000, driveId: 'rec_gone' },
      { ...base, id: 'longAfter', timestamp: T0 + 3_600_000 },
    ];
    const { drives, loose } = EventStorage.byDrive(records, events);
    expect(drives.get('rec_1')!.map(e => e.id)).toEqual(['in1']);
    expect(drives.get('rec_2')!.map(e => e.id)).toEqual(['justBefore2']);
    expect(loose.map(e => e.id)).toEqual(['unsavedDrive', 'longAfter']);

    EventStorage.saveAll(events);
    EventStorage.deleteMany(['in1', 'justBefore2']);
    expect(EventStorage.getAll().map(e => e.id).sort()).toEqual(['longAfter', 'unsavedDrive']);
  });
});

describe('events in exports', () => {
  it('lists marked events in the CSV and against the nearest row', () => {
    const samples = [0, 1000, 2000].map(o => ({ ...sample(o, 180), timeFormatted: 't' }));
    const csv = SessionStorage.generateCsv(samples, undefined, undefined, [{ timestamp: T0 + 1100, text: 'heater "cold",\nodd' }]);
    const lines = csv.trim().split('\n');
    expect(lines[0]).toContain('# Marked event');
    expect(lines[1].endsWith(',Marked_Event')).toBe(true);
    expect(lines[3].endsWith(',"heater ""cold"", odd"')).toBe(true);
    expect(lines[2].endsWith(',')).toBe(true);
    // without events the file is exactly as before
    expect(SessionStorage.generateCsv(samples).split('\n')[0]).not.toContain('Marked_Event');
  });

  it('describes events and keeps only those inside the exported samples', () => {
    const base = { source: 'screen' as const, carState: '', readings: {}, context: [] };
    const events = [
      { ...base, id: 'late', timestamp: T0 + 60_000, note: 'after the file' },
      { ...base, id: 'in', timestamp: T0 + 500, note: '', audio: { durationMs: 1, mimeType: 'audio/webm' } },
    ];
    expect(eventMarkers(events, [{ timestamp: T0 }, { timestamp: T0 + 1000 }]).map(m => m.text)).toEqual(['Voice note, nothing typed']);
    expect(eventMarkers(events)).toHaveLength(2);
  });
});
