import { VehicleTelemetry, DTC, FreezeFrameData, ReadinessMonitor, Mode06Item, VehicleProfile } from '../../types/obd';
import { getDtcInfo } from '../../data/dtcDatabase';

export interface SimulationScenario {
  id: string;
  name: string;
  vehicle: VehicleProfile;
  description: string;
  initialDtcs: DTC[];
  freezeFrame: FreezeFrameData;
  monitors: ReadinessMonitor[];
  mode06: Mode06Item[];
  baseTelemetry: Partial<VehicleTelemetry>;
}

export const SIMULATION_SCENARIOS: SimulationScenario[] = [
  {
    id: 'f150-lean-misfire',
    name: '2018 Ford F-150 5.0L V8 (Vacuum Leak & Cylinder 1 Misfire)',
    vehicle: {
      vin: '1FTFW1E85JFC19284',
      year: '2018',
      make: 'Ford',
      model: 'F-150 SuperCrew',
      engine: '5.0L Ti-VCT V8 Coyote',
      trim: 'Lariat 4WD',
      transmission: '10-Speed Automatic (10R80)',
      protocol: 'ISO 15765-4 CAN (11-bit, 500 kbaud)'
    },
    description: 'Cracked PCV breather elbow causing Bank 1 lean code (P0171) combined with an ignition coil failure on Cylinder 1 (P0301). Shakes at idle with high fuel trims.',
    initialDtcs: [
      {
        code: 'P0171',
        type: 'confirmed',
        description: 'System Too Lean (Bank 1)',
        severity: 'moderate',
        freezeFrameAvailable: true,
        details: getDtcInfo('P0171')
      },
      {
        code: 'P0301',
        type: 'confirmed',
        description: 'Cylinder 1 Misfire Detected',
        severity: 'critical',
        freezeFrameAvailable: true,
        details: getDtcInfo('P0301')
      },
      {
        code: 'P0300',
        type: 'pending',
        description: 'Random / Multiple Cylinder Misfire Detected',
        severity: 'critical',
        freezeFrameAvailable: false,
        details: getDtcInfo('P0300')
      }
    ],
    freezeFrame: {
      dtc: 'P0171',
      timestamp: '2026-11-08 14:22:18',
      rpm: 742,
      speed: 0,
      coolantTempF: 198,
      engineLoadPct: 22,
      stftBank1Pct: 18.8,
      ltftBank1Pct: 21.1,
      throttlePosPct: 13.5,
      fuelPressurePsi: 58,
      intakeTempF: 86
    },
    monitors: [
      { id: 'misfire', name: 'Misfire Monitoring', status: 'not_ready', description: 'Checks for combustion misfires', isContinuous: true },
      { id: 'fuel', name: 'Fuel System Status', status: 'ready', description: 'Monitors fuel closed loop adaptation', isContinuous: true },
      { id: 'comp', name: 'Comprehensive Component', status: 'ready', description: 'Checks sensors, solenoids, circuits', isContinuous: true },
      { id: 'catalyst', name: 'Catalyst Efficiency', status: 'ready', description: 'Measures catalytic converter oxygen storage', isContinuous: false },
      { id: 'evap', name: 'EVAP System Leak', status: 'ready', description: 'Checks vapor fuel tank seal', isContinuous: false },
      { id: 'o2', name: 'Oxygen Sensor Monitor', status: 'ready', description: 'Verifies O2 sensor response times', isContinuous: false },
      { id: 'o2_heater', name: 'O2 Sensor Heater', status: 'ready', description: 'Tests internal heating elements', isContinuous: false },
      { id: 'egr', name: 'EGR / VVT System', status: 'ready', description: 'Variable cam timing & EGR monitor', isContinuous: false }
    ],
    mode06: [
      { id: 'mis-cyl1', name: 'Cylinder 1 Misfire Rate', cylinder: 1, component: 'Ignition / Spark', currentValue: 142, maxLimit: 25, unit: 'events/1k revs', status: 'fail' },
      { id: 'mis-cyl2', name: 'Cylinder 2 Misfire Rate', cylinder: 2, component: 'Ignition / Spark', currentValue: 0, maxLimit: 25, unit: 'events/1k revs', status: 'pass' },
      { id: 'mis-cyl3', name: 'Cylinder 3 Misfire Rate', cylinder: 3, component: 'Ignition / Spark', currentValue: 2, maxLimit: 25, unit: 'events/1k revs', status: 'pass' },
      { id: 'mis-cyl4', name: 'Cylinder 4 Misfire Rate', cylinder: 4, component: 'Ignition / Spark', currentValue: 0, maxLimit: 25, unit: 'events/1k revs', status: 'pass' },
      { id: 'mis-cyl5', name: 'Cylinder 5 Misfire Rate', cylinder: 5, component: 'Ignition / Spark', currentValue: 1, maxLimit: 25, unit: 'events/1k revs', status: 'pass' },
      { id: 'mis-cyl6', name: 'Cylinder 6 Misfire Rate', cylinder: 6, component: 'Ignition / Spark', currentValue: 0, maxLimit: 25, unit: 'events/1k revs', status: 'pass' },
      { id: 'mis-cyl7', name: 'Cylinder 7 Misfire Rate', cylinder: 7, component: 'Ignition / Spark', currentValue: 0, maxLimit: 25, unit: 'events/1k revs', status: 'pass' },
      { id: 'mis-cyl8', name: 'Cylinder 8 Misfire Rate', cylinder: 8, component: 'Ignition / Spark', currentValue: 0, maxLimit: 25, unit: 'events/1k revs', status: 'pass' },
      { id: 'cat-b1', name: 'Catalyst Bank 1 Storage Ratio', component: 'Catalytic Converter', currentValue: 0.38, maxLimit: 0.70, unit: 'ratio', status: 'pass' },
      { id: 'evap-bleed', name: 'EVAP 0.020" Leak Test Flow', component: 'Purge / Vent Solenoid', currentValue: 0.008, maxLimit: 0.020, unit: 'in', status: 'pass' }
    ],
    baseTelemetry: {
      rpm: 760,
      speedMph: 0,
      coolantTempF: 198,
      engineLoadPct: 24,
      batteryVoltage: 14.1,
      throttlePosPct: 14,
      stftBank1Pct: 18.2,
      ltftBank1Pct: 20.8,
      stftBank2Pct: 1.5,
      ltftBank2Pct: 2.2,
      intakeAirTempF: 88,
      ambientAirTempF: 72,
      oilTempF: 205,
      mafGramsSec: 4.8,
      mapKpa: 39,
      timingAdvanceDeg: 12.5,
      fuelLevelPct: 62,
      fuelPressurePsi: 58,
      o2Bank1Sensor1Volts: 0.18,
      o2Bank1Sensor2Volts: 0.65,
      baroPressureKpa: 101,
      distanceWithMILMiles: 48,
      distanceSinceClearMiles: 340,
      engineRunTimeSec: 480,
      milActive: true
    }
  },

  {
    id: 'subaru-cat-evap',
    name: '2016 Subaru Outback 2.5i (Catalyst Inefficient & EVAP Small Leak)',
    vehicle: {
      vin: '4S4BSANC8G3284910',
      year: '2016',
      make: 'Subaru',
      model: 'Outback 2.5i Limited',
      engine: '2.5L FB25 Boxer 4-Cyl',
      trim: 'Limited AWD',
      transmission: 'Lineartronic CVT',
      protocol: 'ISO 15765-4 CAN (11-bit, 500 kbaud)'
    },
    description: 'P0420 catalytic converter substrate degradation and loose gas cap / hairline vapor line causing P0442. Vehicle drives normally but cannot pass smog check.',
    initialDtcs: [
      {
        code: 'P0420',
        type: 'confirmed',
        description: 'Catalyst System Efficiency Below Threshold (Bank 1)',
        severity: 'moderate',
        freezeFrameAvailable: true,
        details: getDtcInfo('P0420')
      },
      {
        code: 'P0442',
        type: 'pending',
        description: 'EVAP System Leak Detected (Small Leak)',
        severity: 'minor',
        freezeFrameAvailable: true,
        details: getDtcInfo('P0442')
      }
    ],
    freezeFrame: {
      dtc: 'P0420',
      timestamp: '2026-11-07 18:05:42',
      rpm: 2150,
      speed: 62,
      coolantTempF: 194,
      engineLoadPct: 38,
      stftBank1Pct: -1.2,
      ltftBank1Pct: 3.1,
      throttlePosPct: 24.0,
      fuelPressurePsi: 45,
      intakeTempF: 75
    },
    monitors: [
      { id: 'misfire', name: 'Misfire Monitoring', status: 'ready', description: 'Checks for combustion misfires', isContinuous: true },
      { id: 'fuel', name: 'Fuel System Status', status: 'ready', description: 'Monitors fuel closed loop adaptation', isContinuous: true },
      { id: 'comp', name: 'Comprehensive Component', status: 'ready', description: 'Checks sensors, solenoids, circuits', isContinuous: true },
      { id: 'catalyst', name: 'Catalyst Efficiency', status: 'not_ready', description: 'Measures catalytic converter oxygen storage', isContinuous: false },
      { id: 'evap', name: 'EVAP System Leak', status: 'not_ready', description: 'Checks vapor fuel tank seal', isContinuous: false },
      { id: 'o2', name: 'Oxygen Sensor Monitor', status: 'ready', description: 'Verifies O2 sensor response times', isContinuous: false },
      { id: 'o2_heater', name: 'O2 Sensor Heater', status: 'ready', description: 'Tests internal heating elements', isContinuous: false },
      { id: 'egr', name: 'EGR / VVT System', status: 'ready', description: 'Variable cam timing & EGR monitor', isContinuous: false }
    ],
    mode06: [
      { id: 'mis-all', name: 'Total Engine Misfire Rate', component: 'Ignition / Spark', currentValue: 0, maxLimit: 25, unit: 'events/1k revs', status: 'pass' },
      { id: 'cat-eff', name: 'Bank 1 Catalyst Storage Capacity', component: 'Catalytic Converter', currentValue: 0.88, maxLimit: 0.65, unit: 'ratio', status: 'fail' },
      { id: 'evap-040', name: 'EVAP 0.040" Orifice Pressure Decay', component: 'Fuel Tank / Canister', currentValue: 1.45, maxLimit: 0.95, unit: 'kPa/s', status: 'fail' }
    ],
    baseTelemetry: {
      rpm: 650,
      speedMph: 0,
      coolantTempF: 194,
      engineLoadPct: 18,
      batteryVoltage: 13.9,
      throttlePosPct: 12,
      stftBank1Pct: -0.8,
      ltftBank1Pct: 2.5,
      intakeAirTempF: 78,
      ambientAirTempF: 68,
      oilTempF: 196,
      mafGramsSec: 2.6,
      mapKpa: 31,
      timingAdvanceDeg: 14.0,
      fuelLevelPct: 45,
      fuelPressurePsi: 48,
      o2Bank1Sensor1Volts: 0.65,
      o2Bank1Sensor2Volts: 0.62,
      baroPressureKpa: 101,
      distanceWithMILMiles: 112,
      distanceSinceClearMiles: 820,
      engineRunTimeSec: 920,
      milActive: true
    }
  },

  {
    id: 'honda-accord-healthy',
    name: '2022 Honda Accord 2.0T Touring (Perfect Health)',
    vehicle: {
      vin: '1HGCV2F97NA019283',
      year: '2022',
      make: 'Honda',
      model: 'Accord Touring 2.0T',
      engine: '2.0L Turbocharged DOHC VTEC K20C4',
      trim: 'Touring Sedan',
      transmission: '10-Speed Automatic',
      protocol: 'ISO 15765-4 CAN (11-bit, 500 kbaud)'
    },
    description: 'Vehicle in peak condition. 0 Diagnostic Trouble Codes, 100% of readiness monitors set to Ready, alternator at 14.2V, fuel trims tight within ±2%.',
    initialDtcs: [],
    freezeFrame: {
      dtc: 'None',
      timestamp: 'N/A',
      rpm: 0,
      speed: 0,
      coolantTempF: 0,
      engineLoadPct: 0,
      stftBank1Pct: 0,
      ltftBank1Pct: 0,
      throttlePosPct: 0
    },
    monitors: [
      { id: 'misfire', name: 'Misfire Monitoring', status: 'ready', description: 'Checks for combustion misfires', isContinuous: true },
      { id: 'fuel', name: 'Fuel System Status', status: 'ready', description: 'Monitors fuel closed loop adaptation', isContinuous: true },
      { id: 'comp', name: 'Comprehensive Component', status: 'ready', description: 'Checks sensors, solenoids, circuits', isContinuous: true },
      { id: 'catalyst', name: 'Catalyst Efficiency', status: 'ready', description: 'Measures catalytic converter oxygen storage', isContinuous: false },
      { id: 'evap', name: 'EVAP System Leak', status: 'ready', description: 'Checks vapor fuel tank seal', isContinuous: false },
      { id: 'o2', name: 'Oxygen Sensor Monitor', status: 'ready', description: 'Verifies O2 sensor response times', isContinuous: false },
      { id: 'o2_heater', name: 'O2 Sensor Heater', status: 'ready', description: 'Tests internal heating elements', isContinuous: false },
      { id: 'egr', name: 'EGR / VVT System', status: 'ready', description: 'Variable cam timing & EGR monitor', isContinuous: false }
    ],
    mode06: [
      { id: 'mis-cyl1', name: 'Cylinder 1 Misfires', cylinder: 1, component: 'Ignition / Spark', currentValue: 0, maxLimit: 25, unit: 'events/1k revs', status: 'pass' },
      { id: 'mis-cyl2', name: 'Cylinder 2 Misfires', cylinder: 2, component: 'Ignition / Spark', currentValue: 0, maxLimit: 25, unit: 'events/1k revs', status: 'pass' },
      { id: 'mis-cyl3', name: 'Cylinder 3 Misfires', cylinder: 3, component: 'Ignition / Spark', currentValue: 0, maxLimit: 25, unit: 'events/1k revs', status: 'pass' },
      { id: 'mis-cyl4', name: 'Cylinder 4 Misfires', cylinder: 4, component: 'Ignition / Spark', currentValue: 0, maxLimit: 25, unit: 'events/1k revs', status: 'pass' },
      { id: 'cat-b1', name: 'Catalyst Conversion Ratio', component: 'Catalytic Converter', currentValue: 0.12, maxLimit: 0.65, unit: 'ratio', status: 'pass' },
      { id: 'evap-flow', name: 'EVAP Fine Leak Pressure Hold', component: 'Vapor System', currentValue: 0.002, maxLimit: 0.020, unit: 'in', status: 'pass' }
    ],
    baseTelemetry: {
      rpm: 720,
      speedMph: 0,
      coolantTempF: 192,
      engineLoadPct: 16,
      batteryVoltage: 14.2,
      throttlePosPct: 11,
      stftBank1Pct: 0.8,
      ltftBank1Pct: 1.2,
      intakeAirTempF: 72,
      ambientAirTempF: 68,
      oilTempF: 200,
      mafGramsSec: 2.4,
      mapKpa: 33,
      timingAdvanceDeg: 15.0,
      fuelLevelPct: 84,
      fuelPressurePsi: 550,
      o2Bank1Sensor1Volts: 0.45,
      o2Bank1Sensor2Volts: 0.72,
      baroPressureKpa: 101,
      distanceWithMILMiles: 0,
      distanceSinceClearMiles: 4820,
      engineRunTimeSec: 1240,
      milActive: false
    }
  },

  {
    id: 'silverado-throttle-trans',
    name: '2015 Chevy Silverado 1500 (Throttle Body Correlation & Transmission)',
    vehicle: {
      vin: '1GCRCREC7FZ294819',
      year: '2015',
      make: 'Chevrolet',
      model: 'Silverado 1500 LTZ',
      engine: '5.3L EcoTec3 V8 L83',
      trim: 'LTZ Crew Cab',
      transmission: '6-Speed 6L80 Automatic',
      protocol: 'ISO 15765-4 CAN (11-bit, 500 kbaud)'
    },
    description: 'P2135 electronic throttle position sensor track wear throwing truck into "Reduced Engine Power" mode, with P0700 transmission shift delay flag.',
    initialDtcs: [
      {
        code: 'P2135',
        type: 'confirmed',
        description: 'Throttle/Pedal Position Sensor/Switch A / B Voltage Correlation',
        severity: 'critical',
        freezeFrameAvailable: true,
        details: getDtcInfo('P2135')
      },
      {
        code: 'P0700',
        type: 'confirmed',
        description: 'Transmission Control System (MIL Request)',
        severity: 'moderate',
        freezeFrameAvailable: true,
        details: getDtcInfo('P0700')
      }
    ],
    freezeFrame: {
      dtc: 'P2135',
      timestamp: '2026-11-08 11:14:02',
      rpm: 1840,
      speed: 38,
      coolantTempF: 206,
      engineLoadPct: 52,
      stftBank1Pct: -2.3,
      ltftBank1Pct: 4.5,
      throttlePosPct: 32.0,
      fuelPressurePsi: 1850,
      intakeTempF: 92
    },
    monitors: [
      { id: 'misfire', name: 'Misfire Monitoring', status: 'ready', description: 'Checks for combustion misfires', isContinuous: true },
      { id: 'fuel', name: 'Fuel System Status', status: 'ready', description: 'Monitors fuel closed loop adaptation', isContinuous: true },
      { id: 'comp', name: 'Comprehensive Component', status: 'ready', description: 'Checks sensors, solenoids, circuits', isContinuous: true },
      { id: 'catalyst', name: 'Catalyst Efficiency', status: 'ready', description: 'Measures catalytic converter oxygen storage', isContinuous: false },
      { id: 'evap', name: 'EVAP System Leak', status: 'ready', description: 'Checks vapor fuel tank seal', isContinuous: false },
      { id: 'o2', name: 'Oxygen Sensor Monitor', status: 'ready', description: 'Verifies O2 sensor response times', isContinuous: false },
      { id: 'o2_heater', name: 'O2 Sensor Heater', status: 'ready', description: 'Tests internal heating elements', isContinuous: false },
      { id: 'egr', name: 'EGR / VVT System', status: 'ready', description: 'Variable cam timing & EGR monitor', isContinuous: false }
    ],
    mode06: [
      { id: 'tps-range', name: 'TPS Sensor Track 1-to-2 Correlation Delta', component: 'Electronic Throttle Body', currentValue: 0.72, maxLimit: 0.35, unit: 'V', status: 'fail' },
      { id: 'trans-slip', name: 'Torque Converter Clutch Slip RPM', component: 'Transmission 6L80', currentValue: 38, maxLimit: 60, unit: 'RPM', status: 'pass' }
    ],
    baseTelemetry: {
      rpm: 880,
      speedMph: 0,
      coolantTempF: 204,
      engineLoadPct: 29,
      batteryVoltage: 13.8,
      throttlePosPct: 15,
      stftBank1Pct: -1.5,
      ltftBank1Pct: 3.2,
      intakeAirTempF: 94,
      ambientAirTempF: 75,
      oilTempF: 215,
      mafGramsSec: 5.2,
      mapKpa: 44,
      timingAdvanceDeg: 11.0,
      fuelLevelPct: 50,
      fuelPressurePsi: 580,
      o2Bank1Sensor1Volts: 0.52,
      o2Bank1Sensor2Volts: 0.68,
      baroPressureKpa: 100,
      distanceWithMILMiles: 24,
      distanceSinceClearMiles: 195,
      engineRunTimeSec: 640,
      milActive: true
    }
  }
];

