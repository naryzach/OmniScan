import { ObdTransport } from '../obd/transport';
import { VehicleSimulatorEngine, SIMULATION_SCENARIOS } from './vehicleSimulator';
import { VehicleTelemetry } from '../../types/obd';

export type Ignition = 'off' | 'on' | 'running';
export type BusKind = 'can' | 'iso9141' | 'j1850';

export interface EmulatorOptions {
  scenarioId?: string;
  bus?: BusKind;
  ignition?: Ignition;
  /** 1 = realistic adapter delays, 0.02 = fast for tests. */
  timeScale?: number;
  /** BLE notification payload size. Real adapters split replies into 20 byte chunks. */
  chunkSize?: number;
  /** Behave like a clone that does not know the trailing "expected replies" digit. */
  rejectCountSuffix?: boolean;
}

const VEHICLE_PROTO: Record<BusKind, string> = { can: '6', iso9141: '3', j1850: '2' };
const PROTO_NAME: Record<string, string> = {
  '1': 'SAE J1850 PWM', '2': 'SAE J1850 VPW', '3': 'ISO 9141-2', '4': 'ISO 14230-4 (KWP 5 baud)',
  '5': 'ISO 14230-4 (KWP fast)', '6': 'ISO 15765-4 (CAN 11/500)', '7': 'ISO 15765-4 (CAN 29/500)',
};

const hex2 = (n: number) => (n & 0xff).toString(16).toUpperCase().padStart(2, '0');
const hexLine = (bytes: number[]) => bytes.map(hex2).join(' ');
const clamp8 = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
const u16 = (n: number) => [(Math.round(n) >> 8) & 0xff, Math.round(n) & 0xff];

/** PID -> bytes, the inverse of pidDefinitions. */
const ENCODERS: Record<string, (t: VehicleTelemetry) => number[]> = {
  '0104': t => [clamp8((t.engineLoadPct * 255) / 100)],
  '0105': t => [clamp8(((t.coolantTempF - 32) * 5) / 9 + 40)],
  '0106': t => [clamp8((t.stftBank1Pct * 128) / 100 + 128)],
  '0107': t => [clamp8((t.ltftBank1Pct * 128) / 100 + 128)],
  '010A': t => [clamp8(t.fuelPressurePsi / 0.145038 / 3)],
  '010B': t => [clamp8(t.mapKpa)],
  '010C': t => u16(t.rpm * 4),
  '010D': t => [clamp8(t.speedMph / 0.621371)],
  '010E': t => [clamp8((t.timingAdvanceDeg + 64) * 2)],
  '010F': t => [clamp8(((t.intakeAirTempF - 32) * 5) / 9 + 40)],
  '0110': t => u16(t.mafGramsSec * 100),
  '0111': t => [clamp8((t.throttlePosPct * 255) / 100)],
  '0114': t => [clamp8(t.o2Bank1Sensor1Volts * 200)],
  '0115': t => [clamp8(t.o2Bank1Sensor2Volts * 200)],
  '011F': t => u16(t.engineRunTimeSec),
  '012F': t => [clamp8((t.fuelLevelPct * 255) / 100)],
  '0133': t => [clamp8(t.baroPressureKpa)],
  '0142': t => u16(t.batteryVoltage * 1000),
  '0146': t => [clamp8(((t.ambientAirTempF - 32) * 5) / 9 + 40)],
  '015C': t => [clamp8(((t.oilTempF ?? 200) - 32) * 5 / 9 + 40)],
};

function dtcBytes(code: string): number[] {
  const prefix = 'PCBU'.indexOf(code[0]);
  const b1 = (prefix << 6) | (parseInt(code[1], 16) << 4) | parseInt(code[2], 16);
  const b2 = (parseInt(code[3], 16) << 4) | parseInt(code[4], 16);
  return [b1, b2];
}

