/** The "only readings my car sends" setting, applied to live screens and saved drives. */
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { ObdSnapshot } from '../state/obdController';
import { DriveRecord } from '../services/storage/sessionStorage';
import { driveReadings, knownReadings } from '../services/storage/carReadings';
import { feel } from './feel';

export interface Readings {
  /** the car sends it */
  has: (code: string) => boolean;
  /** leave out what it does not send, rather than saying so */
  hide: boolean;
  /** worth putting on screen */
  show: (code: string) => boolean;
}

const make = (has: (code: string) => boolean, hide: boolean): Readings => ({ has, hide, show: code => !hide || has(code) });

const useHide = () => useSyncExternalStore(feel.subscribe, () => feel.get().onlyCarReadings);

export function useLiveReadings(s: ObdSnapshot): Readings {
  const hide = useHide();
  // looked up again when the car or the drive changes, not on every reading
  const known = useMemo(() => s.supportedPids ?? knownReadings(s.vehicle.vin), [s.supportedPids, s.vehicle.vin, s.recording.active]); // eslint-disable-line react-hooks/exhaustive-deps
  // the battery is measured by the adapter, so it is always there
  const has = useCallback((code: string) => !known || code === '0142' || known.has(code) || s.pidValues[code] !== undefined, [known, s.pidValues]);
  return make(has, hide);
}

export function useDriveReadings(record: DriveRecord): Readings {
  const hide = useHide();
  const has = useMemo(() => driveReadings(record), [record]);
  return useMemo(() => make(has, hide), [has, hide]);
}

/** For a report made without a saved drive: what is remembered about this car. */
export function carReadingsFor(vin: string, record: DriveRecord | null): Readings {
  const known = record ? null : knownReadings(vin);
  return make(record ? driveReadings(record) : code => !known || known.has(code), feel.get().onlyCarReadings);
}
