import { VehicleProfile, VehicleTelemetry, DTC, ReadinessMonitor, FreezeFrameData, Mode06Item } from '../types/obd';
import { DriveRecord, SessionStorage, TelemetrySample } from '../services/storage/sessionStorage';

/**
 * Records a drive: it starts when the engine starts and is saved by itself when the car is switched
 * off or the adapter is disconnected, so data is not lost when nobody taps "save".
 */
/**
 * Rolling-window thresholds for driving-event detection.
 * Measuring over ~1.0–2.5 s with a minimum total speed change avoids false triggers from
 * integer-mph OBD quantization over 300 ms intervals, and the 5 s cooldown ensures a single
 * stop or launch is counted once instead of once per sample.
 */
/** Which rule counted a drive's stops and starts. Change it when the thresholds below change. */
export const EVENT_RULE = 2;
export const EVENT_WINDOW_MIN_SEC = 1.0;
export const EVENT_WINDOW_TARGET_SEC = 1.5;
export const EVENT_WINDOW_MAX_SEC = 2.5;
export const EVENT_COOLDOWN_MS = 5000;
export const HARD_BRAKE_MPH_PER_SEC = -9.0;
export const HARD_BRAKE_MIN_DROP_MPH = 10;
export const HARD_BRAKE_MIN_START_MPH = 15;
export const RAPID_ACCEL_MPH_PER_SEC = 8.5;
export const RAPID_ACCEL_MIN_GAIN_MPH = 10;
export const RAPID_ACCEL_MIN_END_MPH = 15;

export class DriveRecorder {
  /** The newest samples. Averages count every one taken, so they do not depend on how many are kept here. */
  public samples: TelemetrySample[] = [];
  private taken = 0;
  private coolantTaken = 0;
  private paused = false;
  private startedAt = 0;
  private lastSampleAt = 0;
  private lastSpeedMph = 0;
  private speedWindow: { t: number; v: number }[] = [];
  private lastHardBrakeAt = 0;
  private lastRapidAccelAt = 0;
  private peakRpm = 0;
  private topSpeed = 0;
  private minCoolant = 0;
  private maxCoolant = 0;
  private coolantSum = 0;
  private battery: number[] = [];
  private minBattery = 0;
  private maxBattery = 0;
  private keyOffBatteryVolts?: number;
  private crankMinVolts?: number;
  private loadSum = 0;
  private maxLoad = 0;
  private throttleSum = 0;
  private maxThrottle = 0;
  private distanceMiles = 0;
  private idleTimeSeconds = 0;
  private driveTimeSeconds = 0;
  private hardBrakingCount = 0;
  private rapidAccelCount = 0;
  private milSeen = false;
  private fuelLevelStartPct?: number;
  private fuelLevelEndPct?: number;
  private ambientAirTempF?: number;
  private baroPressureKpa?: number;
  private engineRunTimeSec?: number;
  /** sensors that have answered during this drive, and those the car says it has */
  private answered = new Set<string>();
  private supported = new Set<string>();
  private seenDtcs = new Map<string, DTC>();
  private active = false;

  public get isActive() { return this.active; }
  public get startTime() { return this.startedAt; }

  /** Records any DTCs seen at any point during the active drive so transient/pending codes are not lost. */
  public recordDtcs(dtcs: DTC[]) {
    if (!this.active) return;
    for (const d of dtcs) {
      this.seenDtcs.set(`${d.code}:${d.type}`, d);
    }
  }

  /** Clears recorded DTC history (e.g. when the user explicitly clears codes mid-drive). */
  public clearRecordedDtcs() {
    this.seenDtcs.clear();
  }