export class VehicleSimulatorEngine {
  private activeScenario: SimulationScenario;
  private currentDtcs: DTC[];
  private currentMonitors: ReadinessMonitor[];
  private currentMode06: Mode06Item[];
  private currentTelemetry: VehicleTelemetry;
  private throttleInputPct: number = 0;
  private engineRunning: boolean = true;
  private timer: any = null;
  private listeners: ((telemetry: VehicleTelemetry) => void)[] = [];

  constructor(scenarioId?: string) {
    const scenario = SIMULATION_SCENARIOS.find(s => s.id === scenarioId) || SIMULATION_SCENARIOS[0];
    this.activeScenario = scenario;
    this.currentDtcs = JSON.parse(JSON.stringify(scenario.initialDtcs));
    this.currentMonitors = JSON.parse(JSON.stringify(scenario.monitors));
    this.currentMode06 = JSON.parse(JSON.stringify(scenario.mode06));
    this.currentTelemetry = {
      rpm: 750,
      speedMph: 0,
      coolantTempF: 195,
      engineLoadPct: 20,
      batteryVoltage: 14.1,
      throttlePosPct: 12,
      stftBank1Pct: 1.0,
      ltftBank1Pct: 2.0,
      intakeAirTempF: 80,
      ambientAirTempF: 70,
      oilTempF: 205,
      mafGramsSec: 3.5,
      mapKpa: 35,
      timingAdvanceDeg: 14.0,
      fuelLevelPct: 65,
      fuelPressurePsi: 55,
      o2Bank1Sensor1Volts: 0.45,
      o2Bank1Sensor2Volts: 0.65,
      baroPressureKpa: 101,
      distanceWithMILMiles: scenario.baseTelemetry.milActive ? 35 : 0,
      distanceSinceClearMiles: 250,
      engineRunTimeSec: 300,
      milActive: scenario.baseTelemetry.milActive ?? false,
      ...scenario.baseTelemetry
    };

    this.startLoop();
  }

