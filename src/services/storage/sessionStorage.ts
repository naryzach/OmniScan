import { VehicleProfile, DTC, ReadinessMonitor, FreezeFrameData, Mode06Item } from '../../types/obd';
import { DriveDb, StoredDrive, openDriveDb } from './driveDb';
import { getDtcInfo, hasFullGuide } from '../../data/dtcDatabase';

export interface TelemetrySample {
  timestamp: number;
  timeFormatted: string;
  rpm: number;
  speedMph: number;
  throttlePosPct: number;
  engineLoadPct: number;
  coolantTempF: number;
  stftBank1Pct: number;
  ltftBank1Pct: number;
  o2Bank1Sensor1Volts: number;
  batteryVoltage: number;
  mafGramsSec: number;
  mapKpa: number;
  intakeAirTempF: number;
  timingAdvanceDeg: number;
  stftBank2Pct?: number;
  ltftBank2Pct?: number;
  o2Bank1Sensor2Volts?: number;
  ambientAirTempF?: number;
  fuelLevelPct?: number;
  fuelPressurePsi?: number;
  baroPressureKpa?: number;
  oilTempF?: number;
  milActive?: boolean;
}

export interface DriveRecordStats {
  peakRpm: number;
  topSpeedMph: number;
  maxCoolantF: number;
  minCoolantF?: number;
  avgCoolantF?: number;
  avgBatteryVolts: number;
  minBatteryVolts?: number;
  maxBatteryVolts?: number;
  /** Rested / auxiliary battery voltage measured with the engine off before starting (or after shutoff). */
  keyOffBatteryVolts?: number;
  /** Lowest voltage seen during the first 10 s after engine start (crank / alternator spin-up dip). */
  crankMinVolts?: number;
  avgEngineLoadPct: number;
  maxEngineLoadPct?: number;
  avgThrottlePosPct?: number;
  maxThrottlePosPct?: number;
  distanceMiles?: number;
  idleTimeSeconds?: number;
  driveTimeSeconds?: number;
  /** which counting rule made the two counts below; absent on drives counted the first way */
  eventRule?: number;
  hardBrakingCount?: number;
  rapidAccelCount?: number;
}

export interface TabularTelemetrySamples {
  cols: string[];
  rows: (number | string | boolean | null)[][];
}

export interface DriveRecord {
  id: string;
  schemaVersion?: number;
  startTime: number;
  endTime: number;
  dateFormatted: string;
  durationFormatted: string;
  vehicle: VehicleProfile;
  sampleCount: number;
  stats: DriveRecordStats;
  dtcCount: number;
  /** Trouble codes recorded during drive. undefined = not recorded / not captured */
  dtcs?: DTC[];
  /** Malfunction indicator lamp status. true = ON, false = OFF, undefined = not recorded */
  milActive?: boolean;
  distanceWithMILMiles?: number;
  distanceSinceClearMiles?: number;
  engineRunTimeSec?: number;
  /** sensors the car answered or says it has. Absent on drives saved before this was noted. */
  readings?: string[];
  ambientAirTempF?: number;
  baroPressureKpa?: number;
  fuelLevelStartPct?: number;
  fuelLevelEndPct?: number;
  monitors?: ReadinessMonitor[];
  freezeFrame?: FreezeFrameData | null;
  mode06?: Mode06Item[];
  /** In-memory samples as row objects. When stored in localStorage, packed into samplesTabular */
  samples: TelemetrySample[];
  /** Compact columnar representation for space-efficient persistence */
  samplesTabular?: TabularTelemetrySamples;
  rawLogCount?: number;
}

const STORAGE_KEY = 'omniscan_drive_records';
/** Drives kept on the device. Past this the oldest goes. */
export const MAX_STORED_RECORDS = 500;
/** Only without IndexedDB: localStorage has room for far fewer. */
const MAX_LOCAL_RECORDS = 20;

/** Fills in code details a drive did not keep from the code list, and notes that it did, so the screen can say so. */
const completeCodes = (dtcs: DTC[]): DTC[] =>
  dtcs.map(d => (hasFullGuide(d.details) ? d : { ...d, details: getDtcInfo(d.code), guideNotRecorded: true }));

/** Before the app noted what a car sends, a distance it never read was saved as 0: treat that as not sent. */
const unreadAsMissing = <T extends { readings?: string[]; distanceWithMILMiles?: number; distanceSinceClearMiles?: number }>(r: T): T => {
  if (r.readings) return r;
  const out = { ...r };
  if (out.distanceWithMILMiles === 0) delete out.distanceWithMILMiles;
  if (out.distanceSinceClearMiles === 0) delete out.distanceSinceClearMiles;
  return out;
};

