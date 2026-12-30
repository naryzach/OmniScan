import { describe, it, expect, afterEach } from 'vitest';
import { ObdSession, VehicleState, LinkState } from '../session';
import { Elm327Emulator, BusKind, Ignition } from '../../simulation/elm327Emulator';

const SCALE = 0.04;

interface Rig {
  session: ObdSession;
  emu: () => Elm327Emulator;
  states: VehicleState[];
  links: LinkState[];
  pids: Record<string, number>;
  ecuOnlineCount: () => number;
  dtcChanges: number[];
  saved: string[];
  stop: () => Promise<void>;
}

const open: Rig[] = [];

async function rig(opts: { ignition: Ignition; bus?: BusKind; savedProtocol?: string; reconnect?: boolean; chunk?: number; rejectSuffix?: boolean }): Promise<Rig> {
  let current: Elm327Emulator | null = null;
  const makeEmu = (ignition: Ignition) => {
    const e = new Elm327Emulator({ ignition, bus: opts.bus ?? 'can', timeScale: SCALE, chunkSize: opts.chunk ?? 20, rejectCountSuffix: opts.rejectSuffix });
    current = e;
    return e;
  };
  const first = makeEmu(opts.ignition);

  const states: VehicleState[] = [];
  const links: LinkState[] = [];
  const pids: Record<string, number> = {};
  const dtcChanges: number[] = [];
  const saved: string[] = [];
  let ecuOnline = 0;
  let firstUsed = false;

  const session = new ObdSession(
    {
      open: async () => {
        if (!firstUsed) { firstUsed = true; return first; }
        return makeEmu(current?.getIgnition() ?? opts.ignition);
      },
      canReconnect: opts.reconnect ?? false,
      savedProtocol: opts.savedProtocol,
      saveProtocol: p => saved.push(p),
      timeScale: SCALE,
    },
    {
      onVehicle: s => states.push(s),
      onLink: s => links.push(s),
      onPid: (pid, v) => { pids[pid] = v; },
      onEcuOnline: () => { ecuOnline++; },
      onDtcCountChange: c => dtcChanges.push(c),
    }
  );
  await session.start();
  const r: Rig = {
    session, emu: () => current!, states, links, pids, dtcChanges, saved,
    ecuOnlineCount: () => ecuOnline,
    stop: async () => { await session.stop(); current?.dropLink; current?.sim.destroy(); },
  };
  open.push(r);
  return r;
}

