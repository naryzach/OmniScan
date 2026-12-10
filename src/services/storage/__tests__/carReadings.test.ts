import { describe, it, expect, beforeEach } from 'vitest';
import { DriveRecord, SessionStorage, TelemetrySample } from '../sessionStorage';
import { codeForField, driveReadings, knownReadings, rememberReadings } from '../carReadings';
import { distanceLine } from '../../report/reportReadings';
import { DriveRecorder } from '../../../state/driveRecorder';
import { VehicleTelemetry } from '../../../types/obd';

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

let n = 0;
function drive(vin: string, sample: Partial<TelemetrySample>, extra: Partial<DriveRecord> = {}): DriveRecord {
  const startTime = 1_700_000_000_000 + ++n * 100_000;
  return {
    id: `rec_${startTime}`, startTime, endTime: startTime + 60_000, dateFormatted: 'x', durationFormatted: '1m 0s',
    vehicle: { vin }, sampleCount: 1, dtcCount: 0,
    stats: { peakRpm: 0, topSpeedMph: 0, maxCoolantF: 0, avgBatteryVolts: 14, avgEngineLoadPct: 0 },
    samples: [{ timestamp: startTime, rpm: 700, mapKpa: 30, mafGramsSec: 0, o2Bank1Sensor2Volts: 0.4, speedMph: 0, ...sample } as TelemetrySample],
    ...extra,
  };
}

describe('which readings a car sends', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', { value: memoryStorage(), writable: true, configurable: true });
    SessionStorage.close();
  });

  it('judges earlier drives by their data: always zero means not sent', () => {
    SessionStorage.saveRecord(drive('CARONE', {}));
    const known = knownReadings('CARONE')!;
    expect(known.has('010B')).toBe(true);
    expect(known.has('0115')).toBe(true);
    expect(known.has('0110')).toBe(false); // mass air flow never read
    expect(known.has('010D')).toBe(true); // speed is never hidden, even for a parked drive
  });

  it('adds what the car itself said, and keeps cars apart', () => {
    SessionStorage.saveRecord(drive('CARONE', {}));
    SessionStorage.saveRecord(drive('CARTWO', { mafGramsSec: 4 }));
    rememberReadings('CARONE', ['0121']);

    expect(knownReadings('CARONE')!.has('0121')).toBe(true);
    expect(knownReadings('CARONE')!.has('0110')).toBe(false);
    expect(knownReadings('CARTWO')!.has('0110')).toBe(true);
    // not connected: the car of the latest drive
    expect(knownReadings('')!.has('0110')).toBe(true);
  });

  it('knows nothing about a car it has never seen', () => {
    expect(knownReadings('CARNEW')).toBeNull();
    expect(driveReadings(drive('CARNEW', {}, { readings: ['010C'] }))('0110')).toBe(false);
  });

  it('maps recorded values to their sensors', () => {
    expect(codeForField('mafGramsSec')).toBe('0110');
    expect(codeForField('batteryVoltage')).toBe('0142');
    expect(codeForField('timestamp')).toBeUndefined();
  });

  it('treats the zero distances of earlier drives as never sent, but keeps real ones', () => {
    SessionStorage.saveRecord(drive('CARONE', {}, { distanceWithMILMiles: 0, distanceSinceClearMiles: 0 }));
    expect(SessionStorage.getRecords()[0].distanceWithMILMiles).toBeUndefined();
    expect(SessionStorage.getRecords()[0].distanceSinceClearMiles).toBeUndefined();

    SessionStorage.saveRecord(drive('CARONE', {}, { distanceWithMILMiles: 0, distanceSinceClearMiles: 12, readings: ['0121', '0131'] }));
    expect(SessionStorage.getRecords()[0].distanceWithMILMiles).toBe(0);
    expect(SessionStorage.getRecords()[0].distanceSinceClearMiles).toBe(12);
  });

  it('records a distance only when the car sent it', () => {
    const telemetry = { rpm: 800, speedMph: 0, coolantTempF: 180, batteryVoltage: 14, engineLoadPct: 20, throttlePosPct: 12, distanceWithMILMiles: 0, distanceSinceClearMiles: 0, fuelLevelPct: 0, ambientAirTempF: 0, baroPressureKpa: 0, engineRunTimeSec: 0 } as VehicleTelemetry;
    const recorder = new DriveRecorder();
    recorder.begin();
    recorder.noteReadings(['010C', '0105', '0131'], new Set(['010C', '010D', '0105']));
    for (let i = 0; i < 6; i++) {
      (recorder as unknown as { lastSampleAt: number }).lastSampleAt = 0;
      recorder.sample(telemetry);
    }
    const record = recorder.snapshot({ vin: 'CARONE' }, 0, 0, telemetry)!;

    expect(record.distanceWithMILMiles).toBeUndefined();
    expect(record.distanceSinceClearMiles).toBe(0);
    expect(record.readings).toEqual(expect.arrayContaining(['010C', '010D', '0105', '0131']));
  });

  it('words a report line for each case', () => {
    const readings = (has: boolean, hide: boolean) => ({ has: () => has, hide });
    expect(distanceLine('0121', null, 5, undefined, readings(false, true))).toBeNull();
    expect(distanceLine('0121', null, 0, undefined, readings(false, false))).toBe('Not sent by this car');
    expect(distanceLine('0121', drive('A', {}), 0, undefined, readings(true, true))).toBe('Not recorded');
    expect(distanceLine('0121', drive('A', {}), 0, 7, readings(true, true))).toBe('7 miles');
    expect(distanceLine('0121', null, 12, undefined)).toBe('12 miles');
  });
});
