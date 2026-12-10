import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { ObdSnapshot, obd } from '../state/obdController';
import { PID_DEFINITIONS } from '../services/obd/pidDefinitions';
import { DriveTelemetryAnalysis, FindingCategory, SeverityLevel, TelemetryFinding } from '../services/report/driveAnalytics';
import { batteryLevel, coolantLevel, sensorLevel } from '../services/report/liveSeverity';
import { getVehicleBaseline } from '../services/report/vehicleBaseline';
import { ANALYSIS_KEY, sensorValue } from '../ui/sensorChoices';
import { formatPid, isPidStale } from '../ui/format';
import { cn } from '../utils/cn';
import type { TelemetrySample } from '../services/storage/sessionStorage';

interface Warning {
  id: string;
  level: Exclude<SeverityLevel, 'ok'>;
  /** Short one-line explanation on top */
  title: string;
  /** Trigger/peak + current live numbers on one lower line */
  numbers?: string;
}

const SAMPLE_TO_CATEGORY: Partial<Record<keyof TelemetrySample, FindingCategory>> = {
  coolantTempF: 'Cooling',
  batteryVoltage: 'Electrical',
  stftBank1Pct: 'Fuel System',
  ltftBank1Pct: 'Fuel System',
  rpm: 'Engine Speed',
  engineLoadPct: 'Engine Load',
  intakeAirTempF: 'Air Intake',
  mapKpa: 'Intake Vacuum',
};

function findingFor(analysis: DriveTelemetryAnalysis | null, category?: FindingCategory): TelemetryFinding | undefined {
  if (!analysis || !category) return undefined;
  return analysis.findings.find(f => f.severity !== 'ok' && f.category === category);
}

/** Splits "Elevated coolant temperature (216 °F peak)" into { text: "Elevated coolant temperature", metric: "216 °F peak" }. */
function splitFindingTitle(raw?: string): { text?: string; metric?: string } {
  if (!raw) return {};
  const m = raw.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  if (!m) return { text: raw.trim() };
  return { text: m[1].trim(), metric: m[2].trim() };
}

