import { ElmClient, ElmReply, ElmError } from './elm';
import { ObdTransport, LogEntry, BLUETOOTH_OFF, sleep, clock } from './transport';
import { PID_DEFINITIONS, ALL_PID_CODES } from './pidDefinitions';
import {
  decodeLivePid, parseSupportedPids, parseDTCResponse, parseReadinessMonitors, ReadinessResult,
  parseVinResponse, findResponse, findNegativeResponse, toMessages, decodeFreezeFramePid,
  decodeFreezeFrameDtc, buildFreezeFrame, parseMode06SupportMask, parseMode06Results, parseMode06Legacy,
} from './parse';
import { DTC, FreezeFrameData, Mode06Item } from '../../types/obd';

export type LinkState = 'idle' | 'connecting' | 'ready' | 'reconnecting' | 'closed';
/**
 * asleep       adapter answers, the car does not (ignition off / ECU asleep / not yet found)
 * ignition_on  the ECU answers, engine not turning
 * running      the ECU answers and RPM > 0
 */
export type VehicleState = 'unknown' | 'asleep' | 'ignition_on' | 'running';

export interface DtcScan {
  confirmed: DTC[];
  pending: DTC[];
  permanent: DTC[];
  ok: boolean;
  /** Every code request got a definite answer (data or NO DATA); false if one timed out or errored. */
  complete?: boolean;
  error?: string;
}

export interface ScanResult {
  supported: Set<string> | null;
  vin: string | null;
  protocolName: string | null;
  dtcs: DtcScan;
  readiness: ReadinessResult | null;
}

export interface SessionCallbacks {
  onLink?: (state: LinkState, message: string) => void;
  onVehicle?: (state: VehicleState, reason: string) => void;
  onPid?: (pid: string, value: number) => void;
  onVoltage?: (volts: number) => void;
  onLog?: (entry: LogEntry) => void;
  /** The ECU has started answering (first contact, or again after the car was off). */
  onEcuOnline?: () => void;
  onReadiness?: (r: ReadinessResult) => void;
  /** Number of stored codes or MIL state changed in the ECU. */
  onDtcCountChange?: (count: number, mil: boolean) => void;
  onSupportedPids?: (pids: Set<string>) => void;
  onProtocol?: (name: string, isCan: boolean) => void;
  onStats?: (stats: { requestsPerSecond: number; timeouts: number }) => void;
}

export interface SessionOptions {
  /** Opens a fresh transport. Called again for each reconnect attempt. */
  open: () => Promise<ObdTransport>;
  /** First transport, if the caller already opened it (avoids opening twice). */
  initial?: ObdTransport;
  canReconnect: boolean;
  savedProtocol?: string;
  saveProtocol?: (proto: string) => void;
  /** 1 = real time. Tests pass a small number. */
  timeScale?: number;
}

const CAN_PROTOCOLS = new Set(['6', '7', '8', '9', 'A', 'B', 'C']);
const FALLBACK_PIDS = ['010C', '010D', '0111', '0104', '0105', '0106', '0107', '0110', '010B', '010F', '0114', '0115', '010E', '012F', '0133'];
const RUNNING_VOLTS = 13.2;

export class ObdSession {
  private elm: ElmClient | null = null;
  private transport: ObdTransport | null = null;
  private link: LinkState = 'idle';
  private vehicle: VehicleState = 'unknown';
  private stopped = false;
  private reconnecting = false;
  private releasing: Promise<void> = Promise.resolve();
  private runId = 0;
  private scale: number;

  private supported: Set<string> | null = null;
  private noDataHits = new Map<string, number>();
  private unsupported = new Set<string>();
  private suspendedUntil = new Map<string, number>();
  private focus = new Set<string>();
  private normalRing = 0;
  private slowRing = 0;

  private protocolNum: string | null = null;
  private fixedProtocol = false;
  private isCan = true;
  private probeFails = 0;
  private hbFails = 0;
  private zeroRpmSamples = 0;
  private lastVolts: number | null = null;
  private lastVoltsAt = 0;
  private lastStatusAt = 0;
  private lastDtcCount = -1;
  private lastMil = false;
  private requestCount = 0;
  private statsAt = Date.now();
  private timeouts = 0;
  private needsReinit = false;
  /** "010C1": ask the adapter to stop waiting after the first reply. Only used once the adapter has proven it understands it. */
  private countSuffix: 'unknown' | 'on' | 'off' = 'unknown';