  public begin(keyOffBatteryVolts?: number) {
    if (this.active) return;
    this.active = true;
    this.samples = [];
    this.taken = this.coolantTaken = 0;
    this.paused = false;
    this.seenDtcs.clear();
    this.startedAt = Date.now();
    this.lastSampleAt = 0;
    this.lastSpeedMph = 0;
    this.speedWindow = [];
    this.lastHardBrakeAt = 0;
    this.lastRapidAccelAt = 0;
    this.peakRpm = this.topSpeed = this.minCoolant = this.maxCoolant = this.coolantSum = 0;
    this.battery = [];
    this.minBattery = this.maxBattery = 0;
    this.keyOffBatteryVolts = keyOffBatteryVolts && keyOffBatteryVolts > 0 ? Number(keyOffBatteryVolts.toFixed(1)) : undefined;
    this.crankMinVolts = undefined;
    this.loadSum = this.maxLoad = this.throttleSum = this.maxThrottle = 0;
    this.distanceMiles = this.idleTimeSeconds = this.driveTimeSeconds = 0;
    this.hardBrakingCount = this.rapidAccelCount = 0;
    this.milSeen = false;
    this.fuelLevelStartPct = this.fuelLevelEndPct = undefined;
    this.ambientAirTempF = this.baroPressureKpa = this.engineRunTimeSec = undefined;
    this.answered.clear();
    this.supported.clear();
  }

  /**
   * The car has stopped answering (switched off, or the link is gone). The adapter keeps its power and goes on
   * reading the battery, but that is no longer the drive. It may carry on: call resume() when the car is back.
   */
  public pause() { this.paused = true; }
  public resume() { this.paused = false; }

  /** Saves a rested / engine-off voltage if none was recorded before start. */
  public noteKeyOffVoltage(volts: number) {
    if (!this.active || volts <= 0) return;
    if (this.keyOffBatteryVolts === undefined) {
      this.keyOffBatteryVolts = Number(volts.toFixed(1));
    }
  }

  public noteReadings(answered: Iterable<string>, supported?: Iterable<string> | null) {
    if (!this.active) return;
    for (const code of answered) this.answered.add(code);
    for (const code of supported ?? []) this.supported.add(code);
  }

