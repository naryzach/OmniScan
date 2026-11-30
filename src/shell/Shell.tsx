import React, { useEffect } from 'react';
import { Home, AlertTriangle, Activity, ClipboardCheck, MoreHorizontal, CheckCircle2, Info, XCircle } from 'lucide-react';
import { cn } from '../utils/cn';
import { Logo } from '../ui/widgets';
import { ObdSnapshot, Toast, obd } from '../state/obdController';

export type TabId = 'home' | 'codes' | 'live' | 'monitors' | 'more';

const TABS: { id: TabId; label: string; icon: React.ReactNode }[] = [
  { id: 'home', label: 'Home', icon: <Home className="h-[22px] w-[22px]" /> },
  { id: 'codes', label: 'Codes', icon: <AlertTriangle className="h-[22px] w-[22px]" /> },
  { id: 'live', label: 'Live', icon: <Activity className="h-[22px] w-[22px]" /> },
  { id: 'monitors', label: 'Monitors', icon: <ClipboardCheck className="h-[22px] w-[22px]" /> },
  { id: 'more', label: 'More', icon: <MoreHorizontal className="h-[22px] w-[22px]" /> },
];

export const BottomNav: React.FC<{ active: TabId; onChange: (t: TabId) => void; codeCount: number }> = ({ active, onChange, codeCount }) => (
  <nav className="fixed bottom-0 inset-x-0 z-30 border-t border-slate-800 bg-[#0a0f19]/95 backdrop-blur pb-safe" aria-label="Main">
    <div className="mx-auto flex max-w-3xl">
      {TABS.map(t => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          aria-current={active === t.id ? 'page' : undefined}
          className={cn('relative flex h-16 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors', active === t.id ? 'text-cyan-300' : 'text-slate-400')}
        >
          <span className={cn('relative flex h-7 w-12 items-center justify-center rounded-full transition-colors', active === t.id && 'bg-cyan-500/15')}>
            {t.icon}
            {t.id === 'codes' && codeCount > 0 && (
              <span className="absolute -top-0.5 right-1 min-w-[18px] rounded-full bg-red-500 px-1 text-center text-[10px] font-bold leading-[18px] text-white">{codeCount}</span>
            )}
          </span>
          {t.label}
        </button>
      ))}
    </div>
  </nav>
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

export const TopBar: React.FC<{ snapshot: ObdSnapshot; onOpenConnection: () => void }> = ({ snapshot, onOpenConnection }) => {
  const c = connectionLabel(snapshot);
  const dot = { off: 'bg-slate-500', busy: 'bg-amber-400 animate-pulse', warn: 'bg-amber-400', ok: 'bg-emerald-400' }[c.tone];
  const v = snapshot.vehicle;
  const vehicleName = [v.year, v.make, v.model].filter(Boolean).join(' ');
  return (
    <header className="sticky top-0 z-30 border-b border-slate-800 bg-[#0a0f19]/95 backdrop-blur pt-safe">
      <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4">
        <Logo className="h-8 w-8 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="text-[17px] font-bold leading-5 text-white">OmniScan</div>
          {vehicleName && snapshot.link === 'ready' && <div className="truncate text-xs text-slate-400">{vehicleName}</div>}
        </div>
        <button
          onClick={onOpenConnection}
          className="flex h-9 shrink-0 items-center gap-2 rounded-full border border-slate-700 bg-slate-800/80 pl-3 pr-3.5 text-sm font-semibold text-slate-100 active:bg-slate-700"
          aria-label={`Connection: ${c.text}. Tap for details`}
        >
          <span className={cn('h-2.5 w-2.5 rounded-full', dot, c.tone === 'ok' && snapshot.vehicleState === 'running' && 'pulse-ring')} />
          {c.text}
        </button>
      </div>
    </header>
  );
};

export const ToastHost: React.FC<{ toast: Toast | null }> = ({ toast }) => {
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => obd.dismissToast(), toast.kind === 'error' ? 7000 : 4500);
    return () => clearTimeout(id);
  }, [toast?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!toast) return null;
  const style = {
    info: 'border-cyan-500/40 bg-[#0c2230] text-cyan-100',
    success: 'border-emerald-500/40 bg-[#0b2a22] text-emerald-100',
    warning: 'border-amber-500/40 bg-[#2b2210] text-amber-100',
    error: 'border-red-500/40 bg-[#2c1216] text-red-100',
  }[toast.kind];
  const icon = toast.kind === 'success' ? <CheckCircle2 className="h-5 w-5 shrink-0" /> : toast.kind === 'error' ? <XCircle className="h-5 w-5 shrink-0" /> : toast.kind === 'warning' ? <AlertTriangle className="h-5 w-5 shrink-0" /> : <Info className="h-5 w-5 shrink-0" />;
  return (
    <div className="pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-4" style={{ top: 'calc(var(--sat) + 64px)' }}>
      <button
        onClick={() => obd.dismissToast()}
        role="status"
        className={cn('animate-fade-in pointer-events-auto flex max-w-md items-start gap-3 rounded-2xl border px-4 py-3 text-left text-sm font-medium shadow-2xl', style)}
      >
        {icon}
        <span>{toast.text}</span>
      </button>
    </div>
  );
};
