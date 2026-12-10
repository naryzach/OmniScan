import React, { useEffect, useRef } from 'react';
import { themeColor } from './theme';
import type { LimitLine } from '../services/report/gaugeScale';
import type { ChartLimitStyle } from './feel';

// ---- Scrolling graph ----------------------------------------------------------------------

export interface GraphSeries {
  code: string;
  label: string;
  unit: string;
  color: string;
  min: number;
  max: number;
  /** Optional threshold lines to draw when enabled for this sensor */
  limits?: LimitLine[];
}

/** Line colors that stay readable on both the light and the dark background. */
export const SERIES_COLORS = ['#0284c7', '#d97706', '#059669', '#db2777', '#7c3aed', '#ea580c'];

export const LiveGraph: React.FC<{
  series: GraphSeries[];
  history: { timestamp: number; values: Record<string, number> }[];
  paused: boolean;
  windowSec?: number;
  height?: number | string;
  /** times of marks to flag */
  markers?: number[];
  limitStyle?: ChartLimitStyle;
}> = ({ series, history, paused, windowSec = 30, height = 200, markers = [], limitStyle = 'warn' }) => {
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
      ctx.strokeStyle = themeColor('line');
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const y = (h * i) / 4;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }

      // Optional threshold limit lines (moderate = dashed, high = dotted)
      for (const s of series) {
        if (!s.limits || s.limits.length === 0) continue;
        for (const lim of s.limits) {
          if (lim.value <= s.min || lim.value >= s.max) continue;
          const y = h - ((lim.value - s.min) / (s.max - s.min || 1)) * (h - 8) - 4;
          const stroke = limitStyle === 'series'
            ? s.color
            : lim.level === 'alert' ? '#f97316' : '#eab308';
          ctx.save();
          ctx.strokeStyle = stroke;
          ctx.globalAlpha = lim.level === 'alert' ? 0.9 : 0.78;
          ctx.lineWidth = lim.level === 'alert' ? 1.8 : 1.4;
          ctx.setLineDash(lim.level === 'alert' ? [2, 3] : [6, 4]);
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = stroke;
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'right';
          const lbl = `${Number.isInteger(lim.value) ? lim.value : lim.value.toFixed(1)}${s.unit === '°F' ? '°' : s.unit === '%' ? '%' : s.unit ? ` ${s.unit}` : ''}`;
          ctx.fillText(lbl, w - 4, y > 14 ? y - 3 : y + 11);
          ctx.restore();
        }
      }

      const data = pausedRef.current && frozen.current ? frozen.current : history;
      if (data.length < 2) {
        ctx.fillStyle = themeColor('sub');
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
      for (const at of markers) {
        if (at < start || at > end) continue;
        const x = ((at - start) / (windowSec * 1000)) * w;
        ctx.strokeStyle = themeColor('warn');
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
        ctx.fillStyle = themeColor('warn');
        ctx.beginPath(); ctx.moveTo(x, 2); ctx.lineTo(x + 12, 8); ctx.lineTo(x, 14); ctx.fill();
      }
    };

    draw();
    const id = setInterval(draw, 200);
    return () => clearInterval(id);
  }, [series, history, windowSec, markers, limitStyle]);

  return <canvas ref={ref} className="w-full rounded-2xl bg-surface" style={{ height }} aria-label="Live sensor graph" />;
};