async function waitFor(cond: () => boolean, ms = 4000, what = 'condition') {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return;
    await new Promise(r => setTimeout(r, 10));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

afterEach(async () => {
  for (const r of open.splice(0)) await r.stop();
});

describe('ignition and engine detection (CAN)', () => {
  it('connects with the car off, then notices ignition on and engine start', async () => {
    const r = await rig({ ignition: 'off' });
    await waitFor(() => r.session.vehicleState === 'asleep', 3000, 'asleep');
    expect(r.session.linkState).toBe('ready');

    r.emu().setIgnition('on');
    await waitFor(() => r.session.vehicleState === 'ignition_on', 5000, 'ignition_on');
    expect(r.ecuOnlineCount()).toBe(1);

    r.emu().setIgnition('running');
    await waitFor(() => r.session.vehicleState === 'running', 5000, 'running');
    await waitFor(() => (r.pids['010C'] ?? 0) > 300, 3000, 'rpm');
    await waitFor(() => r.pids['010D'] !== undefined, 3000, 'speed'); // asked for just after the engine speed
  });

  it('notices when the car is switched off and when it comes back', async () => {
    const r = await rig({ ignition: 'running' });
    await waitFor(() => r.session.vehicleState === 'running', 5000, 'running');

    r.emu().setIgnition('off');
    await waitFor(() => r.session.vehicleState === 'asleep', 6000, 'asleep after off');

    r.emu().setIgnition('running');
    await waitFor(() => r.session.vehicleState === 'running', 6000, 'running again');
    expect(r.ecuOnlineCount()).toBe(2);
  });

  it('checks the car as soon as one value fails, not after every other value has timed out', async () => {
    const r = await rig({ ignition: 'running' });
    await waitFor(() => r.session.vehicleState === 'running', 5000, 'running');
    await r.session.readSupportedPids();
    const emu = r.emu(), write = emu.write.bind(emu);
    const asked: string[] = [];
    let off = false;
    emu.write = async data => {
      if (!off && data.startsWith('010D')) { off = true; emu.setIgnition('off'); } // just as a new round starts: the worst moment
      // once it knows the car is off it starts looking for it again, which is not counted here
      if (off && data.startsWith('01') && r.session.vehicleState !== 'asleep') asked.push(data.trim());
      await write(data);
    };
    await waitFor(() => r.session.vehicleState === 'asleep', 6000, 'asleep');
    expect(asked.slice(1).every(cmd => cmd.startsWith('010C'))).toBe(true); // nothing but the engine speed, to see if the car is there
    expect(asked.length).toBeLessThanOrEqual(5);
  });

  it('does not flap to "off" because an optional PID answers NO DATA', async () => {
    const r = await rig({ ignition: 'on' });
    await waitFor(() => r.session.vehicleState === 'ignition_on', 5000, 'ignition_on');
    // 0111 etc. keep answering; the old code treated any NO DATA while voltage < 12.85 V as "car off"
    await new Promise(res => setTimeout(res, 800));
    const flips = r.states.filter(s => s === 'asleep').length;
    expect(flips).toBe(0);
  });

  it('remembers the protocol it found', async () => {
    const r = await rig({ ignition: 'running' });
    await waitFor(() => r.saved.length > 0, 5000, 'protocol saved');
    expect(r.saved[0]).toBe('6');
  });
});

describe('legacy bus (ISO 9141: BUS INIT: OK, no count byte in DTC replies)', () => {
  it('connects and streams data', async () => {
    const r = await rig({ ignition: 'running', bus: 'iso9141' });
    await waitFor(() => r.session.vehicleState === 'running', 8000, 'running');
    await waitFor(() => (r.pids['010C'] ?? 0) > 300, 3000, 'rpm');
    expect(r.saved[0]).toBe('3');
  });

  it('reads trouble codes and VIN correctly', async () => {
    const r = await rig({ ignition: 'on', bus: 'iso9141' });
    await waitFor(() => r.session.vehicleState === 'ignition_on', 8000, 'ignition_on');
    const scan = await r.session.scanVehicle();
    expect(scan.dtcs.ok).toBe(true);
    expect(scan.dtcs.confirmed.map(d => d.code).sort()).toEqual(['P0171', 'P0301']);
    expect(scan.dtcs.pending.map(d => d.code)).toEqual(['P0300']);
    expect(scan.vin).toBe('1FTFW1E85JFC19284');
  });
});

describe('saved older protocol (seen on a real 2004 Civic)', () => {
  it('waits for the slow ISO 9141 wake-up instead of reporting "car off" first', async () => {
    const r = await rig({ ignition: 'running', bus: 'iso9141', savedProtocol: '3' });
    await waitFor(() => r.session.vehicleState === 'running', 8000, 'running');
    expect(r.states).not.toContain('asleep');
  });
});

describe('diagnostics while streaming', () => {
  it('scan returns the right codes, VIN and PID list on CAN', async () => {
    const r = await rig({ ignition: 'running' });
    await waitFor(() => r.session.vehicleState === 'running', 5000, 'running');
    const scan = await r.session.scanVehicle();
    expect(scan.dtcs.ok).toBe(true);
    expect(scan.dtcs.confirmed.map(d => d.code).sort()).toEqual(['P0171', 'P0301']);
    expect(scan.dtcs.pending.map(d => d.code)).toEqual(['P0300']);
    expect(scan.vin).toBe('1FTFW1E85JFC19284');
    expect(scan.supported?.has('010C')).toBe(true);
    expect(scan.supported?.has('0110')).toBe(true);
    expect(scan.readiness?.milActive).toBe(true);
    // polling goes on afterward
    const before = r.pids['010C'];
    r.emu().setThrottle(60);
    await waitFor(() => r.pids['010C'] !== before, 3000, 'rpm to change');
  });

  it('switching between modes back to back never mixes up replies', async () => {
    const r = await rig({ ignition: 'running' });
    await waitFor(() => r.session.vehicleState === 'running', 5000, 'running');
    for (let i = 0; i < 4; i++) {
      const [dtcs, ready, vin] = await Promise.all([r.session.readDtcs(), r.session.readReadiness(), r.session.readVin()]);
      expect(dtcs.confirmed.map(d => d.code).sort()).toEqual(['P0171', 'P0301']);
      expect(ready?.monitors.length).toBeGreaterThan(5);
      expect(vin).toBe('1FTFW1E85JFC19284');
    }
  });

  it('reads freeze frame and Mode 06', async () => {
    const r = await rig({ ignition: 'on' });
    await waitFor(() => r.session.vehicleState === 'ignition_on', 5000, 'ignition_on');
    const ff = await r.session.readFreezeFrame();
    expect(ff?.dtc).toBe('P0171');
    expect(ff?.rpm).toBeGreaterThan(600);
    const m6 = await r.session.readMode06();
    expect(m6.length).toBe(1);
    expect(m6[0].status).toBe('pass');
  });

  it('clearing codes is refused while the engine runs and works with ignition on', async () => {
    const r = await rig({ ignition: 'running' });
    await waitFor(() => r.session.vehicleState === 'running', 5000, 'running');
    const refused = await r.session.clearCodes();
    expect(refused.ok).toBe(false);
    expect(refused.message).toMatch(/engine/i);

    r.emu().setIgnition('on');
    await waitFor(() => r.session.vehicleState === 'ignition_on', 5000, 'ignition_on');
    const ok = await r.session.clearCodes();
    expect(ok.ok).toBe(true);
    const dtcs = await r.session.readDtcs();
    expect(dtcs.confirmed).toHaveLength(0);
  });

  it('notices new codes by itself (stored code count changes)', async () => {
    const r = await rig({ ignition: 'running' });
    await waitFor(() => r.session.vehicleState === 'running', 5000, 'running');
    // the status poll seeds its baseline first, then reports changes
    await new Promise(res => setTimeout(res, 500));
    r.emu().sim.injectFault('misfire_cyl2');
    await waitFor(() => r.dtcChanges.length > 0, 6000, 'dtc count change');
    expect(r.dtcChanges[r.dtcChanges.length - 1]).toBe(3);
  });
});

describe('fast requests ("010C1")', () => {
  it('uses them when the adapter understands them', async () => {
    const r = await rig({ ignition: 'running' });
    await waitFor(() => r.session.vehicleState === 'running', 5000, 'running');
    expect(r.session.usesFastRequests).toBe(true);
    await waitFor(() => (r.pids['0105'] ?? 0) > 100, 4000, 'coolant read with fast requests');
  });

  it('falls back to normal requests on an adapter that answers "?" and keeps working', async () => {
    const r = await rig({ ignition: 'running', rejectSuffix: true });
    await waitFor(() => r.session.vehicleState === 'running', 5000, 'running');
    await waitFor(() => (r.pids['0105'] ?? 0) > 100 && (r.pids['010C'] ?? 0) > 300, 4000, 'data without fast requests');
    expect(r.session.usesFastRequests).toBe(false);
    expect(r.states.filter(s => s === 'asleep').length).toBe(0);
  });
});

describe('link problems', () => {
  it('recovers after a stretch of silence without mixing up later replies', async () => {
    const r = await rig({ ignition: 'running' });
    await waitFor(() => r.session.vehicleState === 'running', 5000, 'running');
    r.emu().muteFor(1500); // adapter swallows everything for a moment
    await new Promise(res => setTimeout(res, 150));
    const vin = await r.session.readVin();
    // either the VIN came back or the request cleanly failed, but the session must keep working
    expect(vin === null || vin === '1FTFW1E85JFC19284').toBe(true);
    const dtcs = await r.session.readDtcs();
    expect(dtcs.ok).toBe(true);
    expect(dtcs.confirmed.map(d => d.code).sort()).toEqual(['P0171', 'P0301']);
  });

  it('reconnects by itself when Bluetooth drops', async () => {
    const r = await rig({ ignition: 'running', reconnect: true });
    await waitFor(() => r.session.vehicleState === 'running', 5000, 'running');
    const firstEmu = r.emu();
    firstEmu.dropLink('Bluetooth link lost');
    await waitFor(() => r.links.includes('reconnecting'), 2000, 'reconnecting');
    await waitFor(() => r.session.linkState === 'ready' && r.session.vehicleState === 'running' && r.emu() !== firstEmu, 12000, 'running after reconnect');
    expect(r.ecuOnlineCount()).toBeGreaterThanOrEqual(2);
  });

  it('reports a closed link when reconnecting is not possible', async () => {
    const r = await rig({ ignition: 'running', reconnect: false });
    await waitFor(() => r.session.vehicleState === 'running', 5000, 'running');
    r.emu().dropLink('Serial port disconnected');
    await waitFor(() => r.session.linkState === 'closed', 2000, 'closed');
  });

  it('works with tiny 8 byte BLE chunks', async () => {
    const r = await rig({ ignition: 'running', chunk: 8 });
    await waitFor(() => r.session.vehicleState === 'running', 5000, 'running');
    const dtcs = await r.session.readDtcs();
    expect(dtcs.confirmed.map(d => d.code).sort()).toEqual(['P0171', 'P0301']);
  });
});

describe('link lost while the adapter is being set up', () => {
  /** An adapter whose Bluetooth link drops as soon as it is sent `cmd`. */
  const dropsOn = (cmd: string) => {
    const emu = new Elm327Emulator({ ignition: 'running', timeScale: SCALE });
    const write = emu.write.bind(emu);
    emu.write = async data => {
      if (data.startsWith(cmd)) {
        setTimeout(() => emu.dropLink('Bluetooth link lost'), 0);
        return;
      }
      await write(data);
    };
    return emu;
  };

  /** Hands out these adapters in turn (the last one again and again) and notes how often and how many at once. */
  const connectTo = (adapters: (() => Elm327Emulator)[]) => {
    const seen = { opens: 0, opening: 0, mostAtOnce: 0 };
    const made: Elm327Emulator[] = [];
    const session = new ObdSession({
      open: async () => {
        const make = adapters[Math.min(seen.opens, adapters.length - 1)];
        seen.opens++;
        seen.mostAtOnce = Math.max(seen.mostAtOnce, ++seen.opening);
        await new Promise(res => setTimeout(res, 40));
        seen.opening--;
        const emu = make();
        made.push(emu);
        return emu;
      },
      canReconnect: true,
      timeScale: SCALE,
    });
    return { session, seen, stop: async () => { await session.stop(); made.forEach(e => e.sim.destroy()); } };
  };
  const good = () => new Elm327Emulator({ ignition: 'running', timeScale: SCALE });

  it('starts one reconnect, not two that fight over the adapter', async () => {
    const { session, seen, stop } = connectTo([() => dropsOn('ATE0'), good]);
    await session.start();
    await waitFor(() => session.vehicleState === 'running', 8000, 'running after the drop');
    await new Promise(res => setTimeout(res, 400)); // a second loop would have opened its own link by now
    expect(seen.mostAtOnce).toBe(1);
    expect(seen.opens).toBe(2);
    expect(session.linkState).toBe('ready');
    await stop();
  });

  it('tries again when the link drops during a reconnect, instead of saying the car is off', async () => {
    const first = new Elm327Emulator({ ignition: 'running', timeScale: SCALE });
    const { session, seen, stop } = connectTo([() => first, () => dropsOn('ATE0'), good]);
    await session.start();
    await waitFor(() => session.vehicleState === 'running', 5000, 'running');
    first.dropLink('Bluetooth link lost');
    await waitFor(() => seen.opens === 3 && session.vehicleState === 'running', 10000, 'running on the third link');
    await stop();
  });
});

describe('adapter that is not there yet (sleeps with the car)', () => {
  it('keeps waiting and connects as soon as the adapter appears', async () => {
    let attempts = 0;
    let emu = null as Elm327Emulator | null;
    const links: LinkState[] = [];
    const session = new ObdSession(
      {
        open: async () => {
          attempts++;
          if (attempts < 3) throw new Error('Could not connect to FIXD. Is it plugged in and in range?');
          emu = new Elm327Emulator({ ignition: 'running', timeScale: SCALE });
          return emu;
        },
        canReconnect: true,
        timeScale: SCALE,
      },
      { onLink: s => links.push(s) }
    );
    await session.start(); // does not throw: it waits
    expect(links).toContain('reconnecting');
    await waitFor(() => session.linkState === 'ready' && session.vehicleState === 'running', 15000, 'connected and running');
    expect(attempts).toBe(3);
    await session.stop();
    (emu as Elm327Emulator | null)?.sim.destroy();
  });

  it('gives up straight away on a device that is not an OBD adapter', async () => {
    const session = new ObdSession(
      { open: async () => { throw new Error('This Bluetooth device does not look like an OBD-II adapter (no serial service found).'); }, canReconnect: true, timeScale: SCALE },
      {}
    );
    await expect(session.start()).rejects.toThrow(/does not look like/);
    expect(session.linkState).toBe('closed');
  });
});
