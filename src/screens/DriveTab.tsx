import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronDown, Undo2 } from 'lucide-react';
import { ObdSnapshot, obd } from '../state/obdController';
import { marker, useCurrentMarks, useMarker } from '../state/events';
import { useLiveAnalysis } from '../state/useLiveAnalysis';
import { keepScreenOn } from '../services/events/triggers';
import { PID_DEFINITIONS } from '../services/obd/pidDefinitions';
import { getVehicleBaseline } from '../services/report/vehicleBaseline';
import { sensorLevel } from '../services/report/liveSeverity';
import { gaugeScale, limitLinesForScale } from '../services/report/gaugeScale';
import { Button } from '../ui/primitives';
import { NoReadings, StatusDot, connectionLabel, liveness } from '../shell/Shell';
import { Gauge } from '../components/Gauge';
import { GraphSeries, LiveGraph, SERIES_COLORS } from '../ui/widgets';
import { ANALYSIS_KEY, MAX_EXTRA, MAX_ON_DRIVE, sensorValue, useDriveSensors, useExtraSensors } from '../ui/sensorChoices';
import { feel } from '../ui/feel';
import { DriveNumbersSheet } from './DriveNumbersSheet';
import { MarkPanel } from './DriveMarkPanel';
import { DriveWarnings } from './DriveWarnings';
import { formatPid, isPidStale } from '../ui/format';
import { useLiveReadings } from '../ui/useCarReadings';
import { cn } from '../utils/cn';

const UNDO_MS = 30_000;

/** Plain names for the usual choices; other sensors use their short names. */
const NAMES: Record<string, string> = {
  '010C': 'RPM', '010D': 'mph', '0105': 'Coolant', '0142': 'Battery volts', '0106': 'Short fuel trim', '0107': 'Long fuel trim',
  '0104': 'Engine load', '0111': 'Throttle', '010F': 'Intake air', '012F': 'Fuel level', '0146': 'Outside air',
};

export function driveName(code: string): string {
  const def = PID_DEFINITIONS[code];
  return NAMES[code] ?? `${def.short}${def.unit && def.unit !== '°F' && def.unit !== '%' ? ` (${def.unit})` : ''}`;
}

/** Short enough to take in at a glance. */
function glance(code: string, value: number): string {
  const def = PID_DEFINITIONS[code];
  if (code === '0142') return value.toFixed(1);
  if (code === '0106' || code === '0107') return `${value > 0 ? '+' : ''}${Math.round(value)}%`;
  return `${formatPid(def, value)}${def.unit === '°F' ? '°' : def.unit === '%' ? '%' : ''}`;
}

export type DriveReading = ReturnType<typeof read>;

function read(s: ObdSnapshot, code: string, analysis: ReturnType<typeof useLiveAnalysis>['live'], now: number) {
  const value = sensorValue(s, code);
  const awake = s.link === 'ready' && (s.vehicleState === 'running' || s.vehicleState === 'ignition_on');
  // the battery is measured by the adapter, so it reads even with the car off
  const usable = value !== undefined && (code === '0142' ? s.link === 'ready' : awake && !isPidStale(code, s.pidTimes[code], now));
  const level = usable ? sensorLevel(ANALYSIS_KEY[code], value, analysis, s.vehicleState === 'running') : 'ok';
  return {
    code,
    value: usable ? value : undefined,
    text: usable ? glance(code, value) : '—',
    label: driveName(code),
    color: level === 'alert' ? 'text-bad' : level === 'warn' ? 'text-warn' : 'text-ink',
    box: level === 'alert' ? 'border-bad bg-bad/15' : level === 'warn' ? 'border-warn bg-warn/15' : 'border-transparent',
    level,
  };
}

const spoken = (r: DriveReading) => `${r.label} ${r.text}${r.level === 'ok' ? '' : ', check this'}`;

const Tile: React.FC<{
  r: DriveReading;
  onClick: () => void;
  hint: string;
  dotColor?: string;
  limitsOn?: boolean;
  onHoldStart?: () => void;
  onHoldEnd?: () => void;
}> = ({ r, onClick, hint, dotColor, limitsOn, onHoldStart, onHoldEnd }) => (
  <button
    onClick={onClick}
    onPointerDown={onHoldStart}
    onPointerUp={onHoldEnd}
    onPointerLeave={onHoldEnd}
    onPointerCancel={onHoldEnd}
    onContextMenu={onHoldStart ? e => e.preventDefault() : undefined}
    aria-label={`${spoken(r)}. ${hint}`}
    className={cn('relative min-w-0 rounded-2xl border-2 px-2 py-1.5 text-center', r.level === 'ok' ? 'bg-surface' : '', r.box, limitsOn && r.level === 'ok' && 'border-accent/60')}
  >
    {dotColor && (
      <span
        aria-hidden="true"
        className={cn('absolute right-2.5 top-2.5 h-2.5 w-2.5 rounded-full', limitsOn && 'ring-2 ring-ink ring-offset-1 ring-offset-surface')}
        style={{ backgroundColor: dotColor }}
      />
    )}
    <div className={cn('truncate text-[2.25rem] font-semibold leading-10 tabular-nums', r.color)}>{r.text}</div>
    <div className="truncate text-sm text-sub">{r.label}</div>
  </button>
);

