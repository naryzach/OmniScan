import React, { useEffect, useMemo, useState } from 'react';
import {
  Pause, Play, Search, Star, Download, Plug, CircleDot, Save,
  Activity, Plus, X, SlidersHorizontal, Check,
} from 'lucide-react';
import { ObdSnapshot, obd } from '../state/obdController';
import { PID_DEFINITIONS, PidCategory } from '../services/obd/pidDefinitions';
import { Button, Card, EmptyState, Segmented, Chip, Sheet } from '../ui/primitives';
import { ArcGauge, LiveGraph, GraphSeries, ValueTile } from '../ui/widgets';
import { formatPid, isPidStale } from '../ui/format';
import { cn } from '../utils/cn';

type View = 'gauges' | 'sensors' | 'graph';
const CATEGORIES: ('All' | PidCategory)[] = ['All', 'Engine', 'Fuel', 'Air', 'Exhaust', 'Electrical', 'Status'];
const SERIES_COLORS = ['#22d3ee', '#fbbf24', '#34d399', '#f472b6', '#a78bfa', '#fb923c'];

const PIN_KEY = 'omniscan_pinned_pids';
const DEFAULT_PINS = ['010C', '010D', '0105', '0111', '0104', '0106'];

const GRAPH_PIDS_KEY = 'omniscan_graph_pids';
const DEFAULT_GRAPH_PIDS = ['010C', '010D', '0105', '0111']; // RPM, Speed, Coolant, Throttle

function loadPins(): string[] {
  try {
    const raw = localStorage.getItem(PIN_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed) && parsed.every(p => typeof p === 'string')) return parsed;
  } catch { /* ignore */ }
  return DEFAULT_PINS;
}

function loadGraphPids(): string[] {
  try {
    const raw = localStorage.getItem(GRAPH_PIDS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed) && parsed.every(p => typeof p === 'string' && PID_DEFINITIONS[p]) && parsed.length > 0) {
      return parsed;
    }
  } catch { /* ignore */ }
  return DEFAULT_GRAPH_PIDS;
}

