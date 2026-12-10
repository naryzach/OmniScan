import React, { useEffect } from 'react';
import { Car, AlertTriangle, Activity, History, Gauge, CheckCircle2, Info, XCircle, Moon, Unplug, Loader2 } from 'lucide-react';
import { cn } from '../utils/cn';
import { ObdSnapshot, Toast, obd } from '../state/obdController';

export type TabId = 'car' | 'codes' | 'drive' | 'data' | 'history';

const SIDE_TABS: Record<'car' | 'codes' | 'data' | 'history', { label: string; icon: React.ReactNode }> = {
  car: { label: 'Car', icon: <Car className="h-6 w-6" /> },
  codes: { label: 'Codes', icon: <AlertTriangle className="h-6 w-6" /> },
  data: { label: 'Data', icon: <Activity className="h-6 w-6" /> },
  history: { label: 'History', icon: <History className="h-6 w-6" /> },
};

/** Two tabs, the raised Drive button, two more tabs. */
export const BottomNav: React.FC<{ active: TabId; onChange: (t: TabId) => void; codeCount: number; quiet?: boolean }> = ({ active, onChange, codeCount, quiet }) => {
  const item = (id: keyof typeof SIDE_TABS) => (
    <button
      key={id}
      onClick={() => onChange(id)}
      aria-current={active === id ? 'page' : undefined}
      className={cn('flex h-full flex-col items-center justify-center gap-1 text-xs font-semibold', active === id ? 'text-accent' : 'text-sub')}
    >
      <span className="relative">
        {SIDE_TABS[id].icon}
        {id === 'codes' && codeCount > 0 && (
          <span className="absolute -right-2.5 -top-1 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-[18px] text-white">{codeCount}</span>
        )}
      </span>
      {SIDE_TABS[id].label}
    </button>
  );
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-safe" aria-label="Main">
      <div className="relative mx-auto grid max-w-3xl grid-cols-[1fr_1fr_84px_1fr_1fr]" style={{ height: 'var(--nav-h)' }}>
        {item('car')}
        {item('codes')}
        <span />
        {item('data')}
        {item('history')}
        <button
          onClick={() => onChange('drive')}
          aria-label="Drive"
          aria-current={active === 'drive' ? 'page' : undefined}
          // gray while nothing is coming from the car
          className={cn('absolute -top-6 left-1/2 flex h-[66px] w-[66px] -translate-x-1/2 items-center justify-center rounded-full border-[6px] border-surface shadow-lg shadow-black/20', quiet ? 'bg-faint text-white' : 'bg-accent text-onaccent active:bg-accent/80')}
        >
          {/* Gauge arc center sits at y=14 in its 24x24 viewBox (2/24 = 8.33% below center) */}
          <Gauge className="h-7 w-7 -translate-y-[8.33%]" />
        </button>
        <span aria-hidden="true" className={cn('pointer-events-none absolute bottom-[9px] left-1/2 -translate-x-1/2 text-xs font-bold', active === 'drive' ? 'text-accent' : 'text-sub')}>
          Drive
        </span>
      </div>
    </nav>
  );
};

/** The title line each tab starts with. */
export const ScreenHeader: React.FC<{ title: string; subtitle?: React.ReactNode; action?: React.ReactNode }> = ({ title, subtitle, action }) => (
  <div className="flex items-start justify-between gap-3 px-1 pt-3">
    <div className="min-w-0 flex-1">
      <h1 className="line-clamp-2 text-2xl font-semibold leading-8 text-ink">{title}</h1>
      {subtitle && <div className="text-sm text-sub">{subtitle}</div>}
    </div>
    {action}
  </div>
);

export function connectionLabel(s: ObdSnapshot): { text: string; tone: 'off' | 'busy' | 'warn' | 'ok' } {
  if (s.link === 'connecting') return { text: 'Connecting…', tone: 'busy' };
  if (s.link === 'reconnecting') return { text: 'Reconnecting…', tone: 'warn' };
  if (s.link !== 'ready') return { text: 'Not connected', tone: 'off' };
  switch (s.vehicleState) {
    case 'running': return { text: 'Engine running', tone: 'ok' };
    case 'ignition_on': return { text: 'Ignition on', tone: 'ok' };
    case 'asleep': return { text: 'Car is off', tone: 'warn' };
    default: return { text: 'Looking for car…', tone: 'busy' };
  }
}

/** Whether readings are coming in, and if not, why. */
export type Liveness = 'live' | 'off' | 'waiting' | 'none';

export function liveness(s: ObdSnapshot): Liveness {
  if (s.link === 'ready') return s.vehicleState === 'running' || s.vehicleState === 'ignition_on' ? 'live' : s.vehicleState === 'asleep' ? 'off' : 'waiting';
  return s.link === 'connecting' || s.link === 'reconnecting' ? 'waiting' : 'none';
}

/** Said at the top of a screen that would otherwise look live. Nothing while readings are coming in. */
export const NoReadings: React.FC<{ s: ObdSnapshot; off?: string; action?: React.ReactNode }> = ({ s, off, action }) => {
  const state = liveness(s);
  if (state === 'live') return null;
  const volts = s.link === 'ready' && s.telemetry.batteryVoltage > 0 ? `Battery ${s.telemetry.batteryVoltage.toFixed(1)} V. ` : '';
  const [icon, title, text] =
    state === 'off' ? [<Moon key="i" className="h-6 w-6" />, 'Car is off', `${volts}${off ?? 'Readings return when you turn the key.'}`]
      : state === 'waiting' ? [<Loader2 key="i" className="h-6 w-6 animate-spin" />, s.link === 'reconnecting' ? 'Reconnecting…' : s.link === 'connecting' ? 'Connecting…' : 'Looking for the car…', 'No readings yet.']
        : [<Unplug key="i" className="h-6 w-6" />, 'Not connected', 'Connect to see live readings.'];
  return (
    <div role="status" className="flex items-center gap-3 rounded-2xl border-2 border-dashed border-line px-4 py-3">
      <span className="shrink-0 text-sub">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold text-ink">{title}</span>
        <span className="block text-sm leading-snug text-sub">{text}</span>
      </span>
      {action}
    </div>
  );
};

export const StatusDot: React.FC<{ tone: 'off' | 'busy' | 'warn' | 'ok' }> = ({ tone }) => (
  <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', { off: 'bg-faint', busy: 'animate-pulse bg-warn', warn: 'bg-warn', ok: 'bg-ok' }[tone])} />
);

export const ToastHost: React.FC<{ toast: Toast | null }> = ({ toast }) => {
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => obd.dismissToast(), toast.kind === 'error' ? 7000 : 4500);
    return () => clearTimeout(id);
  }, [toast?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!toast) return null;
  const icon = toast.kind === 'success' ? <CheckCircle2 className="h-5 w-5 shrink-0 text-ok" />
    : toast.kind === 'error' ? <XCircle className="h-5 w-5 shrink-0 text-bad" />
    : toast.kind === 'warning' ? <AlertTriangle className="h-5 w-5 shrink-0 text-warn" />
    : <Info className="h-5 w-5 shrink-0 text-accent" />;
  return (
    <div className="pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-4" style={{ top: 'calc(var(--sat) + 8px)' }}>
      <button
        onClick={() => obd.dismissToast()}
        role="status"
        className="animate-fade-in pointer-events-auto flex max-w-md items-start gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-left text-sm font-medium text-ink shadow-xl shadow-black/20"
      >
        {icon}
        <span>{toast.text}</span>
      </button>
    </div>
  );
};
