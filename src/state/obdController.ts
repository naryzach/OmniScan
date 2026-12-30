import { useSyncExternalStore } from 'react';
import {
  DTC, FreezeFrameData, Mode06Item, ReadinessMonitor, TerminalLog, VehicleProfile, VehicleTelemetry,
} from '../types/obd';
import { ObdSession, LinkState, VehicleState, ScanResult } from '../services/obd/session';
import { ObdTransport, LogEntry } from '../services/obd/transport';
import { BleTransport, cancelPendingBleConnect, pickBleDevice } from '../services/obd/transports/ble';
import { SerialTransport } from '../services/obd/transports/serial';
import { createDemoAdapter, Elm327Emulator, Ignition, BusKind } from '../services/simulation/elm327Emulator';
import { telemetryPatchForPid } from '../services/obd/pidDefinitions';
import { AdapterProfile, SUPPORTED_ADAPTERS, detectAdapterProfile } from '../services/obd/adapterProfiles';
import { DeviceStorage } from '../services/obd/deviceStorage';
import { decodeVin } from '../services/vinDecoder';
import { DriveRecorder } from './driveRecorder';
import { reconcileCodes } from './codeCheck';
import { DriveRecord } from '../services/storage/sessionStorage';
import { rememberReadings } from '../services/storage/carReadings';
import { EventStorage } from '../services/events/eventStorage';

export type ConnectionKind = 'ble' | 'serial' | 'demo';
export type ScanState = 'idle' | 'scanning' | 'done' | 'error';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'warning' | 'error';
  text: string;
}

export const EMPTY_TELEMETRY: VehicleTelemetry = {
  rpm: 0, speedMph: 0, coolantTempF: 0, engineLoadPct: 0, batteryVoltage: 0, throttlePosPct: 0,
  stftBank1Pct: 0, ltftBank1Pct: 0, stftBank2Pct: 0, ltftBank2Pct: 0, intakeAirTempF: 0,
  ambientAirTempF: 0, oilTempF: 0, mafGramsSec: 0, mapKpa: 0, timingAdvanceDeg: 0, fuelLevelPct: 0,
  fuelPressurePsi: 0, o2Bank1Sensor1Volts: 0, o2Bank1Sensor2Volts: 0, baroPressureKpa: 0,
  distanceWithMILMiles: 0, distanceSinceClearMiles: 0, engineRunTimeSec: 0, milActive: false,
};

export const EMPTY_VEHICLE: VehicleProfile = { vin: '', year: '', make: '', model: '', protocol: '' };

export interface ObdSnapshot {
  link: LinkState;
  linkMessage: string;
  kind: ConnectionKind | null;
  vehicleState: VehicleState;
  statusMessage: string;
  adapterName: string;
  adapter: AdapterProfile | null;

  vehicle: VehicleProfile;
  telemetry: VehicleTelemetry;
  pidValues: Record<string, number>;
  pidTimes: Record<string, number>;
  supportedPids: Set<string> | null;

  dtcs: DTC[];
  dtcError: string | null;
  scan: ScanState;
  lastScanAt: number | null;
  monitors: ReadinessMonitor[];
  mode06: Mode06Item[];
  mode06State: ScanState;
  freezeFrame: FreezeFrameData | null;
  freezeFrameState: ScanState;

  logs: TerminalLog[];
  stats: { requestsPerSecond: number; timeouts: number };
  toast: Toast | null;
  historyVersion: number;
  recording: { active: boolean; samples: number; startedAt: number };

  demo: { ignition: Ignition; throttle: number; scenarioId: string; bus: BusKind } | null;
}

