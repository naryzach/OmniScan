import { DTC } from '../types/obd';

const key = (d: DTC) => `${d.code}:${d.type}`;

/**
 * What a background code check may do to the list on screen.
 *
 * "NO DATA" means both "nothing stored" and "the ECU just went to sleep" (it does the former on older
 * protocols), so a shorter list is only believed when every request was answered and the ECU was still
 * answering afterward. Otherwise codes can be added but never removed.
 */
export function reconcileCodes(previous: DTC[], found: DTC[], trusted: boolean): DTC[] {
  if (trusted) return found;
  const merged = new Map(previous.map(d => [key(d), d]));
  for (const d of found) merged.set(key(d), d);
  return [...merged.values()];
}
