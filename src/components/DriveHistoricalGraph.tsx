import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TelemetrySample } from '../services/storage/sessionStorage';
import { Chip } from '../ui/primitives';
import { cn } from '../utils/cn';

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
  { key: 'rpm', label: 'RPM', unit: 'RPM', color: '#22d3ee', min: 0, max: 8000, decimals: 0 },
  { key: 'speedMph', label: 'Speed', unit: 'mph', color: '#fbbf24', min: 0, max: 140, decimals: 0 },
  { key: 'throttlePosPct', label: 'Throttle', unit: '%', color: '#34d399', min: 0, max: 100, decimals: 0 },
  { key: 'engineLoadPct', label: 'Load', unit: '%', color: '#a78bfa', min: 0, max: 100, decimals: 0 },
  { key: 'coolantTempF', label: 'Coolant', unit: '°F', color: '#f472b6', min: 0, max: 250, decimals: 0 },
  { key: 'batteryVoltage', label: 'Battery', unit: 'V', color: '#fb923c', min: 9, max: 16, decimals: 1 },
  { key: 'stftBank1Pct', label: 'STFT', unit: '%', color: '#60a5fa', min: -25, max: 25, decimals: 1 },
  { key: 'ltftBank1Pct', label: 'LTFT', unit: '%', color: '#818cf8', min: -25, max: 25, decimals: 1 },
  { key: 'mafGramsSec', label: 'MAF', unit: 'g/s', color: '#a3e635', min: 0, max: 150, decimals: 1 },
  { key: 'mapKpa', label: 'MAP', unit: 'kPa', color: '#2dd4bf', min: 0, max: 255, decimals: 0 },
  { key: 'intakeAirTempF', label: 'Intake Air', unit: '°F', color: '#e879f9', min: 0, max: 160, decimals: 0 },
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
}

