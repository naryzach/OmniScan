/** How marked events appear in exported files. */
import { DriveEvent } from './eventStorage';

export interface EventMarkerLine {
  timestamp: number;
  text: string;
  coolantTempF?: number;
  speedMph?: number;
}

export function describeEvent(e: DriveEvent): string {
  const note = e.note.trim();
  if (e.audio) return note ? `${note} (voice note)` : 'Voice note, nothing typed';
  return note || 'Marked, no note';
}

/** Oldest first; with `samples`, only the events that fall inside them. */
export function eventMarkers(events: DriveEvent[], samples?: { timestamp: number }[]): EventMarkerLine[] {
  let list = events;
  if (samples) {
    if (!samples.length) return [];
    const from = samples[0].timestamp;
    const to = samples[samples.length - 1].timestamp;
    list = events.filter(e => e.timestamp >= from - 5000 && e.timestamp <= to + 5000);
  }
  return [...list]
    .sort((a, b) => a.timestamp - b.timestamp)
    .map(e => ({ timestamp: e.timestamp, text: describeEvent(e), coolantTempF: e.readings.coolantTempF, speedMph: e.readings.speedMph }));
}
