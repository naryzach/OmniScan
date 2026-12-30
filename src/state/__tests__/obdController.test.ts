import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SessionCallbacks } from '../../services/obd/session';

/** Stands in for the adapter session, so a test decides what the car does and when. */
const fake = vi.hoisted(() => ({ sessions: [] as any[] }));

vi.mock('../../services/obd/session', () => ({
  ObdSession: class {
    linkState = 'ready';
    vehicleState = 'running';
    started = false;
    stopped = false;
    stopMs = 0;
    constructor(public opts: any, public cb: SessionCallbacks) { fake.sessions.push(this); }
    async start() { this.started = true; this.cb.onLink?.('ready', 'Connected'); }
    async stop() {
      if (this.stopMs) await new Promise(r => setTimeout(r, this.stopMs));
      this.stopped = true;
    }
    lost = async (): Promise<never> => { throw new Error('Adapter link is closed'); };
    readDtcs = this.lost;
    readReadiness = this.lost;
    readFreezeFrame = this.lost;
    readMode06 = this.lost;
    scanVehicle = this.lost;
    setFocusPids() {}
  },
}));

const saved = vi.hoisted(() => ({ drives: [] as any[] }));
vi.mock('../../services/storage/sessionStorage', async original => {
  const real = await original<typeof import('../../services/storage/sessionStorage')>();
  real.SessionStorage.saveRecord = r => { saved.drives.push(r); };
  return real;
});

import { obd } from '../obdController';

const newest = () => fake.sessions[fake.sessions.length - 1];

beforeEach(() => {
  vi.useFakeTimers();
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
  fake.sessions.length = 0;
  saved.drives.length = 0;
});

afterEach(async () => {
  const done = obd.disconnect();
  await vi.advanceTimersByTimeAsync(5000);
  await done;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('when the link drops in the middle of a read', () => {
  it('stops the "Reading..." state of codes, freeze frame and monitor tests', async () => {
    await obd.connectDemo();
    newest().cb.onVehicle('running', '');

    await obd.rescanCodes().catch(() => {});
    await obd.loadFreezeFrame().catch(() => {});
    await obd.loadMode06().catch(() => {});

    const s = obd.getSnapshot();
    expect([s.scan, s.freezeFrameState, s.mode06State]).toEqual(['error', 'error', 'error']);
  });

  it('answers every request instead of failing it', async () => {
    await obd.connectDemo();
    newest().cb.onVehicle('running', '');
    newest().clearCodes = newest().lost;

    await expect(obd.rescanCodes()).resolves.toBeUndefined();
    await expect(obd.refreshReadiness()).resolves.toBeUndefined();
    await expect(obd.loadFreezeFrame()).resolves.toBeUndefined();
    await expect(obd.loadMode06()).resolves.toBeUndefined();
    await expect(obd.clearCodes()).resolves.toMatchObject({ ok: false });
  });
});

describe('connecting again before the last connection has closed', () => {
  it('leaves only the newest one running', async () => {
    await obd.connectDemo();
    newest().stopMs = 1000; // Bluetooth takes a moment to let go
    const second = obd.connectDemo();
    const third = obd.connectDemo();
    await vi.advanceTimersByTimeAsync(3000);
    await Promise.all([second, third]);

    expect(fake.sessions.filter(s => s.started && !s.stopped)).toHaveLength(1);
    expect(newest().stopped).toBe(false);
    expect(obd.getSnapshot().link).toBe('ready');
  });

  it('stays disconnected when the user disconnects meanwhile', async () => {
    await obd.connectDemo();
    newest().stopMs = 1000;
    const second = obd.connectDemo();
    const off = obd.disconnect();
    await vi.advanceTimersByTimeAsync(3000);
    await Promise.all([second, off]);

    expect(fake.sessions.filter(s => s.started && !s.stopped)).toHaveLength(0);
    expect(obd.getSnapshot().link).toBe('idle');
  });
});

describe('a drive that ends with the car switched off', () => {
  const minutes = async (n: number, cb: SessionCallbacks, rpm: number) => {
    for (let i = 0; i < n * 60; i++) {
      if (rpm) { cb.onPid?.('010C', rpm); cb.onPid?.('0104', 40); }
      cb.onVoltage?.(rpm ? 14.2 : 12.4); // the adapter keeps power and goes on reading the battery
      await vi.advanceTimersByTimeAsync(1000);
    }
  };

  it('is as long as the drive, with no parked time in its length or averages', async () => {
    await obd.connectDemo();
    const { cb } = newest();
    cb.onVehicle('running', '');
    await minutes(10, cb, 2000);
    cb.onVehicle('asleep', '');
    await minutes(6, cb, 0);

    const drive = saved.drives[saved.drives.length - 1];
    expect(obd.getSnapshot().recording.active).toBe(false);
    expect((drive.endTime - drive.startTime) / 60000).toBeCloseTo(10, 0);
    expect(drive.stats.avgEngineLoadPct).toBe(40);
    expect(drive.stats.avgBatteryVolts).toBeCloseTo(14.2, 1);
  });

  it('carries on when the car starts again within a few minutes', async () => {
    await obd.connectDemo();
    const { cb } = newest();
    cb.onVehicle('running', '');
    await minutes(2, cb, 2000);
    cb.onVehicle('asleep', '');
    await minutes(3, cb, 0);
    cb.onVehicle('running', '');
    await minutes(2, cb, 2000);
    cb.onVehicle('asleep', '');
    await minutes(6, cb, 0);

    const drive = saved.drives[saved.drives.length - 1];
    expect(new Set(saved.drives.map(d => d.id)).size).toBe(1);
    expect((drive.endTime - drive.startTime) / 60000).toBeCloseTo(7, 0);
    expect(drive.stats.avgEngineLoadPct).toBe(40);
  });
});