  public setScenario(scenarioId: string) {
    const scenario = SIMULATION_SCENARIOS.find(s => s.id === scenarioId);
    if (!scenario) return;
    this.activeScenario = scenario;
    this.currentDtcs = JSON.parse(JSON.stringify(scenario.initialDtcs));
    this.currentMonitors = JSON.parse(JSON.stringify(scenario.monitors));
    this.currentMode06 = JSON.parse(JSON.stringify(scenario.mode06));
    this.currentTelemetry = {
      ...this.currentTelemetry,
      ...scenario.baseTelemetry,
      milActive: this.currentDtcs.some(d => d.type === 'confirmed')
    };
  }

  public getScenario(): SimulationScenario {
    return this.activeScenario;
  }

  public getDtcs(): DTC[] {
    return this.currentDtcs;
  }

  public getMonitors(): ReadinessMonitor[] {
    return this.currentMonitors;
  }

  public getMode06(): Mode06Item[] {
    return this.currentMode06;
  }

  public getFreezeFrame(): FreezeFrameData {
    return this.activeScenario.freezeFrame;
  }

  public getVehicleProfile(): VehicleProfile {
    return this.activeScenario.vehicle;
  }

  public getTelemetry(): VehicleTelemetry {
    return { ...this.currentTelemetry };
  }

