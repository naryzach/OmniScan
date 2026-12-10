import { ReadinessMonitor, VehicleProfile } from '../types/obd';
import type { DriveRecord } from '../services/storage/sessionStorage';
import { PID_DEFINITIONS, PidDefinition } from '../services/obd/pidDefinitions';

export function vehicleName(v: VehicleProfile): string {
  return [v.year, v.make, v.model].filter(Boolean).join(' ');
}

/** The car in as few characters as will tell it apart, such as "'04 Civic". */
export function carTag(v: VehicleProfile): string {
  const name = v.model?.split(' ')[0] || v.make || '';
  if (!name) return '';
  return v.year ? `'${v.year.slice(-2)} ${name}` : name;
}

/** In words, what a drive never saved: early versions of the app recorded less. */
export function notRecorded(r: DriveRecord): string[] {
  const s = r.stats;
  return [
    s.distanceMiles === undefined && 'distance',
    s.driveTimeSeconds === undefined && 'driving and idle time',
    // with samples to count from, the drive page works these out
    s.hardBrakingCount === undefined && r.samples.length < 5 && 'hard stops and quick starts',
    r.milActive === undefined && 'check engine light',
    r.dtcCount > 0 && !r.dtcs?.length && 'which codes were set',
    r.dtcs?.some(d => d.guideNotRecorded) && 'code repair details',
    !r.monitors?.length && 'emissions readiness',
  ].filter((x): x is string => !!x);
}

export function formatPid(def: PidDefinition, value: number | undefined): string {
  if (value === undefined || Number.isNaN(value)) return '—';
  if (def.unit === 's') {
    const m = Math.floor(value / 60);
    return `${m}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
  }
  if (Number.isInteger(value)) return value.toLocaleString();
  return Math.abs(value) >= 100 ? value.toFixed(0) : value.toFixed(def.unit === 'V' || def.unit === 'λ' ? 2 : 1);
}

/** When a drive happened, short enough for a title. */
export function driveTitle(ts: number): string {
  const d = new Date(ts);
  return `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} · ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

/** Length of a recording as m:ss. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function timeAgo(ts: number | null): string {
  if (!ts) return 'never';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return new Date(ts).toLocaleTimeString();
}

export interface Verdict {
  state: 'pass' | 'fail' | 'unknown';
  title: string;
  detail: string;
}

/** Same logic everywhere: MIL on, or more than one incomplete non-continuous monitor, fails a typical state test. */
export function smogVerdict(monitors: ReadinessMonitor[], milOn: boolean): Verdict {
  if (monitors.length === 0) return { state: 'unknown', title: 'No readiness data yet', detail: 'Connect with the ignition on to check emissions readiness.' };
  const incomplete = monitors.filter(m => m.status === 'not_ready');
  const incompleteNonCont = incomplete.filter(m => !m.isContinuous);
  const names = incomplete.map(m => m.name).join(', ');
  if (milOn) return { state: 'fail', title: 'Would fail: check engine light is on', detail: 'Fix the stored codes and clear them, then complete a drive cycle.' };
  if (incomplete.some(m => m.isContinuous)) return { state: 'fail', title: 'Not ready for a smog test', detail: `Still testing: ${names}.` };
  if (incompleteNonCont.length > 1) return { state: 'fail', title: 'Not ready for a smog test', detail: `${incompleteNonCont.length} monitors incomplete: ${names}. Most states allow one.` };
  if (incompleteNonCont.length === 1) return { state: 'pass', title: 'Should pass (one monitor incomplete)', detail: `${names} has not finished. Most states accept one incomplete monitor.` };
  return { state: 'pass', title: 'Ready for a smog test', detail: 'All supported monitors have completed.' };
}

export const SEVERITY_LABEL = { critical: 'Critical', moderate: 'Moderate', minor: 'Minor' } as const;

/** A value is stale once it is older than a few refresh intervals of its polling tier. */
export function isPidStale(code: string, lastUpdate: number | undefined, now = Date.now()): boolean {
  if (lastUpdate === undefined) return true;
  const tier = PID_DEFINITIONS[code]?.tier ?? 'normal';
  const limit = tier === 'fast' ? 4000 : tier === 'normal' ? 20000 : 120000;
  return now - lastUpdate > limit;
}
