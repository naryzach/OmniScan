/** What the live readings say, refreshed every couple of seconds while the car's computer is awake. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { obd, ObdSnapshot } from './obdController';
import { analyzeDriveTelemetry, DriveTelemetryAnalysis } from '../services/report/driveAnalytics';
import { DriveRecord } from '../services/storage/sessionStorage';

export function useLiveAnalysis(s: ObdSnapshot): { live: DriveTelemetryAnalysis | null; last: DriveTelemetryAnalysis | null } {
  const [bucket, setBucket] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setBucket(b => b + 1), 2000);
    return () => clearInterval(id);
  }, []);

  const awake = s.link === 'ready' && (s.vehicleState === 'running' || s.vehicleState === 'ignition_on');
  const t = s.telemetry;
  const live = useMemo(() => {
    if (!awake) return null;
    const snap = obd.getCurrentDriveSnapshot();
    const record: DriveRecord = snap ?? {
      id: 'live_current',
      startTime: s.recording.startedAt || Date.now(),
      endTime: Date.now(),
      dateFormatted: 'Live Session',
      durationFormatted: 'Live',
      vehicle: s.vehicle,
      sampleCount: 1,
      stats: {
        peakRpm: t.rpm,
        topSpeedMph: t.speedMph,
        maxCoolantF: t.coolantTempF,
        avgBatteryVolts: t.batteryVoltage,
        avgEngineLoadPct: t.engineLoadPct,
      },
      dtcCount: s.dtcs.length,
      dtcs: s.dtcs,
      milActive: t.milActive,
      monitors: s.monitors,
      freezeFrame: s.freezeFrame,
      samples: [{
        timestamp: Date.now(),
        timeFormatted: new Date().toLocaleTimeString(),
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
        timingAdvanceDeg: t.timingAdvanceDeg,
        milActive: t.milActive,
      }],
    };
    return analyzeDriveTelemetry(record);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [awake, bucket, s.dtcs.length, s.vehicle.vin, s.vehicle.make, s.vehicle.model]);

  // keep what was last shown, so it does not vanish (and later pop back) when the car switches off
  const last = useRef(live);
  if (live) last.current = live;
  if (s.link !== 'ready' && s.link !== 'reconnecting') last.current = null;

  return { live, last: live ?? last.current };
}
