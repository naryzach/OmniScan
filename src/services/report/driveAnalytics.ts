import { DTC } from '../../types/obd';
import { getDtcInfo } from '../../data/dtcDatabase';
import { DriveRecord, TelemetrySample } from '../storage/sessionStorage';
import { getVehicleBaseline, VehicleBaseline } from './vehicleBaseline';
import {
  EVENT_COOLDOWN_MS,
  EVENT_RULE,
  EVENT_WINDOW_MAX_SEC,
  EVENT_WINDOW_MIN_SEC,
  EVENT_WINDOW_TARGET_SEC,
  HARD_BRAKE_MIN_DROP_MPH,
  HARD_BRAKE_MIN_START_MPH,
  HARD_BRAKE_MPH_PER_SEC,
  RAPID_ACCEL_MIN_END_MPH,
  RAPID_ACCEL_MIN_GAIN_MPH,
  RAPID_ACCEL_MPH_PER_SEC,
} from '../../state/driveRecorder';

export type SeverityLevel = 'ok' | 'warn' | 'alert';

/** Named, so anything matching findings by category is checked by the compiler. */
export type FindingCategory =
  | 'Cooling' | 'Electrical' | 'Fuel System' | 'Engine Speed' | 'Idle Quality' | 'Intake Vacuum'
  | 'Engine Load' | 'Air Intake' | 'Driving Style' | 'ECU Diagnostics';

export interface TelemetryFinding {
  severity: SeverityLevel;
  category: FindingCategory;
  title: string;
  detail: string;
}

export interface CodeEvidenceItem {
  status: 'supports' | 'rules_out' | 'info';
  text: string;
}

export interface CodeCorrelation {
  code: string;
  types: DTC['type'][];
  severity: SeverityLevel;
  title: string;
  evidence: CodeEvidenceItem[];
  likelyRootCause: string;
  nextCheck: string;
}

export interface CheckpointEntry {
  sampleIndex: number;
  reasons: string[];
  primaryReason: string;
  severity: SeverityLevel;
}

export interface ChartAnnotation {
  sampleIndex: number;
  seriesKey: keyof TelemetrySample;
  axis: 'left' | 'right';
  label: string;
  severity: SeverityLevel;
}

export interface DriveTelemetryAnalysis {
  baseline: VehicleBaseline;
  overall: 'healthy' | 'attention' | 'action';
  headline: string;
  driveNarrative: string;
  findings: TelemetryFinding[];
  codeCorrelations: CodeCorrelation[];
  recommendations: string[];
  sensorStatus: Partial<Record<keyof TelemetrySample, SeverityLevel>>;
  kpiStatus: {
    rpm: SeverityLevel;
    coolant: SeverityLevel;
    battery: SeverityLevel;
    load: SeverityLevel;
    events: SeverityLevel;
  };
  chartStatus: {
    rpmSpeed: SeverityLevel;
    loadThrottle: SeverityLevel;
    thermalElectrical: SeverityLevel;
    fuelAirflow: SeverityLevel;
  };
  chartAnnotations: {
    rpmSpeed: ChartAnnotation[];
    loadThrottle: ChartAnnotation[];
    thermalElectrical: ChartAnnotation[];
    fuelAirflow: ChartAnnotation[];
  };
  checkpoints: CheckpointEntry[];
  metrics: {
    durationSec: number;
    movingSamples: number;
    idleSamples: number;
    citySamples: number;
    arterialSamples: number;
    highwaySamples: number;
    avgMovingMph: number;
    avgRpm: number;
    driveTimeSec: number;
    idleTimeSec: number;
    drivePct: number;
    runningBattMin: number | null;
    runningBattAvg: number | null;
    runningBattMax: number | null;
    avgStft: number | null;
    avgLtft: number | null;
    avgCombinedTrim: number | null;
    maxAbsCombinedTrim: number | null;
    idleCombinedTrim: number | null;
    cruiseCombinedTrim: number | null;
    idleRpmMean: number | null;
    idleRpmStdDev: number | null;
    idleMapMean: number | null;
    o2S1Range: number | null;
    o2S2Range: number | null;
    o2S2StdDev: number | null;
    warmUpSec: number | null;
    coolantRateFPerMin: number | null;
    highwayCoolantDropF: number | null;
    hardStops: number;
    rapidAccels: number;
  };
}

export const SEV_RANK: Record<SeverityLevel, number> = { ok: 0, warn: 1, alert: 2 };
export function worstSeverity(...levels: (SeverityLevel | undefined)[]): SeverityLevel {
  let out: SeverityLevel = 'ok';
  for (const l of levels) {
    if (l && SEV_RANK[l] > SEV_RANK[out]) out = l;
  }
  return out;
}

function mean(arr: number[]): number | null {
  if (arr.length === 0) return null;
  let sum = 0;
  for (const v of arr) sum += v;
  return sum / arr.length;
}

function stdDev(arr: number[]): number | null {
  if (arr.length < 2) return null;
  const m = mean(arr)!;
  let acc = 0;
  for (const v of arr) acc += (v - m) ** 2;
  return Math.sqrt(acc / arr.length);
}

function fmtTrim(v: number): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
}

/**
 * Pure deterministic analytics & root-cause correlation engine for saved OBD-II drives.
 * Tunes thresholds to the scanned vehicle, cross-correlates active DTCs against live
 * telemetry data, identifies significant checkpoint events, and computes graph callouts.
 */
