import { describe, it, expect } from 'vitest';
import { gaugeFraction, gaugeScale, limitLinesForScale } from '../gaugeScale';
import { getVehicleBaseline } from '../vehicleBaseline';
import { batteryLevel, coolantLevel } from '../liveSeverity';

const baseline = getVehicleBaseline({ vin: '', year: '2004', make: 'Honda', model: 'Civic' });
const levelAt = (code: string, value: number, running = true) =>
  gaugeScale(code, baseline, running).zones.find(z => value > z.from && value < z.to)?.level ?? 'ok';

describe('dial zones', () => {
  it('agrees with the colors of the boxes for coolant and battery', () => {
    for (const f of [150, 195, 222, 232, 250]) expect(levelAt('0105', f)).toBe(coolantLevel(f, baseline));
    for (const v of [11, 12.5, 13.5, 14.2, 15.8]) expect(levelAt('0142', v)).toBe(batteryLevel(v, true, baseline));
    for (const v of [11.1, 11.6, 12.5]) expect(levelAt('0142', v, false)).toBe(batteryLevel(v, false, baseline));
  });

  it('marks the redline, and fuel trim wrong in either direction', () => {
    const rpm = gaugeScale('010C', baseline, true);
    expect(rpm.max).toBeGreaterThan(baseline.rpm.alertPeak);
    expect(levelAt('010C', baseline.rpm.alertPeak + 50)).toBe('alert');
    expect(levelAt('010C', 2000)).toBe('ok');
    expect(levelAt('0107', 22)).toBe('alert');
    expect(levelAt('0107', -22)).toBe('alert');
    expect(levelAt('0107', 3)).toBe('ok');
  });

  it('gives speed and unknown sensors a plain dial and keeps the pointer on it', () => {
    expect(gaugeScale('010D', baseline, true).zones).toEqual([]);
    expect(gaugeScale('0111', baseline, true).zones).toEqual([]);
    const scale = gaugeScale('0105', baseline, true);
    expect(gaugeFraction(20, scale)).toBe(0);
    expect(gaugeFraction(400, scale)).toBe(1);
  });

  it('draws limit lines where the dial turns amber and red', () => {
    const lines = (code: string, running = true) => limitLinesForScale(gaugeScale(code, baseline, running));
    const coolant = lines('0105');
    expect(coolant.map(l => l.level)).toEqual(['warn', 'alert']);
    expect(coolant[0].value).toBeLessThan(coolant[1].value);

    // charging voltage has a limit to each side
    const battery = lines('0142');
    expect(battery.filter(l => l.level === 'alert')).toHaveLength(2);
    expect(Math.min(...battery.map(l => l.value))).toBeLessThan(baseline.battery.runningWarnMinV + 0.01);
    expect(Math.max(...battery.map(l => l.value))).toBeGreaterThan(baseline.battery.runningWarnMaxV - 0.01);
    for (const l of lines('010C')) expect(l.value).toBeGreaterThan(0);
    expect(lines('010D')).toEqual([]); // speed has no limit
  });
});