  public setThrottle(pct: number) {
    this.throttleInputPct = Math.max(0, Math.min(100, pct));
  }

  public toggleEngine() {
    this.engineRunning = !this.engineRunning;
  }

  public isEngineRunning(): boolean {
    return this.engineRunning;
  }

  public clearCodes(): { success: boolean; clearedCount: number } {
    const count = this.currentDtcs.length;
    this.currentDtcs = [];
    this.currentTelemetry.milActive = false;
    this.currentTelemetry.distanceWithMILMiles = 0;
    this.currentTelemetry.distanceSinceClearMiles = 0;

    // Reset non-continuous emissions monitors to "not_ready" as a real ECU does!
    this.currentMonitors = this.currentMonitors.map(m => ({
      ...m,
      status: m.isContinuous ? 'ready' : 'not_ready'
    }));

    return { success: true, clearedCount: count };
  }

  public injectFault(faultType: 'vacuum_leak' | 'misfire_cyl2' | 'loose_gas_cap') {
    if (faultType === 'vacuum_leak') {
      const p0171 = getDtcInfo('P0171');
      if (!this.currentDtcs.some(d => d.code === 'P0171')) {
        this.currentDtcs.push({
          code: 'P0171',
          type: 'confirmed',
          description: p0171.title,
          severity: 'moderate',
          details: p0171,
          freezeFrameAvailable: true
        });
        this.currentTelemetry.stftBank1Pct = 21.5;
        this.currentTelemetry.milActive = true;
      }
    } else if (faultType === 'misfire_cyl2') {
      const p0302 = getDtcInfo('P0302');
      if (!this.currentDtcs.some(d => d.code === 'P0302')) {
        this.currentDtcs.push({
          code: 'P0302',
          type: 'confirmed',
          description: 'Cylinder 2 Misfire Detected',
          severity: 'critical',
          details: p0302,
          freezeFrameAvailable: true
        });
        this.currentTelemetry.milActive = true;
      }
    } else if (faultType === 'loose_gas_cap') {
      const p0455 = getDtcInfo('P0455');
      if (!this.currentDtcs.some(d => d.code === 'P0455')) {
        this.currentDtcs.push({
          code: 'P0455',
          type: 'pending',
          description: p0455.title,
          severity: 'minor',
          details: p0455,
          freezeFrameAvailable: true
        });
      }
    }
  }

