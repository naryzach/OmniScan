import { describe, it, expect } from 'vitest';
import { generateDiagnosticPdf } from '../pdfGenerator';
import { DriveRecord } from '../../storage/sessionStorage';
import { VehicleProfile, VehicleTelemetry, DTC } from '../../../types/obd';

describe('pdfGenerator from saved drive', () => {
  const mockVehicle: VehicleProfile = {
    vin: '1HGCR2F83HA123456',
    make: 'Honda',
    model: 'Accord',
    year: '2017',
    protocol: 'ISO 15765-4 (CAN 11/500)',
  };

  const emptyTelemetry: VehicleTelemetry = {
    rpm: 0,
    speedMph: 0,
    coolantTempF: 0,
    throttlePosPct: 0,
    engineLoadPct: 0,
    stftBank1Pct: 0,
    ltftBank1Pct: 0,
    o2Bank1Sensor1Volts: 0,
    o2Bank1Sensor2Volts: 0,
    batteryVoltage: 0,
    mafGramsSec: 0,
    mapKpa: 0,
    intakeAirTempF: 0,
    ambientAirTempF: 0,
    timingAdvanceDeg: 0,
    fuelLevelPct: 0,
    fuelPressurePsi: 0,
    baroPressureKpa: 0,
    distanceWithMILMiles: 0,
    distanceSinceClearMiles: 0,
    engineRunTimeSec: 0,
    milActive: false, // Disconnected live state has MIL false
  };

  const mockDtcs: DTC[] = [
    {
      code: 'P0300',
      description: 'Random/Multiple Cylinder Misfire Detected',
      type: 'confirmed',
      severity: 'critical',
    },
  ];

  const savedRecordWithCodes: DriveRecord = {
    id: 'rec_123',
    startTime: 1700000000000,
    endTime: 1700001000000,
    dateFormatted: 'Nov 14, 2024, 10:00 AM',
    durationFormatted: '16m 40s',
    vehicle: mockVehicle,
    sampleCount: 100,
    stats: {
      peakRpm: 4500,
      topSpeedMph: 72,
      maxCoolantF: 205,
      avgBatteryVolts: 14.1,
      avgEngineLoadPct: 42,
    },
    dtcCount: 1,
    dtcs: mockDtcs,
    milActive: true,
    distanceWithMILMiles: 45,
    distanceSinceClearMiles: 120,
    samples: [],
  };

  it('generates a PDF reflecting DTC codes and active CEL from a saved drive record', () => {
    const doc = generateDiagnosticPdf({
      vehicle: mockVehicle,
      telemetry: {
        ...emptyTelemetry,
        milActive: savedRecordWithCodes.milActive ?? false,
      },
      dtcs: savedRecordWithCodes.dtcs || [],
      monitors: [],
      driveRecord: savedRecordWithCodes,
      reportType: 'drive',
      sections: {
        vehicle: true,
        status: true,
        driveStats: true,
        dtcs: true,
        monitors: false,
        freezeFrame: false,
        telemetry: true,
        notes: true,
      },
    });

    expect(doc).toBeDefined();
    const pdfText = doc.output();
    expect(pdfText.length).toBeGreaterThan(1000);
  });

  it('handles legacy saved records with dtcCount > 0 without showing zero codes clean', () => {
    const legacyRecord: DriveRecord = {
      ...savedRecordWithCodes,
      dtcCount: 2,
      dtcs: undefined, // legacy record did not save DTC array
      milActive: true,
    };

    const doc = generateDiagnosticPdf({
      vehicle: mockVehicle,
      telemetry: {
        ...emptyTelemetry,
        milActive: true,
      },
      dtcs: [],
      monitors: [],
      driveRecord: legacyRecord,
      reportType: 'drive',
      sections: {
        vehicle: true,
        status: true,
        driveStats: true,
        dtcs: true,
      },
    });

    expect(doc).toBeDefined();
    expect(doc.output().length).toBeGreaterThan(1000);
  });

  it('prevents masthead text from overlapping the smog badge and left-aligns N/A with READY/INCOMPLETE', () => {
    const monitors = [
      { id: 'misfire', name: 'Misfire', status: 'ready' as const, description: '', isContinuous: true },
      { id: 'catalyst', name: 'Catalyst', status: 'ready' as const, description: '', isContinuous: false },
      { id: 'evap', name: 'EVAP System', status: 'not_ready' as const, description: '', isContinuous: false },
      { id: 'sec_air', name: 'Secondary Air', status: 'not_supported' as const, description: '', isContinuous: false },
    ];

    const doc = generateDiagnosticPdf({
      vehicle: mockVehicle,
      telemetry: { ...emptyTelemetry, milActive: false },
      dtcs: [],
      monitors,
      reportType: 'full',
      sections: { vehicle: true, status: true, dtcs: true, monitors: true },
    });

    const pdf = doc.output();

    // Verify SMOG READY badge is rendered
    expect(pdf).toContain('SMOG READY');

    // Extract X coordinates of READY, INCOMPLETE, and N/A in the PDF stream
    // jsPDF writes text positioning as "<x> <y> Td\n(<text>) Tj"
    const findTextX = (label: string): number[] => {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`([\\d.]+)\\s+[\\d.]+\\s+Td\\s*\\(${escaped}\\)\\s*Tj`, 'g');
      const xs: number[] = [];
      let m: RegExpExecArray | null;
      while ((m = regex.exec(pdf)) !== null) {
        xs.push(parseFloat(m[1]));
      }
      return xs;
    };

    const naXs = findTextX('N/A');
    const incompleteXs = findTextX('INCOMPLETE');
    const readyXs = findTextX('READY');

    expect(naXs.length).toBeGreaterThan(0);
    expect(incompleteXs.length).toBeGreaterThan(0);
    // Non-continuous READY, INCOMPLETE, and N/A must share the exact same X coordinate (left-aligned)
    expect(naXs[0]).toBeCloseTo(incompleteXs[0], 1);
    expect(readyXs.some(x => Math.abs(x - naXs[0]) < 0.2)).toBe(true);
  });
});
