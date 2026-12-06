import { describe, it, expect } from 'vitest';
import { analyzeDriveTelemetry, generateDriveDataPdf } from '../driveDataPdfGenerator';
import { getVehicleBaseline } from '../vehicleBaseline';
import { DriveRecord, TelemetrySample } from '../../storage/sessionStorage';

function makeSample(i: number, overrides: Partial<TelemetrySample> = {}): TelemetrySample {
  const baseTs = 1794360707000 + i * 1000;
  return {
    timestamp: baseTs,
    timeFormatted: `5:${String(31 + Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')} PM`,
    rpm: 800 + (i % 40) * 90,
    speedMph: i < 10 ? 0 : Math.min(68, (i - 10) * 1.4),
    throttlePosPct: 12 + (i % 30) * 2,
    engineLoadPct: 22 + (i % 25) * 2.5,
    coolantTempF: Math.min(204, 150 + i * 0.8),
    stftBank1Pct: ((i % 7) - 3) * 0.8,
    ltftBank1Pct: -1.6,
    o2Bank1Sensor1Volts: 0.45 + (i % 5) * 0.08,
    batteryVoltage: 14.1 + (i % 3) * 0.05,
    mafGramsSec: 0,
    mapKpa: 32 + (i % 20) * 3,
    intakeAirTempF: 72 + (i % 10),
    timingAdvanceDeg: 14 + (i % 8),
    ...overrides,
  };
}

describe('vehicleBaseline tuning', () => {
  it('tunes 2004 Honda Civic for ELD smart charging, MAP speed-density, and D17 cooling bounds', () => {
    const baseline = getVehicleBaseline({
      vin: '2HGES15524H123456',
      year: '2004',
      make: 'Honda',
      model: 'Civic',
      protocol: 'ISO 9141-2',
    });

    expect(baseline.smartCharging).toBe('honda_eld');
    expect(baseline.airflowType).toBe('map');
    expect(baseline.isLegacyBus).toBe(true);
    expect(baseline.battery.runningWarnMinV).toBeLessThanOrEqual(12.3);
    expect(baseline.coolant.warnF).toBe(212);
    expect(baseline.profileLabel).toContain('Honda ELD');
    expect(baseline.profileLabel).toContain('MAP');
  });

  it('tunes modern European turbo vehicles for higher thermostat ceiling and boost MAP range', () => {
    const baseline = getVehicleBaseline({
      vin: 'WBA8E9G50JNU00001',
      year: '2018',
      make: 'BMW',
      model: '330i',
      engine: '2.0L Turbo 4-Cyl',
      protocol: 'ISO 15765-4 (CAN)',
    });

    expect(baseline.aspiration).toBe('turbo');
    expect(baseline.smartCharging).toBe('euro_ibs');
    expect(baseline.coolant.normalMaxF).toBe(218);
    expect(baseline.coolant.warnF).toBeGreaterThanOrEqual(224);
    expect(baseline.map.maxNormalKpa).toBeGreaterThanOrEqual(250);
  });
});