  constructor(private opts: SessionOptions, private cb: SessionCallbacks = {}) {
    this.scale = opts.timeScale ?? 1;
    this.fixedProtocol = !!opts.savedProtocol;
  }

  // ---- public state -------------------------------------------------------------------------

  public get linkState(): LinkState { return this.link; }
  public get vehicleState(): VehicleState { return this.vehicle; }
  public get supportedPids(): Set<string> | null { return this.supported; }
  public get deviceName(): string { return this.transport?.deviceName ?? ''; }
  public get deviceId(): string { return this.transport?.deviceId ?? ''; }
  public get isCanBus(): boolean { return this.isCan; }
  public get usesFastRequests(): boolean { return this.countSuffix === 'on'; }

  /** PIDs the UI is showing right now; they are refreshed every cycle. */
  public setFocusPids(codes: string[]) {
    this.focus = new Set(codes.slice(0, 8));
  }

  private T(ms: number) { return Math.max(5, Math.round(ms * this.scale)); }

  // ---- lifecycle ----------------------------------------------------------------------------

  public async start(): Promise<void> {
    this.stopped = false;
    this.setLink('connecting', 'Opening Bluetooth link...');
    try {
      const transport = this.opts.initial ?? await this.opts.open();
      if (this.stopped) {
        try { await transport.close(); } catch { /* ignore */ }
        return;
      }
      await this.attach(transport);
      await this.initAdapter();
      if (this.stopped) return;
    } catch (err: any) {
      this.elm?.close();
      if (this.reconnecting) return; // the link dropped during set-up, and that has started the reconnect loop
      await this.release();
      if (this.stopped) return;
      // A sensor that sleeps with the car (FIXD and others) is simply not there yet: keep waiting for it
      // instead of failing, unless this device can never work.
      const hopeless = /does not look like an OBD-II adapter/i.test(err?.message ?? '');
      if (this.opts.canReconnect && !hopeless && !this.stopped) {
        void this.reconnectLoop(err?.message || 'The adapter is not answering');
        return;
      }
      this.setLink('closed', err?.message || 'Could not connect');
      throw err;
    }
    this.setLink('ready', `Connected to ${this.transport?.deviceName ?? 'adapter'}`);
    void this.mainLoop(++this.runId);
  }

  public async stop(): Promise<void> {
    this.stopped = true;
    this.runId++;
    this.elm?.close('Disconnected');
    await this.release();
    this.setLink('closed', 'Disconnected');
    this.setVehicle('unknown', 'Disconnected');
  }

  private async attach(transport: ObdTransport) {
    this.transport = transport;
    const elm = new ElmClient(transport, this.scale);
    elm.onLog = e => this.cb.onLog?.(e);
    const lost = (reason: string) => { if (this.transport === transport) this.handleLinkLoss(reason); };
    elm.onStall = () => lost('The adapter stopped responding');
    transport.onClose = reason => lost(reason ?? 'Link lost');
    this.elm = elm;
  }

  /** Lets go of the current link. A new one must not open before this is done: closing late would cut it off. */
  private release(): Promise<void> {
    const transport = this.transport;
    this.transport = null;
    if (transport) this.releasing = this.releasing.then(() => transport.close()).catch(() => { /* already gone */ });
    return this.releasing;
  }

  private alive(id: number): boolean {
    return !this.stopped && id === this.runId && !!this.elm && !this.elm.isClosed;
  }

  private setLink(state: LinkState, message: string) {
    this.link = state;
    this.cb.onLink?.(state, message);
  }

  private setVehicle(state: VehicleState, reason: string) {
    if (this.vehicle === state) return;
    this.vehicle = state;
    this.cb.onVehicle?.(state, reason);
    this.cb.onLog?.({ timestamp: clock(), direction: 'system', message: `Vehicle: ${state.replace('_', ' ')} (${reason})` });
  }

  private handleLinkLoss(reason: string) {
    if (this.stopped) return;
    this.elm?.close(reason);
    if (this.reconnecting) return; // setting up the new link fails now, and the loop tries again
    this.runId++;
    this.setVehicle('unknown', 'Adapter link lost');
    if (!this.opts.canReconnect) {
      this.setLink('closed', reason);
      return;
    }
    void this.reconnectLoop(reason);
  }

