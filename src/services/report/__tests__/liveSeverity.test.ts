import { describe, it, expect } from 'vitest';
import { batteryLevel, coolantLevel, driveIssues, sensorLevel } from '../liveSeverity';
import { statusLines, StatusInput } from '../statusLines';
import type { DriveRecord, TelemetrySample } from '../../storage/sessionStorage';

const T0 = 1_700_000_000_000;

function drive(over: Partial<TelemetrySample> = {}, record: Partial<DriveRecord> = {}): DriveRecord {
  const samples = Array.from({ length: 60 }, (_, i) => ({
    timestamp: T0 + i * 1000, timeFormatted: 't', rpm: 1800, speedMph: 40, throttlePosPct: 15, engineLoadPct: 30, coolantTempF: 192,
    stftBank1Pct: 1, ltftBank1Pct: 2, o2Bank1Sensor1Volts: 0.5, batteryVoltage: 14.1, mafGramsSec: 6, mapKpa: 40, intakeAirTempF: 70, timingAdvanceDeg: 10,
    ...over,
  }));
  const s = samples[0];
  return {
    id: 'rec_1', startTime: T0, endTime: T0 + 60_000, dateFormatted: 'd', durationFormatted: '1m 0s', vehicle: { vin: '', year: '2004', make: 'Honda', model: 'Civic' },
    sampleCount: samples.length, dtcCount: 0, samples,
    stats: { peakRpm: s.rpm, topSpeedMph: 40, maxCoolantF: s.coolantTempF, minCoolantF: s.coolantTempF, avgBatteryVolts: s.batteryVoltage, minBatteryVolts: s.batteryVoltage, maxBatteryVolts: s.batteryVoltage, avgEngineLoadPct: 30 },
    ...record,
  };
}

const status: StatusInput = {
  link: 'ready', vehicleState: 'running', vehicle: { vin: '', year: '2004', make: 'Honda', model: 'Civic' }, codes: [], milActive: false,
  coolantF: 192, volts: 14.1, speedMph: 40, rpm: 1800, recordingMinutes: 12, marks: 2,
};

describe('judging readings', () => {
  it('flags hot coolant and a charging problem, but not a resting battery', () => {
    expect(coolantLevel(195)).toBe('ok');
    expect(coolantLevel(226)).toBe('warn');
    expect(coolantLevel(250)).toBe('alert');
    expect(batteryLevel(12.5, false)).toBe('ok');
    expect(batteryLevel(11.2, false)).toBe('alert');
    expect(batteryLevel(12.2, true)).toBe('alert');
    expect(batteryLevel(14.2, true)).toBe('ok');
    expect(sensorLevel('coolantTempF', 250, null, true)).toBe('alert');
    expect(sensorLevel(undefined, 5, null, true)).toBe('ok');
    expect(sensorLevel('rpm', undefined, null, true)).toBe('ok');
  });

  it('lists only the problems of a saved drive, serious ones first', () => {
    expect(driveIssues(drive())).toEqual([]);
    const bad = drive({ coolantTempF: 250, ltftBank1Pct: 22 }, {
      milActive: true, dtcCount: 3,
      dtcs: ['P0171', 'P0301', 'P0300'].map(code => ({ code, type: 'confirmed', severity: 'moderate', description: code }) as any),
    });
    const issues = driveIssues(bad);
    expect(issues[0]).toEqual({ label: 'Check engine P0171 +2', level: 'alert' });
    expect(issues.map(i => i.label)).toContain('Coolant hot 250°F');
    expect(issues.map(i => i.label)).toContain('Fuel trim');
  });
});

describe('notification text', () => {
  it('gives readings, recording time and marks while driving', () => {
    const s = statusLines(status)!;
    expect(s.title).toBe('Engine running');
    expect(s.text.split('\n')).toEqual(['Coolant 192°F · Battery 14.1 V · 40 mph · 1800 rpm', 'Recording 12 min · 2 marked']);
  });

  it('puts problems in the title and the rest below', () => {
    const s = statusLines({ ...status, coolantF: 250, codes: ['P0171'], milActive: true })!;
    expect(s.title).toBe('⚠ Coolant hot: 250°F');
    expect(s.text).toContain('Check engine: P0171');
  });

  it('says so when the car is off or the adapter is lost, and nothing when disconnected', () => {
    expect(statusLines({ ...status, vehicleState: 'asleep', volts: 12.5, recordingMinutes: null })).toEqual({ title: 'Car is off', text: 'Battery 12.5 V · watching for the ignition' });
    expect(statusLines({ ...status, link: 'reconnecting' })!.title).toContain('Reconnecting');
    expect(statusLines({ ...status, link: 'idle' })).toBeNull();
  });
});