/** Everything that looks wrong right now: one-line explanation on top, numbers on one line below. */
export const DriveWarnings: React.FC<{ s: ObdSnapshot; analysis: DriveTelemetryAnalysis | null; now: number }> = ({ s, analysis, now }) => {
  const warnings: Warning[] = [];
  const awake = s.link === 'ready' && (s.vehicleState === 'running' || s.vehicleState === 'ignition_on');
  const running = s.vehicleState === 'running';
  const baseline = analysis?.baseline ?? getVehicleBaseline(s.vehicle);
  const driveSnap = obd.getCurrentDriveSnapshot();

  // 1. Check Engine Light / Trouble Codes
  const uniqueDtcs = Array.from(new Map(s.dtcs.map(d => [d.code, d])).values());
  if (uniqueDtcs.length || s.telemetry.milActive) {
    const first = uniqueDtcs[0];
    const codesList = uniqueDtcs.map(d => d.code).join(', ');
    const title = s.telemetry.milActive
      ? 'Check engine light on'
      : first?.description || `Trouble code${uniqueDtcs.length === 1 ? '' : 's'}`;
    const numbers = [
      codesList,
      s.telemetry.milActive && first?.description ? first.description : '',
      !s.telemetry.milActive && uniqueDtcs.length > 1 ? `${uniqueDtcs.length} codes` : '',
    ].filter(Boolean).join(' · ') || 'MIL ON';
    warnings.push({
      id: 'dtc',
      level: s.telemetry.milActive ? 'alert' : 'warn',
      title,
      numbers,
    });
  }

  // 2. Sensor warnings (deduplicated when STFT + LTFT share a single Fuel finding)
  const seenCategories = new Set<string>();
  for (const [code, key] of Object.entries(ANALYSIS_KEY)) {
    if (!key) continue;
    const value = sensorValue(s, code);
    if (value === undefined || (code === '0142' ? s.link !== 'ready' : !awake || isPidStale(code, s.pidTimes[code], now))) continue;
    const level = sensorLevel(key, value, analysis, running);
    if (level === 'ok') continue;

    const def = PID_DEFINITIONS[code];
    const liveVal = `${formatPid(def, value)}${def.unit === '°F' ? '°F' : def.unit ? ` ${def.unit}` : ''}`;
    const category = SAMPLE_TO_CATEGORY[key];
    const matched = findingFor(analysis, category);
    const { text: cleanTitle, metric: triggerMetric } = splitFindingTitle(matched?.title);

    // Combine STFT + LTFT into one clean fuel-trim warning
    if (key === 'stftBank1Pct' || key === 'ltftBank1Pct') {
      if (seenCategories.has('Fuel')) continue;
      seenCategories.add('Fuel');
      const stft = sensorValue(s, '0106');
      const ltft = sensorValue(s, '0107');
      const fmt = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)}%`;
      const nowParts = [
        stft !== undefined ? `ST ${fmt(stft)}` : '',
        ltft !== undefined ? `LT ${fmt(ltft)}` : '',
      ].filter(Boolean).join(' / ');
      const parts = [
        triggerMetric,
        nowParts ? `Now ${nowParts}` : `Now ${liveVal}`,
      ].filter(Boolean);
      warnings.push({
        id: 'fuel_trim',
        level,
        title: cleanTitle ?? (value > 0 ? 'Lean fuel trim' : 'Rich fuel trim'),
        numbers: parts.join(' · '),
      });
      continue;
    }

    if (key === 'coolantTempF') {
      const liveSev = coolantLevel(value, baseline);
      const peakF = driveSnap?.stats.maxCoolantF;
      const peakLabel = triggerMetric
        ?? (peakF && peakF > Math.round(value) ? `Peak ${Math.round(peakF)}°F` : undefined);
      const parts = [
        peakLabel,
        `Now ${Math.round(value)}°F`,
        `Normal ≤${baseline.coolant.normalMaxF}°F`,
      ].filter(Boolean);
      warnings.push({
        id: code,
        level,
        title: cleanTitle ?? (liveSev === 'alert' ? 'Overheating coolant' : 'High coolant temp'),
        numbers: parts.join(' · '),
      });
      continue;
    }

    if (key === 'batteryVoltage') {
      const liveSev = batteryLevel(value, running, baseline);
      const high = value > baseline.battery.runningWarnMaxV;
      const fallbackTitle = !running
        ? 'Low battery voltage'
        : high
        ? 'Overcharging voltage'
        : liveSev === 'alert'
        ? 'Charging fault'
        : 'Low charging voltage';
      const parts = [
        triggerMetric,
        `Now ${value.toFixed(1)} V`,
        running
          ? `Normal ${baseline.battery.runningWarnMinV.toFixed(1)}–${baseline.battery.runningWarnMaxV.toFixed(1)} V`
          : 'Normal ≥11.8 V',
      ].filter(Boolean);
      warnings.push({
        id: code,
        level,
        title: cleanTitle ?? fallbackTitle,
        numbers: parts.join(' · '),
      });
      continue;
    }

    warnings.push({
      id: code,
      level,
      title: cleanTitle ?? `${def.name} out of range`,
      numbers: [triggerMetric, `Now ${liveVal}`].filter(Boolean).join(' · '),
    });
  }

  warnings.sort((a, b) => Number(b.level === 'alert') - Number(a.level === 'alert'));

  if (!warnings.length) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 text-center">
        <CheckCircle2 className={cn('h-12 w-12', awake ? 'text-ok' : 'text-faint')} />
        <span className="text-lg font-semibold text-ink">{awake ? 'No warnings' : 'Nothing to check yet'}</span>
      </div>
    );
  }

  return (
    <ul aria-label="Warnings" className="min-h-0 flex-1 space-y-2 overflow-y-auto pb-2">
      {warnings.map(w => (
        <li key={w.id} className={cn('rounded-2xl border-2 px-4 py-2.5', w.level === 'alert' ? 'border-bad bg-bad/15' : 'border-warn bg-warn/15')}>
          <div className="truncate text-base font-semibold leading-snug text-ink">{w.title}</div>
          {w.numbers && (
            <div className={cn('truncate text-sm font-medium tabular-nums', w.level === 'alert' ? 'text-bad' : 'text-warn')}>
              {w.numbers}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
};
