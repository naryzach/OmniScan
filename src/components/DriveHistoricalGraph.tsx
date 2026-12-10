import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { TelemetrySample } from '../services/storage/sessionStorage';
import { VehicleBaseline, getVehicleBaseline } from '../services/report/vehicleBaseline';
import { gaugeScale, limitLinesForScale, LimitLine } from '../services/report/gaugeScale';
import { obd } from '../state/obdController';
import { Chip, Dropdown } from '../ui/primitives';
import { feel } from '../ui/feel';
import { cn } from '../utils/cn';
import { themeColor } from '../ui/theme';

const SAMPLE_TO_PID: Partial<Record<keyof TelemetrySample, string>> = {
  rpm: '010C',
  speedMph: '010D',
  throttlePosPct: '0111',
  engineLoadPct: '0104',
  coolantTempF: '0105',
  batteryVoltage: '0142',
  stftBank1Pct: '0106',
  ltftBank1Pct: '0107',
  intakeAirTempF: '010F',
};

export interface SeriesMeta {
  key: keyof TelemetrySample;
  label: string;
  unit: string;
  color: string;
  min: number;
  max: number;
  decimals?: number;
}

export const HISTORICAL_SERIES: SeriesMeta[] = [
  { key: 'rpm', label: 'RPM', unit: 'RPM', color: '#0284c7', min: 0, max: 8000, decimals: 0 },
  { key: 'speedMph', label: 'Speed', unit: 'mph', color: '#d97706', min: 0, max: 140, decimals: 0 },
  { key: 'throttlePosPct', label: 'Throttle', unit: '%', color: '#059669', min: 0, max: 100, decimals: 0 },
  { key: 'engineLoadPct', label: 'Load', unit: '%', color: '#7c3aed', min: 0, max: 100, decimals: 0 },
  { key: 'coolantTempF', label: 'Coolant', unit: '°F', color: '#db2777', min: 0, max: 250, decimals: 0 },
  { key: 'batteryVoltage', label: 'Battery', unit: 'V', color: '#ea580c', min: 9, max: 16, decimals: 1 },
  { key: 'stftBank1Pct', label: 'STFT', unit: '%', color: '#2563eb', min: -25, max: 25, decimals: 1 },
  { key: 'ltftBank1Pct', label: 'LTFT', unit: '%', color: '#4f46e5', min: -25, max: 25, decimals: 1 },
  { key: 'mafGramsSec', label: 'MAF', unit: 'g/s', color: '#4d7c0f', min: 0, max: 150, decimals: 1 },
  { key: 'mapKpa', label: 'MAP', unit: 'kPa', color: '#0f766e', min: 0, max: 255, decimals: 0 },
  { key: 'intakeAirTempF', label: 'Intake Air', unit: '°F', color: '#c026d3', min: 0, max: 160, decimals: 0 },
];

const PRESETS: { id: string; label: string; keys: (keyof TelemetrySample)[] }[] = [
  { id: 'perf', label: 'Performance', keys: ['rpm', 'speedMph', 'throttlePosPct'] },
  { id: 'health', label: 'Engine Health', keys: ['coolantTempF', 'engineLoadPct', 'batteryVoltage'] },
  { id: 'fuel', label: 'Fuel Trims', keys: ['stftBank1Pct', 'ltftBank1Pct', 'mafGramsSec'] },
  { id: 'drive', label: 'Road Dynamics', keys: ['speedMph', 'rpm', 'coolantTempF', 'engineLoadPct'] },
];

interface Props {
  samples: TelemetrySample[];
  height?: number;
  /** times of this drive's marks, oldest first, drawn as numbered flags */
  markers?: number[];
  onMarker?: (index: number) => void;
  /** which series the drive's car has; all of them if absent */
  show?: (key: keyof TelemetrySample) => boolean;
  /** vehicle-tuned baseline for safety limit lines */
  baseline?: VehicleBaseline;
}

