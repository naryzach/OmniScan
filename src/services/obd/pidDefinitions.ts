import { VehicleTelemetry } from '../../types/obd';

export type PidCategory = 'Engine' | 'Fuel' | 'Air' | 'Electrical' | 'Exhaust' | 'Status';

export interface PidDefinition {
  mode: string;
  pid: string;
  name: string;
  /** Short label for tight spaces such as gauges and tiles. */
  short: string;
  unit: string;
  category: PidCategory;
  /** Number of data bytes the ECU must return for the value to be valid. */
  bytes: number;
  /** How often the live poller asks for it: fast every cycle, normal in rotation, slow now and then. */
  tier: 'fast' | 'normal' | 'slow';
  min?: number;
  max?: number;
  /** Named VehicleTelemetry field this PID feeds, if any. */
  field?: keyof VehicleTelemetry;
  decode: (b: number[]) => number | string;
}

const f1 = (n: number) => Number(n.toFixed(1));
const cToF = (c: number) => Math.round((c * 9) / 5 + 32);
const u16 = (b: number[]) => (b[0] << 8) | b[1];
const s16 = (b: number[]) => {
  const v = u16(b);
  return v > 0x7fff ? v - 0x10000 : v;
};
const pct = (b: number[]) => Math.round((b[0] * 100) / 255);
const trim = (b: number[]) => f1(((b[0] - 128) * 100) / 128);

function def(
  pid: string,
  name: string,
  short: string,
  unit: string,
  category: PidCategory,
  bytes: number,
  tier: PidDefinition['tier'],
  decode: PidDefinition['decode'],
  extra: Partial<Pick<PidDefinition, 'min' | 'max' | 'field'>> = {}
): [string, PidDefinition] {
  return [`01${pid}`, { mode: '01', pid, name, short, unit, category, bytes, tier, decode, ...extra }];
}

