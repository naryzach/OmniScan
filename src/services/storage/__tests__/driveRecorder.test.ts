import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { analyzeDriveTelemetry } from '../../report/driveAnalytics';
import { DriveRecorder } from '../../../state/driveRecorder';
import { DTC, VehicleProfile, VehicleTelemetry } from '../../../types/obd';

describe('DriveRecorder', () => {
  let recorder: DriveRecorder;

  const mockVehicle: VehicleProfile = {
    vin: '1HGCR2F83HA123456',
    make: 'Honda',
    model: 'Accord',
    year: '2017',
    protocol: 'ISO 15765-4 (CAN 11/500)',
  };

  const baseTelemetry: VehicleTelemetry = {
    rpm: 2500,
    speedMph: 45,
    coolantTempF: 195,
    throttlePosPct: 20,
    engineLoadPct: 35,
    stftBank1Pct: 1,
    ltftBank1Pct: 2,
    o2Bank1Sensor1Volts: 0.65,
    o2Bank1Sensor2Volts: 0.7,
    batteryVoltage: 14.2,
    mafGramsSec: 12.5,
    mapKpa: 40,
    intakeAirTempF: 75,
    ambientAirTempF: 70,
    timingAdvanceDeg: 15,
    fuelLevelPct: 80,
    fuelPressurePsi: 45,
    baroPressureKpa: 101,
    distanceWithMILMiles: 120,
    distanceSinceClearMiles: 340,
    engineRunTimeSec: 600,
    milActive: false,
  };

  const mockDtcs: DTC[] = [
    {
      code: 'P0420',
      description: 'Catalyst System Efficiency Below Threshold (Bank 1)',
      type: 'confirmed',
      severity: 'moderate',
    },
    {
      code: 'P0171',
      description: 'System Too Lean (Bank 1)',
      type: 'pending',
      severity: 'moderate',
    },
  ];

  beforeEach(() => {
    vi.useFakeTimers();
    recorder = new DriveRecorder();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('captures DTC codes and CEL status on drive snapshot and end', () => {
    recorder.begin();

    for (let i = 0; i < 6; i++) {
      vi.advanceTimersByTime(400);
      const tel = {
        ...baseTelemetry,
        rpm: 2000 + i * 100,
        milActive: i >= 3, // MIL turns on halfway through
      };
      recorder.sample(tel);
    }

    const record = recorder.snapshot(
      mockVehicle,
      mockDtcs,
      15,
      { ...baseTelemetry, milActive: true },
      [],
      null
    );

    expect(record).not.toBeNull();
    expect(record?.dtcCount).toBe(2);
    expect(record?.dtcs).toHaveLength(2);
    expect(record?.dtcs?.[0].code).toBe('P0420');
    expect(record?.dtcs?.[1].code).toBe('P0171');
    expect(record?.milActive).toBe(true);
    expect(record?.distanceWithMILMiles).toBe(120);
    expect(record?.distanceSinceClearMiles).toBe(340);
  });

  it('preserves backwards compatibility when numeric dtcCount is passed without guessing MIL', () => {
    recorder.begin();
    for (let i = 0; i < 6; i++) {
      vi.advanceTimersByTime(400);
      recorder.sample(baseTelemetry);
    }

    const record = recorder.snapshot(mockVehicle, 3, 10);
    expect(record).not.toBeNull();
    expect(record?.dtcCount).toBe(3);
    expect(record?.dtcs).toBeUndefined();
    expect(record?.milActive).toBeUndefined(); // do not guess MIL status when not provided
  });

  it('keeps milActive false when DTCs exist but ECU reports MIL is off', () => {
    recorder.begin();
    for (let i = 0; i < 6; i++) {
      vi.advanceTimersByTime(400);
      recorder.sample(baseTelemetry); // milActive is false
    }

    const record = recorder.snapshot(
      mockVehicle,
      mockDtcs, // 2 DTCs present
      10,
      { ...baseTelemetry, milActive: false } // ECU reports MIL is OFF (e.g. pending codes)
    );
    expect(record).not.toBeNull();
    expect(record?.dtcCount).toBe(2);
    expect(record?.milActive).toBe(false); // DTCs present does NOT mean MIL is on!
    expect(record?.stats.distanceMiles).toBeGreaterThan(0);
  });

  it('retains mid-drive pending DTCs captured via recordDtcs even if cleared by end of drive', () => {
    recorder.begin();
    for (let i = 0; i < 6; i++) {
      vi.advanceTimersByTime(400);
      recorder.sample(baseTelemetry);
    }

    // Periodic check mid-drive catches a pending misfire
    recorder.recordDtcs([
      { code: 'P0302', description: 'Cylinder 2 Misfire Detected', type: 'pending', severity: 'moderate' },
    ]);

    // End-of-drive scan sees only P0420
    const record = recorder.snapshot(
      mockVehicle,
      [mockDtcs[0]],
      12,
      { ...baseTelemetry, milActive: true }
    );

    expect(record?.dtcCount).toBe(2);
    expect(record?.dtcs?.map(d => d.code)).toContain('P0302');
    expect(record?.dtcs?.map(d => d.code)).toContain('P0420');

    // Explicit clear removes prior seen DTCs
    recorder.clearRecordedDtcs();
    const afterClear = recorder.snapshot(mockVehicle, [], 14, baseTelemetry);
    expect(afterClear?.dtcCount).toBe(0);
    expect(afterClear?.dtcs).toHaveLength(0);
  });

  it('ignores normal stops, starts, and integer-mph quantization blips, and counts a single hard stop once', () => {
    recorder.begin();
    // Normal smooth acceleration 0 -> 30 mph over 6 s (5 mph/s) with realistic integer jumps
    const smoothSpeeds = [0, 0, 3, 5, 6, 9, 11, 12, 15, 17, 18, 21, 23, 25, 27, 29, 30, 30, 27, 25, 23, 21, 18, 16, 14, 11, 9, 6, 4, 2, 0];
    for (const v of smoothSpeeds) {
      vi.advanceTimersByTime(400);
      recorder.sample({ ...baseTelemetry, speedMph: v });
    }
    const smoothRec = recorder.snapshot(mockVehicle, [], 10, baseTelemetry);
    expect(smoothRec?.stats.hardBrakingCount).toBe(0);
    expect(smoothRec?.stats.rapidAccelCount).toBe(0);

    // One sustained hard stop: 45 -> 5 mph over 3.2 s (~12.5 mph/s) should count ONCE, not per-sample
    vi.advanceTimersByTime(6000);
    const hardStopSpeeds = [45, 45, 45, 40, 34, 28, 22, 16, 10, 5, 0];
    for (const v of hardStopSpeeds) {
      vi.advanceTimersByTime(400);
      recorder.sample({ ...baseTelemetry, speedMph: v });
    }
    const afterHardStop = recorder.snapshot(mockVehicle, [], 20, baseTelemetry);
    expect(afterHardStop?.stats.hardBrakingCount).toBe(1);
    expect(afterHardStop?.stats.rapidAccelCount).toBe(0);

    // One sustained rapid acceleration: 10 -> 42 mph over 2.8 s (~11.4 mph/s) should count ONCE
    vi.advanceTimersByTime(6000);
    const hardLaunchSpeeds = [10, 10, 10, 14, 19, 24, 29, 34, 38, 42];
    for (const v of hardLaunchSpeeds) {
      vi.advanceTimersByTime(400);
      recorder.sample({ ...baseTelemetry, speedMph: v });
    }
    const afterLaunch = recorder.snapshot(mockVehicle, [], 30, baseTelemetry);
    expect(afterLaunch?.stats.hardBrakingCount).toBe(1);
    expect(afterLaunch?.stats.rapidAccelCount).toBe(1);
  });

  it('shows a long drive with the stops counted while driving, though its saved samples are thinned', () => {
    recorder.begin();
    // 100 minutes, one hard stop every five
    for (let t = 0; t < 6_000_000; t += 500) {
      const at = (t % 300_000) / 1000;
      const speed = at < 10 ? 40 : at < 14 ? Math.max(0, 40 - (at - 10) * 11) : at < 40 ? 0 : Math.min(40, (at - 40) * 3);
      vi.advanceTimersByTime(500);
      recorder.sample({ ...baseTelemetry, speedMph: Math.round(speed) });
    }
    const full = recorder.snapshot(mockVehicle, [], 1, baseTelemetry)!;
    const step = full.samples.length / 1800;
    const thinned = { ...full, samples: Array.from({ length: 1800 }, (_, i) => full.samples[Math.floor(i * step)]) };

    expect(full.stats.hardBrakingCount).toBe(20);
    expect(analyzeDriveTelemetry(thinned).metrics.hardStops).toBe(20);
    // a drive counted the first way, too sparse to recount, keeps what it has rather than showing none
    expect(analyzeDriveTelemetry({ ...thinned, stats: { ...thinned.stats, eventRule: undefined } }).metrics.hardStops).toBe(20);
  });

  it('recounts an older drive that was counted the first way', () => {
    recorder.begin();
    for (let i = 0; i < 40; i++) {
      vi.advanceTimersByTime(500);
      recorder.sample({ ...baseTelemetry, speedMph: 30 });
    }
    const old = recorder.snapshot(mockVehicle, [], 1, baseTelemetry)!;
    old.stats = { ...old.stats, eventRule: undefined, hardBrakingCount: 33, rapidAccelCount: 35 };

    expect(analyzeDriveTelemetry(old).metrics).toMatchObject({ hardStops: 0, rapidAccels: 0 });
  });

  it('notes the resting voltage before the start and the dip just after it', () => {
    recorder.begin(12.34);
    // the first seconds: the voltage sags, then the alternator takes over
    for (const v of [9.8, 10.4, 12.9, 13.9, 14.1]) {
      vi.advanceTimersByTime(2000);
      recorder.sample({ ...baseTelemetry, batteryVoltage: v });
    }
    vi.advanceTimersByTime(20_000);
    recorder.sample({ ...baseTelemetry, batteryVoltage: 11.9 }); // a later dip is not the crank
    const record = recorder.snapshot(mockVehicle, [], 1, baseTelemetry)!;

    expect(record.stats.keyOffBatteryVolts).toBe(12.3);
    expect(record.stats.crankMinVolts).toBe(9.8);
  });

  it('takes a resting voltage later if none was known at the start, and ignores a healthy start', () => {
    recorder.begin();
    recorder.noteKeyOffVoltage(12.6);
    recorder.noteKeyOffVoltage(11.9); // the first one stands
    for (const v of [13.8, 14.1, 14.0, 14.2, 14.1]) {
      vi.advanceTimersByTime(500);
      recorder.sample({ ...baseTelemetry, batteryVoltage: v });
    }
    const record = recorder.snapshot(mockVehicle, [], 1, baseTelemetry)!;

    expect(record.stats.keyOffBatteryVolts).toBe(12.6);
    expect(record.stats.crankMinVolts).toBeUndefined();
  });

  it('keeps averages right on a drive longer than the samples it holds', () => {
    recorder.begin();
    for (let i = 0; i < 40_000; i++) { // over four hours
      vi.advanceTimersByTime(400);
      recorder.sample(baseTelemetry);
    }
    const record = recorder.snapshot(mockVehicle, [], 1, baseTelemetry)!;

    expect(record.stats.avgEngineLoadPct).toBe(35);
    expect(record.stats.avgThrottlePosPct).toBe(20);
    expect(record.stats.avgCoolantF).toBe(195);
  });

  it('averages coolant over the samples that have it', () => {
    recorder.begin();
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(400);
      recorder.sample({ ...baseTelemetry, coolantTempF: i < 5 ? 0 : 190 }); // not read yet at first
    }
    expect(recorder.snapshot(mockVehicle, [], 1, baseTelemetry)?.stats.avgCoolantF).toBe(190);
  });

  it('ends a drive at its last reading, not when the wait for the car ran out', () => {
    recorder.begin();
    for (let i = 0; i < 150; i++) {
      vi.advanceTimersByTime(400);
      recorder.sample(baseTelemetry);
    }
    const last = Date.now();
    vi.advanceTimersByTime(60_000); // the adapter link never came back
    const record = recorder.snapshot(mockVehicle, [], 1, baseTelemetry)!;

    expect(record.endTime).toBe(last);
    expect(record.durationFormatted).toBe('1m 0s');
  });
});
