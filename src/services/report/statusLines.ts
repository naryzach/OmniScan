/** What the notification says about the car: problems first, then the readings and the recording. */
import type { VehicleProfile } from '../../types/obd';
import { getVehicleBaseline } from './vehicleBaseline';
import { batteryLevel, coolantLevel } from './liveSeverity';

export interface StatusInput {
  link: 'idle' | 'connecting' | 'ready' | 'reconnecting' | 'closed';
  vehicleState: 'unknown' | 'asleep' | 'ignition_on' | 'running';
  vehicle: VehicleProfile;
  codes: string[];
  milActive: boolean;
  /** 0 when not read */
  coolantF: number;
  volts: number;
  speedMph: number;
  rpm: number;
  /** null when no drive is being recorded */
  recordingMinutes: number | null;
  marks: number;
}

export interface Status {
  title: string;
  /** lines separated by newlines */
  text: string;
}

export function statusLines(i: StatusInput): Status | null {
  if (i.link !== 'ready' && i.link !== 'reconnecting') return null;
  const marked = i.marks ? `${i.marks} marked` : '';
  const recording = i.recordingMinutes === null ? '' : `Recording ${i.recordingMinutes} min`;
  const volts = i.volts > 0 ? `Battery ${i.volts.toFixed(1)} V` : '';

  if (i.link === 'reconnecting') {
    return { title: 'Reconnecting to the adapter…', text: [recording, marked].filter(Boolean).join(' · ') || 'Waiting for the adapter' };
  }
  if (i.vehicleState === 'unknown') return { title: 'Looking for the car…', text: 'Adapter connected' };
  if (i.vehicleState === 'asleep') {
    return { title: 'Car is off', text: [volts, 'watching for the ignition'].filter(Boolean).join(' · ') };
  }

  const running = i.vehicleState === 'running';
  const baseline = getVehicleBaseline(i.vehicle);
  const problems: string[] = [];
  if (i.coolantF > 0 && coolantLevel(i.coolantF, baseline) !== 'ok') problems.push(`Coolant hot: ${Math.round(i.coolantF)}°F`);
  if (batteryLevel(i.volts, running, baseline) !== 'ok') problems.push(`${running ? 'Charging' : 'Battery'} problem: ${i.volts.toFixed(1)} V`);
  if (i.codes.length || i.milActive) {
    const list = i.codes.slice(0, 3).join(', ') + (i.codes.length > 3 ? ` +${i.codes.length - 3}` : '');
    problems.push(`${i.milActive ? 'Check engine' : 'Codes'}${list ? `: ${list}` : ' light on'}`);
  }

  const readings = [
    i.coolantF > 0 ? `Coolant ${Math.round(i.coolantF)}°F` : '',
    volts,
    running ? `${Math.round(i.speedMph)} mph` : '',
    running ? `${Math.round(i.rpm)} rpm` : '',
  ].filter(Boolean).join(' · ');

  return {
    title: problems.length ? `⚠ ${problems[0]}` : running ? 'Engine running' : 'Ignition on, engine off',
    text: [readings, [recording, marked].filter(Boolean).join(' · '), ...problems.slice(1)].filter(Boolean).join('\n'),
  };
}
