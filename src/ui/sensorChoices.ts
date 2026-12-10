/** Which sensors are shown big on the Drive tab and which are on the live graph (shared by Drive and Data). */
import { useState } from 'react';
import { PID_DEFINITIONS } from '../services/obd/pidDefinitions';
import { ObdSnapshot } from '../state/obdController';
import { TelemetrySample } from '../services/storage/sessionStorage';

// the keys predate the redesign, so earlier choices and backups still apply
const DRIVE_KEY = 'omniscan_pinned_pids';
const GRAPH_KEY = 'omniscan_graph_pids';
/** the lower numbers shown when they replace the Mark button */
const EXTRA_KEY = 'omniscan_drive_extra';
const DEFAULT_EXTRA = ['0104', '0111', '010F', '012F'];
export const MAX_EXTRA = 4;
/** coolant first (it is shown largest), then RPM, speed, battery, long-term fuel trim */
const DEFAULT_DRIVE = ['0105', '010C', '010D', '0142', '0107'];
const DEFAULT_GRAPH = ['010C', '010D', '0105', '0111'];
export const MAX_ON_DRIVE = 5;
export const MAX_ON_GRAPH = 6;

function load(key: string, fallback: string[]): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (Array.isArray(parsed)) {
      const known = parsed.filter((p): p is string => typeof p === 'string' && !!PID_DEFINITIONS[p]);
      if (known.length) return known;
    }
  } catch { /* ignore */ }
  return fallback;
}

function useChoice(key: string, fallback: string[]): [string[], (next: string[]) => void] {
  const [list, setList] = useState(() => load(key, fallback));
  const save = (next: string[]) => {
    setList(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* ignore */ }
  };
  return [list, save];
}

export const useDriveSensors = () => useChoice(DRIVE_KEY, DEFAULT_DRIVE);
export const useGraphSensors = () => useChoice(GRAPH_KEY, DEFAULT_GRAPH);
export const useExtraSensors = () => useChoice(EXTRA_KEY, DEFAULT_EXTRA);

/** The latest value of a sensor; the battery voltage comes from the adapter rather than the car. */
export function sensorValue(s: ObdSnapshot, code: string): number | undefined {
  const v = s.pidValues[code];
  if (v !== undefined) return v;
  return code === '0142' && s.telemetry.batteryVoltage > 0 ? s.telemetry.batteryVoltage : undefined;
}

/** Sensors the live analysis judges, and the name it knows them by. */
export const ANALYSIS_KEY: Partial<Record<string, keyof TelemetrySample>> = {
  '0104': 'engineLoadPct',
  '0105': 'coolantTempF',
  '0106': 'stftBank1Pct',
  '0107': 'ltftBank1Pct',
  '010B': 'mapKpa',
  '010C': 'rpm',
  '010D': 'speedMph',
  '010F': 'intakeAirTempF',
  '0110': 'mafGramsSec',
  '0111': 'throttlePosPct',
  '0114': 'o2Bank1Sensor1Volts',
  '0115': 'o2Bank1Sensor2Volts',
  '0142': 'batteryVoltage',
};
