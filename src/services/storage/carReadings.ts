/**
 * Which readings a car actually sends, so screens can leave out the ones it does not. What the car
 * says it supports is remembered for when it is off; drives saved before that are judged by their data.
 */
import { PID_DEFINITIONS } from '../obd/pidDefinitions';
import { DriveRecord, SessionStorage, TelemetrySample } from './sessionStorage';

// the omniscan_ prefix puts it in backups
const KEY = 'omniscan_car_readings';
/** every car sends these, so they are never hidden on thin evidence; the battery comes from the adapter */
const ALWAYS = ['010C', '010D', '0104', '0105', '0111', '0142'];
/** drives looked at for a car not yet heard from */
const RECENT = 20;

const FIELDS = Object.entries(PID_DEFINITIONS)
  .filter(([, def]) => def.field)
  .map(([code, def]) => [code, def.field as string] as const);

/** The sensor behind a value that drives record. */
export function codeForField(field: string): string | undefined {
  return field === 'batteryVoltage' ? '0142' : FIELDS.find(([, f]) => f === field)?.[0];
}

const carKey = (vin: string) => vin || 'unknown';

function load(): Record<string, string[]> {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function rememberReadings(vin: string, codes: Iterable<string>): void {
  const all = load();
  const have = new Set(all[carKey(vin)] ?? []);
  const before = have.size;
  for (const c of codes) have.add(c);
  if (have.size === before) return;
  all[carKey(vin)] = [...have];
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* ignore */ }
}

/** From a drive's data: a value that was ever other than zero came from the car. */
const seen = new Map<string, string[]>();
function evidence(r: DriveRecord): string[] {
  const key = `${r.id}:${r.endTime}`;
  let found = seen.get(key);
  if (found) return found;
  // a throwaway copy, so nothing holds on to the samples
  const samples: TelemetrySample[] = (SessionStorage.getRecord(r.id) ?? r).samples ?? [];
  found = FIELDS.filter(([, field]) => samples.some(s => !!(s as unknown as Record<string, unknown>)[field])).map(([code]) => code);
  if (r.distanceWithMILMiles) found.push('0121');
  if (r.distanceSinceClearMiles) found.push('0131');
  if (r.engineRunTimeSec) found.push('011F');
  if (r.fuelLevelStartPct) found.push('012F');
  if (r.ambientAirTempF) found.push('0146');
  if (r.baroPressureKpa) found.push('0133');
  seen.set(key, found);
  return found;
}

/**
 * The readings a car is known to send, or null when nothing is known about it yet (then show everything).
 * With no VIN (not connected), the car of the latest drive.
 */
export function knownReadings(vin: string): Set<string> | null {
  const records = SessionStorage.getRecords();
  const car = carKey(vin || records[0]?.vehicle.vin || '');
  const remembered = load()[car] ?? [];
  const drives = records.filter(r => carKey(r.vehicle.vin) === car).slice(0, RECENT);
  if (!remembered.length && !drives.length) return null;
  return new Set([...ALWAYS, ...remembered, ...drives.flatMap(r => r.readings ?? evidence(r))]);
}

/** Whether a saved drive's car sends a reading. */
export function driveReadings(record: DriveRecord): (code: string) => boolean {
  const known = record.readings ? new Set([...ALWAYS, ...record.readings]) : knownReadings(record.vehicle.vin);
  return code => !known || known.has(code);
}