describe('driveDataPdfGenerator & DTC root-cause correlation', () => {
  const baseRecord: DriveRecord = {
    id: 'rec_data_test',
    schemaVersion: 2,
    startTime: 1794360707000,
    endTime: 1794360707000 + 80 * 1000,
    dateFormatted: '11/10/2026, 5:31:47 PM',
    durationFormatted: '1m 20s',
    vehicle: {
      vin: '2HGES15524H123456',
      year: '2004',
      make: 'Honda',
      model: 'Civic',
      protocol: 'ISO 9141-2',
    },
    sampleCount: 80,
    stats: {
      peakRpm: 4310,
      topSpeedMph: 68,
      maxCoolantF: 204,
      minCoolantF: 150,
      avgCoolantF: 185,
      avgBatteryVolts: 14.15,
      minBatteryVolts: 14.1,
      maxBatteryVolts: 14.2,
      avgEngineLoadPct: 48,
      maxEngineLoadPct: 82,
      distanceMiles: 0.94,
      driveTimeSeconds: 70,
      idleTimeSeconds: 10,
      hardBrakingCount: 1,
      rapidAccelCount: 2,
    },
    dtcCount: 2,
    milActive: true,
    dtcs: [
      {
        code: 'P0420',
        description: 'Catalyst System Efficiency Below Threshold (Bank 1)',
        type: 'confirmed',
        severity: 'moderate',
      },
      {
        code: 'P0420',
        description: 'Catalyst System Efficiency Below Threshold (Bank 1)',
        type: 'pending',
        severity: 'moderate',
      },
    ],
    samples: Array.from({ length: 80 }, (_, i) => makeSample(i)),
  };

  it('generates multi-page PDF with tuned baseline, graph annotations, DTC correlation, explained checkpoints, and impression', () => {
    const analysis = analyzeDriveTelemetry(baseRecord);

    // Deduplicated P0420 with both confirmed + pending types
    expect(analysis.codeCorrelations.length).toBe(1);
    expect(analysis.codeCorrelations[0].code).toBe('P0420');
    expect(analysis.codeCorrelations[0].types).toEqual(['confirmed', 'pending']);
    expect(analysis.codeCorrelations[0].evidence.some(e => e.status === 'rules_out')).toBe(true);

    // Checkpoints carry explicit human-readable reasons
    expect(analysis.checkpoints[0].primaryReason).toContain('Drive Start');
    expect(analysis.checkpoints.some(c => c.reasons.includes('Peak RPM'))).toBe(true);
    expect(analysis.checkpoints.some(c => c.reasons.includes('Top Speed'))).toBe(true);
    expect(analysis.checkpoints.some(c => c.reasons.some(r => r.startsWith('Warm-Up')))).toBe(true);

    // Graph annotations populated
    expect(analysis.chartAnnotations.rpmSpeed.length).toBeGreaterThanOrEqual(2);
    expect(analysis.chartAnnotations.thermalElectrical.some(a => a.label.startsWith('Warm-up'))).toBe(true);

    const doc = generateDriveDataPdf(baseRecord);
    const pdf = doc.output();

    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(2);
    expect(pdf).toContain('TUNED BASELINE:');
    expect(pdf).toContain('TROUBLE CODE ROOT-CAUSE & TELEMETRY CORRELATION');
    expect(pdf).toContain('RULES OUT');
    expect(pdf).toContain('Event / Why Shown');
    expect(pdf).toContain('Color Key:');
    expect(pdf).toContain('Key Event / Peak');
    expect(pdf).toContain('Drive Start');
    expect(pdf).toContain('Peak RPM');
    expect(pdf).toContain('DRIVE IMPRESSION & VEHICLE HEALTH SUMMARY');
    expect(pdf).toContain('INTAKE MAP \\(kPa\\)');
    expect(pdf).toContain('P0420');
  });

  it('distinguishes P0171 vacuum leak (worse at idle) vs fuel starvation (worse at cruise)', () => {
    // Vacuum leak signature: +18% at idle, +2% at cruise
    const vacLeakSamples = Array.from({ length: 40 }, (_, i) =>
      makeSample(i, {
        coolantTempF: 192,
        speedMph: i < 20 ? 0 : 45,
        rpm: i < 20 ? 750 : 2400,
        stftBank1Pct: i < 20 ? 8 : 0,
        ltftBank1Pct: i < 20 ? 10 : 2,
        mapKpa: i < 20 ? 48 : 55,
      })
    );
    const vacAnalysis = analyzeDriveTelemetry({
      ...baseRecord,
      dtcs: [{ code: 'P0171', description: 'System Too Lean (Bank 1)', type: 'confirmed', severity: 'moderate' }],
      samples: vacLeakSamples,
    });
    expect(vacAnalysis.codeCorrelations[0].likelyRootCause.toLowerCase()).toContain('vacuum leak');

    // Fuel delivery / load starvation signature: +1% at idle, +17% at cruise
    const fuelStarveSamples = Array.from({ length: 40 }, (_, i) =>
      makeSample(i, {
        coolantTempF: 192,
        speedMph: i < 20 ? 0 : 55,
        rpm: i < 20 ? 750 : 2800,
        stftBank1Pct: i < 20 ? 1 : 9,
        ltftBank1Pct: i < 20 ? 0 : 8,
      })
    );
    const starveAnalysis = analyzeDriveTelemetry({
      ...baseRecord,
      dtcs: [{ code: 'P0171', description: 'System Too Lean (Bank 1)', type: 'confirmed', severity: 'moderate' }],
      samples: fuelStarveSamples,
    });
    expect(starveAnalysis.codeCorrelations[0].likelyRootCause.toLowerCase()).toContain('fuel delivery');
  });

  it('confirms P0420 catalyst degradation directly when downstream O2S2 swings widely', () => {
    const oscillatingO2Samples = Array.from({ length: 40 }, (_, i) =>
      makeSample(i, {
        coolantTempF: 195,
        rpm: 2100,
        speedMph: 45,
        stftBank1Pct: 0.5,
        ltftBank1Pct: -0.8,
        o2Bank1Sensor1Volts: i % 2 === 0 ? 0.15 : 0.85,
        o2Bank1Sensor2Volts: i % 2 === 0 ? 0.18 : 0.82,
      })
    );
    const analysis = analyzeDriveTelemetry({
      ...baseRecord,
      dtcs: [{ code: 'P0420', description: 'Catalyst Efficiency', type: 'confirmed', severity: 'moderate' }],
      samples: oscillatingO2Samples,
    });

    expect(analysis.codeCorrelations[0].evidence.some(e => e.status === 'supports' && e.text.includes('O2S2'))).toBe(true);
    expect(analysis.codeCorrelations[0].likelyRootCause.toLowerCase()).toContain('degraded catalytic converter');
  });

  it('respects Honda ELD smart charging (12.5V cruise is normal on Honda Civic)', () => {
    const eldSamples = Array.from({ length: 40 }, (_, i) =>
      makeSample(i, {
        rpm: i < 10 ? 710 : 2200,
        mapKpa: i < 10 ? 29 : 48,
        coolantTempF: 192,
        batteryVoltage: i >= 15 && i <= 25 ? 12.5 : 14.1,
      })
    );
    const analysis = analyzeDriveTelemetry({
      ...baseRecord,
      dtcCount: 0,
      milActive: false,
      dtcs: [],
      stats: { ...baseRecord.stats, avgBatteryVolts: 13.7, minBatteryVolts: 12.5 },
      samples: eldSamples,
    });

    expect(analysis.kpiStatus.battery).toBe('ok');
    expect(analysis.overall).toBe('healthy');
  });

  it('detects overheating, low charging voltage, lean fuel trims, and high RPM spikes', () => {
    const troubledSamples = Array.from({ length: 40 }, (_, i) =>
      makeSample(i, {
        rpm: i === 20 ? 6900 : 2200,
        coolantTempF: i >= 30 ? 229 : 198,
        batteryVoltage: i === 25 ? 11.6 : 12.1,
        stftBank1Pct: 8.5,
        ltftBank1Pct: 16.2,
      })
    );
    const troubledRecord: DriveRecord = {
      ...baseRecord,
      dtcCount: 0,
      milActive: false,
      dtcs: [],
      stats: {
        ...baseRecord.stats,
        peakRpm: 6900,
        maxCoolantF: 229,
        avgBatteryVolts: 12.08,
        minBatteryVolts: 11.6,
      },
      samples: troubledSamples,
    };

    const analysis = analyzeDriveTelemetry(troubledRecord);
    expect(analysis.overall).toBe('action');
    expect(analysis.kpiStatus.coolant).toBe('alert');
    expect(analysis.kpiStatus.battery).toBe('alert');
    expect(analysis.kpiStatus.rpm).toBe('alert');
    expect(analysis.chartStatus.thermalElectrical).toBe('alert');
    expect(analysis.chartStatus.fuelAirflow).toBe('alert');

    const pdf = generateDriveDataPdf(troubledRecord).output();
    expect(pdf).toContain('ACTION NEEDED');
    expect(pdf).toContain('ALERT');
    expect(pdf).toContain('Overheating detected');
  });

  it('auto-selects MAF airflow chart when MAF data is present', () => {
    const mafRecord: DriveRecord = {
      ...baseRecord,
      samples: Array.from({ length: 40 }, (_, i) => makeSample(i, { mafGramsSec: 5.5 + i * 0.4 })),
    };

    const doc = generateDriveDataPdf(mafRecord);
    const pdf = doc.output();

    expect(pdf).toContain('MAF AIRFLOW \\(g/s\\)');
  });

  it('handles drives with zero telemetry samples gracefully', () => {
    const emptyRecord: DriveRecord = {
      ...baseRecord,
      sampleCount: 0,
      samples: [],
      dtcs: [],
      dtcCount: 0,
      milActive: false,
    };

    const doc = generateDriveDataPdf(emptyRecord);
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
    expect(doc.output().length).toBeGreaterThan(1000);
  });
});
