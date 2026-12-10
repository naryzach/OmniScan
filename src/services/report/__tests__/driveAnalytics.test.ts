import { describe, it, expect } from 'vitest';
import { analyzeDriveTelemetry } from '../driveAnalytics';
import { DriveRecord, TelemetrySample } from '../../storage/sessionStorage';

function record(sample: Partial<TelemetrySample>, count = 1): DriveRecord {
  const now = Date.now();
  const samples: TelemetrySample[] = Array.from({ length: count }, (_, i) => ({
    timestamp: now - (count - i) * 500, timeFormatted: '', rpm: 0, speedMph: 0, throttlePosPct: 9, engineLoadPct: 0,
    coolantTempF: 60, stftBank1Pct: 0, ltftBank1Pct: 0, o2Bank1Sensor1Volts: 0, o2Bank1Sensor2Volts: 0,
    batteryVoltage: 12.2, mafGramsSec: 0, mapKpa: 98, intakeAirTempF: 55, timingAdvanceDeg: 0, ...sample,
  }));
  return {
    id: 'live', startTime: now - count * 500, endTime: now, dateFormatted: 'Live Session', durationFormatted: 'Live',
    vehicle: { vin: '', year: '2004', make: 'Honda', model: 'Civic' }, sampleCount: count,
    stats: { peakRpm: samples[0].rpm, topSpeedMph: 0, maxCoolantF: 60, avgBatteryVolts: samples[0].batteryVoltage, avgEngineLoadPct: 0 },
    dtcCount: 0, dtcs: [], samples,
  };
}

const titles = (a: ReturnType<typeof analyzeDriveTelemetry>) => a.findings.map(f => f.title).join(' | ');

describe('analysis with the ignition on and the engine off', () => {
  it('does not claim a healthy charging system or describe a drive', () => {
    const a = analyzeDriveTelemetry(record({}));
    expect(titles(a)).not.toMatch(/charging profile/i);
    expect(titles(a)).toMatch(/12\.2 V with engine off/);
    expect(a.headline).toMatch(/Engine Off/);
    expect(a.driveNarrative).not.toMatch(/This drive covered/);
    expect(a.overall).toBe('healthy');
  });

  it('warns about a weak battery without blaming the alternator', () => {
    const a = analyzeDriveTelemetry(record({ batteryVoltage: 11.5 }));
    expect(titles(a)).toMatch(/Low battery voltage with engine off \(11\.5 V\)/);
    expect(titles(a)).not.toMatch(/alternator|charging voltage/i);
    expect(a.overall).toBe('attention');
  });

  it('still judges charging once the engine runs', () => {
    const a = analyzeDriveTelemetry(record({ rpm: 800, batteryVoltage: 14.1, coolantTempF: 190 }, 20));
    expect(titles(a)).toMatch(/Healthy charging profile/);
    expect(a.driveNarrative).toMatch(/This drive covered/);
  });
});