export function analyzeDriveTelemetry(record: DriveRecord): DriveTelemetryAnalysis {
  const samples = record.samples || [];
  const baseline = getVehicleBaseline(record.vehicle, samples);
  const durationSec = Math.max(
    1,
    record.endTime && record.startTime ? Math.round((record.endTime - record.startTime) / 1000) : samples.length
  );

  let movingSamples = 0;
  let idleSamples = 0;
  let citySamples = 0;
  let arterialSamples = 0;
  let highwaySamples = 0;
  let speedSumMoving = 0;
  let rpmSum = 0;
  let rpmCount = 0;
  let highLoadMoving = 0;

  const runningBatts: number[] = [];
  const steadyRunningBatts: number[] = [];
  const startupBatts: number[] = [];
  const allBatts: number[] = [];
  const runningStfts: number[] = [];
  const runningLtfts: number[] = [];
  const runningCombinedTrims: number[] = [];
  const idleCombinedTrims: number[] = [];
  const cruiseCombinedTrims: number[] = [];
  const warmIdleRpms: number[] = [];
  const warmIdleMaps: number[] = [];
  const validCoolants: number[] = [];
  const validIntakes: number[] = [];
  const warmCruiseO2S1: number[] = [];
  const warmCruiseO2S2: number[] = [];
  const cityWarmCoolants: number[] = [];
  const highwayWarmCoolants: number[] = [];

  // Key event tracking for checkpoints & graph annotations
  let peakRpmIdx = -1;
  let topSpeedIdx = -1;
  let maxCoolantIdx = -1;
  let maxLoadIdx = -1;
  let maxThrottleIdx = -1;
  let minRunningBattIdx = -1;
  let minSteadyBattIdx = -1;
  let maxAbsTrimIdx = -1;
  let maxMapIdx = -1;
  let maxMafIdx = -1;
  let warmUpIdx = -1;
  let firstColdCoolantIdx = -1;
  const hardBrakeIndices: { idx: number; decel: number }[] = [];
  const rapidAccelIndices: { idx: number; accel: number }[] = [];
  let lastHardBrakeAt = -Infinity;
  let lastRapidAccelAt = -Infinity;

  const t0 = samples.length > 0 ? samples[0].timestamp : record.startTime;
  const hasCoolantSensor = samples.some(s => s.coolantTempF > 0);
  const validThrottles = samples.filter(s => s.rpm >= 500 && s.throttlePosPct > 0).map(s => s.throttlePosPct);
  const hasThrottleSensor = validThrottles.length > 0;
  // Learn this vehicle's closed-throttle baseline (e.g. 9% on cable-throttle Honda, ~14% on DBW)
  const closedThrottleMax = hasThrottleSensor ? Math.min(...validThrottles) + 2.5 : 22;
  const warmCoolantMinF = Math.max(170, baseline.coolant.normalMinF - 10);
  const STARTUP_SETTLE_MS = 10_000;
  let lastEngineStartAt = t0;

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];

    if (s.rpm > 0) {
      rpmSum += s.rpm;
      rpmCount++;
    }
    if (s.speedMph <= 0) {
      idleSamples++;
    } else {
      movingSamples++;
      speedSumMoving += s.speedMph;
      if (s.speedMph <= 35) citySamples++;
      else if (s.speedMph <= 55) arterialSamples++;
      else highwaySamples++;
      if (s.engineLoadPct >= 85) highLoadMoving++;
    }

    if (s.batteryVoltage > 0) allBatts.push(s.batteryVoltage);
    if (s.coolantTempF > 0) {
      validCoolants.push(s.coolantTempF);
      if (firstColdCoolantIdx === -1 && i < Math.max(5, Math.floor(samples.length * 0.15)) && s.coolantTempF < 160) {
        firstColdCoolantIdx = i;
      }
      if (firstColdCoolantIdx !== -1 && warmUpIdx === -1 && s.coolantTempF >= baseline.coolant.normalMinF) {
        warmUpIdx = i;
      }
    }
    if (s.intakeAirTempF > 0) validIntakes.push(s.intakeAirTempF);

    // Track extremes
    if (peakRpmIdx === -1 || s.rpm > samples[peakRpmIdx].rpm) peakRpmIdx = i;
    if (topSpeedIdx === -1 || s.speedMph > samples[topSpeedIdx].speedMph) topSpeedIdx = i;
    if (maxCoolantIdx === -1 || s.coolantTempF > samples[maxCoolantIdx].coolantTempF) maxCoolantIdx = i;
    if (maxLoadIdx === -1 || s.engineLoadPct > samples[maxLoadIdx].engineLoadPct) maxLoadIdx = i;
    if (maxThrottleIdx === -1 || s.throttlePosPct > samples[maxThrottleIdx].throttlePosPct) maxThrottleIdx = i;
    if (s.mapKpa > 0 && (maxMapIdx === -1 || s.mapKpa > samples[maxMapIdx].mapKpa)) maxMapIdx = i;
    if (s.mafGramsSec > 0 && (maxMafIdx === -1 || s.mafGramsSec > samples[maxMafIdx].mafGramsSec)) maxMafIdx = i;

    const elapsedMs = s.timestamp - t0;
    const isRunning = s.rpm >= 500;
    // Detect mid-drive engine restarts (after rpm dropped to 0 or a >10 s pause)
    if (i > 0 && isRunning && (samples[i - 1].rpm < 200 || s.timestamp - samples[i - 1].timestamp > 10_000)) {
      lastEngineStartAt = s.timestamp;
    }
    const sinceStartMs = s.timestamp - lastEngineStartAt;
    const isWarm = hasCoolantSensor ? s.coolantTempF >= warmCoolantMinF : elapsedMs >= 120_000;

    if (isRunning) {
      if (s.batteryVoltage > 0) {
        runningBatts.push(s.batteryVoltage);
        if (minRunningBattIdx === -1 || s.batteryVoltage < samples[minRunningBattIdx].batteryVoltage) {
          minRunningBattIdx = i;
        }
        if (sinceStartMs < STARTUP_SETTLE_MS) {
          startupBatts.push(s.batteryVoltage);
        } else {
          steadyRunningBatts.push(s.batteryVoltage);
          if (minSteadyBattIdx === -1 || s.batteryVoltage < samples[minSteadyBattIdx].batteryVoltage) {
            minSteadyBattIdx = i;
          }
        }
      }
      if (Number.isFinite(s.stftBank1Pct) && Number.isFinite(s.ltftBank1Pct)) {
        const comb = s.stftBank1Pct + s.ltftBank1Pct;
        runningStfts.push(s.stftBank1Pct);
        runningLtfts.push(s.ltftBank1Pct);
        runningCombinedTrims.push(comb);

        if (maxAbsTrimIdx === -1 || Math.abs(comb) > Math.abs(samples[maxAbsTrimIdx].stftBank1Pct + samples[maxAbsTrimIdx].ltftBank1Pct)) {
          maxAbsTrimIdx = i;
        }

        if (s.speedMph === 0 && s.rpm <= 1300 && isWarm) {
          idleCombinedTrims.push(comb);
        } else if ((s.speedMph >= 25 || s.rpm >= 1800) && isWarm) {
          cruiseCombinedTrims.push(comb);
        }
      }

      // Warm steady-state O2 analysis
      if (isWarm && s.rpm >= 1200) {
        if (s.o2Bank1Sensor1Volts > 0) warmCruiseO2S1.push(s.o2Bank1Sensor1Volts);
        if (typeof s.o2Bank1Sensor2Volts === 'number' && s.o2Bank1Sensor2Volts > 0) {
          warmCruiseO2S2.push(s.o2Bank1Sensor2Volts);
        }
      }

      // Highway vs city coolant check (after engine reached >= 165F at least once)
      if (s.coolantTempF > 0 && (warmUpIdx !== -1 || firstColdCoolantIdx === -1)) {
        if (s.speedMph > 0 && s.speedMph <= 35) cityWarmCoolants.push(s.coolantTempF);
        if (s.speedMph >= 48) highwayWarmCoolants.push(s.coolantTempF);
      }
    }

    // Steady warm idle RPM & MAP (skip cold engine, startup flare, takeoff throttle, and rolling/launching)
    const stationary =
      s.speedMph === 0 &&
      i > 0 && samples[i - 1].speedMph === 0 &&
      (i + 1 >= samples.length || samples[i + 1].speedMph === 0);
    const offThrottle = !hasThrottleSensor || s.throttlePosPct <= closedThrottleMax;
    if (stationary && offThrottle && sinceStartMs >= 15_000 && s.rpm >= 300 && s.rpm <= 1500 && isWarm) {
      warmIdleRpms.push(s.rpm);
      if (s.mapKpa > 0) warmIdleMaps.push(s.mapKpa);
    }

    // Detect abrupt braking & rapid acceleration over a rolling ~1.5 s window with cooldown
    if (i > 0) {
      let refIdx = -1;
      let bestErr = Infinity;
      for (let j = i - 1; j >= 0; j--) {
        const dtSec = (s.timestamp - samples[j].timestamp) / 1000;
        if (dtSec > EVENT_WINDOW_MAX_SEC) break;
        if (dtSec >= EVENT_WINDOW_MIN_SEC) {
          const err = Math.abs(dtSec - EVENT_WINDOW_TARGET_SEC);
          if (err < bestErr) {
            bestErr = err;
            refIdx = j;
          }
        }
      }
      if (refIdx >= 0) {
        const dtSec = (s.timestamp - samples[refIdx].timestamp) / 1000;
        const dv = s.speedMph - samples[refIdx].speedMph;
        const dvPerSec = dv / dtSec;
        if (
          dvPerSec <= HARD_BRAKE_MPH_PER_SEC &&
          dv <= -HARD_BRAKE_MIN_DROP_MPH &&
          samples[refIdx].speedMph >= HARD_BRAKE_MIN_START_MPH &&
          s.timestamp - lastHardBrakeAt >= EVENT_COOLDOWN_MS
        ) {
          hardBrakeIndices.push({ idx: i, decel: Math.abs(dvPerSec) });
          lastHardBrakeAt = s.timestamp;
        } else if (
          dvPerSec >= RAPID_ACCEL_MPH_PER_SEC &&
          dv >= RAPID_ACCEL_MIN_GAIN_MPH &&
          s.speedMph >= RAPID_ACCEL_MIN_END_MPH &&
          s.timestamp - lastRapidAccelAt >= EVENT_COOLDOWN_MS
        ) {
          rapidAccelIndices.push({ idx: i, accel: dvPerSec });
          lastRapidAccelAt = s.timestamp;
        }
      }
    }
  }

  const avgMovingMph = movingSamples > 0 ? speedSumMoving / movingSamples : 0;
  const avgRpm = rpmCount > 0 ? Math.round(rpmSum / rpmCount) : 0;
  const driveTimeSec = record.stats.driveTimeSeconds ?? Math.round((movingSamples / Math.max(1, samples.length)) * durationSec);
  const idleTimeSec = record.stats.idleTimeSeconds ?? Math.max(0, durationSec - driveTimeSec);
  const drivePct = durationSec > 0 ? Math.round((driveTimeSec / Math.max(1, driveTimeSec + idleTimeSec)) * 100) : 0;

  // Prefer steady running battery samples (after the 10 s crank/alternator spin-up window).
  // If the drive is shorter than 10 s so far, ignore early crank dips once the latest reading is healthy.
  const latestRunningBatt = runningBatts.length ? runningBatts[runningBatts.length - 1] : null;
  const effectiveRunningBatts = steadyRunningBatts.length > 0
    ? steadyRunningBatts
    : (latestRunningBatt !== null && latestRunningBatt >= baseline.battery.runningWarnMinV
      ? runningBatts.filter(v => v >= baseline.battery.runningWarnMinV)
      : runningBatts);
  if (minSteadyBattIdx !== -1) minRunningBattIdx = minSteadyBattIdx;

  const runningBattMin = effectiveRunningBatts.length ? Math.min(...effectiveRunningBatts) : null;
  const runningBattMax = effectiveRunningBatts.length ? Math.max(...effectiveRunningBatts) : null;
  const runningBattAvg = mean(effectiveRunningBatts);
  const overallBattMin = allBatts.length ? Math.min(...allBatts) : null;
  const overallBattMax = allBatts.length ? Math.max(...allBatts) : null;
  const startupMin = startupBatts.length ? Math.min(...startupBatts) : null;
  const crankMinVolts = record.stats.crankMinVolts ?? (startupMin !== null && startupMin < 12.6 ? startupMin : null);
  const keyOffVolts = record.stats.keyOffBatteryVolts ?? null;

  const hasTrimActivity = runningStfts.some(v => v !== 0) || runningLtfts.some(v => v !== 0);
  const avgStft = hasTrimActivity ? mean(runningStfts) : null;
  const avgLtft = hasTrimActivity ? mean(runningLtfts) : null;
  const avgCombinedTrim = hasTrimActivity ? mean(runningCombinedTrims) : null;
  const maxAbsCombinedTrim = hasTrimActivity ? Math.max(...runningCombinedTrims.map(v => Math.abs(v))) : null;
  const idleCombinedTrim = hasTrimActivity && idleCombinedTrims.length >= 5 ? mean(idleCombinedTrims) : null;
  const cruiseCombinedTrim = hasTrimActivity && cruiseCombinedTrims.length >= 5 ? mean(cruiseCombinedTrims) : null;

  const idleRpmMean = warmIdleRpms.length >= 12 ? mean(warmIdleRpms) : null;
  const idleRpmStdDev = warmIdleRpms.length >= 12 ? stdDev(warmIdleRpms) : null;
  const idleMapMean = warmIdleMaps.length >= 12 ? mean(warmIdleMaps) : null;

  const o2S1Range = warmCruiseO2S1.length >= 8 ? Math.max(...warmCruiseO2S1) - Math.min(...warmCruiseO2S1) : null;
  const o2S2Range = warmCruiseO2S2.length >= 8 ? Math.max(...warmCruiseO2S2) - Math.min(...warmCruiseO2S2) : null;
  const o2S2StdDev = warmCruiseO2S2.length >= 8 ? stdDev(warmCruiseO2S2) : null;

  let warmUpSec: number | null = null;
  let coolantRateFPerMin: number | null = null;
  if (firstColdCoolantIdx !== -1 && warmUpIdx !== -1 && warmUpIdx > firstColdCoolantIdx) {
    warmUpSec = Math.max(1, Math.round((samples[warmUpIdx].timestamp - samples[firstColdCoolantIdx].timestamp) / 1000));
    const deltaF = samples[warmUpIdx].coolantTempF - samples[firstColdCoolantIdx].coolantTempF;
    coolantRateFPerMin = deltaF / (warmUpSec / 60);
  }

  let highwayCoolantDropF: number | null = null;
  if (cityWarmCoolants.length >= 5 && highwayWarmCoolants.length >= 5) {
    const cityAvg = mean(cityWarmCoolants)!;
    const hwyMin = Math.min(...highwayWarmCoolants);
    if (cityAvg - hwyMin > 0) highwayCoolantDropF = cityAvg - hwyMin;
  }

  const findings: TelemetryFinding[] = [];
  const recommendations: string[] = [];
  const sensorStatus: Partial<Record<keyof TelemetrySample, SeverityLevel>> = {};

  // ---- 1. Cooling / Thermal Analysis (Vehicle-Tuned) ---------------------------------------
  const maxCoolant = validCoolants.length ? Math.max(...validCoolants) : record.stats.maxCoolantF;
  const minCoolant = validCoolants.length ? Math.min(...validCoolants) : (record.stats.minCoolantF ?? maxCoolant);
  let coolantSev: SeverityLevel = 'ok';
  if (maxCoolant >= baseline.coolant.alertF) {
    coolantSev = 'alert';
    findings.push({
      severity: 'alert',
      category: 'Cooling',
      title: `Overheating detected (${Math.round(maxCoolant)} °F peak)`,
      detail: `Exceeded vehicle alert threshold (${baseline.coolant.alertF} °F; normal operating band is ${baseline.coolant.normalMinF}-${baseline.coolant.normalMaxF} °F).`,
    });
    recommendations.push('Inspect coolant level, radiator fan operation, thermostat, and pressure-test the cooling system before further extended driving.');
  } else if (maxCoolant >= baseline.coolant.warnF) {
    coolantSev = 'warn';
    findings.push({
      severity: 'warn',
      category: 'Cooling',
      title: `Elevated coolant temperature (${Math.round(maxCoolant)} °F peak)`,
      detail: `Rose above the ${baseline.coolant.normalMaxF} °F target ceiling (observed ${Math.round(minCoolant)}-${Math.round(maxCoolant)} °F).`,
    });
    recommendations.push('Verify cooling fan engagement at idle and check coolant level / radiator airflow.');
  } else if (durationSec >= 480 && maxCoolant > 0 && maxCoolant < baseline.coolant.thermostatOpenMinF) {
    coolantSev = 'warn';
    findings.push({
      severity: 'warn',
      category: 'Cooling',
      title: `Slow / incomplete warm-up (max ${Math.round(maxCoolant)} °F)`,
      detail: `Stayed below ${baseline.coolant.thermostatOpenMinF} °F over ${record.durationFormatted}, consistent with a thermostat stuck open.`,
    });
    recommendations.push('Verify thermostat operation if coolant consistently fails to reach operating temperature.');
  } else if (highwayCoolantDropF !== null && highwayCoolantDropF >= 14) {
    coolantSev = 'warn';
    findings.push({
      severity: 'warn',
      category: 'Cooling',
      title: `Highway coolant temperature drop (-${Math.round(highwayCoolantDropF)} °F at speed)`,
      detail: `Coolant cooled noticeably at highway speeds, a classic early sign of a weak or partially open thermostat.`,
    });
    recommendations.push('Check thermostat regulation if heater output or coolant temp drops on highway stretches.');
  } else if (maxCoolant >= 170) {
    const warmStr = warmUpSec !== null ? ` Reached ${baseline.coolant.normalMinF} °F in ${Math.round(warmUpSec / 60 * 10) / 10} min.` : '';
    findings.push({
      severity: 'ok',
      category: 'Cooling',
      title: `Healthy thermal control (${Math.round(minCoolant)}-${Math.round(maxCoolant)} °F)`,
      detail: `Remained within this vehicle's ${baseline.coolant.normalMinF}-${baseline.coolant.normalMaxF} °F operating window.${warmStr}`,
    });
  }
  sensorStatus.coolantTempF = coolantSev;

  // ---- 2. Charging & Electrical Analysis (Vehicle-Tuned for Smart Charging) ----------------
  let battSev: SeverityLevel = 'ok';
  const effBattMin = runningBattMin ?? overallBattMin;
  const effBattMax = runningBattMax ?? overallBattMax;
  const effBattAvg = runningBattAvg ?? (record.stats.avgBatteryVolts || null);

  // Key-on readings only (no RPM and no charging voltage): the running thresholds do not apply.
  const engineRan = rpmCount > 0 || (overallBattMax ?? 0) >= 13.2;

  if (!engineRan) {
    if (overallBattMin !== null && overallBattMin < 11.8) {
      battSev = overallBattMin < 11.4 ? 'alert' : 'warn';
      findings.push({
        severity: battSev,
        category: 'Electrical',
        title: `Low battery voltage with engine off (${overallBattMin.toFixed(1)} V)`,
        detail: 'A rested 12 V battery normally reads about 12.4-12.8 V. The engine has not run, so the charging system was not checked.',
      });
      recommendations.push('Charge or load-test the 12V battery, then check again with the engine running.');
    } else if (overallBattMin !== null) {
      findings.push({
        severity: 'ok',
        category: 'Electrical',
        title: `Battery ${overallBattMin.toFixed(1)} V with engine off`,
        detail: 'The charging system is checked once the engine runs.',
      });
    }
  } else {
    // Evaluate high voltage, low running voltage, deep crank dip, and low key-off independently
    // so if a drive exhibits both high and low voltage issues, each gets its own clear card.
    if (effBattMax !== null && effBattMax > baseline.battery.runningAlertMaxV) {
      battSev = worstSeverity(battSev, 'alert');
      findings.push({
        severity: 'alert',
        category: 'Electrical',
        title: `Alternator overcharging (${effBattMax.toFixed(1)} V peak)`,
        detail: `Voltage exceeded ${baseline.battery.runningAlertMaxV.toFixed(1)} V (avg ${(effBattAvg ?? 0).toFixed(1)} V), indicating possible voltage regulator fault.`,
      });
      recommendations.push('Test alternator voltage regulator promptly to prevent battery or electronics damage.');
    } else if (effBattMax !== null && effBattMax > baseline.battery.runningWarnMaxV) {
      battSev = worstSeverity(battSev, 'warn');
      findings.push({
        severity: 'warn',
        category: 'Electrical',
        title: `Elevated charging voltage (${effBattMax.toFixed(1)} V peak)`,
        detail: `Running voltage rose above ${baseline.battery.runningWarnMaxV.toFixed(1)} V (avg ${(effBattAvg ?? 0).toFixed(1)} V).`,
      });
      recommendations.push('Check alternator voltage regulator if charging voltage frequently exceeds 14.8 V.');
    }

    if (runningBattMin !== null && runningBattMin < baseline.battery.runningAlertMinV) {
      battSev = worstSeverity(battSev, 'alert');
      findings.push({
        severity: 'alert',
        category: 'Electrical',
        title: `Low voltage drop (${runningBattMin.toFixed(1)} V min)`,
        detail: `Dropped below the ${baseline.battery.runningAlertMinV.toFixed(1)} V running floor (avg ${(effBattAvg ?? 0).toFixed(1)} V).`,
      });
      recommendations.push('Load-test the 12V battery and check alternator output, drive belt, and ground straps.');
    } else if (runningBattMin !== null && runningBattMin < baseline.battery.runningWarnMinV) {
      battSev = worstSeverity(battSev, 'warn');
      findings.push({
        severity: 'warn',
        category: 'Electrical',
        title: `Marginal charging voltage (${runningBattMin.toFixed(1)} V min)`,
        detail: `Running voltage dipped below ${baseline.battery.runningWarnMinV.toFixed(1)} V (avg ${(effBattAvg ?? 0).toFixed(1)} V).`,
      });
      recommendations.push('Inspect battery terminals and re-check alternator output with headlights and A/C on.');
    }

    if (crankMinVolts !== null && crankMinVolts < 9.6) {
      battSev = worstSeverity(battSev, 'warn');
      findings.push({
        severity: 'warn',
        category: 'Electrical',
        title: `Deep cranking voltage dip (${crankMinVolts.toFixed(1)} V at start)`,
        detail: `Voltage sagged below 9.6 V while starting (running avg ${(effBattAvg ?? 0).toFixed(1)} V), an early sign of a weak 12V battery.`,
      });
      recommendations.push('Have the 12V battery load-tested before cold weather.');
    }

    if (keyOffVolts !== null && keyOffVolts < 11.8) {
      battSev = worstSeverity(battSev, 'warn');
      findings.push({
        severity: 'warn',
        category: 'Electrical',
        title: `Low engine-off battery voltage (${keyOffVolts.toFixed(1)} V before start)`,
        detail: `Rested voltage was below 11.8 V (running avg ${(effBattAvg ?? 0).toFixed(1)} V).`,
      });
      recommendations.push('Check battery health or parasitic draw if engine-off voltage stays below 12.2 V.');
    }

    if (battSev === 'ok' && effBattAvg !== null && effBattAvg > 0) {
      const eldNote =
        baseline.battery.note && runningBattMin !== null && runningBattMin < 13.0
          ? ` ${baseline.battery.note}`
          : '';
      const extraParts = [
        keyOffVolts !== null ? `Key-off ${keyOffVolts.toFixed(1)} V` : '',
        crankMinVolts !== null ? `crank ${crankMinVolts.toFixed(1)} V` : '',
      ].filter(Boolean);
      const extraNote = extraParts.length ? ` (${extraParts.join(', ')})` : '';
      findings.push({
        severity: 'ok',
        category: 'Electrical',
        title: `Healthy charging profile (avg ${effBattAvg.toFixed(1)} V, range ${(effBattMin ?? effBattAvg).toFixed(1)}-${(effBattMax ?? effBattAvg).toFixed(1)} V)`,
        detail: `System voltage stayed within this vehicle's expected operating range${extraNote}.${eldNote}`,
      });
    }
  }
  sensorStatus.batteryVoltage = battSev;

  // ---- 3. Fuel Trim & Mixture Analysis (with Idle vs. Cruise Split) ------------------------
  let stftSev: SeverityLevel = 'ok';
  let ltftSev: SeverityLevel = 'ok';
  if (avgCombinedTrim !== null) {
    const absLtft = Math.abs(avgLtft ?? 0);
    const absComb = Math.abs(avgCombinedTrim);
    const absMaxComb = maxAbsCombinedTrim ?? 0;
    const direction = avgCombinedTrim >= 0 ? 'lean (+)' : 'rich (-)';
    const splitNote =
      idleCombinedTrim !== null && cruiseCombinedTrim !== null
        ? ` Idle combined ${fmtTrim(idleCombinedTrim)} vs. cruise ${fmtTrim(cruiseCombinedTrim)}.`
        : '';

    if (absLtft >= baseline.fuelTrim.alertPct || absComb >= baseline.fuelTrim.alertPct || absMaxComb >= baseline.fuelTrim.peakAlertPct) {
      ltftSev = absLtft >= baseline.fuelTrim.alertPct ? 'alert' : 'warn';
      stftSev = absMaxComb >= baseline.fuelTrim.peakAlertPct ? 'alert' : 'warn';
      findings.push({
        severity: 'alert',
        category: 'Fuel System',
        title: `Significant ${direction} fuel trim shift (avg ${fmtTrim(avgCombinedTrim)})`,
        detail: `Avg STFT ${fmtTrim(avgStft ?? 0)}, LTFT ${fmtTrim(avgLtft ?? 0)} (peak ${absMaxComb.toFixed(1)}%).${splitNote}`,
      });
      recommendations.push(
        avgCombinedTrim >= 0
          ? 'Check for intake vacuum leaks, exhaust leaks ahead of O2S1, dirty MAF/MAP sensor, or weak fuel pressure.'
          : 'Check for leaking injectors, elevated fuel pressure, faulty O2/ECT bias, or stuck-open EVAP purge valve.'
      );
    } else if (absLtft >= baseline.fuelTrim.warnPct || absComb >= baseline.fuelTrim.warnPct) {
      ltftSev = 'warn';
      stftSev = Math.abs(avgStft ?? 0) >= baseline.fuelTrim.warnPct ? 'warn' : 'ok';
      findings.push({
        severity: 'warn',
        category: 'Fuel System',
        title: `Moderate ${direction} fuel trim drift (avg ${fmtTrim(avgCombinedTrim)})`,
        detail: `Avg STFT ${fmtTrim(avgStft ?? 0)}, LTFT ${fmtTrim(avgLtft ?? 0)} (target within +/-${baseline.fuelTrim.warnPct}%).${splitNote}`,
      });
      recommendations.push('Track long-term fuel trim trends across drives; sustained drift often precedes mixture codes.');
    } else {
      findings.push({
        severity: 'ok',
        category: 'Fuel System',
        title: `Balanced fuel trims (STFT ${fmtTrim(avgStft ?? 0)}, LTFT ${fmtTrim(avgLtft ?? 0)})`,
        detail: `Air/fuel control stayed cleanly inside +/-${baseline.fuelTrim.warnPct}%.${splitNote}`,
      });
    }
  }
  sensorStatus.stftBank1Pct = stftSev;
  sensorStatus.ltftBank1Pct = ltftSev;

  // ---- 4. Engine Speed, Idle Stability, MAP & Load Analysis --------------------------------
  let rpmSev: SeverityLevel = 'ok';
  if (record.stats.peakRpm >= baseline.rpm.alertPeak) {
    rpmSev = 'alert';
    findings.push({
      severity: 'alert',
      category: 'Engine Speed',
      title: `Near/at redline RPM peak (${record.stats.peakRpm.toLocaleString()} rpm)`,
      detail: `Reached this vehicle's ${baseline.rpm.alertPeak.toLocaleString()} RPM alert ceiling (avg ${avgRpm.toLocaleString()} RPM).`,
    });
  } else if (record.stats.peakRpm >= baseline.rpm.warnPeak) {
    rpmSev = 'warn';
    findings.push({
      severity: 'warn',
      category: 'Engine Speed',
      title: `High RPM excursion (${record.stats.peakRpm.toLocaleString()} rpm)`,
      detail: `Exceeded ${baseline.rpm.warnPeak.toLocaleString()} RPM threshold (avg ${avgRpm.toLocaleString()} RPM).`,
    });
  }

  if (idleRpmMean !== null && idleRpmStdDev !== null) {
    const isIrregular = (arr: number[]) => {
      const m = mean(arr)!;
      const sd = stdDev(arr)!;
      const lowHits = arr.filter(r => r < 500).length;
      const outOfTarget = m < baseline.rpm.idleMin - 80 || m > baseline.rpm.idleMax + 150;
      return sd > baseline.rpm.idleStdDevWarn || lowHits >= 2 || outOfTarget;
    };

    // If enough warm idle samples accumulated and the most recent 20 samples are steady, clear earlier transient wobble
    const recentIdle = warmIdleRpms.length >= 24 ? warmIdleRpms.slice(-20) : warmIdleRpms;
    const activeIdle = !isIrregular(recentIdle) ? recentIdle : warmIdleRpms;
    const evalMean = mean(activeIdle)!;
    const evalStd = stdDev(activeIdle)!;
    const minIdle = Math.min(...activeIdle);

    if (isIrregular(activeIdle)) {
      rpmSev = worstSeverity(rpmSev, 'warn');
      findings.push({
        severity: 'warn',
        category: 'Idle Quality',
        title: `Irregular warm idle (avg ${Math.round(evalMean)} rpm, +/-${Math.round(evalStd)} rpm)`,
        detail: `Target warm idle for this vehicle is ${baseline.rpm.idleMin}-${baseline.rpm.idleMax} RPM (observed min ${Math.round(minIdle)} RPM).`,
      });
      recommendations.push('If rough or high/low idle is noticed, inspect throttle body/IACV, vacuum hoses, and spark plugs.');
    } else if (rpmSev === 'ok') {
      const mapTag = idleMapMean !== null ? `, idle MAP ${Math.round(idleMapMean)} kPa` : '';
      findings.push({
        severity: 'ok',
        category: 'Idle Quality',
        title: `Steady warm idle (avg ${Math.round(evalMean)} rpm, +/-${Math.round(evalStd)} rpm${mapTag})`,
        detail: `Held cleanly within this vehicle's ${baseline.rpm.idleMin}-${baseline.rpm.idleMax} RPM target window.`,
      });
    }
  }
  sensorStatus.rpm = rpmSev;

  // Idle MAP vacuum check (for NA engines)
  let mapSev: SeverityLevel = 'ok';
  if (idleMapMean !== null && baseline.aspiration === 'na') {
    if (idleMapMean > baseline.map.idleMaxKpa + 10) {
      mapSev = 'warn';
      findings.push({
        severity: 'warn',
        category: 'Intake Vacuum',
        title: `Weak idle manifold vacuum (avg MAP ${Math.round(idleMapMean)} kPa)`,
        detail: `Healthy NA warm idle MAP is ${baseline.map.idleMinKpa}-${baseline.map.idleMaxKpa} kPa; elevated idle MAP suggests a vacuum leak, worn valve/timing issue, or high accessory load.`,
      });
    }
  }
  sensorStatus.mapKpa = mapSev;

  let loadSev: SeverityLevel = 'ok';
  const highLoadPct = movingSamples > 0 ? (highLoadMoving / movingSamples) * 100 : 0;
  if (highLoadPct >= 25 && movingSamples >= 15) {
    loadSev = 'warn';
    findings.push({
      severity: 'warn',
      category: 'Engine Load',
      title: `Sustained heavy engine load (${Math.round(highLoadPct)}% of driving >= 85% load)`,
      detail: `Average load was ${record.stats.avgEngineLoadPct.toFixed(0)}% (typical of hills, towing, or hard acceleration).`,
    });
  }
  sensorStatus.engineLoadPct = loadSev;

  // ---- 5. Intake Air Temp ------------------------------------------------------------------
  let intakeSev: SeverityLevel = 'ok';
  const maxIntake = validIntakes.length ? Math.max(...validIntakes) : 0;
  if (maxIntake >= baseline.intakeAirWarnF) {
    intakeSev = 'warn';
    findings.push({
      severity: 'warn',
      category: 'Air Intake',
      title: `High intake air heat soak (${Math.round(maxIntake)} °F peak)`,
      detail: `Exceeded ${baseline.intakeAirWarnF} °F; hot intake air lowers air density and power.`,
    });
  }
  sensorStatus.intakeAirTempF = intakeSev;

  // ---- 6. Driving Events -------------------------------------------------------------------
  // Older drives are recounted from their samples, which fixes their inflated counts. A count made while
  // driving by the current rule used every reading, so it is kept; so is any count when the samples are too
  // far apart to judge (long drives are thinned when saved, and a recount would find nothing).
  const gaps = samples.slice(1).map((s, i) => s.timestamp - samples[i].timestamp).sort((a, b) => a - b);
  const tooSparse = (gaps[Math.floor(gaps.length / 2)] ?? 0) > EVENT_WINDOW_MAX_SEC * 1000;
  const keep = record.stats.eventRule === EVENT_RULE || tooSparse || samples.length < 5;
  const hardStops = keep ? record.stats.hardBrakingCount ?? hardBrakeIndices.length : hardBrakeIndices.length;
  const rapidAccels = keep ? record.stats.rapidAccelCount ?? rapidAccelIndices.length : rapidAccelIndices.length;
  let eventsSev: SeverityLevel = 'ok';
  if (hardStops + rapidAccels >= 8) {
    eventsSev = 'warn';
    findings.push({
      severity: 'warn',
      category: 'Driving Style',
      title: `Frequent abrupt maneuvers (${hardStops} hard stops, ${rapidAccels} rapid accels)`,
      detail: `High rate of rapid speed transitions accelerates brake wear and fuel usage.`,
    });
  }

  // ---- 7. Code-Specific Telemetry Cross-Correlation Engine ---------------------------------
  const codeCorrelations = correlateCodesWithTelemetry({
    record,
    baseline,
    maxCoolant,
    minCoolant,
    warmUpSec,
    highwayCoolantDropF,
    runningBattMin,
    runningBattAvg,
    runningBattMax,
    avgStft,
    avgLtft,
    avgCombinedTrim,
    idleCombinedTrim,
    cruiseCombinedTrim,
    idleRpmMean,
    idleRpmStdDev,
    idleMapMean,
    o2S1Range,
    o2S2Range,
    o2S2StdDev,
  });

  // Add ECU summary finding & recommendations from code correlations
  let faultSev: SeverityLevel = 'ok';
  const codeCount = record.dtcs?.length || record.dtcCount || 0;
  if (record.milActive === true) {
    faultSev = 'alert';
    const codesStr = codeCorrelations.length > 0
      ? codeCorrelations.map(c => c.code).join(', ')
      : `${codeCount} stored code(s)`;
    findings.push({
      severity: 'alert',
      category: 'ECU Diagnostics',
      title: `Check Engine Light (MIL) ON - ${codesStr}`,
      detail: `Active fault(s) cross-analyzed against this drive's sensor telemetry in the Root-Cause Correlation section.`,
    });
    for (const c of codeCorrelations) {
      recommendations.push(`${c.code}: ${c.nextCheck}`);
    }
  } else if (codeCount > 0) {
    faultSev = 'warn';
    const codesStr = codeCorrelations.length > 0
      ? codeCorrelations.map(c => `${c.code} (${c.types.join('/')})`).join(', ')
      : `${codeCount} code(s)`;
    findings.push({
      severity: 'warn',
      category: 'ECU Diagnostics',
      title: `Trouble code(s) logged with CEL OFF - ${codesStr}`,
      detail: `Pending/intermittent code(s) present without Check Engine Light illumination.`,
    });
    for (const c of codeCorrelations) {
      recommendations.push(`${c.code}: ${c.nextCheck}`);
    }
  } else if (record.milActive === false) {
    findings.push({
      severity: 'ok',
      category: 'ECU Diagnostics',
      title: 'Zero fault codes & Check Engine Light OFF',
      detail: 'No stored, pending, or permanent trouble codes were reported during this drive.',
    });
  }

  // ---- 8. Build Annotated Checkpoints (with explicit significance reason per row) ----------
  const checkpoints = buildSignificantCheckpoints({
    samples,
    baseline,
    peakRpmIdx,
    topSpeedIdx,
    maxCoolantIdx,
    maxLoadIdx,
    minRunningBattIdx,
    maxAbsTrimIdx,
    warmUpIdx,
    hardBrakeIndices,
    rapidAccelIndices,
  });

  // ---- 9. Build Graph Callout Annotations --------------------------------------------------
  const chartAnnotations = buildChartAnnotations({
    samples,
    baseline,
    peakRpmIdx,
    topSpeedIdx,
    maxCoolantIdx,
    maxLoadIdx,
    maxThrottleIdx,
    minRunningBattIdx,
    maxAbsTrimIdx,
    maxMapIdx,
    maxMafIdx,
    warmUpIdx,
    hardBrakeIndices,
    t0,
  });

  // ---- 10. Overall Verdict & Drive Narrative -----------------------------------------------
  const worstAll = worstSeverity(coolantSev, battSev, stftSev, ltftSev, rpmSev, mapSev, loadSev, intakeSev, faultSev);
  const overall: DriveTelemetryAnalysis['overall'] =
    worstAll === 'alert' ? 'action' : worstAll === 'warn' ? 'attention' : 'healthy';

  const collecting = engineRan && samples.length < 5;
  const headline =
    overall === 'action'
      ? 'Action Recommended - Concerning Readings or Active Faults Detected'
      : overall === 'attention'
      ? 'Monitor / Attention Advised - Minor Anomalies Noted'
      : !engineRan
      ? 'Engine Off - No Problems in the Key-On Readings'
      : collecting
      ? 'Collecting Data - Nothing Unusual So Far'
      : 'Healthy Drive - All Monitored Systems Within Normal Range';

  const distPart = record.stats.distanceMiles !== undefined && record.stats.distanceMiles > 0
    ? `${record.stats.distanceMiles.toFixed(2)} miles over ${record.durationFormatted}`
    : `${record.durationFormatted} (${record.sampleCount} telemetry samples)`;

  let roadCharacter = 'mostly stationary / idle testing';
  if (movingSamples > 0) {
    const hwyPct = Math.round((highwaySamples / Math.max(1, samples.length)) * 100);
    const cityArtPct = Math.round(((citySamples + arterialSamples) / Math.max(1, samples.length)) * 100);
    if (hwyPct >= 40) roadCharacter = `mixed-to-highway driving (${hwyPct}% highway, avg moving ${avgMovingMph.toFixed(0)} mph, top ${record.stats.topSpeedMph} mph)`;
    else if (cityArtPct >= 40) roadCharacter = `city and arterial driving (avg moving ${avgMovingMph.toFixed(0)} mph, top ${record.stats.topSpeedMph} mph)`;
    else roadCharacter = `low-speed driving with ${100 - drivePct}% idle time (top ${record.stats.topSpeedMph} mph)`;
  }

  const smoothnessNote = hardStops + rapidAccels === 0
    ? 'Throttle and braking were smooth with zero hard stops or rapid acceleration spikes.'
    : `Recorded ${hardStops} hard braking event${hardStops === 1 ? '' : 's'} and ${rapidAccels} rapid acceleration event${rapidAccels === 1 ? '' : 's'}.`;

  const driveNarrative = !engineRan
    ? 'The engine has not run, so these are key-on readings only. Charging, fuel trims and idle quality are checked once it is running.'
    : collecting
    ? 'The engine is running. A summary appears after a few seconds of readings.'
    : `This drive covered ${distPart}, characterized by ${roadCharacter}. Peak engine speed reached ${record.stats.peakRpm.toLocaleString()} RPM (avg ${avgRpm.toLocaleString()} RPM) with ${record.stats.avgEngineLoadPct.toFixed(0)}% average engine load. ${smoothnessNote}`;

  if (recommendations.length === 0) {
    recommendations.push(
      engineRan
        ? 'No immediate service actions indicated by this drive log. Continue routine maintenance intervals.'
        : 'Start the engine to run the full set of checks.'
    );
  }

  return {
    baseline,
    overall,
    headline,
    driveNarrative,
    findings,
    codeCorrelations,
    recommendations,
    sensorStatus,
    kpiStatus: {
      rpm: rpmSev,
      coolant: coolantSev,
      battery: battSev,
      load: loadSev,
      events: eventsSev,
    },
    chartStatus: {
      rpmSpeed: rpmSev,
      loadThrottle: loadSev,
      thermalElectrical: worstSeverity(coolantSev, battSev, intakeSev),
      fuelAirflow: worstSeverity(stftSev, ltftSev, mapSev),
    },
    chartAnnotations,
    checkpoints,
    metrics: {
      durationSec,
      movingSamples,
      idleSamples,
      citySamples,
      arterialSamples,
      highwaySamples,
      avgMovingMph,
      avgRpm,
      driveTimeSec,
      idleTimeSec,
      drivePct,
      runningBattMin,
      runningBattAvg,
      runningBattMax,
      avgStft,
      avgLtft,
      avgCombinedTrim,
      maxAbsCombinedTrim,
      idleCombinedTrim,
      cruiseCombinedTrim,
      idleRpmMean,
      idleRpmStdDev,
      idleMapMean,
      o2S1Range,
      o2S2Range,
      o2S2StdDev,
      warmUpSec,
      coolantRateFPerMin,
      highwayCoolantDropF,
      hardStops,
      rapidAccels,
    },
  };
}