/** null: drives are kept in localStorage */
let db: DriveDb | null = null;
const cache = new Map<string, StoredDrive>();

export class SessionStorage {
  /** Told when a drive could not be written. */
  public static onSaveError: (() => void) | null = null;

  /**
   * Opens the drive database and reads it, moving over any drives still in localStorage.
   * Call once before anything asks for drives. If it fails, localStorage stays in use.
   */
  public static async init(open: () => Promise<DriveDb> = openDriveDb): Promise<boolean> {
    SessionStorage.close();
    try {
      const store = await open();
      const loaded = new Map((await store.loadAll()).map(d => [d.id, d]));
      const moving = SessionStorage.readLocal().filter(r => {
        const have = loaded.get(r.id);
        return !have || r.endTime > have.meta.endTime;
      }).map(r => SessionStorage.toStored(r));
      if (moving.length) {
        await store.put(moving);
        moving.forEach(d => loaded.set(d.id, d));
      }
      // only once they are safely written; unreadable text is left where it is
      if (SessionStorage.readLocal().length) localStorage.removeItem(STORAGE_KEY);
      db = store;
      loaded.forEach((d, id) => cache.set(id, d));
      return true;
    } catch (err) {
      console.warn('Could not open the drive database:', err);
      return false;
    }
  }

  /** Back to localStorage only. */
  public static close(): void {
    db = null;
    cache.clear();
  }

  private static toStored(record: DriveRecord): StoredDrive {
    const { samples, samplesTabular, ...meta } = SessionStorage.unpackRecord(record);
    return { id: record.id, meta: { ...meta, schemaVersion: 2 }, samples: JSON.stringify(SessionStorage.packSamples(samples || [])) };
  }

  /** A record whose samples are only unpacked if something looks at them. */
  private static fromStored(d: StoredDrive): DriveRecord {
    let samples: TelemetrySample[] | null = null;
    const record = unreadAsMissing({ ...d.meta, ...(d.meta.dtcs && { dtcs: completeCodes(d.meta.dtcs) }) }) as DriveRecord;
    return Object.defineProperty(record, 'samples', {
      enumerable: true,
      configurable: true,
      get: () => (samples ??= SessionStorage.unpackSamples(JSON.parse(d.samples))),
      set: (v: TelemetrySample[]) => { samples = v; },
    });
  }

  private static write(drives: StoredDrive[]): void {
    drives.forEach(d => cache.set(d.id, d));
    db!.put(drives).catch(err => SessionStorage.failed(err));
  }

  private static drop(ids: string[]): void {
    if (!ids.length) return;
    ids.forEach(id => cache.delete(id));
    db!.remove(ids).catch(err => SessionStorage.failed(err));
  }

  private static failed(err: unknown): void {
    console.error('Could not save drive records:', err);
    SessionStorage.onSaveError?.();
  }

  /** ids of the drives beyond the limit, oldest ones */
  private static overflow(): string[] {
    if (cache.size <= MAX_STORED_RECORDS) return [];
    return [...cache.values()].sort((a, b) => b.meta.startTime - a.meta.startTime).slice(MAX_STORED_RECORDS).map(d => d.id);
  }

  /**
   * Packs an array of TelemetrySample objects into a space-efficient tabular structure.
   * Reduces storage footprint by ~70-75% by eliminating repeated keys.
   */
  public static packSamples(samples: TelemetrySample[]): TabularTelemetrySamples {
    if (!samples || samples.length === 0) {
      return { cols: [], rows: [] };
    }
    // Collect all unique column keys in order of appearance
    const cols: string[] = [];
    for (const s of samples) {
      for (const k of Object.keys(s)) {
        if (!cols.includes(k)) cols.push(k);
      }
    }
    const rows: (number | string | boolean | null)[][] = [];
    for (const s of samples) {
      const row: (number | string | boolean | null)[] = [];
      for (let i = 0; i < cols.length; i++) {
        const val = (s as any)[cols[i]];
        row.push(val !== undefined ? val : null);
      }
      rows.push(row);
    }
    return { cols, rows };
  }

  /**
   * Unpacks a tabular samples structure back into standard TelemetrySample objects.
   */
  public static unpackSamples(tabular: TabularTelemetrySamples): TelemetrySample[] {
    if (!tabular || !tabular.cols || !tabular.rows) return [];
    const { cols, rows } = tabular;
    const samples: TelemetrySample[] = [];
    for (const r of rows) {
      const obj: any = {};
      for (let i = 0; i < cols.length; i++) {
        const val = r[i];
        if (val !== null && val !== undefined) {
          obj[cols[i]] = val;
        }
      }
      samples.push(obj as TelemetrySample);
    }
    return samples;
  }

