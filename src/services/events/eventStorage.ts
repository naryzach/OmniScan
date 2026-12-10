/**
 * Moments the driver marked: something worth remembering that the scanner cannot see on its own
 * ("heater went cold"). Each keeps the time and the sensor readings around it; the text is filled
 * in later, and a voice note may be attached (the audio itself lives in audioStore).
 */
import { SessionStorage, TelemetrySample, TabularTelemetrySamples, DriveRecord } from '../storage/sessionStorage';
import { audioStore } from './audioStore';

export type EventSource = 'screen' | 'volume' | 'notification' | 'media';

export const SOURCE_LABEL: Record<EventSource, string> = {
  screen: 'Drive tab',
  volume: 'Volume button',
  notification: 'Notification',
  media: 'Car or headset button',
};

/** Only the values the car had actually reported at the moment of the mark. */
export interface EventReadings {
  rpm?: number;
  speedMph?: number;
  coolantTempF?: number;
  engineLoadPct?: number;
  throttlePosPct?: number;
  batteryVoltage?: number;
  intakeAirTempF?: number;
  ambientAirTempF?: number;
  stftBank1Pct?: number;
  ltftBank1Pct?: number;
}

export interface DriveEvent {
  id: string;
  timestamp: number;
  source: EventSource;
  note: string;
  /** id of the drive record that was being recorded, if any */
  driveId?: string;
  vehicleName?: string;
  carState: string;
  readings: EventReadings;
  codes?: string[];
  audio?: { durationMs: number; mimeType: string };
  /** sensor samples from shortly before to shortly after the mark */
  context: TelemetrySample[];
}

type StoredEvent = Omit<DriveEvent, 'context'> & { contextTabular?: TabularTelemetrySamples; context?: TelemetrySample[] };

export const EVENTS_KEY = 'omniscan_events';
/** Sensor context is the bulk of an event, so only the newest ones keep it. Notes are never dropped. */
const MAX_WITH_CONTEXT = 60;
/** how far outside a drive a mark may fall and still belong to it */
const NEAR_DRIVE_MS = 5 * 60_000;

type DriveSpan = Pick<DriveRecord, 'id' | 'startTime' | 'endTime'>;

const listeners = new Set<() => void>();
let version = 0;
function changed() {
  version++;
  listeners.forEach(l => l());
}

function pack(e: DriveEvent, keepContext: boolean): StoredEvent {
  const { context, ...rest } = e;
  return keepContext && context.length ? { ...rest, contextTabular: SessionStorage.packSamples(context) } : rest;
}

function unpack(raw: StoredEvent): DriveEvent {
  const { contextTabular, context, ...rest } = raw;
  return {
    ...rest,
    note: rest.note ?? '',
    readings: rest.readings ?? {},
    context: context ?? (contextTabular ? SessionStorage.unpackSamples(contextTabular) : []),
  };
}

export class EventStorage {
  public static subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }

  /** Changes whenever the stored events change (for useSyncExternalStore). */
  public static getVersion(): number { return version; }

  /** Newest first. */
  public static getAll(): DriveEvent[] {
    try {
      const raw = localStorage.getItem(EVENTS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(e => e && e.id).map(unpack).sort((a, b) => b.timestamp - a.timestamp);
    } catch (err) {
      console.warn('Error reading events:', err);
      return [];
    }
  }

  public static get(id: string): DriveEvent | undefined {
    return this.getAll().find(e => e.id === id);
  }

  public static saveAll(events: DriveEvent[]): boolean {
    const sorted = [...events].sort((a, b) => b.timestamp - a.timestamp);
    // when storage is full, give up sensor context before giving up anything the driver said
    for (let keep = MAX_WITH_CONTEXT; keep >= 0; keep -= 15) {
      try {
        localStorage.setItem(EVENTS_KEY, JSON.stringify(sorted.map((e, i) => pack(e, i < keep))));
        changed();
        return true;
      } catch (err) {
        console.warn('Could not save events, trimming sensor context', err);
      }
    }
    return false;
  }

  public static save(event: DriveEvent): boolean {
    return this.saveAll([event, ...this.getAll().filter(e => e.id !== event.id)]);
  }

  /** Changes an existing event; does nothing if it was deleted meanwhile. */
  public static update(id: string, patch: Partial<Omit<DriveEvent, 'id'>>): void {
    const all = this.getAll();
    const i = all.findIndex(e => e.id === id);
    if (i < 0) return;
    all[i] = { ...all[i], ...patch };
    this.saveAll(all);
  }

  public static delete(id: string): void {
    this.saveAll(this.getAll().filter(e => e.id !== id));
    void audioStore.delete(id).catch(() => {});
  }

  public static clearAll(): void {
    try { localStorage.removeItem(EVENTS_KEY); } catch { /* ignore */ }
    void audioStore.clear().catch(() => {});
    changed();
  }

  public static deleteMany(ids: string[]): void {
    if (!ids.length) return;
    const gone = new Set(ids);
    this.saveAll(this.getAll().filter(e => !gone.has(e.id)));
    ids.forEach(id => void audioStore.delete(id).catch(() => {}));
  }

  /**
   * Every mark belongs to one drive: the one being recorded when it was made, or, for a mark made
   * just before or after recording, the nearest one. `loose` are those with no drive to go with.
   * Each list is oldest first.
   */
  public static byDrive(records: DriveSpan[], events = this.getAll()): { drives: Map<string, DriveEvent[]>; loose: DriveEvent[] } {
    const drives = new Map<string, DriveEvent[]>(records.map(r => [r.id, []]));
    const loose: DriveEvent[] = [];
    for (const e of [...events].sort((a, b) => a.timestamp - b.timestamp)) {
      let id = e.driveId && drives.has(e.driveId) ? e.driveId : undefined;
      if (!e.driveId) {
        let best = NEAR_DRIVE_MS + 1;
        for (const r of records) {
          const away = Math.max(0, r.startTime - e.timestamp, e.timestamp - r.endTime);
          if (away < best) { best = away; id = r.id; }
        }
      }
      if (id) drives.get(id)!.push(e);
      else loose.push(e);
    }
    return { drives, loose };
  }

  /** The marks of one drive, oldest first. */
  public static forDrive(record: DriveSpan, events = this.getAll(), saved: DriveSpan[] = SessionStorage.getRecords()): DriveEvent[] {
    const records = saved.some(r => r.id === record.id) ? saved : [...saved, record];
    return this.byDrive(records, events).drives.get(record.id) ?? [];
  }

  /** Marked but never described: no text and no voice note. */
  public static needsNote(e: DriveEvent): boolean {
    return !e.note.trim() && !e.audio;
  }
}
