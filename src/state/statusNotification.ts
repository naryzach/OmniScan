/** Keeps the Android notification showing the car's current details. */
import { obd } from './obdController';
import { EventStorage } from '../services/events/eventStorage';
import { showStatus, triggerSettings } from '../services/events/triggers';
import { statusLines } from '../services/report/statusLines';

const MIN_GAP_MS = 2000;
/** sent again now and then, in case Android or the background service replaced it */
const REPEAT_MS = 15_000;

let timer: ReturnType<typeof setTimeout> | null = null;
let sent = '';
let sentAt = 0;

function current() {
  const s = obd.getSnapshot();
  const marks = s.recording.active
    ? EventStorage.getAll().filter(e => e.driveId === `rec_${s.recording.startedAt}`).length
    : 0;
  return statusLines({
    link: s.link,
    vehicleState: s.vehicleState,
    vehicle: s.vehicle,
    codes: Array.from(new Set(s.dtcs.map(d => d.code))),
    milActive: s.telemetry.milActive,
    coolantF: s.pidValues['0105'] !== undefined ? s.telemetry.coolantTempF : 0,
    volts: s.telemetry.batteryVoltage,
    speedMph: s.telemetry.speedMph,
    rpm: s.telemetry.rpm,
    recordingMinutes: s.recording.active ? Math.floor((Date.now() - s.recording.startedAt) / 60000) : null,
    marks,
  });
}

function send() {
  timer = null;
  const status = current();
  const key = status ? `${status.title}\n${status.text}` : '';
  if (key === sent && Date.now() - sentAt < REPEAT_MS) return;
  sent = key;
  sentAt = Date.now();
  showStatus(status);
}

function schedule() {
  if (!timer) timer = setTimeout(send, Math.max(0, MIN_GAP_MS - (Date.now() - sentAt)));
}

/** Sends again even if nothing changed (the buttons on it or the background service did). */
export function refreshStatusNotification(): void {
  sent = '';
  schedule();
}

export function startStatusNotification(): () => void {
  const stops = [obd.subscribe(schedule), EventStorage.subscribe(schedule), triggerSettings.subscribe(refreshStatusNotification)];
  const repeat = setInterval(schedule, REPEAT_MS);
  return () => {
    stops.forEach(stop => stop());
    clearInterval(repeat);
    if (timer) clearTimeout(timer);
    timer = null;
  };
}