  /**
   * Normalizes a record into memory representation where record.samples is TelemetrySample[].
   */
  public static unpackRecord(raw: any): DriveRecord {
    if (!raw) return raw;
    const packed = raw.samplesTabular && (!raw.samples || raw.samples.length === 0);
    return unreadAsMissing({
      ...raw,
      ...(Array.isArray(raw.dtcs) && { dtcs: completeCodes(raw.dtcs) }),
      samples: packed ? SessionStorage.unpackSamples(raw.samplesTabular) : raw.samples || []
    });
  }

  /**
   * Prepares a record for storage by packing samples into samplesTabular and removing raw samples.
   */
  public static packRecord(record: DriveRecord): any {
    const full = SessionStorage.unpackRecord(record);
    const { samples, ...rest } = full;
    return {
      ...rest,
      schemaVersion: 2,
      samplesTabular: SessionStorage.packSamples(samples || [])
    };
  }

  /** Saved drives, newest first. */
  public static getRecords(): DriveRecord[] {
    if (db) return [...cache.values()].sort((a, b) => b.meta.startTime - a.meta.startTime).map(d => SessionStorage.fromStored(d));
    return SessionStorage.readLocal();
  }

  public static getRecord(id: string): DriveRecord | null {
    if (db) {
      const d = cache.get(id);
      return d ? SessionStorage.fromStored(d) : null;
    }
    return SessionStorage.readLocal().find(r => r.id === id) ?? null;
  }

