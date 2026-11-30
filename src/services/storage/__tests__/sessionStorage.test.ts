import { describe, it, expect, beforeEach } from 'vitest';
import { SessionStorage, DriveRecord, TelemetrySample } from '../sessionStorage';

function createMemoryStorage() {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => (key in store ? store[key] : null),
    setItem: (key: string, value: string) => {
      store[key] = String(value);
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
    key: (index: number) => Object.keys(store)[index] ?? null,
    get length() {
      return Object.keys(store).length;
    },
  };
}

describe('SessionStorage Tabular Optimization', () => {
  beforeEach(() => {
    const mem = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: mem,
      writable: true,
      configurable: true,
    });
  });

  const mockSamples: TelemetrySample[] = [
    {
      timestamp: 1700000000000,
      timeFormatted: '10:00:00 AM',
      rpm: 1500,
      speedMph: 25,
      throttlePosPct: 15,
      engineLoadPct: 30,
      coolantTempF: 185,
      stftBank1Pct: 1.2,
      ltftBank1Pct: -0.5,
      o2Bank1Sensor1Volts: 0.7,
      batteryVoltage: 14.1,
      mafGramsSec: 8.5,
      mapKpa: 35,
      intakeAirTempF: 75,
      timingAdvanceDeg: 12,
      ambientAirTempF: 70, // optional present
      milActive: false,
    },
    {
      timestamp: 1700000001000,
      timeFormatted: '10:00:01 AM',
      rpm: 1800,
      speedMph: 30,
      throttlePosPct: 20,
      engineLoadPct: 40,
      coolantTempF: 186,
      stftBank1Pct: 0.8,
      ltftBank1Pct: -0.5,
      o2Bank1Sensor1Volts: 0.75,
      batteryVoltage: 14.2,
      mafGramsSec: 10.2,
      mapKpa: 42,
      intakeAirTempF: 75,
      timingAdvanceDeg: 14,
      // ambientAirTempF missing
      milActive: false,
    },
  ];

  const mockRecord: DriveRecord = {
    id: 'test_drive_001',
    schemaVersion: 2,
    startTime: 1700000000000,
    endTime: 1700000600000,
    dateFormatted: 'Nov 14, 2024, 10:00 AM',
    durationFormatted: '10 min',
    vehicle: { vin: '2HGES15524H123456', make: 'Honda', model: 'Civic', year: '2004' },
    sampleCount: 2,
    stats: {
      peakRpm: 1800,
      topSpeedMph: 30,
      maxCoolantF: 186,
      avgBatteryVolts: 14.15,
      avgEngineLoadPct: 35,
    },
    dtcCount: 0,
    samples: mockSamples,
  };

  it('packs samples into columnar keys and value rows', () => {
    const packed = SessionStorage.packSamples(mockSamples);

    expect(packed.cols).toContain('rpm');
    expect(packed.cols).toContain('speedMph');
    expect(packed.cols).toContain('ambientAirTempF');
    expect(packed.rows.length).toBe(2);

    const rpmIdx = packed.cols.indexOf('rpm');
    expect(packed.rows[0][rpmIdx]).toBe(1500);
    expect(packed.rows[1][rpmIdx]).toBe(1800);

    const ambientIdx = packed.cols.indexOf('ambientAirTempF');
    expect(packed.rows[0][ambientIdx]).toBe(70);
    expect(packed.rows[1][ambientIdx]).toBeNull();
  });

  it('unpacks columnar samples back to exact TelemetrySample objects losslessly', () => {
    const packed = SessionStorage.packSamples(mockSamples);
    const unpacked = SessionStorage.unpackSamples(packed);

    expect(unpacked.length).toBe(2);
    expect(unpacked[0]).toEqual(mockSamples[0]);
    expect(unpacked[1]).toEqual(mockSamples[1]);
  });

  it('packs and unpacks complete drive records seamlessly', () => {
    const packedRecord = SessionStorage.packRecord(mockRecord);
    expect(packedRecord.samples).toBeUndefined();
    expect(packedRecord.samplesTabular).toBeDefined();
    expect(packedRecord.samplesTabular.rows.length).toBe(2);

    const restoredRecord = SessionStorage.unpackRecord(packedRecord);
    expect(restoredRecord.samples.length).toBe(2);
    expect(restoredRecord.samples[0].rpm).toBe(1500);
    expect(restoredRecord.samples[1].rpm).toBe(1800);
  });

  it('preserves backwards compatibility for legacy records with row samples', () => {
    const legacyRecord: any = {
      id: 'legacy_001',
      startTime: 1690000000000,
      endTime: 1690000300000,
      dateFormatted: 'Aug 1, 2024',
      durationFormatted: '5 min',
      vehicle: { vin: 'TESTVIN123' },
      sampleCount: 1,
      stats: { peakRpm: 2000, topSpeedMph: 45, maxCoolantF: 190, avgBatteryVolts: 14.0, avgEngineLoadPct: 25 },
      dtcCount: 0,
      samples: [mockSamples[0]], // direct row objects
    };

    const unpacked = SessionStorage.unpackRecord(legacyRecord);
    expect(unpacked.samples.length).toBe(1);
    expect(unpacked.samples[0].rpm).toBe(1500);
  });

  it('saves to localStorage in tabular format and retrieves unpacked objects', () => {
    SessionStorage.saveRecord(mockRecord);

    const rawStored = localStorage.getItem('omniscan_drive_records');
    expect(rawStored).not.toBeNull();
    const parsed = JSON.parse(rawStored!);

    // Verify localStorage stores the compact tabular structure
    expect(parsed[0].samples).toBeUndefined();
    expect(parsed[0].samplesTabular).toBeDefined();
    expect(parsed[0].samplesTabular.cols.length).toBeGreaterThan(5);

    // Verify SessionStorage.getRecords() returns fully unpacked objects
    const records = SessionStorage.getRecords();
    expect(records.length).toBe(1);
    expect(records[0].samples.length).toBe(2);
    expect(records[0].samples[0].rpm).toBe(1500);
    expect(records[0].samples[1].speedMph).toBe(30);
  });

  it('generates self-describing row-based JSON for file export', () => {
    const jsonStr = SessionStorage.generateJson(mockRecord);
    const parsedExport = JSON.parse(jsonStr);

    // Exported JSON must have standard self-describing row array
    expect(Array.isArray(parsedExport.samples)).toBe(true);
    expect(parsedExport.samples.length).toBe(2);
    expect(parsedExport.samples[0].rpm).toBe(1500);
    expect(parsedExport.samples[0].speedMph).toBe(25);
    // Must NOT leak internal tabular format
    expect(parsedExport.samplesTabular).toBeUndefined();
  });
});