/**
 * The simple view for while driving: a few big numbers, and below them what Settings chose (the Mark
 * button, a graph, warnings or more numbers).
 */
export const DriveTab: React.FC<{ s: ObdSnapshot; goCar: () => void }> = ({ s, goCar }) => {
  const look = useSyncExternalStore(feel.subscribe, () => feel.get());
  const panel = look.drivePanel;
  const m = useMarker();
  const { live } = useLiveAnalysis(s);
  const [sensors, setSensors] = useDriveSensors();
  const [extra, setExtra] = useExtraSensors();
  const [choosingTab, setChoosingTab] = useState<'main' | 'others' | 'extra' | null>(null);
  const [limitCodes, setLimitCodes] = useState<string[]>([]);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heldRef = useRef(false);
  const [now, setNow] = useState(Date.now());
  const marks = useCurrentMarks(s.recording.active ? s.recording.startedAt : 0);
  const car = useLiveReadings(s);
  const shown = sensors.filter(car.show).slice(0, MAX_ON_DRIVE);
  const extraShown = extra.filter(c => car.show(c) && !shown.includes(c)).slice(0, MAX_EXTRA);
  const [first, ...rest] = shown;

  useEffect(() => {
    keepScreenOn(true);
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => {
      clearInterval(timer);
      keepScreenOn(false);
    };
  }, []);

  const focus = [...shown, ...(panel === 'numbers' ? extraShown : [])];
  useEffect(() => {
    obd.setFocusPids(focus);
    return () => obd.setFocusPids([]);
  }, [focus.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const baseline = useMemo(() => getVehicleBaseline(s.vehicle), [s.vehicle]);
  const activeBaseline = live?.baseline ?? baseline;
  const running = s.vehicleState === 'running';
  const scale = first ? gaugeScale(first, activeBaseline, running) : null;
  const series: GraphSeries[] = useMemo(() => shown.map((code, i) => {
    const sc = gaugeScale(code, activeBaseline, running);
    return {
      code,
      label: driveName(code),
      unit: PID_DEFINITIONS[code].unit,
      color: SERIES_COLORS[i % SERIES_COLORS.length],
      min: sc.min,
      max: sc.max,
      limits: limitCodes.includes(code) ? limitLinesForScale(sc) : undefined,
    };
  }), [shown.join(), limitCodes.join(), activeBaseline, running]); // eslint-disable-line react-hooks/exhaustive-deps
  const traceColor = (code: string) => panel === 'graph' ? series.find(sr => sr.code === code)?.color : undefined;

  const clearHold = () => {
    if (holdTimer.current) { clearTimeout(holdTimer.current); holdTimer.current = null; }
  };
  const startHold = (code: string) => {
    if (panel !== 'graph') return;
    clearHold();
    heldRef.current = false;
    holdTimer.current = setTimeout(() => {
      heldRef.current = true;
      const sc = gaugeScale(code, activeBaseline, running);
      if (limitLinesForScale(sc).length === 0) {
        obd.toast('info', `${driveName(code)} has no safety limit lines.`);
        return;
      }
      setLimitCodes(prev => prev.includes(code) ? prev.filter(c => c !== code) : [...prev, code]);
    }, 450);
  };

  const label = connectionLabel(s);
  // with nothing coming in, everything below steps back
  const quiet = liveness(s) !== 'live';
  const canUndo = panel === 'mark' && m.phase === 'idle' && m.lastEventId !== null && now - m.lastMarkAt < UNDO_MS;
  const big = first ? read(s, first, live, now) : null;
  // a main number with nothing to show takes less room, leaving it for the notice
  const empty = quiet && big?.value === undefined;

  /** Swaps a small number with the big one. */
  const makeMain = (code: string) => setSensors(sensors.map(c => (c === code ? first : c === first ? code : c)));

  return (
    <div className="flex select-none flex-col animate-fade-in" style={{ height: 'calc(100vh - var(--sat) - var(--sab) - var(--nav-h) - 36px)' }}>
      {quiet ? (
        <div className="shrink-0 pt-2">
          <NoReadings s={s} action={liveness(s) === 'none' ? <Button size="sm" variant="primary" onClick={goCar}>Connect</Button> : undefined} />
        </div>
      ) : null}
      {(!quiet || canUndo) && (
        <div className="flex min-h-11 shrink-0 items-center gap-2 px-1 pt-2 text-base text-sub">
          {!quiet && <StatusDot tone={label.tone} />}
          <span className="flex-1">{quiet ? '' : label.text}</span>
          {canUndo && <Button size="sm" variant="ghost" icon={<Undo2 className="h-4 w-4" />} onClick={() => marker.undo(m.lastEventId!)}>Undo mark</Button>}
        </div>
      )}

      <div className={cn('mb-3 flex min-h-0 flex-col gap-2.5', panel === 'mark' ? 'flex-1 justify-center overflow-y-auto' : 'shrink-0', quiet && 'pt-2 opacity-40')}>
        {big && scale && (
          <button
            onPointerDown={() => startHold(big.code)}
            onPointerUp={clearHold}
            onPointerLeave={clearHold}
            onPointerCancel={clearHold}
            onContextMenu={panel === 'graph' ? e => e.preventDefault() : undefined}
            onClick={() => { if (!heldRef.current) setChoosingTab('main'); heldRef.current = false; }}
            aria-label={`Main number: ${spoken(big)}. Tap to change`}
            className={cn('relative flex w-full shrink-0 flex-col items-center rounded-3xl border-2 py-1', big.box, panel === 'graph' && limitCodes.includes(big.code) && big.level === 'ok' && 'border-accent/60')}
          >
            {traceColor(big.code) && (
              <span
                aria-hidden="true"
                className={cn('absolute right-3.5 top-3 h-2.5 w-2.5 rounded-full', limitCodes.includes(big.code) && 'ring-2 ring-ink ring-offset-1 ring-offset-surface')}
                style={{ backgroundColor: traceColor(big.code) }}
              />
            )}
            {look.driveGauge ? (
              <Gauge scale={scale} value={big.value} text={big.text} label={big.label} colorClass={big.color} style={{ height: empty ? 'min(13vh, 7rem)' : 'min(22vh, 11.5rem)' }} />
            ) : (
              // sized by the screen height too, so a small phone keeps everything in view
              <span className={cn('font-semibold tabular-nums leading-none tracking-tight', big.color)} style={{ fontSize: empty ? 'min(2.5rem, 5vh)' : big.text.length > 4 ? 'min(4.5rem, 9vh)' : 'min(7rem, 13vh)' }}>{big.text}</span>
            )}
            <span className="flex items-center gap-1 text-base text-sub">{big.label}<ChevronDown className="h-4 w-4" /></span>
          </button>
        )}
        <div className="grid shrink-0 grid-cols-2 gap-2.5">
          {rest.map(code => (
            <Tile
              key={code}
              r={read(s, code, live, now)}
              dotColor={traceColor(code)}
              limitsOn={panel === 'graph' && limitCodes.includes(code)}
              onHoldStart={panel === 'graph' ? () => startHold(code) : undefined}
              onHoldEnd={panel === 'graph' ? clearHold : undefined}
              onClick={() => { if (!heldRef.current) makeMain(code); heldRef.current = false; }}
              hint="Tap to make it the main number"
            />
          ))}
        </div>
      </div>

      {panel === 'mark' && <MarkPanel s={s} compact={look.driveGauge} quiet={quiet} />}

      {panel === 'graph' && series.length > 0 && (
        <div className={cn('flex min-h-0 flex-1 flex-col pb-2', quiet && 'opacity-40')}>
          <div className="flex items-center justify-between px-1 pb-1 text-sm text-sub">
            <span>Last minute</span>
            <span className="text-xs">Hold a card for limits</span>
          </div>
          <div className="min-h-[110px] flex-1">
            <LiveGraph series={series} history={obd.history} paused={false} windowSec={60} height="100%" markers={marks} limitStyle={look.chartLimitStyle} />
          </div>
        </div>
      )}

      {panel === 'warnings' && <DriveWarnings s={s} analysis={live} now={now} />}

      {panel === 'numbers' && (
        <div className={cn('min-h-0 flex-1 overflow-y-auto pb-2', quiet && 'opacity-40')}>
          {extraShown.length > 0 ? (
            <div className="grid grid-cols-2 gap-2.5">
              {extraShown.map(code => <Tile key={code} r={read(s, code, live, now)} onClick={() => setChoosingTab('extra')} hint="Tap to choose numbers" />)}
            </div>
          ) : (
            <Button size="sm" variant="secondary" block onClick={() => setChoosingTab('extra')}>
              Choose lower numbers
            </Button>
          )}
        </div>
      )}

      {choosingTab && (
        <DriveNumbersSheet
          s={s}
          initialView={choosingTab}
          chosen={sensors}
          onChange={setSensors}
          extra={panel === 'numbers' ? extra : undefined}
          onExtra={setExtra}
          onClose={() => setChoosingTab(null)}
        />
      )}
    </div>
  );
};