  private static readLocal(): DriveRecord[] {
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      if (!data) return [];
      const parsed = JSON.parse(data);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(r => SessionStorage.unpackRecord(r));
    } catch (err) {
      console.warn('Error reading drive records:', err);
      return [];
    }
  }

  /** Keeps at most this many samples per saved record, so a long drive stays a manageable size. */
  private static readonly MAX_SAMPLES_SAVED = 1800;

  private static downsample(samples: TelemetrySample[]): TelemetrySample[] {
    const max = this.MAX_SAMPLES_SAVED;
    if (samples.length <= max) return samples;
    const step = samples.length / max;
    const out: TelemetrySample[] = [];
    for (let i = 0; i < max; i++) out.push(samples[Math.floor(i * step)]);
    return out;
  }

  /** Makes the saved drives exactly this list. */
  public static saveAllRecords(records: DriveRecord[]): void {
    if (db) {
      const before = [...cache.values()];
      const next = [...records].sort((a, b) => b.startTime - a.startTime).slice(0, MAX_STORED_RECORDS).map(r => SessionStorage.toStored(r));
      cache.clear();
      next.forEach(d => cache.set(d.id, d));
      db.replaceAll(next).catch(err => {
        // nothing was changed on the device, so show what is still there
        cache.clear();
        before.forEach(d => cache.set(d.id, d));
        SessionStorage.failed(err);
      });
      return;
    }
    // newest first before cutting, so a restore of old drives cannot push out recent ones
    let packed = [...records].sort((a, b) => b.startTime - a.startTime).slice(0, MAX_LOCAL_RECORDS).map(r => SessionStorage.packRecord(r));
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(packed));
        return;
      } catch (err) {
        if (packed.length <= 1) break;
        packed = packed.slice(0, -1);
      }
    }
    SessionStorage.failed('storage is full');
  }

  public static saveRecord(record: DriveRecord): void {
    const full = SessionStorage.unpackRecord(record);
    const slim: DriveRecord = {
      ...full,
      samples: this.downsample(full.samples),
      schemaVersion: 2
    };
    if (db) {
      // only this drive is written: it is saved every half minute while recording
      this.write([this.toStored(slim)]);
      this.drop(this.overflow());
      return;
    }
    const existing = this.getRecords().filter(r => r.id !== record.id);
    this.saveAllRecords([slim, ...existing]);
  }

  public static deleteRecord(id: string): void {
    if (db) {
      this.drop([id]);
      return;
    }
    try {
      const remaining = this.getRecords().filter(r => r.id !== id);
      this.saveAllRecords(remaining);
    } catch (err) {
      console.error('Error deleting drive record:', err);
    }
  }

  public static clearAll(): void {
    if (db) {
      cache.clear();
      db.clear().catch(err => this.failed(err));
    }
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
  }

  /**
   * Generates standard CSV format for telemetry samples
   */
  public static generateCsv(
    samples: TelemetrySample[],
    vehicle?: VehicleProfile,
    record?: DriveRecord,
    /** events the driver marked: listed at the top and written against the nearest row */
    markers: { timestamp: number; text: string }[] = []
  ): string {
    const headers = [
      'Timestamp_Epoch_Ms',
      'Local_Time',
      'Engine_RPM',
      'Vehicle_Speed_MPH',
      'Throttle_Position_Pct',
      'Engine_Load_Pct',
      'Coolant_Temp_F',
      'STFT_Bank1_Pct',
      'LTFT_Bank1_Pct',
      'O2_Bank1_Sensor1_V',
      'O2_Bank1_Sensor2_V',
      'Battery_Voltage_V',
      'MAF_Airflow_g_s',
      'MAP_Pressure_kPa',
      'Intake_Air_Temp_F',
      'Ambient_Air_Temp_F',
      'Timing_Advance_Deg',
      'Fuel_Level_Pct',
      'Baro_Pressure_kPa',
      'MIL_Active'
    ];

    let csv = '';
    const v = record?.vehicle || vehicle;
    if (v) {
      csv += `# OmniScan OBD Pro Telemetry Log\n`;
      csv += `# Vehicle: ${[v.year, v.make, v.model].filter(Boolean).join(' ') || 'OBD-II Vehicle'} (VIN: ${v.vin || 'Not Reported'})\n`;
      csv += `# Protocol: ${v.protocol || 'ISO 15765-4 (CAN)'}\n`;
      if (record) {
        csv += `# Date: ${record.dateFormatted}\n`;
        csv += `# Duration: ${record.durationFormatted}\n`;
        csv += `# Check Engine Light (MIL): ${record.milActive === true ? 'ON' : record.milActive === false ? 'OFF' : 'Not recorded'}\n`;
        csv += `# Recorded Trouble Codes: ${record.dtcs && record.dtcs.length > 0 ? record.dtcs.map(d => `${d.code} (${d.type})`).join('; ') : record.dtcCount > 0 ? `${record.dtcCount} (details not recorded)` : record.dtcCount === 0 ? '0 (Clean)' : 'Not recorded'}\n`;
        if (record.stats.distanceMiles !== undefined) {
          csv += `# Distance Driven: ${record.stats.distanceMiles.toFixed(2)} miles\n`;
        }
      }
      csv += `# Exported: ${new Date().toLocaleString()}\n`;
    }

    const quoted = (text: string) => `"${text.replace(/"/g, '""')}"`;
    const rowMarks = new Map<number, string[]>();
    for (const m of markers) {
      csv += `# Marked event ${new Date(m.timestamp).toLocaleTimeString()}: ${m.text.replace(/[\r\n]+/g, ' ')}\n`;
      let best = -1;
      for (let i = 0; i < samples.length; i++) {
        if (best < 0 || Math.abs(samples[i].timestamp - m.timestamp) < Math.abs(samples[best].timestamp - m.timestamp)) best = i;
      }
      if (best >= 0) rowMarks.set(best, [...(rowMarks.get(best) ?? []), m.text.replace(/[\r\n]+/g, ' ')]);
    }
    if (markers.length) headers.push('Marked_Event');

    csv += headers.join(',') + '\n';

    for (const [index, s] of samples.entries()) {
      const row = [
        s.timestamp,
        `"${s.timeFormatted}"`,
        s.rpm,
        s.speedMph,
        s.throttlePosPct,
        s.engineLoadPct,
        s.coolantTempF,
        s.stftBank1Pct,
        s.ltftBank1Pct,
        s.o2Bank1Sensor1Volts,
        s.o2Bank1Sensor2Volts !== undefined ? s.o2Bank1Sensor2Volts : '',
        s.batteryVoltage,
        s.mafGramsSec,
        s.mapKpa,
        s.intakeAirTempF,
        s.ambientAirTempF !== undefined ? s.ambientAirTempF : '',
        s.timingAdvanceDeg,
        s.fuelLevelPct !== undefined ? s.fuelLevelPct : '',
        s.baroPressureKpa !== undefined ? s.baroPressureKpa : '',
        s.milActive !== undefined ? (s.milActive ? 1 : 0) : ''
      ];
      if (markers.length) row.push(rowMarks.has(index) ? quoted(rowMarks.get(index)!.join(' | ')) : '');
      csv += row.join(',') + '\n';
    }

    return csv;
  }

  /**
   * Generates formatted JSON export in self-describing row format.
   * Strips internal tabular structures so the output is universally readable.
   */
  public static generateJson(record: DriveRecord, events: { context?: unknown }[] = []): string {
    const unpacked = SessionStorage.unpackRecord(record);
    const { samplesTabular, ...exportPayload } = unpacked as any;
    // the drive's samples already cover each event's surroundings
    if (events.length) exportPayload.events = events.map(({ context, ...e }) => e);
    return JSON.stringify(exportPayload, null, 2);
  }
}
