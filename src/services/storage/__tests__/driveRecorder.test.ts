import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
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
});
