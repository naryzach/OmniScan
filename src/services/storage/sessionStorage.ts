import { VehicleProfile, DTC, ReadinessMonitor, FreezeFrameData, Mode06Item } from '../../types/obd';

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
  avgEngineLoadPct: number;
  maxEngineLoadPct?: number;
  avgThrottlePosPct?: number;
  maxThrottlePosPct?: number;
  distanceMiles?: number;
  idleTimeSeconds?: number;
  driveTimeSeconds?: number;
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
const MAX_STORED_RECORDS = 20;

export class SessionStorage {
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
    if (raw.samplesTabular && (!raw.samples || raw.samples.length === 0)) {
      return {
        ...raw,
        samples: SessionStorage.unpackSamples(raw.samplesTabular)
      };
    }
    return {
      ...raw,
      samples: raw.samples || []
    };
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

  public static getRecords(): DriveRecord[] {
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

  /** Keeps at most this many samples per saved record (a 2 hour drive would not fit in localStorage). */
  private static readonly MAX_SAMPLES_SAVED = 1800;

  private static downsample(samples: TelemetrySample[]): TelemetrySample[] {
    const max = this.MAX_SAMPLES_SAVED;
    if (samples.length <= max) return samples;
    const step = samples.length / max;
    const out: TelemetrySample[] = [];
    for (let i = 0; i < max; i++) out.push(samples[Math.floor(i * step)]);
    return out;
  }

  /**
   * Stores a full list of drive records to localStorage in packed tabular format.
   */
  public static saveAllRecords(records: DriveRecord[]): void {
    let packed = records.map(r => SessionStorage.packRecord(r)).slice(0, MAX_STORED_RECORDS);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(packed));
        return;
      } catch (err) {
        if (packed.length <= 1) break;
        packed = packed.slice(0, -1);
      }
    }
    console.error('Could not save drive records: storage is full');
  }

  public static saveRecord(record: DriveRecord): void {
    const full = SessionStorage.unpackRecord(record);
    const slim: DriveRecord = {
      ...full,
      samples: this.downsample(full.samples),
      schemaVersion: 2
    };
    const existing = this.getRecords().filter(r => r.id !== record.id);
    this.saveAllRecords([slim, ...existing]);
  }

  public static deleteRecord(id: string): void {
    try {
      const remaining = this.getRecords().filter(r => r.id !== id);
      this.saveAllRecords(remaining);
    } catch (err) {
      console.error('Error deleting drive record:', err);
    }
  }

  public static clearAll(): void {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
  }

  /**
   * Generates standard CSV format for telemetry samples
   */
  public static generateCsv(samples: TelemetrySample[], vehicle?: VehicleProfile, record?: DriveRecord): string {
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

    csv += headers.join(',') + '\n';

    for (const s of samples) {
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
      csv += row.join(',') + '\n';
    }

    return csv;
  }

  /**
   * Generates formatted JSON export in self-describing row format.
   * Strips internal tabular structures so the output is universally readable.
   */
  public static generateJson(record: DriveRecord): string {
    const unpacked = SessionStorage.unpackRecord(record);
    const { samplesTabular, ...exportPayload } = unpacked as any;
    return JSON.stringify(exportPayload, null, 2);
  }
}
