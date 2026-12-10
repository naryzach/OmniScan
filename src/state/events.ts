/** The app's event marker, wired to the car connection, and React hooks for the stored events. */
import { useMemo, useSyncExternalStore } from 'react';
import { obd } from './obdController';
import { CarMoment, EventMarker, MarkerState } from './eventMarker';
import { DriveEvent, EventReadings, EventStorage } from '../services/events/eventStorage';
import { VoiceRecorder } from '../services/events/voiceRecorder';
import { feedback, triggerSettings, TriggerSettings } from '../services/events/triggers';
import { vehicleName } from '../ui/format';

const READING_PIDS: [keyof EventReadings, string][] = [
  ['rpm', '010C'],
  ['speedMph', '010D'],
  ['coolantTempF', '0105'],
  ['engineLoadPct', '0104'],
  ['throttlePosPct', '0111'],
  ['intakeAirTempF', '010F'],
  ['ambientAirTempF', '0146'],
  ['stftBank1Pct', '0106'],
  ['ltftBank1Pct', '0107'],
];

function carMoment(): CarMoment {
  const s = obd.getSnapshot();
  const connected = s.link === 'ready';
  const awake = connected && (s.vehicleState === 'running' || s.vehicleState === 'ignition_on');
  const readings: EventReadings = {};
  if (awake) {
    for (const [field, pid] of READING_PIDS) {
      if (s.pidValues[pid] !== undefined) readings[field] = s.telemetry[field];
    }
  }
  if (connected && s.telemetry.batteryVoltage > 0) readings.batteryVoltage = s.telemetry.batteryVoltage;
  const codes = Array.from(new Set(s.dtcs.map(d => d.code)));
  return {
    driveId: s.recording.active ? `rec_${s.recording.startedAt}` : undefined,
    vehicleName: vehicleName(s.vehicle) || undefined,
    carState: !connected ? 'Adapter not connected'
      : s.vehicleState === 'running' ? 'Engine running'
      : s.vehicleState === 'ignition_on' ? 'Ignition on, engine off'
      : 'Car off',
    readings,
    codes: codes.length ? codes : undefined,
    samples: obd.recorderSamples,
  };
}

/** Set by the Drive tab, which shows its own confirmation: a toast there would be in the way. */
export const driveScreen = { open: false };

export const marker = new EventMarker({
  moment: carMoment,
  recorder: () => new VoiceRecorder(),
  feedback,
  notify: (kind, text) => { if (kind === 'error' || !driveScreen.open) obd.toast(kind, text); },
});

// the readings after a mark stop arriving when the drive ends or the app is closed
let wasRecording = false;
obd.subscribe(() => {
  const active = obd.getSnapshot().recording.active;
  if (wasRecording && !active) marker.finalizeAll();
  wasRecording = active;
});
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => marker.finalizeAll());

export function useMarker(): MarkerState {
  return useSyncExternalStore(marker.subscribe, marker.getState);
}

/** Stored events, newest first; updates when they change. */
export function useEvents(): DriveEvent[] {
  const version = useSyncExternalStore(EventStorage.subscribe, EventStorage.getVersion);
  return useMemo(() => EventStorage.getAll(), [version]);
}

/** When the marks of the drive being recorded were made, for the live graphs. */
export function useCurrentMarks(driveStartedAt: number): number[] {
  const events = useEvents();
  return useMemo(() => events.filter(e => e.driveId === `rec_${driveStartedAt}`).map(e => e.timestamp), [events, driveStartedAt]);
}

export function useTriggerSettings(): TriggerSettings {
  return useSyncExternalStore(triggerSettings.subscribe, () => triggerSettings.get());
}
