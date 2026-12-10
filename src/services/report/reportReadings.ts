/** How a report words a value the car may not send. */
import type { DriveRecord } from '../storage/sessionStorage';

export interface ReportReadings {
  has: (code: string) => boolean;
  /** leave out what the car does not send, rather than saying so */
  hide: boolean;
}

/** The text for a distance the car reports, or null to leave the line out. */
export function distanceLine(
  code: string,
  record: DriveRecord | null | undefined,
  live: number,
  recorded: number | undefined,
  readings?: ReportReadings,
): string | null {
  if (readings && !readings.has(code)) return readings.hide ? null : 'Not sent by this car';
  if (recorded !== undefined) return `${recorded} miles`;
  if (record) return 'Not recorded';
  return `${live > 0 ? live : 0} miles`;
}