export class Elm327Emulator implements ObdTransport {
  public readonly kind = 'demo' as const;
  public readonly deviceId = 'demo-adapter';
  public readonly deviceName = 'Demo ELM327 Adapter';
  public onData: (chunk: string) => void = () => {};
  public onClose: (reason?: string) => void = () => {};

  public readonly sim: VehicleSimulatorEngine;
  private bus: BusKind;
  private ignition: Ignition;
  private scale: number;
  private chunk: number;
  private rejectSuffix: boolean;

  // adapter state
  private echo = true;
  private protoSetting = '0'; // '0' auto, '6' fixed, 'A6' auto starting with 6
  private locked = false; // protocol found for the current session
  private inbuf = '';
  private lastCmd = '';
  private busyTimer: ReturnType<typeof setTimeout> | null = null;
  private busy = false;
  private closed = false;
  private mute = 0;
  private obdBackoffUntil = 0;

  /** Counters for tests. */
  public stats = { commands: 0, aborted: 0, searches: 0 };

  constructor(opts: EmulatorOptions = {}) {
    this.scale = opts.timeScale ?? 1;
    this.chunk = opts.chunkSize ?? 20;
    this.rejectSuffix = opts.rejectCountSuffix ?? false;
    this.bus = opts.bus ?? 'can';
    this.ignition = opts.ignition ?? 'running';
    this.sim = new VehicleSimulatorEngine(opts.scenarioId ?? SIMULATION_SCENARIOS[0].id);
    this.applyIgnition();
  }

  // ---- controls used by the demo UI and tests ---------------------------------------------

  public setIgnition(state: Ignition) {
    if (this.ignition === state) return;
    const wasAwake = this.ignition !== 'off';
    this.ignition = state;
    if (state === 'off' && wasAwake) this.locked = false;
    this.applyIgnition();
  }

  public getIgnition(): Ignition {
    return this.ignition;
  }

  public setBus(bus: BusKind) {
    this.bus = bus;
    this.locked = false;
  }

  public setThrottle(pct: number) {
    this.sim.setThrottle(pct);
  }

  /** Swallow every byte written for the next ms (simulates a stuck link). */
  public muteFor(ms: number) {
    this.mute = Date.now() + ms * this.scale;
  }

  public dropLink(reason = 'Demo adapter unplugged') {
    this.closed = true;
    this.sim.destroy();
    this.onClose(reason);
  }

  private applyIgnition() {
    const engineShouldRun = this.ignition === 'running';
    if (this.sim.isEngineRunning() !== engineShouldRun) this.sim.toggleEngine();
  }

  private get t(): VehicleTelemetry {
    return this.sim.getTelemetry();
  }

  public start() {
    // the simulator ticks on its own timer; nothing to wire up
  }

  // ---- ObdTransport ----------------------------------------------------------------------

  public async write(data: string): Promise<void> {
    if (this.closed) throw new Error('Demo link closed');
    if (Date.now() < this.mute) return;

    if (this.busy) {
      // any byte interrupts a running search / init: the adapter prints STOPPED and the new text is lost
      this.stats.aborted++;
      if (this.busyTimer) clearTimeout(this.busyTimer);
      this.busyTimer = null;
      this.busy = false;
      this.inbuf = '';
      this.emit('STOPPED\r\r>');
      return;
    }

    if (this.echo) this.emit(data);
    this.inbuf += data;
    let idx: number;
    while ((idx = this.inbuf.search(/[\r\n]/)) >= 0) {
      const cmd = this.inbuf.slice(0, idx).trim();
      this.inbuf = this.inbuf.slice(idx + 1);
      this.stats.commands++;
      this.handle(cmd === '' ? this.lastCmd : cmd);
      if (cmd !== '') this.lastCmd = cmd;
      if (this.busy) break;
    }
  }

  public async close(): Promise<void> {
    this.closed = true;
    if (this.busyTimer) clearTimeout(this.busyTimer);
    this.sim.destroy();
  }

  // ---- adapter logic ---------------------------------------------------------------------

