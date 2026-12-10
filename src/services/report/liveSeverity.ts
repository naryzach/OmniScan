/** Is a reading fine, worth watching, or wrong? Shared by the Drive tab, Data, History and the notification. */
import type { DriveRecord, TelemetrySample } from '../storage/sessionStorage';
import { analyzeDriveTelemetry, DriveTelemetryAnalysis, SeverityLevel } from './driveAnalytics';
import { VehicleBaseline } from './vehicleBaseline';

export const worstLevel = (...levels: (SeverityLevel | undefined)[]): SeverityLevel =>
  levels.includes('alert') ? 'alert' : levels.includes('warn') ? 'warn' : 'ok';

export function coolantLevel(f: number, baseline?: VehicleBaseline): SeverityLevel {
  if (f >= (baseline?.coolant.alertF ?? 235)) return 'alert';
  return f >= (baseline?.coolant.warnF ?? 220) ? 'warn' : 'ok';
}

export function batteryLevel(volts: number, running: boolean, baseline?: VehicleBaseline): SeverityLevel {
  if (volts <= 0) return 'ok';
  // with the engine off only the battery itself can be judged
  if (!running) return volts < 11.4 ? 'alert' : volts < 11.8 ? 'warn' : 'ok';
  const b = baseline?.battery;
  if (volts < (b?.runningAlertMinV ?? 12.4) || volts > (b?.runningAlertMaxV ?? 15.5)) return 'alert';
  return volts < (b?.runningWarnMinV ?? 13.0) || volts > (b?.runningWarnMaxV ?? 15.0) ? 'warn' : 'ok';
}

/**
 * A live sensor: its value right now, or what the analysis of the drive so far found about it
 * (a trend such as drifting fuel trim, or coolant that dropped on the highway), whichever is worse.
 */
export function sensorLevel(
  key: keyof TelemetrySample | undefined,
  value: number | undefined,
  analysis: DriveTelemetryAnalysis | null,
  running: boolean
): SeverityLevel {
  if (value === undefined || !key) return 'ok';
  const trend = analysis?.sensorStatus[key];
  if (key === 'coolantTempF') return worstLevel(coolantLevel(value, analysis?.baseline), trend);
  if (key === 'batteryVoltage') return worstLevel(batteryLevel(value, running, analysis?.baseline), trend);
  return trend ?? 'ok';
}

export interface DriveIssue {
  label: string;
  level: SeverityLevel;
}

/** The few things about a saved drive worth seeing in a list, most serious first. */
export function driveIssues(record: DriveRecord): DriveIssue[] {
  const issues: DriveIssue[] = [];
  const codes = Array.from(new Set((record.dtcs ?? []).map(d => d.code)));
  const named = codes.length > 1 ? `${codes[0]} +${codes.length - 1}`
    : codes[0] ?? (record.dtcCount > 0 ? `${record.dtcCount} code${record.dtcCount === 1 ? '' : 's'}` : '');
  if (record.milActive === true) issues.push({ label: named ? `Check engine ${named}` : 'Check engine', level: 'alert' });
  else if (named) issues.push({ label: named, level: 'warn' });

  if (record.samples.length >= 2) {
    const a = analyzeDriveTelemetry(record);
    const max = record.stats.maxCoolantF;
    if (a.kpiStatus.coolant !== 'ok') {
      issues.push({ label: max >= a.baseline.coolant.warnF ? `Coolant hot ${Math.round(max)}°F` : 'Coolant ran cool', level: a.kpiStatus.coolant });
    }
    if (a.kpiStatus.battery !== 'ok') {
      const b = a.baseline.battery;
      const minV = a.metrics.runningBattMin;
      const maxV = a.metrics.runningBattMax;
      let added = false;
      if (maxV !== null && maxV > b.runningWarnMaxV) {
        issues.push({ label: `Battery ${maxV.toFixed(1)} V`, level: maxV > b.runningAlertMaxV ? 'alert' : 'warn' });
        added = true;
      }
      if (minV !== null && minV < b.runningWarnMinV) {
        issues.push({ label: `Battery ${minV.toFixed(1)} V`, level: minV < b.runningAlertMinV ? 'alert' : 'warn' });
        added = true;
      }
      if (!added && record.stats.crankMinVolts !== undefined && record.stats.crankMinVolts < 9.6) {
        issues.push({ label: `Crank ${record.stats.crankMinVolts.toFixed(1)} V`, level: 'warn' });
        added = true;
      }
      if (!added && record.stats.keyOffBatteryVolts !== undefined && record.stats.keyOffBatteryVolts < 11.8) {
        issues.push({ label: `Key-off ${record.stats.keyOffBatteryVolts.toFixed(1)} V`, level: 'warn' });
        added = true;
      }
      if (!added) {
        const volts = minV ?? record.stats.minBatteryVolts ?? record.stats.avgBatteryVolts;
        issues.push({ label: volts ? `Battery ${volts.toFixed(1)} V` : 'Charging', level: a.kpiStatus.battery });
      }
    }
    const trim = worstLevel(a.sensorStatus.ltftBank1Pct, a.sensorStatus.stftBank1Pct);
    if (trim !== 'ok') issues.push({ label: 'Fuel trim', level: trim });
    if (a.kpiStatus.rpm === 'alert') issues.push({ label: 'Redline RPM', level: 'alert' });
  }
  return issues.sort((x, y) => Number(y.level === 'alert') - Number(x.level === 'alert'));
}