// ============================================================================================
// DTC Root-Cause Cross-Correlation Engine (Pure Deterministic Logic)
// ============================================================================================

function correlateCodesWithTelemetry(ctx: {
  record: DriveRecord;
  baseline: VehicleBaseline;
  maxCoolant: number;
  minCoolant: number;
  warmUpSec: number | null;
  highwayCoolantDropF: number | null;
  runningBattMin: number | null;
  runningBattAvg: number | null;
  runningBattMax: number | null;
  avgStft: number | null;
  avgLtft: number | null;
  avgCombinedTrim: number | null;
  idleCombinedTrim: number | null;
  cruiseCombinedTrim: number | null;
  idleRpmMean: number | null;
  idleRpmStdDev: number | null;
  idleMapMean: number | null;
  o2S1Range: number | null;
  o2S2Range: number | null;
  o2S2StdDev: number | null;
}): CodeCorrelation[] {
  const { record, baseline } = ctx;
  const rawDtcs = record.dtcs || [];
  if (rawDtcs.length === 0) return [];

  // Deduplicate by code while combining types (e.g. confirmed + pending)
  const grouped = new Map<string, { dtc: DTC; types: Set<DTC['type']> }>();
  for (const d of rawDtcs) {
    const code = d.code.trim().toUpperCase();
    const existing = grouped.get(code);
    if (existing) {
      existing.types.add(d.type);
    } else {
      grouped.set(code, { dtc: d, types: new Set([d.type]) });
    }
  }

  const results: CodeCorrelation[] = [];

  for (const [code, { dtc, types }] of grouped.entries()) {
    const info = dtc.details ?? getDtcInfo(code);
    const typeList = Array.from(types);
    const isConfirmed = types.has('confirmed') || types.has('permanent') || record.milActive === true;
    const sev: SeverityLevel = dtc.severity === 'critical' || isConfirmed ? 'alert' : 'warn';
    const evidence: CodeEvidenceItem[] = [];
    let likelyRootCause = info.possibleCauses[0]?.cause || 'Inspect primary subsystem sensor and wiring.';
    let nextCheck = info.diagnosticSteps[0]?.title
      ? `${info.diagnosticSteps[0].title}: ${info.diagnosticSteps[0].instruction}`
      : 'Perform targeted subsystem check.';

    // Attach Freeze Frame context if it matches this code
    const ff = record.freezeFrame && record.freezeFrame.dtc.toUpperCase() === code ? record.freezeFrame : null;
    if (ff) {
      evidence.push({
        status: 'info',
        text: `Freeze frame set at ${ff.rpm} RPM, ${ff.speed} mph, ${ff.coolantTempF} F coolant, ${ff.engineLoadPct}% load (STFT ${fmtTrim(ff.stftBank1Pct)}, LTFT ${fmtTrim(ff.ltftBank1Pct)}).`,
      });
    }

    // ---- Specialized Code-to-Telemetry Correlators -----------------------------------------
    if (code === 'P0420' || code === 'P0430') {
      // Catalyst Efficiency Below Threshold
      if (ctx.avgCombinedTrim !== null) {
        if (Math.abs(ctx.avgCombinedTrim) < 8) {
          evidence.push({
            status: 'rules_out',
            text: `Fuel trims are clean (avg combined ${fmtTrim(ctx.avgCombinedTrim)}), ruling out severe upstream rich/lean fueling as the active cause.`,
          });
        } else {
          evidence.push({
            status: 'supports',
            text: `Fuel trims are skewed (${fmtTrim(ctx.avgCombinedTrim)}), meaning an upstream air/fuel fault may be poisoning or triggering the catalyst monitor.`,
          });
        }
      }

      if (ctx.o2S2StdDev !== null && ctx.o2S2Range !== null) {
        if (ctx.o2S2StdDev >= 0.14 || ctx.o2S2Range >= 0.45) {
          evidence.push({
            status: 'supports',
            text: `Downstream O2S2 is switching widely (range ${ctx.o2S2Range.toFixed(2)}V, stddev ${ctx.o2S2StdDev.toFixed(2)}V), directly mirroring exhaust oscillation (low catalyst O2 storage).`,
          });
        } else {
          evidence.push({
            status: 'rules_out',
            text: `Downstream O2S2 held relatively steady (range ${ctx.o2S2Range.toFixed(2)}V) during this drive, pointing to intermittent/borderline catalyst margin or exhaust leak.`,
          });
        }
      } else {
        evidence.push({
          status: 'info',
          text: `Downstream O2S2 voltage was not logged on this bus; rely on fuel trims & exhaust inspection to separate cat aging from upstream leaks.`,
        });
      }

      if (ctx.maxCoolant >= baseline.coolant.normalMinF) {
        evidence.push({
          status: 'rules_out',
          text: `Coolant reached full operating temp (${Math.round(ctx.maxCoolant)} F), ruling out cold-running rich warm-up bias.`,
        });
      }

      if (ctx.avgCombinedTrim !== null && Math.abs(ctx.avgCombinedTrim) >= 10) {
        likelyRootCause = 'Upstream air/fuel imbalance (trims out of range) likely causing false or secondary P0420.';
        nextCheck = 'Resolve the upstream fuel trim issue first before replacing the catalytic converter.';
      } else if (ctx.o2S2StdDev !== null && ctx.o2S2StdDev >= 0.14) {
        likelyRootCause = 'Degraded catalytic converter oxygen storage (confirmed by high downstream O2S2 switching with clean fuel trims).';
        nextCheck = 'Verify zero exhaust leaks between manifold and downstream O2S2; if leak-free, converter efficiency is depleted.';
      } else {
        const hondaNote = /honda|acura/i.test(record.vehicle.make || '')
          ? ' Older Honda ECUs have tight catalyst thresholds and often trigger on aging OEM/aftermarket converters or minor flex-pipe leaks.'
          : '';
        likelyRootCause = `Aging catalytic converter, exhaust leak near the downstream O2 sensor, or sluggish O2S2 sensor (fuel trims are healthy).${hondaNote}`;
        nextCheck = 'Inspect exhaust manifold/flange/flex pipe for leaks and compare live O2S1 vs O2S2 waveforms at 2,000 RPM warm cruise.';
      }
    } else if (code === 'P0171' || code === 'P0174') {
      // System Too Lean
      if (ctx.idleCombinedTrim !== null && ctx.cruiseCombinedTrim !== null) {
        const delta = ctx.idleCombinedTrim - ctx.cruiseCombinedTrim;
        if (delta >= 5) {
          evidence.push({
            status: 'supports',
            text: `Classic vacuum leak signature: fuel trims are much leaner at idle (${fmtTrim(ctx.idleCombinedTrim)}) than at cruise (${fmtTrim(ctx.cruiseCombinedTrim)}).`,
          });
          likelyRootCause = 'Unmetered intake vacuum leak (cracked intake boot, PCV hose, brake booster line, or intake manifold gasket).';
          nextCheck = 'Smoke-test the intake tract and inspect PCV/vacuum hoses while watching live STFT at idle.';
        } else if (delta <= -4) {
          evidence.push({
            status: 'supports',
            text: `Fuel starvation / airflow signature: lean trims worsen under load/cruise (${fmtTrim(ctx.cruiseCombinedTrim)}) vs idle (${fmtTrim(ctx.idleCombinedTrim)}).`,
          });
          likelyRootCause = baseline.airflowType === 'maf'
            ? 'Dirty/under-reporting MAF sensor or weak fuel delivery (fuel pump / filter) under load.'
            : 'Weak fuel delivery (low fuel pressure / clogged filter / weak injector flow) under higher engine load.';
          nextCheck = baseline.airflowType === 'maf'
            ? 'Clean the MAF sensor element and measure fuel rail pressure under load.'
            : 'Measure fuel rail pressure under load and inspect fuel filter / regulator.';
        } else {
          evidence.push({
            status: 'info',
            text: `Combined fuel trim stayed elevated across both idle (${fmtTrim(ctx.idleCombinedTrim)}) and cruise (${fmtTrim(ctx.cruiseCombinedTrim)}).`,
          });
          likelyRootCause = 'Upstream exhaust leak before O2S1, biased O2/MAF/MAP sensor, or low base fuel pressure.';
          nextCheck = 'Check for pre-O2 exhaust leaks, verify fuel pressure, and inspect O2S1/MAP/MAF readings.';
        }
      } else if (ctx.avgCombinedTrim !== null) {
        evidence.push({
          status: ctx.avgCombinedTrim >= 8 ? 'supports' : 'info',
          text: `Average combined fuel trim during drive was ${fmtTrim(ctx.avgCombinedTrim)}.`,
        });
      }
      if (ctx.idleMapMean !== null && baseline.aspiration === 'na') {
        if (ctx.idleMapMean > baseline.map.idleMaxKpa + 6) {
          evidence.push({
            status: 'supports',
            text: `Elevated warm-idle MAP (${Math.round(ctx.idleMapMean)} kPa vs normal ${baseline.map.idleMinKpa}-${baseline.map.idleMaxKpa} kPa) further supports an intake vacuum leak.`,
          });
        } else {
          evidence.push({
            status: 'rules_out',
            text: `Warm-idle MAP (${Math.round(ctx.idleMapMean)} kPa) shows healthy manifold vacuum, making a massive vacuum leak less likely.`,
          });
        }
      }
    } else if (code === 'P0172' || code === 'P0175') {
      // System Too Rich
      if (ctx.avgCombinedTrim !== null) {
        evidence.push({
          status: ctx.avgCombinedTrim <= -8 ? 'supports' : 'info',
          text: `Average combined fuel trim was ${fmtTrim(ctx.avgCombinedTrim)} (negative values confirm the ECU is pulling fuel).`,
        });
      }
      if (ctx.maxCoolant > 0 && ctx.maxCoolant < 165) {
        evidence.push({
          status: 'supports',
          text: `Coolant stayed cool (max ${Math.round(ctx.maxCoolant)} F), which can keep the ECU in warm-up enrichment.`,
        });
        likelyRootCause = 'ECT sensor / thermostat keeping engine in cold enrichment, leaking fuel injector, or stuck-open EVAP purge valve.';
      } else {
        likelyRootCause = 'Stuck-open EVAP purge valve, leaking fuel injector, high fuel pressure, or skewed O2S1/MAF sensor.';
      }
      nextCheck = 'Pinch/test EVAP purge valve at idle for STFT recovery, check air filter, and verify fuel pressure hold after key-off.';
    } else if (/^P030\d$/.test(code)) {
      // Misfire codes
      if (ctx.idleRpmStdDev !== null) {
        evidence.push({
          status: ctx.idleRpmStdDev > baseline.rpm.idleStdDevWarn ? 'supports' : 'rules_out',
          text: ctx.idleRpmStdDev > baseline.rpm.idleStdDevWarn
            ? `Warm idle RPM jitter (+/-${Math.round(ctx.idleRpmStdDev)} RPM) aligns with active misfire roughness at idle.`
            : `Warm idle RPM stayed smooth (+/-${Math.round(ctx.idleRpmStdDev)} RPM), suggesting misfire occurs mainly under load or cold start.`,
        });
      }
      if (ctx.avgCombinedTrim !== null && Math.abs(ctx.avgCombinedTrim) >= 10) {
        evidence.push({
          status: 'supports',
          text: `Fuel trims are off (${fmtTrim(ctx.avgCombinedTrim)}), pointing toward a lean/fuel-induced misfire rather than purely ignition.`,
        });
      } else if (ctx.avgCombinedTrim !== null) {
        evidence.push({
          status: 'rules_out',
          text: `Fuel trims are balanced (${fmtTrim(ctx.avgCombinedTrim)}), pointing toward ignition (spark plug / coil) or mechanical compression.`,
        });
      }
      if (ctx.runningBattMin !== null && ctx.runningBattMin < baseline.battery.runningWarnMinV) {
        evidence.push({
          status: 'supports',
          text: `Low running voltage (${ctx.runningBattMin.toFixed(1)}V) can weaken ignition coil spark energy.`,
        });
      }
      const cyl = code[4] === '0' ? 'multiple cylinders' : `cylinder ${code[4]}`;
      likelyRootCause = code === 'P0300'
        ? 'Shared root cause affecting all cylinders (vacuum leak, low fuel pressure, weak ignition/voltage, or timing).'
        : `Localized fault on ${cyl} (worn spark plug, failing ignition coil, or clogged fuel injector).`;
      nextCheck = code === 'P0300'
        ? 'Check fuel trims, fuel pressure, and inspect spark plugs across all cylinders.'
        : `Inspect ${cyl} spark plug and swap the ignition coil to an adjacent cylinder to see if the misfire follows.`;
    } else if (code === 'P0128' || /^P011[5-9]$/.test(code)) {
      // Cooling / Thermostat
      if (ctx.maxCoolant > 0) {
        evidence.push({
          status: ctx.maxCoolant < baseline.coolant.normalMinF ? 'supports' : 'info',
          text: `Coolant range was ${Math.round(ctx.minCoolant)}-${Math.round(ctx.maxCoolant)} F (vehicle target ${baseline.coolant.normalMinF}-${baseline.coolant.normalMaxF} F).`,
        });
      }
      if (ctx.highwayCoolantDropF !== null && ctx.highwayCoolantDropF >= 10) {
        evidence.push({
          status: 'supports',
          text: `Coolant dropped -${Math.round(ctx.highwayCoolantDropF)} F at highway speed — textbook stuck-open thermostat signature.`,
        });
      }
      if (ctx.warmUpSec !== null) {
        evidence.push({
          status: ctx.warmUpSec > 480 ? 'supports' : 'info',
          text: `Warm-up to ${baseline.coolant.normalMinF} F took ${(ctx.warmUpSec / 60).toFixed(1)} minutes.`,
        });
      }
      likelyRootCause = 'Thermostat stuck open / opening early, low coolant level (air pocket at ECT), or biased ECT sensor.';
      nextCheck = 'Compare cold-soak ECT reading against ambient temp before startup; if accurate, replace thermostat and bleed coolant.';
    } else if (/^P01[3-6]\d$/.test(code)) {
      // O2 Sensor / Heater
      if (ctx.o2S1Range !== null) {
        evidence.push({
          status: ctx.o2S1Range < 0.25 ? 'supports' : 'info',
          text: `Observed O2S1 voltage swing during warm driving: ${ctx.o2S1Range.toFixed(2)} V (narrowband sensors should actively swing ~0.1-0.9V).`,
        });
      }
      if (ctx.avgCombinedTrim !== null) {
        evidence.push({
          status: 'info',
          text: `Average combined fuel trim during drive was ${fmtTrim(ctx.avgCombinedTrim)}.`,
        });
      }
      likelyRootCause = info.possibleCauses[0]?.cause || 'Aging O2 sensor element, open heater circuit, or damaged O2 wiring harness.';
      nextCheck = 'Measure O2 heater resistance and 12V heater supply at connector, and inspect live O2 sensor voltage response.';
    } else if (/^P056[0-3]$/.test(code)) {
      // System Voltage
      if (ctx.runningBattMin !== null && ctx.runningBattMax !== null) {
        evidence.push({
          status: ctx.runningBattMin < baseline.battery.runningWarnMinV || ctx.runningBattMax > baseline.battery.runningWarnMaxV ? 'supports' : 'info',
          text: `Running battery voltage measured ${ctx.runningBattMin.toFixed(1)}-${ctx.runningBattMax.toFixed(1)}V (avg ${(ctx.runningBattAvg ?? 0).toFixed(1)}V).`,
        });
      }
      likelyRootCause = 'Failing alternator/regulator, weak 12V battery, loose belt, or corroded battery/ground cables.';
      nextCheck = 'Test battery cold cranking amps and measure alternator charging voltage at idle and 2,000 RPM under load.';
    } else if (/^P044\d$|^P045\d$/.test(code)) {
      // EVAP
      if (ctx.idleCombinedTrim !== null && ctx.idleCombinedTrim <= -8) {
        evidence.push({
          status: 'supports',
          text: `Rich idle fuel trim (${fmtTrim(ctx.idleCombinedTrim)}) suggests the EVAP purge valve may be leaking/stuck open into the intake.`,
        });
        likelyRootCause = 'EVAP purge solenoid stuck open/leaking (supported by negative idle fuel trims).';
      } else {
        evidence.push({
          status: 'rules_out',
          text: `Idle fuel trims are not excessively rich, making a wide-open purge valve less likely than a gas cap, vent valve, or EVAP hose leak.`,
        });
        likelyRootCause = 'Loose/worn fuel cap seal, cracked EVAP vapor hose, or sticking vent/purge valve.';
      }
      nextCheck = 'Inspect fuel cap gasket first; if intact, check purge solenoid sealing and smoke-test EVAP lines.';
    } else if (/^P050[5-7]$/.test(code)) {
      // Idle control
      if (ctx.idleRpmMean !== null) {
        evidence.push({
          status: ctx.idleRpmMean < baseline.rpm.idleMin - 80 || ctx.idleRpmMean > baseline.rpm.idleMax + 150 ? 'supports' : 'info',
          text: `Measured warm idle averaged ${Math.round(ctx.idleRpmMean)} RPM (+/-${Math.round(ctx.idleRpmStdDev ?? 0)} RPM) vs vehicle target ${baseline.rpm.idleMin}-${baseline.rpm.idleMax} RPM.`,
        });
      }
      likelyRootCause = 'Carbon-fouled throttle body / IACV, intake vacuum leak, or unmetered air entering past the throttle plate.';
      nextCheck = 'Clean throttle bore / IACV passage and check for intake vacuum leaks.';
    } else {
      // Generic data-aware fallback for any other code
      if (ctx.avgCombinedTrim !== null) {
        evidence.push({ status: 'info', text: `Drive fuel trims averaged ${fmtTrim(ctx.avgCombinedTrim)} (STFT ${fmtTrim(ctx.avgStft ?? 0)}, LTFT ${fmtTrim(ctx.avgLtft ?? 0)}).` });
      }
      if (ctx.maxCoolant > 0) {
        evidence.push({ status: 'info', text: `Coolant ranged ${Math.round(ctx.minCoolant)}-${Math.round(ctx.maxCoolant)} F; running battery avg ${(ctx.runningBattAvg ?? record.stats.avgBatteryVolts).toFixed(1)}V.` });
      }
    }

    results.push({
      code,
      types: typeList,
      severity: sev,
      title: info.title || dtc.description,
      evidence,
      likelyRootCause,
      nextCheck,
    });
  }

  return results;
}

