import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Check, Pause, Play, Plug, Search, SlidersHorizontal } from 'lucide-react';
import { ObdSnapshot, obd } from '../state/obdController';
import { useLiveAnalysis } from '../state/useLiveAnalysis';
import { useCurrentMarks } from '../state/events';
import { PID_DEFINITIONS, PidCategory } from '../services/obd/pidDefinitions';
import { getVehicleBaseline } from '../services/report/vehicleBaseline';
import { gaugeScale, limitLinesForScale } from '../services/report/gaugeScale';
import { Button, Chip, EmptyState, ListGroup, ListRow, SectionTitle, Segmented, Sheet, Switch } from '../ui/primitives';
import { NoReadings, ScreenHeader, liveness } from '../shell/Shell';
import { GraphSeries, LiveGraph, SERIES_COLORS } from '../ui/widgets';
import { ANALYSIS_KEY, MAX_ON_DRIVE, MAX_ON_GRAPH, sensorValue, useDriveSensors, useGraphSensors } from '../ui/sensorChoices';
import { formatPid, isPidStale } from '../ui/format';
import { useLiveReadings } from '../ui/useCarReadings';
import { feel } from '../ui/feel';
import { cn } from '../utils/cn';
import { sensorLevel } from '../services/report/liveSeverity';

type View = 'sensors' | 'graph';
const CATEGORIES: PidCategory[] = ['Engine', 'Fuel', 'Air', 'Exhaust', 'Electrical', 'Status'];
const WINDOWS = [15, 30, 60];
let lastDataView: View = 'sensors';