  private async reconnectLoop(reason: string) {
    this.reconnecting = true;
    const backoff = [1500, 3000, 5000, 8000];
    let attempt = 0;
    let bluetoothOff = reason === BLUETOOTH_OFF;
    try {
      while (!this.stopped) {
        this.setLink('reconnecting', bluetoothOff ? BLUETOOTH_OFF : attempt === 0 ? `${reason}. Reconnecting...` : `Reconnecting (try ${attempt + 1})...`);
        await this.release();
        await sleep(this.T(backoff[Math.min(attempt, backoff.length - 1)]));
        if (this.stopped) return;
        try {
          const transport = await this.opts.open();
          if (this.stopped) {
            await transport.close();
            return;
          }
          await this.attach(transport);
          await this.initAdapter();
          this.reconnecting = false;
          this.lastDtcCount = -1;
          this.setLink('ready', `Reconnected to ${transport.deviceName}`);
          void this.mainLoop(++this.runId);
          return;
        } catch (err: any) {
          this.elm?.close();
          bluetoothOff = err?.message === BLUETOOTH_OFF;
          attempt++;
        }
      }
    } finally {
      this.reconnecting = false;
    }
  }

  // ---- adapter initialization ---------------------------------------------------------------

  private async at(cmd: string, timeoutMs = 1500): Promise<ElmReply | null> {
    try {
      return await this.elm!.exec(cmd, { timeoutMs: this.T(timeoutMs), priority: 9, log: true });
    } catch (err) {
      if (err instanceof ElmError && err.kind === 'closed') throw err;
      return null; // one failed setting must not abort the whole connection
    }
  }

  private async initAdapter() {
    let version = '';
    let alive = false;
    for (let i = 0; i < 3 && !alive; i++) {
      const r = await this.at('ATZ', 3500);
      if (r) {
        alive = true;
        version = r.lines.find(l => /ELM|STN|OBD|v\d/i.test(l)) ?? '';
      }
    }
    if (!alive) {
      const r = await this.at('ATI', 2000);
      if (!r) throw new Error('The adapter did not answer. Make sure it is an ELM327-compatible OBD-II adapter and that it is powered.');
      version = r.lines[0] ?? '';
    }
    this.cb.onLog?.({ timestamp: clock(), direction: 'system', message: `Adapter: ${version || 'unknown firmware'}` });

    await this.applyAdapterSettings();

    if (this.fixedProtocol && this.opts.savedProtocol) {
      await this.at(`ATSP${this.opts.savedProtocol}`);
      this.protocolNum = this.opts.savedProtocol;
      this.isCan = CAN_PROTOCOLS.has(this.opts.savedProtocol);
    } else {
      await this.at('ATSP0');
    }
    this.needsReinit = false;
  }

  private async applyAdapterSettings() {
    await this.at('ATE0');
    await this.at('ATL0');
    await this.at('ATH0');
    await this.at('ATS1');
    await this.at('ATCAF1');
    await this.at('ATAT1');
    await this.at('ATST64'); // ~400 ms to wait for a reply before reporting NO DATA
  }

  // ---- main loop ----------------------------------------------------------------------------

  private async mainLoop(id: number) {
    try {
      while (this.alive(id)) {
        if (this.needsReinit) {
          await this.applyAdapterSettings();
          this.needsReinit = false;
        }
        if (this.vehicle === 'ignition_on' || this.vehicle === 'running') {
          await this.onlineLoop(id);
        } else {
          await this.probeStep(id);
        }
      }
    } catch (err: any) {
      if (err instanceof ElmError && err.kind === 'closed') return;
      this.cb.onLog?.({ timestamp: clock(), direction: 'system', message: `Internal error: ${err?.message || err}` });
      this.handleLinkLoss(`Unexpected error: ${err?.message || err}`);
    }
  }

  private count() { this.requestCount++; }

  private async execSafe(cmd: string, timeoutMs: number, priority = 0, log = false): Promise<ElmReply | null> {
    try {
      this.count();
      return await this.elm!.exec(cmd, { timeoutMs: this.T(timeoutMs), priority, log });
    } catch (err) {
      if (err instanceof ElmError && err.kind === 'closed') throw err;
      this.timeouts++;
      return null;
    }
  }