  private emit(text: string) {
    for (let i = 0; i < text.length; i += this.chunk) {
      const part = text.slice(i, i + this.chunk);
      // deliver asynchronously like a real BLE notification
      setTimeout(() => { if (!this.closed) this.onData(part); }, 0);
    }
  }

  private reply(lines: string[], delayMs: number) {
    this.busy = true;
    this.busyTimer = setTimeout(() => {
      this.busy = false;
      this.busyTimer = null;
      this.emit(lines.join('\r') + (lines.length ? '\r' : '') + '\r>');
    }, delayMs * this.scale);
  }

  private async replyWithPrefix(prefix: string, lines: string[], delayMs: number) {
    this.emit(prefix + '\r');
    this.reply(lines, delayMs);
  }

  private volts(): number {
    if (this.ignition === 'running') return Number((14.1 + Math.random() * 0.2).toFixed(1));
    if (this.ignition === 'on') return Number((12.2 + Math.random() * 0.1).toFixed(1));
    return Number((12.6 + Math.random() * 0.1).toFixed(1));
  }

  private handle(raw: string) {
    const cmd = raw.replace(/\s+/g, '').toUpperCase();

    if (cmd.startsWith('AT')) return this.handleAt(cmd);
    if (/^[0-9A-F]+$/.test(cmd)) return this.handleObd(cmd);
    return this.reply(['?'], 20);
  }

  private handleAt(cmd: string) {
    if (cmd === 'ATZ' || cmd === 'ATWS') {
      this.echo = true;
      this.protoSetting = '0';
      this.locked = false;
      return this.replyWithPrefix('', ['', 'ELM327 v1.5'], 700);
    }
    if (cmd === 'ATI') return this.reply(['ELM327 v1.5'], 20);
    if (cmd === 'ATE0') { this.echo = false; return this.reply(['OK'], 20); }
    if (cmd === 'ATE1') { this.echo = true; return this.reply(['OK'], 20); }
    if (cmd === 'ATRV') return this.reply([`${this.volts().toFixed(1)}V`], 40);
    if (cmd === 'ATDPN') {
      const n = this.locked ? VEHICLE_PROTO[this.bus] : this.protoSetting.replace('A', '');
      return this.reply([(this.protoSetting.startsWith('A') || this.protoSetting === '0' ? 'A' : '') + n], 20);
    }
    if (cmd === 'ATDP') {
      const n = this.locked ? VEHICLE_PROTO[this.bus] : this.protoSetting.replace('A', '');
      return this.reply([(this.protoSetting.startsWith('A') || this.protoSetting === '0' ? 'AUTO, ' : '') + (PROTO_NAME[n] ?? 'AUTO')], 20);
    }
    if (cmd.startsWith('ATSP')) {
      this.protoSetting = cmd.slice(4) || '0';
      this.locked = false;
      return this.reply(['OK'], 20);
    }
    if (/^AT(L|H|S|CAF|AT|ST|M|D|R|CFC|SH|BI)/.test(cmd)) return this.reply(['OK'], 20);
    return this.reply(['?'], 20);
  }

  private awake(): boolean {
    return this.ignition !== 'off';
  }

  private protocolMatches(): boolean {
    const n = this.protoSetting.replace('A', '');
    return n === '0' || n === VEHICLE_PROTO[this.bus];
  }

  /** Wire format of a payload: single frame, ISO-TP multi frame (CAN) or several 7 byte lines. */
  private frame(payload: number[]): string[] {
    if (this.bus !== 'can') return [hexLine(payload)];
    if (payload.length <= 7) return [hexLine(payload)];
    // ELM327 prints the ISO-TP length as three hex digits, then numbered 7 byte segments
    const lines = [payload.length.toString(16).toUpperCase().padStart(3, '0')];
    let seg = 0;
    lines.push(`0: ${hexLine(payload.slice(0, 6))}`);
    let i = 6;
    while (i < payload.length) {
      seg++;
      lines.push(`${seg.toString(16).toUpperCase()}: ${hexLine(payload.slice(i, i + 7))}`);
      i += 7;
    }
    return lines;
  }