  public subscribe(cb: (telemetry: VehicleTelemetry) => void) {
    this.listeners.push(cb);
    return () => {
      this.listeners = this.listeners.filter(l => l !== cb);
    };
  }

  private startLoop() {
    this.timer = setInterval(() => {
      this.tick();
    }, 200); // 5Hz telemetry update
  }

  private tick() {
    if (!this.engineRunning) {
      this.currentTelemetry.rpm = 0;
      this.currentTelemetry.speedMph = 0;
      this.currentTelemetry.batteryVoltage = 12.4;
      this.currentTelemetry.engineLoadPct = 0;
      this.currentTelemetry.mafGramsSec = 0;
      this.notifyListeners();
      return;
    }

    // Engine running simulation dynamics
    const throttle = this.throttleInputPct;
    const baseIdleRpm = this.activeScenario.baseTelemetry.rpm || 750;
    
    // Calculate RPM based on throttle and natural variation
    const jitter = (Math.random() - 0.5) * 20;
    const targetRpm = baseIdleRpm + throttle * 48 + jitter;
    this.currentTelemetry.rpm = Math.max(650, Math.min(6500, Math.round(targetRpm)));

    // Vehicle Speed
    const targetSpeed = Math.round(throttle * 1.15);
    this.currentTelemetry.speedMph = Math.max(0, targetSpeed);

    // Throttle position
    this.currentTelemetry.throttlePosPct = Math.round(12 + (throttle * 0.82));

    // Engine Load
    this.currentTelemetry.engineLoadPct = Math.round(18 + (throttle * 0.75));

    // MAF flow
    this.currentTelemetry.mafGramsSec = Number((3.2 + (this.currentTelemetry.rpm / 600) * (1 + throttle / 50)).toFixed(2));

    // Battery voltage (14.0V - 14.3V when alternator spinning)
    this.currentTelemetry.batteryVoltage = Number((14.05 + (Math.random() * 0.25) - (throttle > 50 ? 0.1 : 0)).toFixed(2));

    // O2 Sensor Upstream oscillation (rapid cycling between 0.1V and 0.88V)
    const o2Cycle = Math.sin(Date.now() / 350) * 0.4 + 0.45 + (Math.random() * 0.05);
    this.currentTelemetry.o2Bank1Sensor1Volts = Number(Math.max(0.08, Math.min(0.92, o2Cycle)).toFixed(3));

    // Downstream O2 sensor (stays steady at ~0.65V if healthy, oscillates if P0420 cat failure)
    if (this.currentDtcs.some(d => d.code === 'P0420')) {
      // Degraded cat: downstream mirrors upstream!
      this.currentTelemetry.o2Bank1Sensor2Volts = Number((o2Cycle * 0.85 + 0.05).toFixed(3));
    } else {
      this.currentTelemetry.o2Bank1Sensor2Volts = Number((0.68 + (Math.random() - 0.5) * 0.04).toFixed(3));
    }

    // Incremental run time
    this.currentTelemetry.engineRunTimeSec += 1;

    this.notifyListeners();
  }

  private notifyListeners() {
    for (const listener of this.listeners) {
      listener({ ...this.currentTelemetry });
    }
  }

  public destroy() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