// ============================================================================================
// Significant Checkpoint Selection (with explicit human-readable Event labels)
// ============================================================================================

function buildSignificantCheckpoints(ctx: {
  samples: TelemetrySample[];
  baseline: VehicleBaseline;
  peakRpmIdx: number;
  topSpeedIdx: number;
  maxCoolantIdx: number;
  maxLoadIdx: number;
  minRunningBattIdx: number;
  maxAbsTrimIdx: number;
  warmUpIdx: number;
  hardBrakeIndices: { idx: number; decel: number }[];
  rapidAccelIndices: { idx: number; accel: number }[];
}): CheckpointEntry[] {
  const { samples, baseline } = ctx;
  if (samples.length === 0) return [];

  const reasonMap = new Map<number, string[]>();
  const addReason = (idx: number, label: string) => {
    if (idx < 0 || idx >= samples.length) return;
    const list = reasonMap.get(idx) || [];
    if (!list.includes(label)) list.push(label);
    reasonMap.set(idx, list);
  };

  addReason(0, 'Drive Start');
  if (ctx.warmUpIdx > 0) addReason(ctx.warmUpIdx, `Warm-Up ${baseline.coolant.normalMinF}F`);
  if (ctx.peakRpmIdx >= 0 && samples[ctx.peakRpmIdx].rpm > 0) addReason(ctx.peakRpmIdx, 'Peak RPM');
  if (ctx.topSpeedIdx >= 0 && samples[ctx.topSpeedIdx].speedMph > 0) addReason(ctx.topSpeedIdx, 'Top Speed');
  if (ctx.maxCoolantIdx >= 0 && samples[ctx.maxCoolantIdx].coolantTempF > 0) addReason(ctx.maxCoolantIdx, 'Max Coolant');
  if (ctx.maxLoadIdx >= 0 && samples[ctx.maxLoadIdx].engineLoadPct >= 75) addReason(ctx.maxLoadIdx, 'Max Load');
  if (ctx.minRunningBattIdx >= 0) {
    const v = samples[ctx.minRunningBattIdx].batteryVoltage;
    if (v < baseline.battery.runningWarnMinV + 0.3) {
      addReason(ctx.minRunningBattIdx, 'Min Battery');
    }
  }
  if (ctx.maxAbsTrimIdx >= 0) {
    const s = samples[ctx.maxAbsTrimIdx];
    const comb = s.stftBank1Pct + s.ltftBank1Pct;
    if (Math.abs(comb) >= 8) {
      addReason(ctx.maxAbsTrimIdx, comb > 0 ? 'Peak Lean' : 'Peak Rich');
    }
  }

  // Pick up to 2 strongest hard-braking and rapid-accel events (spaced apart)
  const topBrakes = [...ctx.hardBrakeIndices].sort((a, b) => b.decel - a.decel).slice(0, 2);
  for (const b of topBrakes) addReason(b.idx, 'Hard Brake');

  const topAccels = [...ctx.rapidAccelIndices].sort((a, b) => b.accel - a.accel).slice(0, 2);
  for (const a of topAccels) addReason(a.idx, 'Rapid Accel');

  addReason(samples.length - 1, 'Drive End');

  // Fill evenly spaced interval points so total rows ~24-30 for timeline visibility
  const intervalTarget = Math.min(20, samples.length);
  for (let i = 0; i < intervalTarget; i++) {
    const idx = Math.round((i / Math.max(1, intervalTarget - 1)) * (samples.length - 1));
    if (!reasonMap.has(idx)) {
      addReason(idx, 'Interval');
    }
  }

  const sortedIndices = Array.from(reasonMap.keys()).sort((a, b) => a - b);
  return sortedIndices.map(idx => {
    const s = samples[idx];
    const reasons = reasonMap.get(idx)!;
    const primaryReason = reasons.slice(0, 2).join(' / ');

    const rpmSev: SeverityLevel = s.rpm >= baseline.rpm.alertPeak ? 'alert' : s.rpm >= baseline.rpm.warnPeak ? 'warn' : 'ok';
    const coolSev: SeverityLevel = s.coolantTempF >= baseline.coolant.alertF ? 'alert' : s.coolantTempF >= baseline.coolant.warnF ? 'warn' : 'ok';
    const inStartup = s.timestamp - samples[0].timestamp < 10_000;
    const battSev: SeverityLevel = inStartup
      ? (s.batteryVoltage > 0 && s.batteryVoltage < 9.6 ? 'warn' : 'ok')
      : s.batteryVoltage > baseline.battery.runningAlertMaxV || (s.rpm >= 500 && s.batteryVoltage > 0 && s.batteryVoltage < baseline.battery.runningAlertMinV)
      ? 'alert'
      : s.batteryVoltage > baseline.battery.runningWarnMaxV || (s.rpm >= 500 && s.batteryVoltage > 0 && s.batteryVoltage < baseline.battery.runningWarnMinV)
      ? 'warn'
      : 'ok';
    const trimSev: SeverityLevel =
      Math.abs(s.stftBank1Pct) >= baseline.fuelTrim.alertPct || Math.abs(s.ltftBank1Pct) >= baseline.fuelTrim.alertPct
        ? 'alert'
        : Math.abs(s.stftBank1Pct) >= baseline.fuelTrim.warnPct || Math.abs(s.ltftBank1Pct) >= baseline.fuelTrim.warnPct
        ? 'warn'
        : 'ok';

    return {
      sampleIndex: idx,
      reasons,
      primaryReason,
      severity: worstSeverity(rpmSev, coolSev, battSev, trimSev),
    };
  });
}