  public sample(t: VehicleTelemetry) {
    if (!this.active || this.paused) return;
    const now = Date.now();
    if (now - this.lastSampleAt < 300) return;

    const dtSec = this.lastSampleAt > 0 ? (now - this.lastSampleAt) / 1000 : 0;
    if (dtSec > 0 && dtSec < 15) {
      const avgSpeed = (this.lastSpeedMph + t.speedMph) / 2;
      this.distanceMiles += (avgSpeed * dtSec) / 3600;
      if (avgSpeed > 0.5) {
        this.driveTimeSeconds += dtSec;
      } else if (t.rpm > 0) {
        this.idleTimeSeconds += dtSec;
      }
    }

    // Rolling ~1.5 s window for hard-brake and rapid-accel detection (immune to 0.3 s quantization spikes)
    this.speedWindow.push({ t: now, v: t.speedMph });
    const cutoff = now - (EVENT_WINDOW_MAX_SEC + 0.5) * 1000;
    while (this.speedWindow.length > 0 && this.speedWindow[0].t < cutoff) {
      this.speedWindow.shift();
    }
    let ref: { t: number; v: number } | null = null;
    let bestErr = Infinity;
    for (const pt of this.speedWindow) {
      const dt = (now - pt.t) / 1000;
      if (dt >= EVENT_WINDOW_MIN_SEC && dt <= EVENT_WINDOW_MAX_SEC) {
        const err = Math.abs(dt - EVENT_WINDOW_TARGET_SEC);
        if (err < bestErr) {
          bestErr = err;
          ref = pt;
        }
      }
    }
    if (ref) {
      const dt = (now - ref.t) / 1000;
      const dv = t.speedMph - ref.v;
      const rate = dv / dt;
      if (
        rate <= HARD_BRAKE_MPH_PER_SEC &&
        dv <= -HARD_BRAKE_MIN_DROP_MPH &&
        ref.v >= HARD_BRAKE_MIN_START_MPH &&
        now - this.lastHardBrakeAt >= EVENT_COOLDOWN_MS
      ) {
        this.hardBrakingCount++;
        this.lastHardBrakeAt = now;
      } else if (
        rate >= RAPID_ACCEL_MPH_PER_SEC &&
        dv >= RAPID_ACCEL_MIN_GAIN_MPH &&
        t.speedMph >= RAPID_ACCEL_MIN_END_MPH &&
        now - this.lastRapidAccelAt >= EVENT_COOLDOWN_MS
      ) {
        this.rapidAccelCount++;
        this.lastRapidAccelAt = now;
      }
    }

    this.lastSampleAt = now;
    this.lastSpeedMph = t.speedMph;

    this.peakRpm = Math.max(this.peakRpm, t.rpm);
    this.topSpeed = Math.max(this.topSpeed, t.speedMph);
    if (t.coolantTempF > 0) {
      this.minCoolant = this.minCoolant === 0 ? t.coolantTempF : Math.min(this.minCoolant, t.coolantTempF);
      this.maxCoolant = Math.max(this.maxCoolant, t.coolantTempF);
      this.coolantSum += t.coolantTempF;
      this.coolantTaken++;
    }
    if (t.batteryVoltage > 0) {
      this.battery.push(t.batteryVoltage);
      this.minBattery = this.minBattery === 0 ? t.batteryVoltage : Math.min(this.minBattery, t.batteryVoltage);
      this.maxBattery = Math.max(this.maxBattery, t.batteryVoltage);
      if (now - this.startedAt < 10_000 && t.batteryVoltage < 12.6) {
        this.crankMinVolts = this.crankMinVolts === undefined
          ? Number(t.batteryVoltage.toFixed(1))
          : Math.min(this.crankMinVolts, Number(t.batteryVoltage.toFixed(1)));
      }
    }
    if (t.milActive) this.milSeen = true;
    this.loadSum += t.engineLoadPct;
    this.maxLoad = Math.max(this.maxLoad, t.engineLoadPct);
    this.throttleSum += t.throttlePosPct;
    this.maxThrottle = Math.max(this.maxThrottle, t.throttlePosPct);

    if (t.fuelLevelPct > 0) {
      if (this.fuelLevelStartPct === undefined) this.fuelLevelStartPct = t.fuelLevelPct;
      this.fuelLevelEndPct = t.fuelLevelPct;
    }
    if (t.ambientAirTempF > 0) this.ambientAirTempF = t.ambientAirTempF;
    if (t.baroPressureKpa > 0) this.baroPressureKpa = t.baroPressureKpa;
    if (t.engineRunTimeSec > 0) this.engineRunTimeSec = t.engineRunTimeSec;

    this.taken++;
    this.samples.push({
      timestamp: now,
      timeFormatted: new Date(now).toLocaleTimeString(),
      rpm: t.rpm,
      speedMph: t.speedMph,
      throttlePosPct: t.throttlePosPct,
      engineLoadPct: t.engineLoadPct,
      coolantTempF: t.coolantTempF,
      stftBank1Pct: t.stftBank1Pct,
      ltftBank1Pct: t.ltftBank1Pct,
      o2Bank1Sensor1Volts: t.o2Bank1Sensor1Volts,
      o2Bank1Sensor2Volts: t.o2Bank1Sensor2Volts,
      batteryVoltage: t.batteryVoltage,
      mafGramsSec: t.mafGramsSec,
      mapKpa: t.mapKpa,
      intakeAirTempF: t.intakeAirTempF,
      ambientAirTempF: t.ambientAirTempF > 0 ? t.ambientAirTempF : undefined,
      timingAdvanceDeg: t.timingAdvanceDeg,
      fuelLevelPct: t.fuelLevelPct > 0 ? t.fuelLevelPct : undefined,
      fuelPressurePsi: t.fuelPressurePsi > 0 ? t.fuelPressurePsi : undefined,
      baroPressureKpa: t.baroPressureKpa > 0 ? t.baroPressureKpa : undefined,
      oilTempF: t.oilTempF,
      milActive: t.milActive,
    });
    if (this.samples.length > 30000) this.samples.shift();
  }