  private dtcReply(service: number, codes: string[]): string[] {
    if (this.bus === 'can') {
      const payload = [service, codes.length, ...codes.flatMap(dtcBytes)];
      return this.frame(payload);
    }
    // older protocols: no count byte, up to 3 codes per message, padded with 00 00
    if (codes.length === 0) return [hexLine([service, 0, 0, 0, 0, 0, 0])];
    const lines: string[] = [];
    for (let i = 0; i < codes.length; i += 3) {
      const group = codes.slice(i, i + 3).flatMap(dtcBytes);
      while (group.length < 6) group.push(0);
      lines.push(hexLine([service, ...group]));
    }
    return lines;
  }

  private handleObd(cmd: string) {
    this.obdBackoffUntil = 0;
    // optional trailing "expected responses" digit (e.g. 010C1)
    if (cmd.length % 2 === 1 && this.rejectSuffix) return this.reply(['?'], 20);
    const body = cmd.length % 2 === 1 ? cmd.slice(0, -1) : cmd;
    const mode = parseInt(body.slice(0, 2), 16);

    // ---- connection phase -----------------------------------------------------------------
    if (!this.locked) {
      this.stats.searches++;
      const isAuto = this.protoSetting === '0' || this.protoSetting.startsWith('A');
      if (!this.awake()) {
        const wait = isAuto ? 7000 : 1500;
        return this.replyWithPrefix(isAuto ? 'SEARCHING...' : '', ['UNABLE TO CONNECT'], wait);
      }
      if (!this.protocolMatches()) return this.replyWithPrefix('', ['UNABLE TO CONNECT'], 1800);
      this.locked = true;
      const initMs = this.bus === 'can' ? (isAuto ? 1200 : 150) : this.bus === 'iso9141' ? 4800 : 1500;
      const prefix: string[] = [];
      if (isAuto) prefix.push('SEARCHING...');
      if (this.bus === 'iso9141') prefix.push('BUS INIT: OK');
      this.emit(prefix.map(p => p + '\r').join(''));
      return this.respond(mode, body, initMs);
    }

    if (!this.awake()) {
      this.locked = false;
      return this.reply(['NO DATA'], 350);
    }
    return this.respond(mode, body, this.bus === 'can' ? 45 : 120);
  }

  private supportedPids(): Set<number> {
    return new Set(Object.keys(ENCODERS).map(k => parseInt(k.slice(2), 16)));
  }