/** All the numbers the car reports, as a list or a graph. */
export const DataScreen: React.FC<{ s: ObdSnapshot; goCar: () => void }> = ({ s, goCar }) => {
  const look = useSyncExternalStore(feel.subscribe, () => feel.get());
  const [view, setViewState] = useState<View>(lastDataView);
  const setView = (v: View) => { lastDataView = v; setViewState(v); };
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [windowSec, setWindowSec] = useState(30);
  const [paused, setPaused] = useState(false);
  const [limitCodes, setLimitCodes] = useState<string[]>([]);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heldRef = useRef(false);
  const [drive, setDrive] = useDriveSensors();
  const [graph, setGraph] = useGraphSensors();
  const { live } = useLiveAnalysis(s);
  const marks = useCurrentMarks(s.recording.active ? s.recording.startedAt : 0);
  const now = Date.now();
  const baseline = useMemo(() => live?.baseline ?? getVehicleBaseline(s.vehicle), [live?.baseline, s.vehicle]);
  const running = s.vehicleState === 'running';

  const car = useLiveReadings(s);
  const graphed = graph.filter(c => PID_DEFINITIONS[c] && car.show(c)).slice(0, MAX_ON_GRAPH);
  const shownDrive = drive.filter(c => PID_DEFINITIONS[c] && car.show(c)).slice(0, MAX_ON_DRIVE);
  const series = useMemo<GraphSeries[]>(() => graphed.map((code, i) => {
    const def = PID_DEFINITIONS[code];
    const sc = gaugeScale(code, baseline, running);
    const limits = limitCodes.includes(code) ? limitLinesForScale(sc) : undefined;
    return {
      code,
      label: def.short,
      unit: def.unit,
      color: SERIES_COLORS[i % SERIES_COLORS.length],
      min: limits?.length ? sc.min : (def.min ?? sc.min),
      max: limits?.length ? sc.max : (def.max ?? sc.max),
      limits,
    };
  }), [graphed.join(), limitCodes.join(), baseline, running]); // eslint-disable-line react-hooks/exhaustive-deps
  const selectedSeries = useMemo(() => {
    if (!selected) return [];
    const def = PID_DEFINITIONS[selected];
    const sc = gaugeScale(selected, baseline, running);
    const limits = limitLinesForScale(sc);
    return [{
      code: selected,
      label: def.short,
      unit: def.unit,
      color: SERIES_COLORS[0],
      min: limits.length ? sc.min : (def.min ?? sc.min),
      max: limits.length ? sc.max : (def.max ?? sc.max),
      limits,
    }];
  }, [selected, baseline, running]);

  const toggleLimit = (code: string) => {
    const sc = gaugeScale(code, baseline, running);
    if (limitLinesForScale(sc).length === 0) {
      obd.toast('info', `${PID_DEFINITIONS[code].short} has no safety limit lines.`);
      return;
    }
    setLimitCodes(prev => prev.includes(code) ? prev.filter(c => c !== code) : [...prev, code]);
  };

  const clearHold = () => {
    if (holdTimer.current) { clearTimeout(holdTimer.current); holdTimer.current = null; }
  };
  const startHold = (code: string) => {
    clearHold();
    heldRef.current = false;
    holdTimer.current = setTimeout(() => {
      heldRef.current = true;
      toggleLimit(code);
    }, 450);
  };

  // tell the poller what is on screen, so those values update fastest
  useEffect(() => {
    obd.setFocusPids(selected ? [selected] : view === 'graph' ? graphed : []);
    return () => obd.setFocusPids([]);
  }, [view, graphed.join(), selected]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (list: string[], save: (n: string[]) => void, code: string, max: number, where: string) => {
    if (list.includes(code)) {
      if (list.length <= 1) return obd.toast('info', `Keep at least one sensor on ${where}.`);
      save(list.filter(p => p !== code));
    } else {
      if (list.length >= max) return obd.toast('info', `${where[0].toUpperCase()}${where.slice(1)} holds ${max} sensors. Remove one first.`);
      save([...list, code]);
    }
  };

  const connected = s.link === 'ready' || s.link === 'reconnecting';
  const quiet = liveness(s) !== 'live';
  if (!connected) {
    return (
      <div className="space-y-4 animate-fade-in">
        <ScreenHeader title="Data" subtitle="Live sensors from the car" />
        <EmptyState icon={<Plug className="h-7 w-7" />} title="Not connected" text="Connect to your adapter to see live engine data." action={<Button variant="primary" onClick={goCar}>Connect</Button>} />
      </div>
    );
  }

  const row = (code: string) => {
    const def = PID_DEFINITIONS[code];
    const value = sensorValue(s, code);
    const stale = value === undefined || (code !== '0142' && isPidStale(code, s.pidTimes[code], now));
    const severity = stale ? 'ok' : sensorLevel(ANALYSIS_KEY[code], value, live, s.vehicleState === 'running');
    return (
      <button key={code} onClick={() => setSelected(code)} className={cn('flex w-full items-center gap-3 px-4 py-3 text-left active:bg-surface2', severity === 'alert' ? 'bg-bad/10' : severity === 'warn' ? 'bg-warn/10' : '')}>
        <span className="min-w-0 flex-1 text-base leading-snug text-ink">{def.name}</span>
        <span className={cn('shrink-0 text-base font-semibold tabular-nums', stale ? 'text-faint' : severity === 'alert' ? 'text-bad' : severity === 'warn' ? 'text-warn' : 'text-ink')}>
          {formatPid(def, value)}
          {value !== undefined && def.unit && <span className="ml-1 text-xs font-normal text-sub">{def.unit}</span>}
        </span>
      </button>
    );
  };

  const q = query.trim().toLowerCase();
  const matches = Object.entries(PID_DEFINITIONS).filter(([code, def]) =>
    car.show(code) && (!q || `${def.name} ${def.short} ${code}`.toLowerCase().includes(q)));
  const hidden = Object.keys(PID_DEFINITIONS).filter(code => !car.show(code)).length;

  return (
    <div className="space-y-4 animate-fade-in">
      <ScreenHeader title="Data" subtitle={quiet ? 'Showing the last values' : s.stats.requestsPerSecond > 0 ? `${s.stats.requestsPerSecond} readings a second` : 'Waiting for the car'} />
      <NoReadings s={s} />
      <Segmented<View> value={view} onChange={setView} options={[{ id: 'sensors', label: 'Sensors' }, { id: 'graph', label: 'Graph' }]} />

      <div className={cn('space-y-4', quiet && 'opacity-50')}>
      {view === 'sensors' ? (
        <>
          <label className="relative block">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-sub" />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search sensors"
              aria-label="Search sensors"
              className="h-12 w-full rounded-full bg-surface pl-12 pr-4 text-base text-ink placeholder:text-sub focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </label>
          {matches.length === 0 && <p className="py-6 text-center text-sm text-sub">No sensors match.</p>}
          {CATEGORIES.map(category => {
            const codes = matches.filter(([, def]) => def.category === category).map(([code]) => code);
            if (!codes.length) return null;
            return (
              <div key={category}>
                <SectionTitle>{category}</SectionTitle>
                <ListGroup>{codes.map(row)}</ListGroup>
              </div>
            );
          })}
          {hidden > 0 && !q && <p className="px-1 text-center text-xs text-sub">{hidden} sensors your car does not send are hidden. Settings can show them.</p>}
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {WINDOWS.map(sec => (
              <button key={sec} onClick={() => setWindowSec(sec)} className={cn('h-10 min-w-12 rounded-full px-3 text-sm font-semibold', windowSec === sec ? 'bg-accent text-onaccent' : 'bg-surface text-sub')}>
                {sec} s
              </button>
            ))}
            <Button size="sm" variant="ghost" className="ml-auto h-10" icon={paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />} onClick={() => setPaused(p => !p)}>
              {paused ? 'Resume' : 'Pause'}
            </Button>
          </div>
          <LiveGraph series={series} history={obd.history} paused={paused || quiet} windowSec={windowSec} height={250} markers={marks} limitStyle={look.chartLimitStyle} />
          <ListGroup>
            {series.map(sr => {
              const hasLimits = limitCodes.includes(sr.code);
              return (
                <button
                  key={sr.code}
                  onPointerDown={() => startHold(sr.code)}
                  onPointerUp={clearHold}
                  onPointerLeave={clearHold}
                  onPointerCancel={clearHold}
                  onContextMenu={e => e.preventDefault()}
                  onClick={() => { if (!heldRef.current) setSelected(sr.code); heldRef.current = false; }}
                  className="flex w-full select-none items-center gap-3 px-4 py-3 text-left active:bg-surface2"
                >
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: sr.color }} />
                  <span className="min-w-0 flex-1 truncate text-base text-ink">{PID_DEFINITIONS[sr.code].name}</span>
                  {hasLimits && <Chip tone="info" className="py-0 text-[10px]">Limits</Chip>}
                  <span className="shrink-0 text-base font-semibold tabular-nums text-ink">
                    {formatPid(PID_DEFINITIONS[sr.code], sensorValue(s, sr.code))}
                    <span className="ml-1 text-xs font-normal text-sub">{sr.unit}</span>
                  </span>
                </button>
              );
            })}
          </ListGroup>
          <p className="px-1 text-center text-xs text-sub">Hold a sensor row to toggle its safety limit lines.</p>
          <Button block icon={<SlidersHorizontal className="h-4 w-4" />} onClick={() => setChoosing(true)}>Choose sensors</Button>
        </>
      )}
      </div>

      {selected && (
        <Sheet title={PID_DEFINITIONS[selected].name} subtitle={`${PID_DEFINITIONS[selected].category} · ${selected}`} onClose={() => setSelected(null)}>
          <div className="space-y-4 pb-3">
            <div className="text-center">
              <span className="text-6xl font-semibold tabular-nums text-ink">{formatPid(PID_DEFINITIONS[selected], sensorValue(s, selected))}</span>
              <span className="ml-2 text-lg text-sub">{PID_DEFINITIONS[selected].unit}</span>
            </div>
            <LiveGraph series={selectedSeries} history={obd.history} paused={false} windowSec={60} height={150} markers={marks} limitStyle={look.chartLimitStyle} />
            <ListGroup>
              <ListRow
                title="Show on Drive"
                subtitle={shownDrive[0] === selected ? 'Shown largest' : undefined}
                right={<Switch label="Show on Drive" checked={shownDrive.includes(selected)} onChange={() => toggle(shownDrive, setDrive, selected, MAX_ON_DRIVE, 'Drive')} />}
              />
              {shownDrive.includes(selected) && shownDrive[0] !== selected && (
                <ListRow title="Make it the big number" onClick={() => setDrive([selected, ...shownDrive.filter(p => p !== selected)])} />
              )}
              <ListRow title="Show on the graph" right={<Switch label="Show on the graph" checked={graphed.includes(selected)} onChange={() => toggle(graphed, setGraph, selected, MAX_ON_GRAPH, 'the graph')} />} />
            </ListGroup>
          </div>
        </Sheet>
      )}

      {choosing && (
        <Sheet title="Sensors on the graph" subtitle={`${graphed.length} of ${MAX_ON_GRAPH}`} onClose={() => setChoosing(false)} tall footer={<Button variant="primary" block onClick={() => setChoosing(false)}>Done</Button>}>
          <ListGroup>
            {Object.entries(PID_DEFINITIONS).filter(([code]) => car.show(code)).map(([code, def]) => {
              const index = graphed.indexOf(code);
              return (
                <button key={code} onClick={() => toggle(graphed, setGraph, code, MAX_ON_GRAPH, 'the graph')} aria-pressed={index >= 0} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-surface2">
                  <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-lg', index >= 0 ? 'text-white' : 'bg-surface2')} style={index >= 0 ? { background: SERIES_COLORS[index % SERIES_COLORS.length] } : undefined}>
                    {index >= 0 && <Check className="h-4 w-4 stroke-[3]" />}
                  </span>
                  <span className="min-w-0 flex-1 text-base leading-snug text-ink">{def.name}</span>
                </button>
              );
            })}
          </ListGroup>
        </Sheet>
      )}
    </div>
  );
};
