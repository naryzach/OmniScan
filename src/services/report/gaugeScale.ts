/**
 * The range of a dial and its amber and red zones, per sensor. The limits are the same ones that
 * color the boxes, tuned to the car where a baseline is known.
 */
import { PID_DEFINITIONS } from '../obd/pidDefinitions';
import { VehicleBaseline } from './vehicleBaseline';

export interface GaugeZone {
  from: number;
  to: number;
  level: 'warn' | 'alert';
}

export interface GaugeScale {
  min: number;
  max: number;
  zones: GaugeZone[];
}

const zone = (from: number, to: number, level: GaugeZone['level']): GaugeZone => ({ from, to, level });

export function gaugeScale(code: string, baseline: VehicleBaseline, running: boolean): GaugeScale {
  const b = baseline;
  switch (code) {
    case '010C': { // engine speed: up to a little past this engine's limit
      const max = Math.ceil((b.rpm.alertPeak * 1.1) / 1000) * 1000;
      return { min: 0, max, zones: [zone(b.rpm.warnPeak, b.rpm.alertPeak, 'warn'), zone(b.rpm.alertPeak, max, 'alert')] };
    }
    case '010D': // speed has no unsafe range of the car's own
      return { min: 0, max: 120, zones: [] };
    case '0105':
      return { min: 100, max: 260, zones: [zone(b.coolant.warnF, b.coolant.alertF, 'warn'), zone(b.coolant.alertF, 260, 'alert')] };
    case '015C': // oil temperature
      return { min: 100, max: 320, zones: [zone(260, 285, 'warn'), zone(285, 320, 'alert')] };
    case '0142': // battery: what is low depends on whether the alternator should be charging
      return running
        ? {
            min: 10, max: 16,
            zones: [
              zone(10, b.battery.runningAlertMinV, 'alert'),
              zone(b.battery.runningAlertMinV, b.battery.runningWarnMinV, 'warn'),
              zone(b.battery.runningWarnMaxV, b.battery.runningAlertMaxV, 'warn'),
              zone(b.battery.runningAlertMaxV, 16, 'alert'),
            ],
          }
        : { min: 10, max: 16, zones: [zone(10, 11.4, 'alert'), zone(11.4, 11.8, 'warn')] };
    case '0106': case '0107': case '0108': case '0109': { // fuel trims: wrong in either direction
      const { warnPct, alertPct } = b.fuelTrim;
      return {
        min: -30, max: 30,
        zones: [zone(-30, -alertPct, 'alert'), zone(-alertPct, -warnPct, 'warn'), zone(warnPct, alertPct, 'warn'), zone(alertPct, 30, 'alert')],
      };
    }
    case '010F': // intake air
      return { min: 0, max: 220, zones: [zone(b.intakeAirWarnF, b.intakeAirWarnF + 30, 'warn'), zone(b.intakeAirWarnF + 30, 220, 'alert')] };
    case '0104': // engine load
      return { min: 0, max: 100, zones: [zone(85, 95, 'warn'), zone(95, 100, 'alert')] };
    case '012F': // fuel level
      return { min: 0, max: 100, zones: [zone(0, 8, 'alert'), zone(8, 18, 'warn')] };
    default: {
      const def = PID_DEFINITIONS[code];
      return { min: def?.min ?? 0, max: def?.max ?? 100, zones: [] };
    }
  }
}

/** Where a value sits along the dial, 0 to 1. */
export const gaugeFraction = (value: number, scale: GaugeScale) =>
  Math.max(0, Math.min(1, (value - scale.min) / (scale.max - scale.min || 1)));

export interface LimitLine {
  value: number;
  level: 'warn' | 'alert';
}

/** Extracts the threshold lines (moderate/high) from a GaugeScale's warn/alert zones. */
export function limitLinesForScale(scale: GaugeScale): LimitLine[] {
  const lines: LimitLine[] = [];
  const seen = new Set<string>();
  const add = (value: number, level: 'warn' | 'alert') => {
    const key = `${level}:${value}`;
    if (seen.has(key)) return;
    seen.add(key);
    lines.push({ value, level });
  };
  for (const z of scale.zones) {
    // Low-side zones touch scale.min (or sit below a mid-range safe band): their threshold is z.to
    // High-side zones touch scale.max (or sit above a mid-range safe band): their threshold is z.from
    const lowSide = z.from <= scale.min || scale.zones.some(other => other.from <= scale.min && other.to === z.from);
    const val = lowSide ? z.to : z.from;
    if (val > scale.min && val < scale.max) {
      add(val, z.level);
    }
  }
  return lines;
}