  private respond(mode: number, body: string, delay: number) {
    const pid = parseInt(body.slice(2, 4) || '0', 16);
    const t = this.t;
    const noData = () => this.reply(['NO DATA'], Math.max(delay, 300));

    if (mode === 0x01) {
      if (pid === 0x00 || pid === 0x20 || pid === 0x40 || pid === 0x60) {
        const sup = this.supportedPids();
        const mask = [0, 0, 0, 0];
        for (let n = 1; n <= 31; n++) {
          if (sup.has(pid + n)) mask[Math.floor((n - 1) / 8)] |= 0x80 >> ((n - 1) % 8);
        }
        // bit 32 says "the next block of 32 PIDs has something in it"
        if ([...sup].some(p => p > pid + 32)) mask[3] |= 0x01;
        return this.reply(this.frame([0x41, pid, ...mask]), delay);
      }
      if (pid === 0x01) {
        const confirmed = this.sim.getDtcs().filter(d => d.type === 'confirmed').length;
        const mil = confirmed > 0 ? 0x80 : 0;
        const mon = this.sim.getMonitors();
        const rd = (id: string) => mon.find(m => m.id === id)?.status;
        let c = 0, d = 0;
        const bits: [string, number][] = [['catalyst', 0x01], ['evap', 0x04], ['o2', 0x20], ['o2_heater', 0x40], ['egr', 0x80]];
        for (const [id, bit] of bits) {
          const s = rd(id);
          if (s && s !== 'not_supported') { c |= bit; if (s === 'not_ready') d |= bit; }
        }
        let b = 0x07;
        if (rd('misfire') === 'not_ready') b |= 0x10;
        return this.reply(this.frame([0x41, 0x01, mil | (confirmed & 0x7f), b, c, d]), delay);
      }
      const enc = ENCODERS[`01${hex2(pid)}`];
      if (!enc || !this.supportedPids().has(pid)) return noData();
      return this.reply(this.frame([0x41, pid, ...enc(t)]), delay);
    }

    if (mode === 0x03 || mode === 0x07 || mode === 0x0a) {
      const type = mode === 0x03 ? 'confirmed' : mode === 0x07 ? 'pending' : 'permanent';
      const codes = this.sim.getDtcs().filter(d => d.type === type).map(d => d.code);
      if (mode === 0x0a && this.bus !== 'can') return noData();
      return this.reply(this.dtcReply(mode + 0x40, codes), delay + 150);
    }

    if (mode === 0x04) {
      if (this.ignition === 'running') return this.reply(this.frame([0x7f, 0x04, 0x22]), delay);
      this.sim.clearCodes();
      return this.reply(this.frame([0x44]), delay + 200);
    }

    if (mode === 0x02) {
      const ff = this.sim.getFreezeFrame();
      if (pid === 0x02) {
        const dtc = ff?.dtc;
        return dtc ? this.reply(this.frame([0x42, 0x02, 0x00, ...dtcBytes(dtc)]), delay) : noData();
      }
      if (!ff) return noData();
      const snap = { ...t, rpm: ff.rpm, speedMph: ff.speed, coolantTempF: ff.coolantTempF, engineLoadPct: ff.engineLoadPct,
        stftBank1Pct: ff.stftBank1Pct, ltftBank1Pct: ff.ltftBank1Pct, throttlePosPct: ff.throttlePosPct,
        fuelPressurePsi: ff.fuelPressurePsi ?? 0, intakeAirTempF: ff.intakeTempF ?? 0 } as VehicleTelemetry;
      const enc = ENCODERS[`01${hex2(pid)}`];
      if (!enc) return noData();
      return this.reply(this.frame([0x42, pid, 0x00, ...enc(snap)]), delay);
    }

    if (mode === 0x09 && pid === 0x02) {
      const vin = this.sim.getVehicleProfile().vin;
      const chars = [...vin].map(c => c.charCodeAt(0));
      if (this.bus === 'can') return this.reply(this.frame([0x49, 0x02, 0x01, ...chars]), delay + 100);
      const lines: string[] = [];
      const padded = [0, 0, 0, ...chars];
      for (let i = 0; i < padded.length; i += 4) {
        lines.push(hexLine([0x49, 0x02, lines.length + 1, ...padded.slice(i, i + 4)]));
      }
      return this.reply(lines, delay + 200);
    }

    if (mode === 0x06) {
      if (this.bus !== 'can') return noData();
      // one monitor: MID 0x21 (catalyst bank 1), reported in the second block of 32
      if (pid === 0x00) return this.reply(this.frame([0x46, 0x00, 0x00, 0x00, 0x00, 0x01]), delay);
      if (pid === 0x20) return this.reply(this.frame([0x46, 0x20, 0x80, 0x00, 0x00, 0x00]), delay);
      if (pid === 0x21) {
        // record: MID, TID, UAS, value(2), min(2), max(2)
        return this.reply(this.frame([0x46, 0x21, 0x01, 0x01, 0x00, 0x26, 0x00, 0x00, 0x00, 0x60]), delay);
      }
      return noData();
    }

    return this.reply(this.frame([0x7f, mode, 0x11]), delay);
  }
}

export function createDemoAdapter(opts: EmulatorOptions = {}): Elm327Emulator {
  const e = new Elm327Emulator(opts);
  e.start();
  return e;
}