export const DriveHistoricalGraph: React.FC<Props> = ({ samples, height = 240 }) => {
  const [activeKeys, setActiveKeys] = useState<(keyof TelemetrySample)[]>(['rpm', 'speedMph', 'throttlePosPct']);
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);
  const [zoomRange, setZoomRange] = useState<[number, number]>([0, 100]); // percentage of samples
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const toggleKey = (key: keyof TelemetrySample) => {
    setActiveKeys(prev => {
      if (prev.includes(key)) {
        if (prev.length <= 1) return prev; // keep at least one
        return prev.filter(k => k !== key);
      }
      return [...prev, key];
    });
  };

  const applyPreset = (keys: (keyof TelemetrySample)[]) => {
    setActiveKeys(keys);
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

    // Background gradient
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, '#060a12');
    bgGrad.addColorStop(1, '#0b111e');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle grid lines (4 horizontal divisions)
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const y = (h * i) / 4;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    if (visibleSamples.length < 2) {
      ctx.fillStyle = '#64748b';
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

    // Draw scrubber indicator line if scrubbing or inspecting
    if (scrubIdx !== null && scrubIdx >= 0 && scrubIdx < n) {
      const scrubX = paddingX + (scrubIdx / (n - 1)) * plotW;

      // Glow line
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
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
        ctx.fillStyle = '#ffffff';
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
  }, [visibleSamples, activeKeys, scrubIdx]);

  useEffect(() => {
    drawChart();
  }, [drawChart]);

  // Handle pointer / touch scrubbing
  const handlePointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || visibleSamples.length < 2) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const ratio = x / rect.width;
    const idx = Math.round(ratio * (visibleSamples.length - 1));
    setScrubIdx(Math.max(0, Math.min(visibleSamples.length - 1, idx)));
  };

  const handlePointerUp = () => {
    // leave scrubIdx visible or keep null if desired. Keeping last inspected position is very nice.
  };

  return (
    <div className="space-y-3">
      {/* Preset Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap gap-1">
          {PRESETS.map(p => (
            <button
              key={p.id}
              onClick={() => applyPreset(p.keys)}
              className={cn(
                'rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors',
                p.keys.every(k => activeKeys.includes(k)) && p.keys.length === activeKeys.length
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200'
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <button
          onClick={() => setActiveKeys(HISTORICAL_SERIES.map(s => s.key))}
          className="text-xs text-slate-400 hover:text-cyan-300 underline"
        >
          All series
        </button>
      </div>

      {/* Scrub / Inspector HUD */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3 shadow-inner">
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-2 mb-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-bold text-cyan-300">{elapsedTimeFormatted}</span>
            <span className="text-xs text-slate-400">
              {inspectedSample?.timeFormatted || '—'}
            </span>
          </div>
          <span className="text-[11px] text-slate-500">
            {scrubIdx !== null ? 'Scrubbing point' : 'Slide across graph to scrub'}
          </span>
        </div>

        {/* Real-time values for active series */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {activeKeys.map(k => {
            const meta = HISTORICAL_SERIES.find(m => m.key === k);
            if (!meta) return null;
            const val = inspectedSample ? inspectedSample[k] : undefined;
            const stat = seriesStats[k as string];
            return (
              <div key={k as string} className="min-w-0 rounded-xl bg-slate-950/60 p-2 border border-slate-800/60">
                <div className="flex items-center gap-1.5 truncate">
                  <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: meta.color }} />
                  <span className="text-xs font-medium text-slate-400 truncate">{meta.label}</span>
                </div>
                <div className="mt-0.5 flex items-baseline gap-1">
                  <span className="text-lg font-bold tabular-nums text-white">
                    {typeof val === 'number' ? val.toFixed(meta.decimals ?? 0) : '—'}
                  </span>
                  <span className="text-[11px] text-slate-400">{meta.unit}</span>
                </div>
                {stat && (
                  <div className="mt-0.5 flex items-center justify-between text-[10px] text-slate-500">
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
          className="w-full cursor-crosshair rounded-2xl border border-slate-800 select-none shadow-lg"
          style={{ height }}
          aria-label="Historical drive telemetry chart"
        />
      </div>

      {/* Zoom / Window Range Slider (if more than 20 samples) */}
      {samples.length > 20 && (
        <div className="flex items-center gap-3 px-1 text-xs text-slate-400">
          <span className="shrink-0">Zoom Window</span>
          <div className="flex flex-1 items-center gap-2">
            <button
              onClick={() => setZoomRange([0, 100])}
              className={cn('px-2 py-0.5 rounded text-[11px]', zoomRange[0] === 0 && zoomRange[1] === 100 ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white')}
            >
              100%
            </button>
            <button
              onClick={() => setZoomRange([0, 50])}
              className={cn('px-2 py-0.5 rounded text-[11px]', zoomRange[0] === 0 && zoomRange[1] === 50 ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white')}
            >
              First Half
            </button>
            <button
              onClick={() => setZoomRange([50, 100])}
              className={cn('px-2 py-0.5 rounded text-[11px]', zoomRange[0] === 50 && zoomRange[1] === 100 ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white')}
            >
              Second Half
            </button>
          </div>
          <span className="text-[11px] text-slate-500">{visibleSamples.length} pts</span>
        </div>
      )}

      {/* Series Toggle Chips */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 px-1">
          Active Series (Tap to toggle)
        </div>
        <div className="flex flex-wrap gap-1.5">
          {HISTORICAL_SERIES.map(s => {
            const active = activeKeys.includes(s.key);
            return (
              <button
                key={s.key as string}
                onClick={() => toggleKey(s.key)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                  active
                    ? 'border-slate-700 bg-slate-800 text-white shadow-sm'
                    : 'border-slate-800/80 bg-slate-950 text-slate-500 hover:text-slate-300'
                )}
              >
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: active ? s.color : '#475569' }}
                />
                <span>{s.label}</span>
                <span className="text-[10px] text-slate-400">({s.unit})</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
