import React, { useEffect, useRef } from 'react';
import { cn } from '../utils/cn';

// ---- Logo (matches the launcher icon) ------------------------------------------------------

export const Logo: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 108 108" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="lg-bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#10233f" />
        <stop offset="1" stopColor="#070b14" />
      </linearGradient>
      <linearGradient id="lg-fg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#5eead4" />
        <stop offset="1" stopColor="#22d3ee" />
      </linearGradient>
    </defs>
    <rect width="108" height="108" rx="26" fill="url(#lg-bg)" />
    <circle cx="54" cy="54" r="30" fill="none" stroke="#1e3a5f" strokeWidth="5" />
    <path d="M24 54a30 30 0 0 1 30-30" fill="none" stroke="url(#lg-fg)" strokeWidth="6" strokeLinecap="round" />
    <path d="M84 54a30 30 0 0 1-30 30" fill="none" stroke="url(#lg-fg)" strokeWidth="6" strokeLinecap="round" />
    <path d="M30 56h13l5-12 8 24 6-16 4 4h12" fill="none" stroke="#f8fafc" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// ---- Arc gauge -----------------------------------------------------------------------------

export const ArcGauge: React.FC<{
  value: number;
  min?: number;
  max: number;
  label: string;
  unit: string;
  redline?: number;
  decimals?: number;
  dim?: boolean;
  size?: number;
  className?: string;
}> = ({ value, min = 0, max, label, unit, redline, decimals = 0, dim, size = 150, className }) => {
  const r = 52;
  const C = 2 * Math.PI * r;
  const L = (C * 240) / 360;
  const clamped = Math.max(min, Math.min(max, value));
  const frac = (clamped - min) / (max - min || 1);
  const hot = redline !== undefined && value >= redline;
  const color = hot ? '#f87171' : '#22d3ee';

  return (
    <div className={cn('flex flex-col items-center', className)} style={{ width: size }}>
      <svg viewBox="0 0 120 108" width={size} height={(size * 108) / 120} role="img" aria-label={`${label} ${value.toFixed(decimals)} ${unit}`}>
        <g transform="rotate(150 60 60)">
          <circle cx="60" cy="60" r={r} fill="none" stroke="#1e293b" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${L} ${C}`} />
          {redline !== undefined && (
            <circle
              cx="60" cy="60" r={r} fill="none" stroke="#7f1d1d" strokeWidth="9" strokeLinecap="round"
              strokeDasharray={`${L * (1 - (redline - min) / (max - min))} ${C}`}
              strokeDashoffset={-(L * ((redline - min) / (max - min)))}
            />
          )}
          <circle
            cx="60" cy="60" r={r} fill="none" stroke={dim ? '#334155' : color} strokeWidth="9" strokeLinecap="round"
            strokeDasharray={`${Math.max(0.01, L * frac)} ${C}`}
            style={{ transition: 'stroke-dasharray 0.25s ease-out, stroke 0.2s' }}
          />
        </g>
        <text x="60" y="62" textAnchor="middle" className="fill-white" style={{ fontSize: 26, fontWeight: 700, fontVariantNumeric: 'tabular-nums', opacity: dim ? 0.45 : 1 }}>
          {value.toFixed(decimals)}
        </text>
        <text x="60" y="78" textAnchor="middle" fill="#94a3b8" style={{ fontSize: 10 }}>{unit}</text>
      </svg>
      <div className="-mt-3 text-xs font-semibold uppercase tracking-wider text-slate-400">{label}</div>
    </div>
  );
};

// ---- Tile with a small bar, for live values -----------------------------------------------

export const ValueTile: React.FC<{
  label: string;
  value: string;
  unit: string;
  frac?: number;
  stale?: boolean;
  tone?: 'default' | 'warn' | 'bad';
  onClick?: () => void;
}> = ({ label, value, unit, frac, stale, tone = 'default', onClick }) => {
  const Tag: any = onClick ? 'button' : 'div';
  const bar = tone === 'bad' ? 'bg-red-400' : tone === 'warn' ? 'bg-amber-400' : 'bg-cyan-400';
  return (
    <Tag
      onClick={onClick}
      className={cn('rounded-2xl border border-slate-800 bg-slate-900/70 p-3 text-left min-w-0', onClick && 'active:bg-slate-800')}
    >
      <div className="text-xs font-medium text-slate-400 truncate">{label}</div>
      <div className="mt-1 flex items-baseline gap-1 min-w-0">
        <span className={cn('text-2xl font-bold tabular-nums truncate', stale ? 'text-slate-500' : 'text-white')}>{value}</span>
        <span className="text-xs text-slate-400 shrink-0">{unit}</span>
      </div>
      {frac !== undefined && (
        <div className="mt-2 h-1.5 rounded-full bg-slate-800 overflow-hidden">
          <div className={cn('h-full rounded-full transition-all duration-200', stale ? 'bg-slate-600' : bar)} style={{ width: `${Math.max(2, Math.min(100, frac * 100))}%` }} />
        </div>
      )}
    </Tag>
  );
};

// ---- Scrolling graph ----------------------------------------------------------------------

export interface GraphSeries {
  code: string;
  label: string;
  unit: string;
  color: string;
  min: number;
  max: number;
}

export const LiveGraph: React.FC<{
  series: GraphSeries[];
  history: { timestamp: number; values: Record<string, number> }[];
  paused: boolean;
  windowSec?: number;
  height?: number;
}> = ({ series, history, paused, windowSec = 30, height = 200 }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const frozen = useRef<typeof history | null>(null);

  useEffect(() => {
    if (paused) frozen.current = history.slice();
    else frozen.current = null;
  }, [paused]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // grid
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const y = (h * i) / 4;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }

      const data = pausedRef.current && frozen.current ? frozen.current : history;
      if (data.length < 2) {
        ctx.fillStyle = '#64748b';
        ctx.font = '13px sans-serif';
        ctx.fillText('Waiting for data...', 12, h / 2);
        return;
      }
      const end = data[data.length - 1].timestamp;
      const start = end - windowSec * 1000;
      const visible = data.filter(p => p.timestamp >= start);
      for (const s of series) {
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        let started = false;
        for (const p of visible) {
          const v = p.values[s.code];
          if (v === undefined) continue;
          const x = ((p.timestamp - start) / (windowSec * 1000)) * w;
          const y = h - ((Math.max(s.min, Math.min(s.max, v)) - s.min) / (s.max - s.min || 1)) * (h - 8) - 4;
          if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    };

    draw();
    const id = setInterval(draw, 200);
    return () => clearInterval(id);
  }, [series, history, windowSec]);

  return <canvas ref={ref} className="w-full rounded-xl bg-slate-950/60 border border-slate-800" style={{ height }} aria-label="Live sensor graph" />;
};