  private async readVoltage(): Promise<number | null> {
    const r = await this.execSafe('ATRV', 1200);
    if (!r) return null;
    const v = decodeLivePid('ATRV', r.lines);
    if (v !== null && v > 3 && v < 40) {
      this.lastVolts = v;
      this.lastVoltsAt = Date.now();
      this.cb.onVoltage?.(v);
      return v;
    }
    return null;
  }

  /** The car is not answering: watch the battery and knock on the ECU's door now and then. */
  private async probeStep(id: number) {
    const volts = await this.readVoltage();
    if (!this.alive(id)) return;

    const charging = volts !== null && volts >= RUNNING_VOLTS;
    const useAuto = !this.fixedProtocol || this.probeFails % 8 === 7 || (charging && this.probeFails >= 2);

    if (useAuto && this.fixedProtocol) await this.execSafe('ATSP0', 1500, 1);
    // older buses wake the ECU with a slow 5-baud init (about 4 s), CAN answers at once
    const searchMs = useAuto ? 15000 : this.isCan ? 2500 : 8000;
    const reply = await this.execSafe('0100', searchMs, 1, this.probeFails % 10 === 0);
    if (!this.alive(id)) return;

    if (reply && reply.hasData && findResponse(toMessages(reply.lines), [0x41, 0x00])) {
      this.probeFails = 0;
      this.hbFails = 0;
      await this.learnProtocol();
      this.setVehicle('ignition_on', 'The vehicle answered');
      this.cb.onEcuOnline?.();
      return;
    }

    if (useAuto && this.fixedProtocol && this.protocolNum) {
      await this.execSafe(`ATSP${this.protocolNum}`, 1500, 1); // back to the fast fixed protocol
    }
    this.probeFails++;
    this.setVehicle('asleep', charging ? 'Charging voltage but no ECU reply' : 'Ignition off or the car is asleep');
    await sleep(this.T(charging ? 250 : 700));
  }

  /** Remembers which protocol worked so the next connection (and the next wake-up) is quick. */
  private async learnProtocol() {
    const dpn = await this.execSafe('ATDPN', 1500, 2);
    const num = dpn?.lines.join('').toUpperCase().replace(/^A/, '').replace(/[^0-9A-C]/g, '').slice(0, 1);
    if (!num) return;
    this.protocolNum = num;
    this.isCan = CAN_PROTOCOLS.has(num);
    if (num !== this.opts.savedProtocol) this.opts.saveProtocol?.(num);
    this.opts.savedProtocol = num;
    this.fixedProtocol = true;
    const dp = await this.execSafe('ATDP', 1500, 2);
    const name = dp?.lines.join(' ').replace(/^AUTO,\s*/i, '').trim();
    if (name) this.cb.onProtocol?.(name, this.isCan);
  }

  private async ecuLost(reason: string) {
    this.setVehicle('asleep', reason);
    this.hbFails = 0;
    this.zeroRpmSamples = 0;
    this.probeFails = 0;
    if (this.protocolNum) {
      this.fixedProtocol = true;
      await this.execSafe(`ATSP${this.protocolNum}`, 1500, 1);
    }
  }

  private activePids(tier: 'fast' | 'normal' | 'slow'): string[] {
    const now = Date.now();
    const base = this.supported ? ALL_PID_CODES.filter(p => this.supported!.has(p)) : FALLBACK_PIDS;
    return base.filter(p => {
      if (this.unsupported.has(p)) return false;
      if ((this.suspendedUntil.get(p) ?? 0) > now) return false;
      const def = PID_DEFINITIONS[p];
      if (!def) return false;
      if (this.focus.has(p)) return tier === 'fast';
      return def.tier === tier;
    });
  }

  private heartbeatPid(): string {
    const candidates = ['010C', '010D', '0105', '0100'];
    return candidates.find(p => !this.supported || this.supported.has(p) || p === '0100') ?? '0100';
  }

  /** Whether the ECU still answers. Counts the misses in a row, and notes whether the engine turns. */
  private async heartbeat(pid: string): Promise<boolean> {
    const { value } = await this.queryPid(pid);
    if (value === null) {
      this.hbFails++;
      return false;
    }
    this.hbFails = 0;
    this.updateEngineState(pid, value);
    return true;
  }