const INITIAL: ObdSnapshot = {
  link: 'idle', linkMessage: 'Not connected', kind: null,
  vehicleState: 'unknown', statusMessage: 'Not connected',
  adapterName: '', adapter: null,
  vehicle: EMPTY_VEHICLE, telemetry: EMPTY_TELEMETRY, pidValues: {}, pidTimes: {}, supportedPids: null,
  dtcs: [], dtcError: null, scan: 'idle', lastScanAt: null, monitors: [],
  mode06: [], mode06State: 'idle', freezeFrame: null, freezeFrameState: 'idle',
  logs: [], stats: { requestsPerSecond: 0, timeouts: 0 }, toast: null, historyVersion: 0,
  recording: { active: false, samples: 0, startedAt: 0 },
  demo: null,
};

/** Values that mean nothing when the engine is not turning. */
const ENGINE_FIELDS: (keyof VehicleTelemetry)[] = [
  'rpm', 'speedMph', 'engineLoadPct', 'mafGramsSec', 'timingAdvanceDeg',
  'o2Bank1Sensor1Volts', 'o2Bank1Sensor2Volts',
];

const LOST_MID_READ = 'The connection dropped before the car answered. Try again once it is back.';

const FLUSH_MS = 120;
/** How often to quietly poll Mode 03/07/0A + readiness while driving (catches pending codes PID 0101 doesn't count). */
const PERIODIC_CODE_CHECK_MS = 180_000;

class ObdController {
  private state: ObdSnapshot = INITIAL;
  private listeners = new Set<() => void>();
  private session: ObdSession | null = null;
  private emulator: Elm327Emulator | null = null;
  private pendingTel: Partial<VehicleTelemetry> = {};
  private pendingPids: Record<string, number> = {};
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private logBuffer: TerminalLog[] = [];
  private logSeq = 0;
  private toastSeq = 0;
  private scanning = false;
  private quietCodeChecking = false;
  private recorder = new DriveRecorder();
  private lastKeyOffVolts: number | undefined = undefined;
  private endDriveTimer: ReturnType<typeof setTimeout> | null = null;
  private periodicCodeTimer: ReturnType<typeof setInterval> | null = null;
  private lastAutoSaveAt = 0;
  private remembered = '';
  /** Goes up with every connect and disconnect: only the newest one carries on. */
  private attempt = 0;
  private stopping: Promise<void> = Promise.resolve();

  /** Oscilloscope buffer; read by the chart on its own frame loop. */
  public history: { timestamp: number; values: Record<string, number> }[] = [];

  // ---- store plumbing -----------------------------------------------------------------------