describe('cranking dip and cold idle handling', () => {
  it('does not flag a normal startup crank voltage dip as a bad battery once alternator charges', () => {
    const t0 = 1_700_000_000_000;
    const samples: TelemetrySample[] = Array.from({ length: 40 }, (_, i) => ({
      timestamp: t0 + i * 1000,
      timeFormatted: '',
      rpm: i < 2 ? 600 : 1800,
      speedMph: i < 5 ? 0 : 35,
      throttlePosPct: 12,
      engineLoadPct: 30,
      coolantTempF: 190,
      stftBank1Pct: 0,
      ltftBank1Pct: 0,
      o2Bank1Sensor1Volts: 0.5,
      o2Bank1Sensor2Volts: 0.6,
      // First two samples capture cranking dip (10.6V, 11.9V), then steady 14.1V charging
      batteryVoltage: i === 0 ? 10.6 : i === 1 ? 11.9 : 14.1,
      mafGramsSec: 5,
      mapKpa: 35,
      intakeAirTempF: 70,
      timingAdvanceDeg: 10,
    }));
    const rec: DriveRecord = {
      id: 'crank_test',
      startTime: t0,
      endTime: t0 + 39_000,
      dateFormatted: 'd',
      durationFormatted: '0m 39s',
      vehicle: { vin: '', year: '2004', make: 'Honda', model: 'Civic' },
      sampleCount: samples.length,
      stats: {
        peakRpm: 1800,
        topSpeedMph: 35,
        maxCoolantF: 190,
        avgBatteryVolts: 13.9,
        minBatteryVolts: 10.6,
        maxBatteryVolts: 14.1,
        keyOffBatteryVolts: 12.5,
        crankMinVolts: 10.6,
        avgEngineLoadPct: 30,
      },
      dtcCount: 0,
      dtcs: [],
      samples,
    };
    const a = analyzeDriveTelemetry(rec);
    expect(a.kpiStatus.battery).toBe('ok');
    expect(a.sensorStatus.batteryVoltage).toBe('ok');
    expect(titles(a)).toMatch(/Healthy charging profile/);
    expect(a.findings.find(f => f.category === 'Electrical')?.detail).toMatch(/Key-off 12\.5 V/);
  });

  it('does not flag cold fast-idle or missing-coolant startup samples as irregular warm idle', () => {
    const t0 = 1_700_000_000_000;
    const samples: TelemetrySample[] = Array.from({ length: 30 }, (_, i) => ({
      timestamp: t0 + i * 1000,
      timeFormatted: '',
      // Cold fast idle at 1350 RPM while coolant is 0 (unpolled) then 110–150°F
      rpm: 1350,
      speedMph: 0,
      throttlePosPct: 12,
      engineLoadPct: 25,
      coolantTempF: i < 5 ? 0 : 110 + i * 1.5,
      stftBank1Pct: 0,
      ltftBank1Pct: 0,
      o2Bank1Sensor1Volts: 0.5,
      o2Bank1Sensor2Volts: 0.5,
      batteryVoltage: 14.1,
      mafGramsSec: 4,
      mapKpa: 32,
      intakeAirTempF: 60,
      timingAdvanceDeg: 10,
    }));
    const rec: DriveRecord = {
      id: 'cold_idle',
      startTime: t0,
      endTime: t0 + 29_000,
      dateFormatted: 'd',
      durationFormatted: '0m 29s',
      vehicle: { vin: '', year: '2004', make: 'Honda', model: 'Civic' },
      sampleCount: samples.length,
      stats: { peakRpm: 1350, topSpeedMph: 0, maxCoolantF: 155, avgBatteryVolts: 14.1, avgEngineLoadPct: 25 },
      dtcCount: 0,
      dtcs: [],
      samples,
    };
    const a = analyzeDriveTelemetry(rec);
    expect(a.sensorStatus.rpm).toBe('ok');
    expect(titles(a)).not.toMatch(/Irregular warm idle/i);
  });

  it('clears earlier idle wobble once recent warm idle stabilizes', () => {
    const t0 = 1_700_000_000_000;
    const samples: TelemetrySample[] = Array.from({ length: 50 }, (_, i) => ({
      timestamp: t0 + i * 1000,
      timeFormatted: '',
      // First 20s warm idle wobbles, last 25s warm idle is rock steady at 710 RPM
      rpm: i < 25 ? (i % 2 === 0 ? 550 : 980) : 710 + (i % 3) * 5,
      speedMph: 0,
      throttlePosPct: 12,
      engineLoadPct: 20,
      coolantTempF: 192,
      stftBank1Pct: 0,
      ltftBank1Pct: 0,
      o2Bank1Sensor1Volts: 0.5,
      o2Bank1Sensor2Volts: 0.5,
      batteryVoltage: 14.1,
      mafGramsSec: 3,
      mapKpa: 30,
      intakeAirTempF: 75,
      timingAdvanceDeg: 10,
    }));
    const rec: DriveRecord = {
      id: 'clearing_idle',
      startTime: t0,
      endTime: t0 + 49_000,
      dateFormatted: 'd',
      durationFormatted: '0m 49s',
      vehicle: { vin: '', year: '2004', make: 'Honda', model: 'Civic' },
      sampleCount: samples.length,
      stats: { peakRpm: 980, topSpeedMph: 0, maxCoolantF: 192, avgBatteryVolts: 14.1, avgEngineLoadPct: 20 },
      dtcCount: 0,
      dtcs: [],
      samples,
    };
    const a = analyzeDriveTelemetry(rec);
    expect(a.sensorStatus.rpm).toBe('ok');
    expect(titles(a)).toMatch(/Steady warm idle/i);
  });
});