  private noteNoData(pid: string) {
    const hits = (this.noDataHits.get(pid) ?? 0) + 1;
    this.noDataHits.set(pid, hits);
    const known = this.supported?.has(pid);
    if (known && hits >= 12) {
      this.suspendedUntil.set(pid, Date.now() + 30000);
      this.noDataHits.set(pid, 0);
    } else if (!known && hits >= 3) {
      this.unsupported.add(pid);
    }
  }

  /** One PID round trip. Returns the value, or null with the reason. */
  private async queryPid(pid: string): Promise<{ value: number | null; failed: boolean }> {
    const cmd = this.countSuffix === 'on' && /^01[0-9A-F]{2}$/.test(pid) ? `${pid}1` : pid;
    const r = await this.execSafe(cmd, this.isCan ? 1500 : 3000);
    if (!r) return { value: null, failed: true };
    if (r.flags.has('lvReset') || /ELM327|STN\d/.test(r.raw)) this.needsReinit = true;
    const value = decodeLivePid(pid, r.lines);
    if (value !== null) {
      this.noDataHits.delete(pid);
      this.cb.onPid?.(pid, value);
      return { value, failed: false };
    }
    if (pid !== '0100') {
      if (r.flags.has('noData')) this.noteNoData(pid);
    }
    return { value: null, failed: true };
  }

  /** Tries the "reply count" suffix once. Adapters that do not know it answer "?" and we carry on without it. */
  private async probeCountSuffix() {
    if (this.countSuffix !== 'unknown') return;
    const hb = this.heartbeatPid();
    if (!/^01[0-9A-F]{2}$/.test(hb) || hb === '0100') return;
    const r = await this.execSafe(`${hb}1`, 1500);
    const ok = !!r && !r.flags.has('unknownCmd') && decodeLivePid(hb, r.lines) !== null;
    this.countSuffix = ok ? 'on' : 'off';
    this.cb.onLog?.({ timestamp: clock(), direction: 'system', message: ok ? 'Adapter supports fast requests' : 'Adapter does not support fast requests, using standard timing' });
  }

  private async onlineLoop(id: number) {
    await this.probeCountSuffix();
    let cycle = 0;
    while (this.alive(id) && (this.vehicle === 'ignition_on' || this.vehicle === 'running')) {
      if (this.needsReinit) {
        await this.applyAdapterSettings();
        this.needsReinit = false;
      }

      // 1. heartbeat: tells us whether the ECU is still there and whether the engine turns
      const hb = this.heartbeatPid();
      if (!(await this.heartbeat(hb))) {
        if (!this.alive(id)) return;
        if (this.hbFails >= 3) {
          await this.ecuLost('The ECU stopped answering');
          return;
        }
        await sleep(this.T(80));
        continue;
      }

      // 2. fast values every cycle, then rotate through the rest
      const batch = this.activePids('fast').filter(p => p !== hb);
      const normal = this.activePids('normal');
      const perCycle = this.isCan ? (this.vehicle === 'running' ? 3 : 4) : 2;
      for (let i = 0; i < perCycle && normal.length > 0; i++) batch.push(normal[this.normalRing++ % normal.length]);
      // on a 10 kbaud bus a full cycle takes over a second: sample RPM again so the gauge stays lively
      if (!this.isCan && hb === '010C' && this.vehicle === 'running') batch.push(hb);
      if (cycle % 3 === 0) {
        const slow = this.activePids('slow');
        if (slow.length > 0) batch.push(slow[this.slowRing++ % slow.length]);
      }

      // 3. ask for them. When one fails: is it that sensor, or has the car gone quiet? Finding out at once saves
      // waiting for all the others to time out, with old numbers on screen (up to 25 s when the car is switched off)
      let quiet = false;
      for (const pid of batch) {
        if (!this.alive(id)) return;
        const { value } = await this.queryPid(pid);
        if (pid === '010D' && value !== null && hb !== '010C') this.updateEngineState(pid, value);
        if (value === null && pid !== hb && this.alive(id) && !(await this.heartbeat(hb))) { quiet = true; break; }
      }
      if (!this.alive(id)) return;
      if (quiet) continue;

      // 4. battery voltage from the adapter, cheap and independent of the ECU
      if (Date.now() - this.lastVoltsAt > this.T(2000)) await this.readVoltage();

      // 5. stored-code count / MIL / readiness, so new codes show up without a manual scan
      if (Date.now() - this.lastStatusAt > this.T(8000)) await this.refreshStatus();

      this.reportStats();
      cycle++;
      await sleep(this.vehicle === 'running' ? this.T(5) : this.T(120));
    }
  }