export const DriveHistoricalGraph: React.FC<Props> = ({ samples, height = 240, markers = [], onMarker, show, baseline }) => {
  const look = useSyncExternalStore(feel.subscribe, () => feel.get());
  const activeBaseline = useMemo(() => baseline ?? getVehicleBaseline({ vin: '', year: '', make: '', model: '', protocol: '' }, samples), [baseline, samples]);
  const offered = HISTORICAL_SERIES.filter(s => !show || show(s.key));
  const presets = PRESETS.map(p => ({ ...p, keys: p.keys.filter(k => offered.some(s => s.key === k)) })).filter(p => p.keys.length);
  const [activeKeys, setActiveKeys] = useState<(keyof TelemetrySample)[]>(['rpm', 'speedMph', 'throttlePosPct']);
  const [limitKeys, setLimitKeys] = useState<(keyof TelemetrySample)[]>([]);
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);
  const [zoomRange, setZoomRange] = useState<[number, number]>([0, 100]); // percentage of samples
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const limitsForKey = useCallback((key: keyof TelemetrySample): LimitLine[] => {
    const pid = SAMPLE_TO_PID[key];
    if (!pid) return [];
    return limitLinesForScale(gaugeScale(pid, activeBaseline, true));
  }, [activeBaseline]);

  const toggleLimitKey = (key: keyof TelemetrySample) => {
    const lines = limitsForKey(key);
    if (lines.length === 0) {
      const meta = HISTORICAL_SERIES.find(m => m.key === key);
      obd.toast('info', `${meta?.label ?? 'This sensor'} has no safety limit lines.`);
      return;
    }
    setLimitKeys(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]);
  };

  const clearHold = () => {
    if (holdTimer.current) { clearTimeout(holdTimer.current); holdTimer.current = null; }
  };
  const startHold = (key: keyof TelemetrySample) => {
    clearHold();
    holdTimer.current = setTimeout(() => toggleLimitKey(key), 450);
  };

  const toggleKey = (key: keyof TelemetrySample) => {
    setActiveKeys(prev => {
      if (prev.includes(key)) {
        if (prev.length <= 1) return prev; // keep at least one
        return prev.filter(k => k !== key);
      }
      return [...prev, key];
    });
  };

  // which preset the chosen series amount to, if any
  const view = activeKeys.length === offered.length
    ? 'all'
    : presets.find(p => p.keys.length === activeKeys.length && p.keys.every(k => activeKeys.includes(k)))?.id ?? 'custom';
  const viewOptions = [
    ...presets.map(p => ({ id: p.id, label: p.label })),
    { id: 'all', label: 'All series' },
    ...(view === 'custom' ? [{ id: 'custom', label: 'Custom' }] : []),
  ];
  const chooseView = (id: string) => {
    const keys = id === 'all' ? offered.map(s => s.key) : presets.find(p => p.id === id)?.keys;
    if (keys) setActiveKeys(keys);
  };

  // Filter samples based on zoom range
  const visibleSamples = useMemo(() => {
    if (samples.length === 0) return [];
    const startIdx = Math.floor((zoomRange[0] / 100) * (samples.length - 1));
    const endIdx = Math.max(startIdx + 2, Math.ceil((zoomRange[1] / 100) * (samples.length - 1)) + 1);
    return samples.slice(startIdx, endIdx);
  }, [samples, zoomRange]);

  // Current inspected sample (either scrubbed or last visible)
  const inspectedSample = useMemo(() => {
    if (visibleSamples.length === 0) return null;
    if (scrubIdx !== null && scrubIdx >= 0 && scrubIdx < visibleSamples.length) {
      return visibleSamples[scrubIdx];
    }
    return visibleSamples[visibleSamples.length - 1];
  }, [visibleSamples, scrubIdx]);

  // Elapsed time for inspected sample
  const elapsedTimeFormatted = useMemo(() => {
    if (!inspectedSample || samples.length === 0) return '00:00';
    const elapsedSec = Math.max(0, Math.floor((inspectedSample.timestamp - samples[0].timestamp) / 1000));
    const m = Math.floor(elapsedSec / 60);
    const s = elapsedSec % 60;
    return `+${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }, [inspectedSample, samples]);

  // Compute Min / Max / Avg stats for visible series
  const seriesStats = useMemo(() => {
    const stats: Record<string, { min: number; max: number; avg: number }> = {};
    if (visibleSamples.length === 0) return stats;

    for (const key of activeKeys) {
      let min = Infinity;
      let max = -Infinity;
      let sum = 0;
      let count = 0;

      for (const s of visibleSamples) {
        const val = s[key];
        if (typeof val === 'number' && !isNaN(val)) {
          if (val < min) min = val;
          if (val > max) max = val;
          sum += val;
          count++;
        }
      }

      if (count > 0) {
        stats[key as string] = { min, max, avg: sum / count };
      }
    }
    return stats;
  }, [visibleSamples, activeKeys]);

  /** Where each mark sits across a chart `w` wide. A mark just outside the recording sits at its end. */
  const flagPositions = useCallback((w: number) => {
    const n = visibleSamples.length;
    if (n < 2) return [];
    const first = visibleSamples[0].timestamp;
    const last = visibleSamples[n - 1].timestamp;
    const whole = zoomRange[0] === 0 && zoomRange[1] === 100;
    return markers.flatMap((t, index) => {
      if (!whole && (t < first || t > last)) return [];
      const found = visibleSamples.findIndex(s => s.timestamp >= t);
      const at = found < 0 ? n - 1 : found;
      return [{ index, x: Math.max(10, Math.min(w - 10, 4 + (at / (n - 1)) * (w - 8))) }];
    });
  }, [visibleSamples, markers, zoomRange]);

  // Draw chart on canvas
  const drawChart = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;

    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = themeColor('surface');
    ctx.fillRect(0, 0, w, h);

    // Subtle grid lines (4 horizontal divisions)
    ctx.strokeStyle = themeColor('line');
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const y = (h * i) / 4;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    if (visibleSamples.length < 2) {
      ctx.fillStyle = themeColor('sub');
      ctx.font = '13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Not enough telemetry samples to render chart', w / 2, h / 2);
      return;
    }

    const paddingX = 4;
    const paddingY = 8;
    const plotW = w - paddingX * 2;
    const plotH = h - paddingY * 2;
    const n = visibleSamples.length;

    // Optional safety limit lines for held series (moderate = dashed, high = dotted)
    for (const key of activeKeys) {
      if (!limitKeys.includes(key)) continue;
      const meta = HISTORICAL_SERIES.find(m => m.key === key);
      if (!meta) continue;
      const lines = limitsForKey(key);
      for (const lim of lines) {
        if (lim.value <= meta.min || lim.value >= meta.max) continue;
        const normalized = (lim.value - meta.min) / (meta.max - meta.min || 1);
        const y = paddingY + plotH - normalized * plotH;
        const stroke = look.chartLimitStyle === 'series'
          ? meta.color
          : lim.level === 'alert' ? '#f97316' : '#eab308';
        ctx.save();
        ctx.strokeStyle = stroke;
        ctx.globalAlpha = lim.level === 'alert' ? 0.9 : 0.78;
        ctx.lineWidth = lim.level === 'alert' ? 1.8 : 1.4;
        ctx.setLineDash(lim.level === 'alert' ? [2, 3] : [6, 4]);
        ctx.beginPath();
        ctx.moveTo(paddingX, y);
        ctx.lineTo(w - paddingX, y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = stroke;
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'right';
        const lbl = `${Number.isInteger(lim.value) ? lim.value : lim.value.toFixed(1)}${meta.unit === '°F' ? '°' : meta.unit === '%' ? '%' : meta.unit ? ` ${meta.unit}` : ''}`;
        ctx.fillText(lbl, w - 6, y > 14 ? y - 3 : y + 11);
        ctx.restore();
      }
    }

    // Render active series
    for (const key of activeKeys) {
      const meta = HISTORICAL_SERIES.find(m => m.key === key);
      if (!meta) continue;

      ctx.strokeStyle = meta.color;
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.beginPath();

      let started = false;
      for (let i = 0; i < n; i++) {
        const val = visibleSamples[i][key];
        if (typeof val !== 'number' || isNaN(val)) continue;

        const x = paddingX + (i / (n - 1)) * plotW;
        const clamped = Math.max(meta.min, Math.min(meta.max, val));
        const normalized = (clamped - meta.min) / (meta.max - meta.min || 1);
        const y = paddingY + plotH - normalized * plotH;

        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }

    // Marked events
    flagPositions(w).forEach(({ x, index }) => {
      ctx.strokeStyle = themeColor('warn');
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, 18);
      ctx.lineTo(x, h);
      ctx.stroke();
      ctx.fillStyle = themeColor('warn');
      ctx.beginPath();
      ctx.arc(x, 11, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = themeColor('surface');
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(index + 1), x, 11.5);
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
    });

    // Draw scrubber indicator line if scrubbing or inspecting
    if (scrubIdx !== null && scrubIdx >= 0 && scrubIdx < n) {
      const scrubX = paddingX + (scrubIdx / (n - 1)) * plotW;

      // Glow line
      ctx.save();
      ctx.strokeStyle = themeColor('ink', 0.4);
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(scrubX, 0);
      ctx.lineTo(scrubX, h);
      ctx.stroke();
      ctx.restore();

      // Dot markers on active series
      for (const key of activeKeys) {
        const meta = HISTORICAL_SERIES.find(m => m.key === key);
        if (!meta) continue;

        const val = visibleSamples[scrubIdx][key];
        if (typeof val !== 'number' || isNaN(val)) continue;

        const clamped = Math.max(meta.min, Math.min(meta.max, val));
        const normalized = (clamped - meta.min) / (meta.max - meta.min || 1);
        const scrubY = paddingY + plotH - normalized * plotH;

        // Outer white ring
        ctx.fillStyle = themeColor('surface');
        ctx.beginPath();
        ctx.arc(scrubX, scrubY, 4.5, 0, Math.PI * 2);
        ctx.fill();

        // Inner series color
        ctx.fillStyle = meta.color;
        ctx.beginPath();
        ctx.arc(scrubX, scrubY, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, [visibleSamples, activeKeys, limitKeys, limitsForKey, look.chartLimitStyle, scrubIdx, flagPositions]);

  useEffect(() => {
    drawChart();
  }, [drawChart]);

  // Handle pointer / touch scrubbing
  const handlePointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || visibleSamples.length < 2) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    if (onMarker && e.type === 'pointerdown' && e.clientY - rect.top <= 26) {
      const flag = flagPositions(rect.width).find(f => Math.abs(f.x - x) <= 18);
      if (flag) return onMarker(flag.index);
    }
    const ratio = x / rect.width;
    const idx = Math.round(ratio * (visibleSamples.length - 1));
    setScrubIdx(Math.max(0, Math.min(visibleSamples.length - 1, idx)));
  };

  const handlePointerUp = () => {
    // leave scrubIdx visible or keep null if desired. Keeping last inspected position is very nice.
  };

  return (
    <div className="space-y-3">
      <Dropdown label="Chart view" value={view} onChange={chooseView} options={viewOptions} />

      {/* Scrub / Inspector HUD */}
      <div className="rounded-2xl border border-line bg-surface p-3 shadow-inner">
        <div className="flex items-center justify-between border-b border-line pb-2 mb-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-bold text-accent">{elapsedTimeFormatted}</span>
            <span className="text-xs text-sub">
              {inspectedSample?.timeFormatted || '—'}
            </span>
          </div>
          <span className="text-[11px] text-sub">
            {scrubIdx !== null ? 'Scrubbing · Hold card for limits' : 'Hold card for limits'}
          </span>
        </div>

        {/* Real-time values for active series */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {activeKeys.map(k => {
            const meta = HISTORICAL_SERIES.find(m => m.key === k);
            if (!meta) return null;
            const val = inspectedSample ? inspectedSample[k] : undefined;
            const stat = seriesStats[k as string];
            const limitsOn = limitKeys.includes(k);
            return (
              <div
                key={k as string}
                onPointerDown={() => startHold(k)}
                onPointerUp={clearHold}
                onPointerLeave={clearHold}
                onPointerCancel={clearHold}
                onContextMenu={e => e.preventDefault()}
                className={cn(
                  'min-w-0 select-none rounded-xl bg-surface2/60 p-2 border transition-colors',
                  limitsOn ? 'border-accent ring-1 ring-accent/40' : 'border-line'
                )}
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: meta.color }} />
                    <span className="text-xs font-medium text-sub truncate">{meta.label}</span>
                  </div>
                  {limitsOn && <span className="shrink-0 text-[9px] font-bold uppercase tracking-wide text-accent">Limits</span>}
                </div>
                <div className="mt-0.5 flex items-baseline gap-1">
                  <span className="text-lg font-bold tabular-nums text-ink">
                    {typeof val === 'number' ? val.toFixed(meta.decimals ?? 0) : '—'}
                  </span>
                  <span className="text-[11px] text-sub">{meta.unit}</span>
                </div>
                {stat && (
                  <div className="mt-0.5 flex items-center justify-between text-[10px] text-sub">
                    <span>Min {stat.min.toFixed(0)}</span>
                    <span>Avg {stat.avg.toFixed(0)}</span>
                    <span>Max {stat.max.toFixed(0)}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Interactive Canvas */}
      <div className="relative touch-none">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointer}
          onPointerMove={e => {
            if (e.buttons === 1 || e.pointerType === 'touch') handlePointer(e);
          }}
          onPointerUp={handlePointerUp}
          className="w-full cursor-crosshair rounded-2xl border border-line select-none shadow-lg"
          style={{ height }}
          aria-label="Historical drive telemetry chart"
        />
      </div>

      {/* Zoom / Window Range Slider (if more than 20 samples) */}
      {samples.length > 20 && (
        <div className="flex items-center gap-3 px-1 text-xs text-sub">
          <span className="shrink-0">Zoom Window</span>
          <div className="flex flex-1 items-center gap-2">
            <button
              onClick={() => setZoomRange([0, 100])}
              className={cn('min-h-8 px-2.5 rounded text-[11px]', zoomRange[0] === 0 && zoomRange[1] === 100 ? 'bg-accent/20 text-accent' : 'text-sub hover:text-ink')}
            >
              100%
            </button>
            <button
              onClick={() => setZoomRange([0, 50])}
              className={cn('min-h-8 px-2.5 rounded text-[11px]', zoomRange[0] === 0 && zoomRange[1] === 50 ? 'bg-accent/20 text-accent' : 'text-sub hover:text-ink')}
            >
              First Half
            </button>
            <button
              onClick={() => setZoomRange([50, 100])}
              className={cn('min-h-8 px-2.5 rounded text-[11px]', zoomRange[0] === 50 && zoomRange[1] === 100 ? 'bg-accent/20 text-accent' : 'text-sub hover:text-ink')}
            >
              Second Half
            </button>
          </div>
          <span className="text-[11px] text-sub">{visibleSamples.length} pts</span>
        </div>
      )}

      {/* Series Toggle Chips */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-sub px-1">
          Active Series (Tap to toggle)
        </div>
        <div className="flex flex-wrap gap-1.5">
          {offered.map(s => {
            const active = activeKeys.includes(s.key);
            return (
              <button
                key={s.key as string}
                onClick={() => toggleKey(s.key)}
                className={cn(
                  'inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors',
                  active
                    ? 'border-line bg-surface2 text-ink shadow-sm'
                    : 'border-line bg-surface2 text-sub hover:text-ink2'
                )}
              >
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: active ? s.color : 'rgb(var(--c-faint))' }}
                />
                <span>{s.label}</span>
                <span className="text-[10px] text-sub">({s.unit})</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