  public subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };

  public getSnapshot = () => this.state;

  private set(patch: Partial<ObdSnapshot>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(l => l());
  }

  public get recorderSamples() { return this.recorder.samples; }

  public toast(kind: Toast['kind'], text: string) {
    this.set({ toast: { id: ++this.toastSeq, kind, text } });
  }
  public dismissToast() { if (this.state.toast) this.set({ toast: null }); }

  // ---- logs ---------------------------------------------------------------------------------

  private addLog = (entry: LogEntry) => {
    this.logBuffer.push({ ...entry, id: `l${++this.logSeq}` });
    if (this.logBuffer.length > 500) this.logBuffer.splice(0, this.logBuffer.length - 500);
    this.scheduleFlush();
  };

  public clearLogs() {
    this.logBuffer = [];
    this.set({ logs: [] });
  }

  // ---- telemetry batching -------------------------------------------------------------------

  private scheduleFlush() {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => this.flush(), FLUSH_MS);
  }

  private flush() {
    this.flushTimer = null;
    const hasTel = Object.keys(this.pendingTel).length > 0;
    const hasPids = Object.keys(this.pendingPids).length > 0;
    const logsChanged = this.logBuffer.length !== this.state.logs.length || this.logBuffer[this.logBuffer.length - 1] !== this.state.logs[this.state.logs.length - 1];
    if (!hasTel && !hasPids && !logsChanged) return;

    const patch: Partial<ObdSnapshot> = {};
    if (hasTel || hasPids) {
      const now = Date.now();
      const telemetry = hasTel ? { ...this.state.telemetry, ...this.pendingTel } : this.state.telemetry;
      const times = { ...this.state.pidTimes };
      for (const k of Object.keys(this.pendingPids)) times[k] = now;
      patch.telemetry = telemetry;
      patch.pidValues = { ...this.state.pidValues, ...this.pendingPids };
      patch.pidTimes = times;
      this.pendingTel = {};
      this.pendingPids = {};

      // oscilloscope history (only sensors that have actually been read) and the drive recording
      this.history.push({ timestamp: now, values: { ...patch.pidValues, '0142': telemetry.batteryVoltage || undefined } as Record<string, number> });
      if (this.history.length > 900) this.history.splice(0, this.history.length - 900);
      patch.historyVersion = this.state.historyVersion + 1;

      // remember what this car sends, for when it is off
      const remember = `${this.state.vehicle.vin}:${this.state.supportedPids?.size ?? 0}`;
      if (this.state.supportedPids && this.state.vehicle.vin && remember !== this.remembered) {
        this.remembered = remember;
        rememberReadings(this.state.vehicle.vin, this.state.supportedPids);
      }

      if (this.recorder.isActive) {
        this.recorder.noteReadings(Object.keys(patch.pidValues), this.state.supportedPids);
        this.recorder.sample(telemetry);
        patch.recording = { active: true, samples: this.recorder.samples.length, startedAt: this.recorder.startTime };
        if (now - this.lastAutoSaveAt > 30000 && this.recorder.samples.length >= 5) {
          this.lastAutoSaveAt = now;
          this.saveRecordingNow();
        }
      }
    }
    if (logsChanged) patch.logs = [...this.logBuffer];
    this.set(patch);
  }

  // ---- connection ---------------------------------------------------------------------------

  public async connectBle(): Promise<boolean> {
    this.attempt++;
    // Stop any active or auto-reconnecting session first so the BLE picker is never blocked
    if (this.session) {
      await this.teardown(true);
    } else {
      cancelPendingBleConnect();
    }
    let picked;
    try {
      picked = await pickBleDevice();
    } catch (err: any) {
      this.set({ link: 'closed', linkMessage: err?.message || 'Bluetooth is not available' });
      this.toast('error', err?.message || 'Bluetooth is not available');
      return false;
    }
    if (!picked) return false;
    void this.connectDevice(picked.deviceId, picked.name);
    return true;
  }

  public async connectDevice(deviceId: string, name: string): Promise<void> {
    const saved = DeviceStorage.getSavedDevices().find(d => d.deviceId === deviceId);
    const adapter = detectAdapterProfile(name);
    let askToEnable = true;
    await this.begin('ble', name, adapter, {
      open: () => {
        const opening = BleTransport.connect(deviceId, name, { askToEnable });
        askToEnable = false; // reconnects wait quietly for Bluetooth instead of asking again and again
        return opening;
      },
      canReconnect: true,
      savedProtocol: saved?.preferredProtocol,
      saveProtocol: p => DeviceStorage.setPreferredProtocol(deviceId, p),
    }, () => DeviceStorage.saveDevice({ deviceId, name, adapterBrand: adapter.brand }));
  }

  public async connectSerial(baud: number): Promise<void> {
    let transport: ObdTransport;
    try {
      transport = await SerialTransport.open(baud);
    } catch (err: any) {
      if (/No port selected|cancel/i.test(err?.message || '')) return;
      this.set({ link: 'closed', linkMessage: err?.message || 'Could not open the serial port' });
      this.toast('error', err?.message || 'Could not open the serial port');
      return;
    }
    const adapter = SUPPORTED_ADAPTERS.find(a => a.id === 'generic-elm327') ?? null;
    await this.begin('serial', 'Serial adapter', adapter, { open: async () => transport, initial: transport, canReconnect: false });
  }

  public async connectDemo(scenarioId?: string, ignition: Ignition = 'running', bus: BusKind = 'can'): Promise<void> {
    const emu = createDemoAdapter({ scenarioId, ignition, bus });
    const adapter = SUPPORTED_ADAPTERS.find(a => a.id === 'generic-elm327') ?? null;
    await this.begin('demo', emu.deviceName, adapter, { open: async () => emu, initial: emu, canReconnect: false }, undefined, {
      emulator: emu,
      demo: { ignition, throttle: 0, scenarioId: scenarioId ?? '', bus },
    });
  }

  private async begin(
    kind: ConnectionKind,
    name: string,
    adapter: AdapterProfile | null,
    opts: ConstructorParameters<typeof ObdSession>[0],
    onConnected?: () => void,
    demo?: { emulator: Elm327Emulator; demo: NonNullable<ObdSnapshot['demo']> }
  ): Promise<void> {
    const mine = ++this.attempt;
    await this.teardown(false);
    if (mine !== this.attempt) { // the user connected to something else, or disconnected, while the old link closed
      await opts.initial?.close().catch(() => {});
      return;
    }
    this.emulator = demo?.emulator ?? null;
    this.logBuffer = [];
    this.history = [];
    this.recorder = new DriveRecorder();
    this.set({
      ...INITIAL, kind, adapterName: name, adapter, link: 'connecting', linkMessage: `Connecting to ${name}...`,
      statusMessage: `Connecting to ${name}...`, demo: demo?.demo ?? null,
    });

    const isCurrent = () => this.session === session;
    const session = new ObdSession(opts, {
      onLink: (state, message) => { if (isCurrent()) this.onLink(state, message); },
      onVehicle: (state, reason) => { if (isCurrent()) this.onVehicle(state, reason); },
      onPid: (pid, value) => {
        if (!isCurrent()) return;
        this.pendingPids[pid] = value;
        Object.assign(this.pendingTel, telemetryPatchForPid(pid, value));
        this.scheduleFlush();
      },
      onVoltage: v => {
        if (!isCurrent()) return;
        this.pendingTel.batteryVoltage = v;
        if (this.state.vehicleState === 'asleep' || this.state.vehicleState === 'ignition_on' || this.state.vehicleState === 'unknown') {
          // Remember rested / auxiliary battery voltage (ignore cranking dips < 11 V while engine is starting)
          if (v >= 11.0 && v <= 13.1) {
            this.lastKeyOffVolts = v;
            this.recorder.noteKeyOffVoltage(v);
          }
        }
        this.scheduleFlush();
      },
      onLog: entry => { if (isCurrent()) this.addLog(entry); },
      onEcuOnline: () => { if (isCurrent()) void this.runScan(); },
      onReadiness: r => {
        if (!isCurrent()) return;
        this.pendingTel.milActive = r.milActive;
        this.set({ monitors: r.monitors });
        this.scheduleFlush();
      },
      onDtcCountChange: (count, mil) => {
        if (!isCurrent()) return;
        this.toast('warning', count > 0 ? `The ECU now reports ${count} stored code${count === 1 ? '' : 's'}.` : 'Stored codes cleared in the ECU.');
        void this.rescanCodes();
      },
      onSupportedPids: pids => { if (isCurrent()) this.set({ supportedPids: pids }); },
      onProtocol: (protocol, isCan) => { if (isCurrent()) this.set({ vehicle: { ...this.state.vehicle, protocol } }); },
      onStats: stats => { if (isCurrent()) this.set({ stats }); },
    });
    this.session = session;

    try {
      await session.start();
      if (isCurrent()) onConnected?.();
    } catch (err: any) {
      if (isCurrent()) {
        this.toast('error', err?.message || 'Could not connect');
        this.session = null;
      }
    }
  }

  private onLink(link: LinkState, message: string) {
    const patch: Partial<ObdSnapshot> = { link, linkMessage: message };
    if (link === 'reconnecting') patch.statusMessage = message;
    if (link === 'closed' || link === 'idle') patch.statusMessage = message;
    if (link === 'ready') patch.statusMessage = 'Connected. Looking for the vehicle...';
    this.set(patch);
    if (link === 'reconnecting') this.scheduleEndDrive(60000);
    if (link === 'closed') this.endDrive();
  }

  private onVehicle(vehicleState: VehicleState, reason: string) {
    const prevVehicleState = this.state.vehicleState;
    const messages: Record<VehicleState, string> = {
      unknown: this.state.linkMessage,
      asleep: 'Adapter connected. The car is off.',
      ignition_on: 'Ignition on. Engine off.',
      running: 'Engine running',
    };
    const patch: Partial<ObdSnapshot> = { vehicleState, statusMessage: messages[vehicleState] };

    // engine-only numbers drop to zero when the engine is not turning
    if (vehicleState !== 'running') {
      const zeroed: Partial<VehicleTelemetry> = {};
      for (const f of ENGINE_FIELDS) (zeroed as any)[f] = 0;
      if (vehicleState === 'asleep') zeroed.throttlePosPct = 0;
      this.pendingTel = { ...this.pendingTel, ...zeroed };
      this.scheduleFlush();
    }
    this.set(patch);

    if (vehicleState === 'asleep' || vehicleState === 'unknown') this.recorder.pause();
    else this.recorder.resume();

    if (vehicleState === 'running') {
      if (this.endDriveTimer) { clearTimeout(this.endDriveTimer); this.endDriveTimer = null; }
      this.recorder.begin(this.lastKeyOffVolts);
      if (this.state.dtcs.length > 0) this.recorder.recordDtcs(this.state.dtcs);
      this.startPeriodicCodeCheck();
    } else if (vehicleState === 'ignition_on') {
      if (this.endDriveTimer) { clearTimeout(this.endDriveTimer); this.endDriveTimer = null; }
      this.stopPeriodicCodeCheck();
      // Engine just shut off while ECU is still awake: run a final quiet code + readiness check
      // so any pending/confirmed codes and completed monitors from the drive are captured.
      if (prevVehicleState === 'running' && this.recorder.isActive) {
        void this.quietCodeCheck('engine_off');
      }
    } else if (vehicleState === 'asleep') {
      this.stopPeriodicCodeCheck();
      if (this.recorder.isActive && this.recorder.samples.length >= 5) {
        this.saveRecordingNow();
      }
      // Keep drive active across stoplights / pause; conclude after 5 minutes of sleep
      this.scheduleEndDrive(300000);
    }
  }

  private startPeriodicCodeCheck() {
    if (this.periodicCodeTimer) return;
    this.periodicCodeTimer = setInterval(() => {
      if (this.state.vehicleState === 'running' && this.recorder.isActive) {
        void this.quietCodeCheck('periodic');
      }
    }, PERIODIC_CODE_CHECK_MS);
  }

  private stopPeriodicCodeCheck() {
    if (this.periodicCodeTimer) {
      clearInterval(this.periodicCodeTimer);
      this.periodicCodeTimer = null;
    }
  }

  /**
   * Quietly polls Mode 03/07/0A + readiness in the background (periodic during a drive or
   * right when the engine shuts off) without showing error toasts if the ECU goes to sleep.
   */
  private async quietCodeCheck(reason: 'periodic' | 'engine_off'): Promise<void> {
    const s = this.session;
    if (!s || s.linkState !== 'ready' || this.scanning || this.quietCodeChecking) return;
    if (s.vehicleState === 'asleep' || s.vehicleState === 'unknown') return;

    this.quietCodeChecking = true;
    try {
      const dtcs = await s.readDtcs();
      if (this.session !== s) return;
      if (dtcs.ok) {
        // asked after the codes on purpose: an answer proves the ECU had not gone to sleep meanwhile
        const ready = await s.readReadiness();
        if (this.session !== s) return;

        const found = [...dtcs.confirmed, ...dtcs.pending, ...dtcs.permanent];
        const prevKeys = new Set(this.state.dtcs.map(d => `${d.code}:${d.type}`));
        const newlyFound = found.filter(d => !prevKeys.has(`${d.code}:${d.type}`));
        const all = reconcileCodes(this.state.dtcs, found, !!ready && dtcs.complete === true);

        this.set({ dtcs: all, dtcError: null, lastScanAt: Date.now() });
        this.recorder.recordDtcs(all);

        if (ready) {
          this.pendingTel.milActive = ready.milActive;
          this.set({ monitors: ready.monitors });
          this.scheduleFlush();
        }

        if (newlyFound.length > 0 && reason === 'periodic') {
          const first = newlyFound[0];
          const extra = newlyFound.length > 1 ? ` (+${newlyFound.length - 1} more)` : '';
          this.toast('warning', `New ${first.type} code detected: ${first.code}${extra}`);
        }

        if (this.recorder.isActive && this.recorder.samples.length >= 5) {
          this.saveRecordingNow();
        }
      }
    } catch {
      // Quiet background check: ignore timeouts if ECU went to sleep mid-check
    } finally {
      this.quietCodeChecking = false;
    }
  }

  private scheduleEndDrive(ms: number) {
    if (!this.recorder.isActive || this.endDriveTimer) return;
    this.endDriveTimer = setTimeout(() => { this.endDriveTimer = null; this.endDrive(); }, ms);
  }

  private endDrive() {
    this.stopPeriodicCodeCheck();
    if (this.endDriveTimer) { clearTimeout(this.endDriveTimer); this.endDriveTimer = null; }
    const record = this.recorder.end(
      this.state.vehicle,
      this.state.dtcs,
      this.logBuffer.length,
      this.state.telemetry,
      this.state.monitors,
      this.state.freezeFrame,
      this.state.mode06
    );
    if (record) {
      const marked = EventStorage.forDrive(record).length;
      const extra = marked ? ` ${marked} marked event${marked === 1 ? '' : 's'}.` : '';
      this.toast('success', `Drive saved: ${record.durationFormatted}, ${record.sampleCount} samples.${extra}`);
    }
    this.set({ recording: { active: false, samples: 0, startedAt: 0 } });
  }

  /** Saves what has been recorded so far without ending the drive. */
  public saveRecordingNow(): boolean {
    const rec = this.recorder.snapshot(
      this.state.vehicle,
      this.state.dtcs,
      this.logBuffer.length,
      this.state.telemetry,
      this.state.monitors,
      this.state.freezeFrame,
      this.state.mode06
    );
    if (!rec) return false;
    import('../services/storage/sessionStorage').then(m => m.SessionStorage.saveRecord(rec));
    return true;
  }

  public getCurrentDriveSnapshot(): DriveRecord | null {
    return this.recorder.snapshot(
      this.state.vehicle,
      this.state.dtcs,
      this.logBuffer.length,
      this.state.telemetry,
      this.state.monitors,
      this.state.freezeFrame,
      this.state.mode06
    );
  }

  public async disconnect(): Promise<void> {
    this.attempt++;
    await this.teardown(true);
  }

  private async teardown(resetState: boolean) {
    this.endDrive();
    cancelPendingBleConnect();
    const s = this.session;
    const emulator = this.emulator;
    this.session = null;
    this.emulator = null;
    if (s) this.stopping = this.stopping.then(() => s.stop()).catch(() => {});
    await this.stopping; // also when an earlier call is still closing the link: the next one must not open before that
    emulator?.sim.destroy();
    if (this.flushTimer) { clearTimeout(this.flushTimer); this.flushTimer = null; }
    this.pendingTel = {};
    this.pendingPids = {};
    if (resetState) this.set({ ...INITIAL, logs: this.state.logs });
  }

  // ---- diagnostics --------------------------------------------------------------------------

  private requireSession(action: string): ObdSession | null {
    const s = this.session;
    if (!s || s.linkState !== 'ready') {
      this.toast('warning', `Connect to an adapter to ${action}.`);
      return null;
    }
    if (s.vehicleState === 'asleep' || s.vehicleState === 'unknown') {
      this.toast('warning', `The car is off. Turn the ignition on to ${action}.`);
      return null;
    }
    return s;
  }

  /** The link dropped before the car answered something the user asked for. */
  private readLost(s: ObdSession, patch: Partial<ObdSnapshot> = {}) {
    if (this.session !== s) return;
    this.set(patch);
    this.toast('warning', LOST_MID_READ);
  }

  /** Reads everything useful once the ECU answers. */
  public async runScan(): Promise<void> {
    const s = this.session;
    if (!s || this.scanning) return;
    this.scanning = true;
    this.set({ scan: 'scanning' });
    try {
      const res = await s.scanVehicle();
      this.applyScan(res);
    } catch {
      this.set({ scan: 'error' });
    } finally {
      this.scanning = false;
    }
  }

  private applyScan(res: ScanResult) {
    const patch: Partial<ObdSnapshot> = { scan: 'done', lastScanAt: Date.now() };
    if (res.dtcs.ok) {
      const all = [...res.dtcs.confirmed, ...res.dtcs.pending, ...res.dtcs.permanent];
      patch.dtcs = all;
      patch.dtcError = null;
      this.recorder.recordDtcs(all);
    } else {
      patch.dtcError = res.dtcs.error ?? 'Could not read trouble codes.';
    }
    if (res.readiness) {
      patch.monitors = res.readiness.monitors;
      this.pendingTel.milActive = res.readiness.milActive;
    }
    const vehicle = { ...this.state.vehicle };
    if (res.protocolName) vehicle.protocol = res.protocolName;
    if (res.vin) vehicle.vin = res.vin;
    patch.vehicle = vehicle;
    this.set(patch);
    this.scheduleFlush();

    if (this.emulator) {
      // the demo car has made-up VINs the online decoder would misread: use the scenario's own profile
      this.set({ vehicle: { ...this.state.vehicle, ...this.emulator.sim.getVehicleProfile() } });
    } else if (res.vin) {
      void this.decodeVinWithRetry(res.vin, 0);
    }
  }

  /** The online decoder can be slow or unreachable (phone in a car): try again a few times before settling for the offline guess. */
  private async decodeVinWithRetry(vin: string, attempt: number): Promise<void> {
    const decoded = await decodeVin(vin);
    if (this.state.vehicle.vin !== vin) return; // another car or disconnected meanwhile
    if (decoded.model || !decoded.make || attempt >= 3) {
      this.set({ vehicle: { ...this.state.vehicle, ...decoded, vin } });
      if (decoded.model) return;
    } else {
      this.set({ vehicle: { ...this.state.vehicle, ...decoded, vin } });
    }
    if (attempt < 3) setTimeout(() => { void this.decodeVinWithRetry(vin, attempt + 1); }, 15000);
  }

  public async rescanCodes(): Promise<void> {
    const s = this.requireSession('read trouble codes');
    if (!s) return;
    this.set({ scan: 'scanning' });
    let got = false;
    try {
      const dtcs = await s.readDtcs();
      if (this.session !== s) return;
      if (dtcs.ok) {
        const all = [...dtcs.confirmed, ...dtcs.pending, ...dtcs.permanent];
        this.set({ dtcs: all, dtcError: null, scan: 'done', lastScanAt: Date.now() });
        this.recorder.recordDtcs(all);
        got = true;
        const ready = await s.readReadiness();
        if (ready && this.session === s) {
          this.pendingTel.milActive = ready.milActive;
          this.set({ monitors: ready.monitors });
          this.scheduleFlush();
        }
      } else {
        this.set({ dtcError: dtcs.error ?? 'Could not read trouble codes.', scan: 'error' });
        this.toast('error', dtcs.error ?? 'Could not read trouble codes.');
      }
    } catch {
      if (!got) this.readLost(s, { dtcError: LOST_MID_READ, scan: 'error' }); // the codes on screen are good otherwise
    }
  }

  public async refreshReadiness(): Promise<void> {
    const s = this.requireSession('read readiness monitors');
    if (!s) return;
    try {
      const ready = await s.readReadiness();
      if (this.session !== s) return;
      if (ready) {
        this.pendingTel.milActive = ready.milActive;
        this.set({ monitors: ready.monitors });
        this.scheduleFlush();
      } else {
        this.toast('error', 'The ECU did not report readiness. Make sure the ignition is on.');
      }
    } catch {
      this.readLost(s);
    }
  }

  public async clearCodes(): Promise<{ ok: boolean; message: string }> {
    const s = this.requireSession('clear codes');
    if (!s) return { ok: false, message: 'Not ready' };
    let res: { ok: boolean; message: string };
    try {
      res = await s.clearCodes();
    } catch {
      res = { ok: false, message: 'The connection dropped before the car confirmed. Read the codes again to see whether they are gone.' };
    }
    if (this.session !== s) return res;
    if (res.ok) {
      this.recorder.clearRecordedDtcs();
      this.set({ dtcs: [], freezeFrame: null });
      this.pendingTel.milActive = false;
      this.pendingTel.distanceWithMILMiles = 0;
      this.scheduleFlush();
      void this.refreshReadiness();
      this.toast('success', res.message);
    } else {
      this.toast('error', res.message);
    }
    return res;
  }

  public async loadFreezeFrame(): Promise<void> {
    const s = this.requireSession('read freeze frame data');
    if (!s) return;
    this.set({ freezeFrameState: 'scanning' });
    try {
      const ff = await s.readFreezeFrame();
      if (this.session !== s) return;
      this.set({ freezeFrame: ff, freezeFrameState: ff ? 'done' : 'error' });
      if (!ff) this.toast('info', 'This vehicle has no freeze frame stored (no confirmed code).');
    } catch {
      this.readLost(s, { freezeFrameState: 'error' });
    }
  }

  public async loadMode06(): Promise<void> {
    const s = this.requireSession('read on-board monitor tests');
    if (!s) return;
    this.set({ mode06State: 'scanning' });
    try {
      const items = await s.readMode06();
      if (this.session !== s) return;
      this.set({ mode06: items, mode06State: items.length ? 'done' : 'error' });
      if (items.length === 0) this.toast('info', 'This vehicle does not report on-board monitor test results.');
    } catch {
      this.readLost(s, { mode06State: 'error' });
    }
  }

  public async terminal(cmd: string): Promise<void> {
    const s = this.session;
    if (!s || s.linkState !== 'ready') {
      this.addLog({ timestamp: new Date().toLocaleTimeString(), direction: 'system', message: 'Not connected to an adapter.' });
      return;
    }
    try {
      await s.raw(cmd);
    } catch (err: any) {
      this.addLog({ timestamp: new Date().toLocaleTimeString(), direction: 'system', message: `Error: ${err?.message || err}` });
    }
  }

  public setFocusPids(codes: string[]) {
    this.session?.setFocusPids(codes);
  }

  // ---- demo controls ------------------------------------------------------------------------

  public demoIgnition(state: Ignition) {
    if (!this.emulator || !this.state.demo) return;
    this.emulator.setIgnition(state);
    this.set({ demo: { ...this.state.demo, ignition: state } });
  }

  public demoThrottle(pct: number) {
    if (!this.emulator || !this.state.demo) return;
    this.emulator.setThrottle(pct);
    this.set({ demo: { ...this.state.demo, throttle: pct } });
  }

  public demoFault(kind: 'vacuum_leak' | 'misfire_cyl2' | 'loose_gas_cap') {
    this.emulator?.sim.injectFault(kind);
  }
}

export const obd = new ObdController();

export function useObd(): ObdSnapshot {
  return useSyncExternalStore(obd.subscribe, obd.getSnapshot);
}
