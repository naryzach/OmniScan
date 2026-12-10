import React from 'react';
import { gaugeFraction, GaugeScale } from '../services/report/gaugeScale';
import { cn } from '../utils/cn';

// brighter than the theme's text colors, so the zones read at a glance on light and dark
const ZONE = { warn: '#eaa800', alert: '#d92d20' };
const R = 86;

/** A point on the half circle: 0 is the left end, 1 the right. */
function point(fraction: number, radius = R): [number, number] {
  const angle = Math.PI * (1 - fraction);
  return [100 + radius * Math.cos(angle), 100 - radius * Math.sin(angle)];
}

function arc(from: number, to: number): string {
  const [x1, y1] = point(from);
  const [x2, y2] = point(to);
  return `M${x1.toFixed(2)} ${y1.toFixed(2)}A${R} ${R} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

/** Half-circle dial: colored zones, a pointer at the value and the number in the middle. */
export const Gauge: React.FC<{
  scale: GaugeScale;
  value: number | undefined;
  text: string;
  colorClass: string;
  label: string;
  className?: string;
  style?: React.CSSProperties;
}> = ({ scale, value, text, colorClass, label, className, style }) => {
  const at = value === undefined ? null : gaugeFraction(value, scale);
  const [px1, py1] = point(at ?? 0, 66);
  const [px2, py2] = point(at ?? 0, 96);
  return (
    <svg viewBox="0 0 200 114" className={cn('max-w-full', className)} style={style} role="img" aria-label={`${label}: ${text}`}>
      <path d={arc(0, 1)} fill="none" stroke="rgb(var(--c-line))" strokeWidth="14" />
      {scale.zones.map(z => {
        const from = gaugeFraction(z.from, scale);
        const to = gaugeFraction(z.to, scale);
        return to > from ? <path key={`${z.from}-${z.to}`} data-zone={z.level} d={arc(from, to)} fill="none" stroke={ZONE[z.level]} strokeWidth="14" /> : null;
      })}
      {at !== null && <line x1={px1} y1={py1} x2={px2} y2={py2} stroke="rgb(var(--c-ink))" strokeWidth="5" strokeLinecap="round" />}
      <text x="100" y="98" textAnchor="middle" className={cn('fill-current font-semibold tabular-nums', colorClass)} style={{ fontSize: text.length > 4 ? 30 : 42 }}>{text}</text>
      <text x="14" y="113" textAnchor="middle" className="fill-sub" style={{ fontSize: 10 }}>{scale.min}</text>
      <text x="186" y="113" textAnchor="middle" className="fill-sub" style={{ fontSize: 10 }}>{scale.max}</text>
    </svg>
  );
};
