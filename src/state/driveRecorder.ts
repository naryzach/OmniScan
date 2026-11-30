import { VehicleProfile, VehicleTelemetry, DTC, ReadinessMonitor, FreezeFrameData, Mode06Item } from '../types/obd';
import { DriveRecord, SessionStorage, TelemetrySample } from '../services/storage/sessionStorage';

/**
 * Records a drive: it starts when the engine starts and is saved by itself when the car is switched
 * off or the adapter is disconnected, so data is not lost when nobody taps "save".
 */
export class DriveRecorder {
  public samples: TelemetrySample[] = [];
  private startedAt = 0;
  private lastSampleAt = 0;
  private lastSpeedMph = 0;
  private peakRpm = 0;
  private topSpeed = 0;
  private minCoolant = 0;
  private maxCoolant = 0;
  private coolantSum = 0;
  private battery: number[] = [];
  private minBattery = 0;
  private maxBattery = 0;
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
  private active = false;

  public get isActive() { return this.active; }
  public get startTime() { return this.startedAt; }

  public begin() {
    if (this.active) return;
    this.active = true;
    this.samples = [];
    this.startedAt = Date.now();
    this.lastSampleAt = 0;
    this.lastSpeedMph = 0;
    this.peakRpm = this.topSpeed = this.minCoolant = this.maxCoolant = this.coolantSum = 0;
    this.battery = [];
    this.minBattery = this.maxBattery = 0;
    this.loadSum = this.maxLoad = this.throttleSum = this.maxThrottle = 0;
    this.distanceMiles = this.idleTimeSeconds = this.driveTimeSeconds = 0;
    this.hardBrakingCount = this.rapidAccelCount = 0;
    this.milSeen = false;
    this.fuelLevelStartPct = this.fuelLevelEndPct = undefined;
    this.ambientAirTempF = this.baroPressureKpa = this.engineRunTimeSec = undefined;
  }

  public sample(t: VehicleTelemetry) {
    if (!this.active) return;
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
      const accel = (t.speedMph - this.lastSpeedMph) / dtSec;
      if (accel < -7.0) this.hardBrakingCount++;
      else if (accel > 7.0) this.rapidAccelCount++;
    }
    this.lastSampleAt = now;
    this.lastSpeedMph = t.speedMph;

    this.peakRpm = Math.max(this.peakRpm, t.rpm);
    this.topSpeed = Math.max(this.topSpeed, t.speedMph);
    if (t.coolantTempF > 0) {
      this.minCoolant = this.minCoolant === 0 ? t.coolantTempF : Math.min(this.minCoolant, t.coolantTempF);
      this.maxCoolant = Math.max(this.maxCoolant, t.coolantTempF);
      this.coolantSum += t.coolantTempF;
    }
    if (t.batteryVoltage > 0) {
      this.battery.push(t.batteryVoltage);
      this.minBattery = this.minBattery === 0 ? t.batteryVoltage : Math.min(this.minBattery, t.batteryVoltage);
      this.maxBattery = Math.max(this.maxBattery, t.batteryVoltage);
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
    const endTime = Date.now();
    const ms = endTime - this.startedAt;
    const avg = (a: number[]) => (a.length ? Number((a.reduce((x, y) => x + y, 0) / a.length).toFixed(1)) : 0);
    const dtcs = Array.isArray(dtcsOrCount) ? [...dtcsOrCount] : undefined;
    const dtcCount = Array.isArray(dtcsOrCount) ? dtcsOrCount.length : dtcsOrCount;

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
        avgCoolantF: this.samples.length ? Math.round(this.coolantSum / this.samples.length) : undefined,
        avgBatteryVolts: avg(this.battery),
        minBatteryVolts: this.minBattery > 0 ? Number(this.minBattery.toFixed(1)) : undefined,
        maxBatteryVolts: this.maxBattery > 0 ? Number(this.maxBattery.toFixed(1)) : undefined,
        avgEngineLoadPct: Math.round(this.loadSum / this.samples.length),
        maxEngineLoadPct: this.maxLoad,
        avgThrottlePosPct: Math.round(this.throttleSum / this.samples.length),
        maxThrottlePosPct: this.maxThrottle,
        distanceMiles: Number(this.distanceMiles.toFixed(2)),
        idleTimeSeconds: Math.round(this.idleTimeSeconds),
        driveTimeSeconds: Math.round(this.driveTimeSeconds),
        hardBrakingCount: this.hardBrakingCount,
        rapidAccelCount: this.rapidAccelCount,
      },
      dtcCount,
      dtcs,
      milActive: isMil,
      distanceWithMILMiles: telemetry?.distanceWithMILMiles,
      distanceSinceClearMiles: telemetry?.distanceSinceClearMiles,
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