export const LiveScreen: React.FC<{ s: ObdSnapshot; onExport: () => void; goHome: () => void; openRecords: () => void }> = ({ s, onExport, goHome, openRecords }) => {
  const [view, setView] = useState<View>('gauges');
  const [pins, setPins] = useState<string[]>(loadPins);
  const [graphPids, setGraphPids] = useState<string[]>(loadGraphPids);
  const [editingGraph, setEditingGraph] = useState(false);
  const [windowSec, setWindowSec] = useState<number>(30);
  const [paused, setPaused] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('All');
  const [supportedOnly, setSupportedOnly] = useState(true);
  const [, tick] = useState(0);

  const savePins = (next: string[]) => {
    setPins(next);
    try { localStorage.setItem(PIN_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };
  const togglePin = (code: string) => savePins(pins.includes(code) ? pins.filter(p => p !== code) : [...pins, code]);

  const saveGraphPids = (next: string[]) => {
    setGraphPids(next);
    try { localStorage.setItem(GRAPH_PIDS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };
  const toggleGraphPid = (code: string) => {
    if (graphPids.includes(code)) {
      if (graphPids.length <= 1) {
        obd.toast('info', 'Keep at least one sensor on the graph.');
        return;
      }
      saveGraphPids(graphPids.filter(p => p !== code));
    } else {
      if (graphPids.length >= 6) {
        obd.toast('warning', 'Live graph supports up to 6 simultaneous sensors.');
        return;
      }
      saveGraphPids([...graphPids, code]);
    }
  };

  // refresh "age" styling and tell the poller which values are on screen so they update fastest
  useEffect(() => {
    const id = setInterval(() => tick(n => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (view === 'sensors') {
      obd.setFocusPids([]);
    } else if (view === 'graph') {
      obd.setFocusPids(graphPids);
    } else {
      obd.setFocusPids(pins);
    }
    return () => obd.setFocusPids([]);
  }, [view, pins, graphPids]);

  const connected = s.link === 'ready';
  const running = s.vehicleState === 'running';
  const t = s.telemetry;
  const now = Date.now();
  const isStale = (code: string) => isPidStale(code, s.pidTimes[code], now);

  const known = useMemo(() => Object.entries(PID_DEFINITIONS), []);
  const isSupported = (code: string) => (s.supportedPids ? s.supportedPids.has(code) : true);

  if (!connected && s.link !== 'reconnecting') {
    return <EmptyState icon={<Plug className="h-7 w-7" />} title="Not connected" text="Connect to your adapter to see live engine data." action={<Button variant="primary" onClick={goHome}>Connect</Button>} />;
  }

  const header = (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 px-1 pt-1">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-white">Live data</h1>
          <p className="text-sm text-slate-400">
            {running ? 'Engine running' : s.vehicleState === 'ignition_on' ? 'Ignition on, engine off' : s.vehicleState === 'asleep' ? 'Car is off' : 'Looking for the car…'}
            {s.stats.requestsPerSecond > 0 && ` · ${s.stats.requestsPerSecond} readings/s`}
          </p>
        </div>
        <div className="flex gap-1.5">
          {s.recording.active && <Chip tone="bad" icon={<CircleDot className="h-3 w-3 animate-pulse" />}>REC</Chip>}
        </div>
      </div>
      <Segmented<View> value={view} onChange={setView} options={[{ id: 'gauges', label: 'Gauges' }, { id: 'sensors', label: 'Sensors' }, { id: 'graph', label: 'Graph' }]} />
    </div>
  );

  // ---- Gauges ----
  if (view === 'gauges') {
    const tiles = pins.filter(p => PID_DEFINITIONS[p] && p !== '010C' && p !== '010D');
    return (
      <div className="space-y-4 animate-fade-in">
        {header}
        {!running && connected && (
          <Card tone="info" className="text-sm text-cyan-100">
            {s.vehicleState === 'asleep' ? 'The car is off. Values appear as soon as you turn the ignition on.' : 'Engine is off. Speed and RPM read zero until you start the car.'}
          </Card>
        )}
        <Card className="flex justify-around py-3">
          <ArcGauge value={t.rpm} max={8000} redline={6500} label="RPM" unit="rev/min" dim={!running} />
          <ArcGauge value={t.speedMph} max={140} label="Speed" unit="mph" dim={!running} />
        </Card>
        <div className="grid grid-cols-2 gap-2.5">
          {tiles.map(code => {
            const def = PID_DEFINITIONS[code];
            const v = s.pidValues[code];
            const stale = v === undefined || isStale(code);
            const span = (def.max ?? 100) - (def.min ?? 0) || 1;
            return (
              <ValueTile
                key={code}
                label={def.short}
                value={formatPid(def, v)}
                unit={v === undefined ? '' : def.unit}
                frac={v === undefined ? 0 : (v - (def.min ?? 0)) / span}
                stale={stale}
                onClick={() => togglePin(code)}
              />
            );
          })}
        </div>
        <p className="px-1 text-center text-xs text-slate-500">Tap a tile to remove it. Add more from the Sensors tab with the star.</p>
        <RecordBar s={s} onExport={onExport} openRecords={openRecords} />
      </div>
    );
  }

  // ---- Sensors ----
  if (view === 'sensors') {
    const q = query.trim().toLowerCase();
    const rows = known.filter(([code, def]) => {
      if (category !== 'All' && def.category !== category) return false;
      if (supportedOnly && !isSupported(code)) return false;
      if (q && !(def.name.toLowerCase().includes(q) || def.short.toLowerCase().includes(q) || code.toLowerCase().includes(q))) return false;
      return true;
    });
    return (
      <div className="space-y-3 animate-fade-in">
        {header}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search sensors"
            className="h-11 w-full rounded-xl border border-slate-800 bg-slate-900 pl-10 pr-3 text-[15px] text-white placeholder:text-slate-500 focus:border-cyan-500/60 focus:outline-none"
          />
        </div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-none">
          {CATEGORIES.map(c => (
            <button key={c} onClick={() => setCategory(c)} className={cn('h-9 shrink-0 rounded-full border px-3.5 text-sm font-semibold', category === c ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200' : 'border-slate-800 bg-slate-900 text-slate-300')}>{c}</button>
          ))}
        </div>
        <label className="flex items-center justify-between px-1 text-sm text-slate-300">
          <span>Only sensors this car supports{s.supportedPids ? ` (${[...s.supportedPids].filter(p => PID_DEFINITIONS[p]).length})` : ''}</span>
          <input type="checkbox" checked={supportedOnly} onChange={e => setSupportedOnly(e.target.checked)} className="h-5 w-5 accent-cyan-400" />
        </label>
        <div className="divide-y divide-slate-800 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70">
          {rows.length === 0 && <div className="p-6 text-center text-sm text-slate-400">No sensors match.</div>}
          {rows.map(([code, def]) => {
            const v = s.pidValues[code];
            const supported = isSupported(code);
            const isPinned = pins.includes(code);
            const isGraphed = graphPids.includes(code);
            return (
              <div key={code} className="flex items-center gap-2.5 px-4 py-3">
                <div className="flex items-center gap-1 shrink-0">
                  <button aria-label={isPinned ? `Unpin ${def.name}` : `Pin ${def.name}`} onClick={() => togglePin(code)} className="p-1 text-slate-600 hover:text-amber-400">
                    <Star className={cn('h-5 w-5 transition-colors', isPinned ? 'fill-amber-400 text-amber-400' : '')} />
                  </button>
                  <button aria-label={isGraphed ? `Remove ${def.name} from live graph` : `Add ${def.name} to live graph`} onClick={() => toggleGraphPid(code)} className="p-1 text-slate-600 hover:text-cyan-400">
                    <Activity className={cn('h-5 w-5 transition-colors', isGraphed ? 'text-cyan-400' : '')} />
                  </button>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-medium text-slate-100">{def.name}</div>
                  <div className="text-xs text-slate-500">{code}{!supported && ' · not supported'}</div>
                </div>
                <div className="shrink-0 text-right">
                  <span className={cn('text-lg font-bold tabular-nums', v === undefined || isStale(code) ? 'text-slate-500' : 'text-white')}>{formatPid(def, v)}</span>
                  {v !== undefined && def.unit && <span className="ml-1 text-xs text-slate-400">{def.unit}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ---- Graph ----
  const series: GraphSeries[] = graphPids.filter(p => PID_DEFINITIONS[p]).map((code, i) => {
    const def = PID_DEFINITIONS[code];
    return {
      code,
      label: def.short,
      unit: def.unit,
      color: SERIES_COLORS[i % SERIES_COLORS.length],
      min: def.min ?? 0,
      max: def.max ?? 100,
    };
  });

  return (
    <div className="space-y-4 animate-fade-in">
      {header}

      {/* Graph Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1 shrink-0">
          <span className="hidden sm:inline text-xs font-medium text-slate-400 mr-1">Window:</span>
          {[15, 30, 60].map(sec => (
            <button
              key={sec}
              onClick={() => setWindowSec(sec)}
              className={cn(
                'rounded-lg px-2 py-1 text-xs font-semibold transition-colors',
                windowSec === sec ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40' : 'bg-slate-900 text-slate-400 border border-slate-800'
              )}
            >
              {sec}s
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 ml-auto shrink-0">
          <Button
            size="sm"
            variant="ghost"
            className="px-2.5 whitespace-nowrap"
            icon={paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
            onClick={() => setPaused(p => !p)}
          >
            {paused ? 'Resume' : 'Pause'}
          </Button>

          <Button
            size="sm"
            variant="secondary"
            className="px-2.5 whitespace-nowrap"
            icon={<SlidersHorizontal className="h-4 w-4" />}
            onClick={() => setEditingGraph(true)}
          >
            Edit Items
          </Button>
        </div>
      </div>

      <LiveGraph series={series} history={obd.history} paused={paused} windowSec={windowSec} height={230} />

      {/* Series Cards */}
      <div className="grid grid-cols-2 gap-2">
        {series.map(sr => (
          <div key={sr.code} className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2">
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: sr.color }} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium text-slate-400">{sr.label}</div>
              <div className="truncate text-sm font-bold tabular-nums text-white">
                {formatPid(PID_DEFINITIONS[sr.code], s.pidValues[sr.code])}
                {s.pidValues[sr.code] !== undefined && sr.unit && <span className="ml-1 text-xs font-normal text-slate-400">{sr.unit}</span>}
              </div>
            </div>
            {graphPids.length > 1 && (
              <button
                aria-label={`Remove ${sr.label} from graph`}
                onClick={() => toggleGraphPid(sr.code)}
                className="shrink-0 rounded-lg p-1 text-slate-500 hover:bg-slate-800 hover:text-slate-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ))}

        {graphPids.length < 6 && (
          <button
            onClick={() => setEditingGraph(true)}
            className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-700 bg-slate-900/30 px-3 py-2 text-sm font-medium text-slate-400 hover:border-cyan-500/50 hover:text-cyan-300 transition-colors"
          >
            <Plus className="h-4 w-4" />
            <span>Add Item</span>
          </button>
        )}
      </div>

      <p className="px-1 text-xs text-slate-500">
        Live scrolling graph showing {series.length} selected sensors. Tap "Edit Items" or "+ Add Item" to customize which sensors are plotted.
      </p>

      {editingGraph && (
        <GraphItemsSheet
          graphPids={graphPids}
          onToggle={toggleGraphPid}
          onClose={() => setEditingGraph(false)}
          supportedPids={s.supportedPids}
          pidValues={s.pidValues}
        />
      )}
    </div>
  );
};

const GraphItemsSheet: React.FC<{
  graphPids: string[];
  onToggle: (code: string) => void;
  onClose: () => void;
  supportedPids: Set<string> | null;
  pidValues: Record<string, number>;
}> = ({ graphPids, onToggle, onClose, supportedPids, pidValues }) => {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<(typeof CATEGORIES)[number]>('All');
  const [supportedOnly, setSupportedOnly] = useState(true);

  const isSupported = (code: string) => (supportedPids ? supportedPids.has(code) : true);
  const known = useMemo(() => Object.entries(PID_DEFINITIONS), []);

  const filtered = known.filter(([code, def]) => {
    if (cat !== 'All' && def.category !== cat) return false;
    if (supportedOnly && !isSupported(code)) return false;
    if (q.trim()) {
      const query = q.trim().toLowerCase();
      if (!def.name.toLowerCase().includes(query) && !def.short.toLowerCase().includes(query) && !code.toLowerCase().includes(query)) {
        return false;
      }
    }
    return true;
  });

  return (
    <Sheet
      title="Graph Sensors"
      subtitle={`${graphPids.length} of 6 maximum sensors active`}
      onClose={onClose}
      tall
      footer={
        <Button variant="primary" block onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="space-y-3 pb-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search sensors to plot..."
            className="h-11 w-full rounded-xl border border-slate-800 bg-slate-900 pl-10 pr-3 text-[15px] text-white placeholder:text-slate-500 focus:border-cyan-500/60 focus:outline-none"
          />
        </div>

        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-none">
          {CATEGORIES.map(c => (
            <button
              key={c}
              onClick={() => setCat(c)}
              className={cn(
                'h-8 shrink-0 rounded-full border px-3 text-xs font-semibold',
                cat === c ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200' : 'border-slate-800 bg-slate-900 text-slate-300'
              )}
            >
              {c}
            </button>
          ))}
        </div>

        <label className="flex items-center justify-between px-1 text-sm text-slate-300">
          <span>Only sensors this car supports</span>
          <input
            type="checkbox"
            checked={supportedOnly}
            onChange={e => setSupportedOnly(e.target.checked)}
            className="h-5 w-5 accent-cyan-400"
          />
        </label>

        <div className="divide-y divide-slate-800 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70">
          {filtered.length === 0 && <div className="p-6 text-center text-sm text-slate-400">No matching sensors found.</div>}
          {filtered.map(([code, def]) => {
            const selected = graphPids.includes(code);
            const selectedIdx = graphPids.indexOf(code);
            const color = selected ? SERIES_COLORS[selectedIdx % SERIES_COLORS.length] : undefined;
            const val = pidValues[code];
            return (
              <div
                key={code}
                onClick={() => onToggle(code)}
                className={cn(
                  'flex items-center gap-3 px-4 py-3 cursor-pointer transition-colors',
                  selected ? 'bg-cyan-950/20' : 'hover:bg-slate-800/40'
                )}
              >
                <div
                  className={cn(
                    'h-6 w-6 rounded-lg border flex items-center justify-center shrink-0 transition-colors',
                    selected
                      ? 'border-transparent text-slate-950 font-bold'
                      : 'border-slate-700 bg-slate-800 text-transparent'
                  )}
                  style={{ background: color }}
                >
                  {selected && <Check className="h-4 w-4 stroke-[3]" />}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-medium text-slate-100">{def.name}</div>
                  <div className="text-xs text-slate-500">
                    {code} · {def.short}{!isSupported(code) && ' · not supported'}
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <span className={cn('text-base font-bold tabular-nums', val === undefined ? 'text-slate-500' : 'text-white')}>
                    {formatPid(def, val)}
                  </span>
                  {val !== undefined && def.unit && <span className="ml-1 text-xs text-slate-400">{def.unit}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Sheet>
  );
};

const RecordBar: React.FC<{ s: ObdSnapshot; onExport: () => void; openRecords: () => void }> = ({ s, onExport, openRecords }) => (
  <Card className="space-y-3">
    <div className="flex items-center gap-2 text-sm text-slate-300">
      <CircleDot className={cn('h-4 w-4', s.recording.active ? 'animate-pulse text-red-400' : 'text-slate-500')} />
      {s.recording.active ? `Recording this drive · ${s.recording.samples} samples` : 'Recording starts automatically when the engine starts.'}
    </div>
    <div className="grid grid-cols-2 gap-2">
      <Button size="sm" icon={<Download className="h-4 w-4" />} onClick={onExport} disabled={s.recording.samples === 0}>Export CSV</Button>
      <Button size="sm" icon={<Save className="h-4 w-4" />} onClick={openRecords}>Drive history</Button>
    </div>
  </Card>
);