export const PID_DEFINITIONS: Record<string, PidDefinition> = Object.fromEntries([
  // --- Fast: refreshed every polling cycle -------------------------------------------------
  def('0C', 'Engine RPM', 'RPM', 'RPM', 'Engine', 2, 'fast', b => Math.round(u16(b) / 4), { min: 0, max: 8000, field: 'rpm' }),
  def('0D', 'Vehicle Speed', 'Speed', 'MPH', 'Engine', 1, 'fast', b => Math.round(b[0] * 0.621371), { min: 0, max: 160, field: 'speedMph' }),
  def('11', 'Throttle Position', 'Throttle', '%', 'Air', 1, 'fast', pct, { min: 0, max: 100, field: 'throttlePosPct' }),
  def('04', 'Calculated Engine Load', 'Load', '%', 'Engine', 1, 'fast', pct, { min: 0, max: 100, field: 'engineLoadPct' }),

  // --- Normal: rotated through ------------------------------------------------------------
  def('06', 'Short Term Fuel Trim (Bank 1)', 'STFT B1', '%', 'Fuel', 1, 'normal', trim, { min: -100, max: 99.2, field: 'stftBank1Pct' }),
  def('07', 'Long Term Fuel Trim (Bank 1)', 'LTFT B1', '%', 'Fuel', 1, 'normal', trim, { min: -100, max: 99.2, field: 'ltftBank1Pct' }),
  def('08', 'Short Term Fuel Trim (Bank 2)', 'STFT B2', '%', 'Fuel', 1, 'normal', trim, { min: -100, max: 99.2, field: 'stftBank2Pct' }),
  def('09', 'Long Term Fuel Trim (Bank 2)', 'LTFT B2', '%', 'Fuel', 1, 'normal', trim, { min: -100, max: 99.2, field: 'ltftBank2Pct' }),
  def('0A', 'Fuel Pressure', 'Fuel PSI', 'PSI', 'Fuel', 1, 'normal', b => Math.round(b[0] * 3 * 0.145038), { min: 0, max: 110, field: 'fuelPressurePsi' }),
  def('0B', 'Intake Manifold Pressure (MAP)', 'MAP', 'kPa', 'Air', 1, 'normal', b => b[0], { min: 0, max: 255, field: 'mapKpa' }),
  def('0E', 'Timing Advance', 'Timing', '°', 'Engine', 1, 'normal', b => f1(b[0] / 2 - 64), { min: -64, max: 64, field: 'timingAdvanceDeg' }),
  def('10', 'Mass Air Flow (MAF)', 'MAF', 'g/s', 'Air', 2, 'normal', b => Number((u16(b) / 100).toFixed(2)), { min: 0, max: 655, field: 'mafGramsSec' }),
  def('14', 'O2 Sensor B1S1 (Upstream)', 'O2 B1S1', 'V', 'Exhaust', 1, 'normal', b => Number((b[0] / 200).toFixed(3)), { min: 0, max: 1.2, field: 'o2Bank1Sensor1Volts' }),
  def('15', 'O2 Sensor B1S2 (Downstream)', 'O2 B1S2', 'V', 'Exhaust', 1, 'normal', b => Number((b[0] / 200).toFixed(3)), { min: 0, max: 1.2, field: 'o2Bank1Sensor2Volts' }),
  def('23', 'Fuel Rail Pressure (Gauge)', 'Rail PSI', 'PSI', 'Fuel', 2, 'normal', b => Math.round(u16(b) * 10 * 0.145038), { min: 0, max: 10000 }),
  def('2C', 'Commanded EGR', 'EGR', '%', 'Exhaust', 1, 'normal', pct, { min: 0, max: 100 }),
  def('2D', 'EGR Error', 'EGR Err', '%', 'Exhaust', 1, 'normal', trim, { min: -100, max: 99.2 }),
  def('2E', 'Commanded EVAP Purge', 'EVAP', '%', 'Fuel', 1, 'normal', pct, { min: 0, max: 100 }),
  def('3C', 'Catalyst Temp B1S1', 'Cat B1S1', '°F', 'Exhaust', 2, 'normal', b => cToF(u16(b) / 10 - 40), { min: -40, max: 1800 }),
  def('3D', 'Catalyst Temp B2S1', 'Cat B2S1', '°F', 'Exhaust', 2, 'normal', b => cToF(u16(b) / 10 - 40), { min: -40, max: 1800 }),
  def('3E', 'Catalyst Temp B1S2', 'Cat B1S2', '°F', 'Exhaust', 2, 'normal', b => cToF(u16(b) / 10 - 40), { min: -40, max: 1800 }),
  def('3F', 'Catalyst Temp B2S2', 'Cat B2S2', '°F', 'Exhaust', 2, 'normal', b => cToF(u16(b) / 10 - 40), { min: -40, max: 1800 }),
  def('43', 'Absolute Load', 'Abs Load', '%', 'Engine', 2, 'normal', b => Math.round((u16(b) * 100) / 255), { min: 0, max: 100 }),
  def('44', 'Commanded Air/Fuel (Lambda)', 'Lambda', 'λ', 'Fuel', 2, 'normal', b => Number(((u16(b) * 2) / 65536).toFixed(3)), { min: 0, max: 2 }),
  def('45', 'Relative Throttle Position', 'Rel Thr', '%', 'Air', 1, 'normal', pct, { min: 0, max: 100 }),
  def('47', 'Absolute Throttle Position B', 'Thr B', '%', 'Air', 1, 'normal', pct, { min: 0, max: 100 }),
  def('49', 'Accelerator Pedal D', 'Pedal D', '%', 'Air', 1, 'normal', pct, { min: 0, max: 100 }),
  def('4A', 'Accelerator Pedal E', 'Pedal E', '%', 'Air', 1, 'normal', pct, { min: 0, max: 100 }),
  def('4C', 'Commanded Throttle Actuator', 'Thr Cmd', '%', 'Air', 1, 'normal', pct, { min: 0, max: 100 }),
  def('5A', 'Relative Accelerator Pedal', 'Rel Pedal', '%', 'Air', 1, 'normal', pct, { min: 0, max: 100 }),
  def('5E', 'Engine Fuel Rate', 'Fuel Rate', 'gal/h', 'Fuel', 2, 'normal', b => Number(((u16(b) / 20) * 0.264172).toFixed(2)), { min: 0, max: 50 }),
  def('61', "Driver's Demand Torque", 'Demand Tq', '%', 'Engine', 1, 'normal', b => b[0] - 125, { min: -125, max: 130 }),
  def('62', 'Actual Engine Torque', 'Actual Tq', '%', 'Engine', 1, 'normal', b => b[0] - 125, { min: -125, max: 130 }),

  // --- Slow: values that barely move -------------------------------------------------------
  def('05', 'Engine Coolant Temp', 'Coolant', '°F', 'Engine', 1, 'normal', b => cToF(b[0] - 40), { min: -40, max: 300, field: 'coolantTempF' }),
  def('0F', 'Intake Air Temperature', 'Intake', '°F', 'Air', 1, 'normal', b => cToF(b[0] - 40), { min: -40, max: 215, field: 'intakeAirTempF' }),
  def('1F', 'Run Time Since Engine Start', 'Run Time', 's', 'Status', 2, 'slow', b => u16(b), { field: 'engineRunTimeSec' }),
  def('21', 'Distance with Check Engine Light On', 'Dist MIL', 'mi', 'Status', 2, 'slow', b => Math.round(u16(b) * 0.621371), { field: 'distanceWithMILMiles' }),
  def('2F', 'Fuel Tank Level', 'Fuel Level', '%', 'Fuel', 1, 'slow', pct, { min: 0, max: 100, field: 'fuelLevelPct' }),
  def('30', 'Warm-ups Since Codes Cleared', 'Warm-ups', '', 'Status', 1, 'slow', b => b[0]),
  def('31', 'Distance Since Codes Cleared', 'Dist Clr', 'mi', 'Status', 2, 'slow', b => Math.round(u16(b) * 0.621371), { field: 'distanceSinceClearMiles' }),
  def('32', 'EVAP System Vapor Pressure', 'EVAP kPa', 'Pa', 'Fuel', 2, 'slow', b => Math.round(s16(b) / 4), { min: -8192, max: 8191 }),
  def('33', 'Barometric Pressure', 'Baro', 'kPa', 'Air', 1, 'slow', b => b[0], { field: 'baroPressureKpa' }),
  def('42', 'Control Module Voltage', 'ECU Volts', 'V', 'Electrical', 2, 'slow', b => Number((u16(b) / 1000).toFixed(2)), { min: 9, max: 16 }),
  def('46', 'Ambient Air Temperature', 'Ambient', '°F', 'Air', 1, 'slow', b => cToF(b[0] - 40), { field: 'ambientAirTempF' }),
  def('4D', 'Time Run with MIL On', 'MIL Time', 'min', 'Status', 2, 'slow', b => u16(b)),
  def('4E', 'Time Since Codes Cleared', 'Clr Time', 'min', 'Status', 2, 'slow', b => u16(b)),
  def('5C', 'Engine Oil Temperature', 'Oil Temp', '°F', 'Engine', 1, 'normal', b => cToF(b[0] - 40), { field: 'oilTempF' }),
]);

export const ALL_PID_CODES = Object.keys(PID_DEFINITIONS);

/** Applies one decoded PID value to a telemetry object (returns a patch). */
export function telemetryPatchForPid(pid: string, value: number): Partial<VehicleTelemetry> {
  const field = PID_DEFINITIONS[pid]?.field;
  return field ? ({ [field]: value } as Partial<VehicleTelemetry>) : {};
}