  private updateEngineState(pid: string, value: number) {
    if (pid === '010C') {
      if (value > 0) {
        this.zeroRpmSamples = 0;
        this.setVehicle('running', `Engine running at ${value} RPM`);
      } else if (this.vehicle === 'running') {
        // two zero readings in a row before we call the engine stopped
        if (++this.zeroRpmSamples >= 2) this.setVehicle('ignition_on', 'Engine stopped, ignition on');
      }
    } else if (pid === '010D' && value > 0) {
      this.setVehicle('running', 'The vehicle is moving');
    } else if (this.lastVolts !== null && this.lastVolts >= RUNNING_VOLTS && this.vehicle === 'ignition_on') {
      this.setVehicle('running', 'Charging voltage present');
    }
  }

  private async refreshStatus() {
    this.lastStatusAt = Date.now();
    const r = await this.execSafe('0101', 2500, 0);
    if (!r || !r.hasData) return;
    const ready = parseReadinessMonitors(r.lines);
    if (ready.monitors.length === 0) return;
    this.cb.onReadiness?.(ready);
    if (ready.dtcCount !== this.lastDtcCount || ready.milActive !== this.lastMil) {
      const first = this.lastDtcCount === -1;
      this.lastDtcCount = ready.dtcCount;
      this.lastMil = ready.milActive;
      if (!first) this.cb.onDtcCountChange?.(ready.dtcCount, ready.milActive);
    }
  }

  private reportStats() {
    const now = Date.now();
    if (now - this.statsAt < this.T(2000)) return;
    const rps = Math.round((this.requestCount * 1000) / (now - this.statsAt));
    this.cb.onStats?.({ requestsPerSecond: rps, timeouts: this.timeouts });
    this.requestCount = 0;
    this.statsAt = now;
  }

  // ---- on-demand diagnostics (higher priority than polling) ---------------------------------

  private async ask(cmd: string, timeoutMs: number, priority = 4): Promise<ElmReply | null> {
    if (!this.elm || this.elm.isClosed) return null;
    return this.execSafe(cmd, timeoutMs, priority, true);
  }

  public async readSupportedPids(): Promise<Set<string> | null> {
    const all = new Set<string>();
    let any = false;
    for (let base = 0x00; base <= 0x60; base += 0x20) {
      const hex = base.toString(16).toUpperCase().padStart(2, '0');
      const r = await this.ask(`01${hex}`, 4000, 3);
      const set = r ? parseSupportedPids(r.lines, base) : new Set<string>();
      if (set.size === 0 && base === 0) break;
      any = any || set.size > 0;
      set.forEach(p => all.add(p));
      const next = `01${(base + 0x20).toString(16).toUpperCase().padStart(2, '0')}`;
      if (!set.has(next)) break;
    }
    if (!any) return null;
    for (const p of ['010C', '010D']) all.add(p); // never starve the essentials
    this.supported = all;
    this.unsupported.clear();
    this.noDataHits.clear();
    this.cb.onSupportedPids?.(all);
    return all;
  }

  public async readVin(): Promise<string | null> {
    const r = await this.ask('0902', 5000, 3);
    if (!r) return null;
    return parseVinResponse(r.lines);
  }

  public async readDtcs(): Promise<DtcScan> {
    const hint = this.protocolNum ? this.isCan : undefined;
    const out: DtcScan = { confirmed: [], pending: [], permanent: [], ok: false };

    const stored = await this.ask('03', 6000);
    if (!stored) {
      out.error = 'The vehicle did not answer the request for stored codes.';
      return out;
    }
    if (stored.hasData) {
      out.confirmed = parseDTCResponse(stored.lines, 'confirmed', hint);
      out.ok = true;
    } else if (stored.flags.has('noData') && this.vehicle !== 'asleep') {
      out.ok = true; // some ECUs answer "NO DATA" when nothing is stored
    } else {
      out.error = stored.raw || 'The vehicle did not answer.';
      return out;
    }

    const pending = await this.ask('07', 6000);
    if (pending?.hasData) out.pending = parseDTCResponse(pending.lines, 'pending', hint);

    const perm = await this.ask('0A', 6000);
    if (perm?.hasData) out.permanent = parseDTCResponse(perm.lines, 'permanent', hint);

    const definite = (r: typeof pending) => !!r && (r.hasData || r.flags.has('noData') || !r.busFailure);
    out.complete = definite(pending) && definite(perm);
    return out;
  }

