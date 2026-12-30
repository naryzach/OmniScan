import { AdapterProfile } from '../services/obd/adapterProfiles';

export type OBDConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';
export type ConnectionMethod = 'ble' | 'serial';

export type CodeSeverity = 'critical' | 'moderate' | 'minor';

export interface DetailedDiagnosticInfo {
  code: string;
  title: string;
  category: 'Powertrain' | 'Body' | 'Chassis' | 'Network';
  subsystem: string;
  severity: CodeSeverity;
  safeToDrive: boolean;
  safeToDriveDetails: string;
  symptoms: string[];
  possibleCauses: {
    cause: string;
    probability: 'Very Common' | 'Common' | 'Less Common';
    difficultyToCheck: 'Easy' | 'Moderate' | 'Advanced';
  }[];
  diagnosticSteps: {
    step: number;
    title: string;
    instruction: string;
    expectedResult: string;
    ifFails: string;
  }[];
  repairGuide: {
    diySummary: string;
    toolsNeeded: string[];
    diyDifficulty: 1 | 2 | 3 | 4 | 5; // 1 = easy / beginner, 5 = pro mechanic
    estimatedTime: string;
    estimatedPartsCost: string;
    estimatedShopCost: string;
    riskIfIgnored: string;
    recommendedParts: string[];
  };
}

export interface DTC {
  code: string;
  type: 'confirmed' | 'pending' | 'permanent';
  description: string;
  severity: CodeSeverity;
  freezeFrameAvailable?: boolean;
  details?: DetailedDiagnosticInfo;
  /** a saved drive that did not keep the code's repair details: they were filled in from the code list */
  guideNotRecorded?: boolean;
  /** opened from the symptom guide: the car has not reported it */
  lookedUp?: boolean;
}

export interface FreezeFrameData {
  dtc: string;
  timestamp: string;
  rpm: number;
  speed: number;
  coolantTempF: number;
  engineLoadPct: number;
  stftBank1Pct: number;
  ltftBank1Pct: number;
  throttlePosPct: number;
  fuelPressurePsi?: number;
  fuelPressureKpa?: number;
  intakeTempF?: number;
}

export interface ReadinessMonitor {
  id: string;
  name: string;
  status: 'ready' | 'not_ready' | 'not_supported';
  description: string;
  isContinuous: boolean;
}

export interface Mode06Item {
  id: string;
  name: string;
  cylinder?: number;
  component: string;
  currentValue: number;
  minLimit?: number;
  maxLimit?: number;
  unit: string;
  status: 'pass' | 'fail' | 'in_progress';
}

export interface VehicleTelemetry {
  rpm: number;
  speedMph: number;
  coolantTempF: number;
  engineLoadPct: number;
  batteryVoltage: number;
  throttlePosPct: number;
  stftBank1Pct: number;
  ltftBank1Pct: number;
  stftBank2Pct?: number;
  ltftBank2Pct?: number;
  intakeAirTempF: number;
  ambientAirTempF: number;
  oilTempF?: number;
  mafGramsSec: number;
  mapKpa: number;
  timingAdvanceDeg: number;
  fuelLevelPct: number;
  fuelPressurePsi: number;
  o2Bank1Sensor1Volts: number;
  o2Bank1Sensor2Volts: number;
  baroPressureKpa: number;
  distanceWithMILMiles: number;
  distanceSinceClearMiles: number;
  engineRunTimeSec: number;
  milActive: boolean;
}

export interface VehicleProfile {
  vin: string;
  year?: string;
  make?: string;
  model?: string;
  engine?: string;
  trim?: string;
  transmission?: string;
  protocol?: string;
  adapter?: AdapterProfile;
}

export interface TerminalLog {
  id: string;
  timestamp: string;
  direction: 'tx' | 'rx' | 'system';
  message: string;
  description?: string;
}