// ============================================================================================
// Graph Callout Annotations
// ============================================================================================

function buildChartAnnotations(ctx: {
  samples: TelemetrySample[];
  baseline: VehicleBaseline;
  peakRpmIdx: number;
  topSpeedIdx: number;
  maxCoolantIdx: number;
  maxLoadIdx: number;
  maxThrottleIdx: number;
  minRunningBattIdx: number;
  maxAbsTrimIdx: number;
  maxMapIdx: number;
  maxMafIdx: number;
  warmUpIdx: number;
  hardBrakeIndices: { idx: number; decel: number }[];
  t0: number;
}): DriveTelemetryAnalysis['chartAnnotations'] {
  const { samples, baseline, t0 } = ctx;
  const empty = { rpmSpeed: [], loadThrottle: [], thermalElectrical: [], fuelAirflow: [] };
  if (samples.length < 3) return empty;

  const rpmSpeed: ChartAnnotation[] = [];
  if (ctx.peakRpmIdx >= 0 && samples[ctx.peakRpmIdx].rpm > 0) {
    const r = Math.round(samples[ctx.peakRpmIdx].rpm);
    rpmSpeed.push({
      sampleIndex: ctx.peakRpmIdx,
      seriesKey: 'rpm',
      axis: 'left',
      label: `Peak ${r.toLocaleString()} rpm`,
      severity: r >= baseline.rpm.alertPeak ? 'alert' : r >= baseline.rpm.warnPeak ? 'warn' : 'ok',
    });
  }
  if (ctx.topSpeedIdx >= 0 && samples[ctx.topSpeedIdx].speedMph > 0) {
    const sp = Math.round(samples[ctx.topSpeedIdx].speedMph);
    rpmSpeed.push({
      sampleIndex: ctx.topSpeedIdx,
      seriesKey: 'speedMph',
      axis: 'right',
      label: `Top ${sp} mph`,
      severity: 'ok',
    });
  }
  if (ctx.hardBrakeIndices.length > 0) {
    const sharpest = [...ctx.hardBrakeIndices].sort((a, b) => b.decel - a.decel)[0];
    rpmSpeed.push({
      sampleIndex: sharpest.idx,
      seriesKey: 'speedMph',
      axis: 'right',
      label: 'Hard Stop',
      severity: 'warn',
    });
  }

  const loadThrottle: ChartAnnotation[] = [];
  if (ctx.maxLoadIdx >= 0 && samples[ctx.maxLoadIdx].engineLoadPct >= 40) {
    const ld = Math.round(samples[ctx.maxLoadIdx].engineLoadPct);
    loadThrottle.push({
      sampleIndex: ctx.maxLoadIdx,
      seriesKey: 'engineLoadPct',
      axis: 'left',
      label: `Peak Load ${ld}%`,
      severity: ld >= 90 ? 'warn' : 'ok',
    });
  }
  if (ctx.maxThrottleIdx >= 0 && samples[ctx.maxThrottleIdx].throttlePosPct >= 45) {
    const th = Math.round(samples[ctx.maxThrottleIdx].throttlePosPct);
    loadThrottle.push({
      sampleIndex: ctx.maxThrottleIdx,
      seriesKey: 'throttlePosPct',
      axis: 'left',
      label: `Max Thr ${th}%`,
      severity: 'ok',
    });
  }

  const thermalElectrical: ChartAnnotation[] = [];
  if (ctx.warmUpIdx > 0) {
    const sec = Math.max(1, Math.round((samples[ctx.warmUpIdx].timestamp - t0) / 1000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    thermalElectrical.push({
      sampleIndex: ctx.warmUpIdx,
      seriesKey: 'coolantTempF',
      axis: 'left',
      label: `Warm-up ${m}:${String(s).padStart(2, '0')}`,
      severity: 'ok',
    });
  }
  if (ctx.maxCoolantIdx >= 0 && samples[ctx.maxCoolantIdx].coolantTempF > 0) {
    const c = Math.round(samples[ctx.maxCoolantIdx].coolantTempF);
    thermalElectrical.push({
      sampleIndex: ctx.maxCoolantIdx,
      seriesKey: 'coolantTempF',
      axis: 'left',
      label: c >= baseline.coolant.warnF ? `Hot ${c}F` : `Peak ${c}F`,
      severity: c >= baseline.coolant.alertF ? 'alert' : c >= baseline.coolant.warnF ? 'warn' : 'ok',
    });
  }
  if (ctx.minRunningBattIdx >= 0) {
    const v = samples[ctx.minRunningBattIdx].batteryVoltage;
    if (v > 0 && v < baseline.battery.runningWarnMinV + 0.4) {
      thermalElectrical.push({
        sampleIndex: ctx.minRunningBattIdx,
        seriesKey: 'batteryVoltage',
        axis: 'right',
        label: `Min ${v.toFixed(1)}V`,
        severity: v < baseline.battery.runningAlertMinV ? 'alert' : v < baseline.battery.runningWarnMinV ? 'warn' : 'ok',
      });
    }
  }

  const fuelAirflow: ChartAnnotation[] = [];
  if (ctx.maxAbsTrimIdx >= 0) {
    const s = samples[ctx.maxAbsTrimIdx];
    const comb = s.stftBank1Pct + s.ltftBank1Pct;
    if (Math.abs(comb) >= 6) {
      const dominantKey: keyof TelemetrySample = Math.abs(s.ltftBank1Pct) >= Math.abs(s.stftBank1Pct) ? 'ltftBank1Pct' : 'stftBank1Pct';
      fuelAirflow.push({
        sampleIndex: ctx.maxAbsTrimIdx,
        seriesKey: dominantKey,
        axis: 'left',
        label: `${comb > 0 ? 'Lean' : 'Rich'} ${fmtTrim(comb)}`,
        severity: Math.abs(comb) >= baseline.fuelTrim.alertPct ? 'alert' : Math.abs(comb) >= baseline.fuelTrim.warnPct ? 'warn' : 'ok',
      });
    }
  }
  if (ctx.maxMafIdx >= 0 && samples[ctx.maxMafIdx].mafGramsSec > 0) {
    fuelAirflow.push({
      sampleIndex: ctx.maxMafIdx,
      seriesKey: 'mafGramsSec',
      axis: 'right',
      label: `Peak ${samples[ctx.maxMafIdx].mafGramsSec.toFixed(1)} g/s`,
      severity: 'ok',
    });
  } else if (ctx.maxMapIdx >= 0 && samples[ctx.maxMapIdx].mapKpa > 0) {
    fuelAirflow.push({
      sampleIndex: ctx.maxMapIdx,
      seriesKey: 'mapKpa',
      axis: 'right',
      label: `Peak ${Math.round(samples[ctx.maxMapIdx].mapKpa)} kPa`,
      severity: 'ok',
    });
  }

  return { rpmSpeed, loadThrottle, thermalElectrical, fuelAirflow };
}