  public async readReadiness(): Promise<ReadinessResult | null> {
    const r = await this.ask('0101', 4000);
    if (!r?.hasData) return null;
    const ready = parseReadinessMonitors(r.lines);
    return ready.monitors.length ? ready : null;
  }

  public async clearCodes(): Promise<{ ok: boolean; message: string }> {
    const r = await this.ask('04', 6000, 6);
    if (!r) return { ok: false, message: 'The vehicle did not answer.' };
    const msgs = toMessages(r.lines);
    if (findResponse(msgs, [0x44]) !== null) {
      this.lastDtcCount = -1;
      return { ok: true, message: 'Codes cleared. The check engine light should go out; monitors restart their drive cycle.' };
    }
    const nrc = findNegativeResponse(msgs, 0x04);
    if (nrc === 0x22) return { ok: false, message: 'The ECU refused: switch the ignition on but do not start the engine, then try again.' };
    return { ok: false, message: r.raw || 'The ECU refused to clear the codes.' };
  }

  public async readFreezeFrame(): Promise<FreezeFrameData | null> {
    const first = await this.ask('020200', 4000);
    if (!first?.hasData) return null;
    const dtc = decodeFreezeFrameDtc(first.lines);
    if (!dtc) return null;
    const values: Record<string, number> = {};
    for (const pid of ['04', '05', '06', '07', '0A', '0B', '0C', '0D', '0F', '11']) {
      const r = await this.ask(`02${pid}00`, 3000);
      if (!r?.hasData) continue;
      const v = decodeFreezeFramePid(`01${pid}`, r.lines);
      if (v !== null) values[`01${pid}`] = v;
    }
    return buildFreezeFrame(dtc, values);
  }

  public async readMode06(): Promise<Mode06Item[]> {
    const ids: number[] = [];
    for (let base = 0x00; base <= 0xe0; base += 0x20) {
      const r = await this.ask(`06${base.toString(16).toUpperCase().padStart(2, '0')}`, 4000, 3);
      if (!r?.hasData) break;
      const found = parseMode06SupportMask(r.lines, base);
      ids.push(...found.filter(m => m % 0x20 !== 0));
      if (!found.includes(base + 0x20)) break;
    }
    const legacy = !this.isCan;
    const items: Mode06Item[] = [];
    // CAN returns several 9 byte records per request; older buses one 5 byte result per test id (so ask for fewer)
    for (const id of ids.slice(0, legacy ? 16 : 40)) {
      const r = await this.ask(`06${id.toString(16).toUpperCase().padStart(2, '0')}`, 4000, 3);
      if (r?.hasData) items.push(...(legacy ? parseMode06Legacy(r.lines) : parseMode06Results(r.lines)));
    }
    return items;
  }

  /** Everything worth reading once the ECU answers. */
  public async scanVehicle(): Promise<ScanResult> {
    const supported = await this.readSupportedPids();
    const vin = await this.readVin();
    const dp = await this.ask('ATDP', 1500, 3);
    const protocolName = dp?.lines.join(' ').replace(/^AUTO,\s*/i, '').trim() || null;
    const dtcs = await this.readDtcs();
    const readiness = await this.readReadiness();
    if (readiness) {
      this.lastDtcCount = readiness.dtcCount;
      this.lastMil = readiness.milActive;
    }
    return { supported, vin, protocolName, dtcs, readiness };
  }

  /** For the terminal: send anything, get the reply text back. */
  public async raw(cmd: string, timeoutMs = 4000): Promise<string> {
    if (!this.elm || this.elm.isClosed) throw new Error('Not connected');
    const r = await this.elm.exec(cmd, { timeoutMs: this.T(timeoutMs), priority: 10, log: true });
    return r.raw;
  }
}