  /** Builds the record for what has been captured so far (does not stop recording). */
  public snapshot(
    vehicle: VehicleProfile,
    dtcsOrCount: DTC[] | number,
    rawLogCount: number,
    telemetry?: VehicleTelemetry,
    monitors?: ReadinessMonitor[],
    freezeFrame?: FreezeFrameData | null,
    mode06?: Mode06Item[]
  ): DriveRecord | null {
    if (this.samples.length < 5) return null;
    const endTime = this.lastSampleAt; // not now: a drive is only closed some minutes after the car went quiet
    const ms = endTime - this.startedAt;
    const avg = (a: number[]) => (a.length ? Number((a.reduce((x, y) => x + y, 0) / a.length).toFixed(1)) : 0);
    let dtcs: DTC[] | undefined;
    if (Array.isArray(dtcsOrCount)) {
      const merged = new Map<string, DTC>(this.seenDtcs);
      for (const d of dtcsOrCount) {
        merged.set(`${d.code}:${d.type}`, d);
      }
      dtcs = Array.from(merged.values());
    } else if (this.seenDtcs.size > 0) {
      dtcs = Array.from(this.seenDtcs.values());
    }
    const dtcCount = dtcs ? dtcs.length : (typeof dtcsOrCount === 'number' ? dtcsOrCount : 0);

    // MIL status is strictly what the ECU commands: true, false, or undefined if never reported
    let isMil: boolean | undefined = undefined;
    if (this.milSeen) {
      isMil = true;
    } else if (telemetry && typeof telemetry.milActive === 'boolean') {
      isMil = telemetry.milActive;
    }

    return {
      id: `rec_${this.startedAt}`,
      schemaVersion: 2,
      startTime: this.startedAt,
      endTime,
      dateFormatted: new Date(this.startedAt).toLocaleString(),
      durationFormatted: `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`,
      vehicle: { ...vehicle },
      sampleCount: this.samples.length,
      stats: {
        peakRpm: this.peakRpm,
        topSpeedMph: this.topSpeed,
        maxCoolantF: this.maxCoolant,
        minCoolantF: this.minCoolant > 0 ? this.minCoolant : undefined,
        avgCoolantF: this.coolantTaken ? Math.round(this.coolantSum / this.coolantTaken) : undefined,
        avgBatteryVolts: avg(this.battery),
        minBatteryVolts: this.minBattery > 0 ? Number(this.minBattery.toFixed(1)) : undefined,
        maxBatteryVolts: this.maxBattery > 0 ? Number(this.maxBattery.toFixed(1)) : undefined,
        keyOffBatteryVolts: this.keyOffBatteryVolts,
        crankMinVolts: this.crankMinVolts,
        avgEngineLoadPct: Math.round(this.loadSum / this.taken),
        maxEngineLoadPct: this.maxLoad,
        avgThrottlePosPct: Math.round(this.throttleSum / this.taken),
        maxThrottlePosPct: this.maxThrottle,
        distanceMiles: Number(this.distanceMiles.toFixed(2)),
        idleTimeSeconds: Math.round(this.idleTimeSeconds),
        driveTimeSeconds: Math.round(this.driveTimeSeconds),
        eventRule: EVENT_RULE,
        hardBrakingCount: this.hardBrakingCount,
        rapidAccelCount: this.rapidAccelCount,
      },
      dtcCount,
      dtcs,
      milActive: isMil,
      // an unread value is still zero in the live numbers: keep only what the car sent
      distanceWithMILMiles: !this.answered.size || this.answered.has('0121') ? telemetry?.distanceWithMILMiles : undefined,
      distanceSinceClearMiles: !this.answered.size || this.answered.has('0131') ? telemetry?.distanceSinceClearMiles : undefined,
      readings: this.answered.size ? [...new Set([...this.answered, ...this.supported])] : undefined,
      engineRunTimeSec: this.engineRunTimeSec,
      ambientAirTempF: this.ambientAirTempF,
      baroPressureKpa: this.baroPressureKpa,
      fuelLevelStartPct: this.fuelLevelStartPct,
      fuelLevelEndPct: this.fuelLevelEndPct,
      monitors: monitors && monitors.length > 0 ? [...monitors] : undefined,
      freezeFrame: freezeFrame !== undefined ? freezeFrame : undefined,
      mode06: mode06 && mode06.length > 0 ? [...mode06] : undefined,
      samples: [...this.samples],
      rawLogCount,
    };
  }

  /** Saves the drive and stops recording. Returns the record if one was long enough to keep. */
  public end(
    vehicle: VehicleProfile,
    dtcsOrCount: DTC[] | number,
    rawLogCount: number,
    telemetry?: VehicleTelemetry,
    monitors?: ReadinessMonitor[],
    freezeFrame?: FreezeFrameData | null,
    mode06?: Mode06Item[]
  ): DriveRecord | null {
    if (!this.active) return null;
    const record = this.snapshot(vehicle, dtcsOrCount, rawLogCount, telemetry, monitors, freezeFrame, mode06);
    this.active = false;
    if (record) SessionStorage.saveRecord(record);
    return record;
  }
}
