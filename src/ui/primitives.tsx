import React, { useEffect } from 'react';
import { X, Loader2 } from 'lucide-react';
import { cn } from '../utils/cn';
import { pushBackHandler } from './backStack';

// ---- Card ---------------------------------------------------------------------------------

type Tone = 'default' | 'ok' | 'warn' | 'bad' | 'info';

const TONE_BORDER: Record<Tone, string> = {
  default: 'border-slate-800',
  ok: 'border-emerald-500/30',
  warn: 'border-amber-500/30',
  bad: 'border-red-500/35',
  info: 'border-cyan-500/30',
};
const TONE_BG: Record<Tone, string> = {
  default: 'bg-slate-900/70',
  ok: 'bg-emerald-500/[0.06]',
  warn: 'bg-amber-500/[0.06]',
  bad: 'bg-red-500/[0.07]',
  info: 'bg-cyan-500/[0.06]',
};

export const Card: React.FC<React.HTMLAttributes<HTMLDivElement> & { tone?: Tone }> = ({ tone = 'default', className, ...rest }) => (
  <div className={cn('rounded-2xl border p-4', TONE_BORDER[tone], TONE_BG[tone], className)} {...rest} />
);

export const SectionTitle: React.FC<{ children: React.ReactNode; action?: React.ReactNode; className?: string }> = ({ children, action, className }) => (
  <div className={cn('flex items-center justify-between gap-3 px-1 mb-2', className)}>
    <h2 className="text-[13px] font-semibold uppercase tracking-wider text-slate-400">{children}</h2>
    {action}
  </div>
);

// ---- Button -------------------------------------------------------------------------------

const BTN: Record<string, string> = {
  primary: 'bg-cyan-500 text-slate-950 hover:bg-cyan-400 active:bg-cyan-600 shadow-lg shadow-cyan-500/20',
  secondary: 'bg-slate-800 text-slate-100 hover:bg-slate-700 active:bg-slate-900 border border-slate-700',
  ghost: 'text-cyan-300 hover:bg-cyan-500/10 active:bg-cyan-500/20',
  danger: 'bg-red-500/15 text-red-300 border border-red-500/40 hover:bg-red-500/25 active:bg-red-500/30',
  solidDanger: 'bg-red-500 text-white hover:bg-red-400 active:bg-red-600',
};

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof BTN;
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: React.ReactNode;
  block?: boolean;
}

export const Button: React.FC<ButtonProps> = ({ variant = 'secondary', size = 'md', loading, icon, block, className, children, disabled, ...rest }) => (
  <button
    disabled={disabled || loading}
    className={cn(
      'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors',
      'disabled:opacity-50 disabled:pointer-events-none',
      size === 'sm' && 'h-9 px-3 text-sm',
      size === 'md' && 'h-11 px-4 text-[15px]',
      size === 'lg' && 'h-12 px-5 text-base',
      block && 'w-full',
      BTN[variant],
      className
    )}
    {...rest}
  >
    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
    {children}
  </button>
);

export const IconButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }> = ({ label, className, children, ...rest }) => (
  <button
    aria-label={label}
    title={label}
    className={cn('h-10 w-10 inline-flex items-center justify-center rounded-xl text-slate-300 hover:bg-slate-800 active:bg-slate-700 transition-colors', className)}
    {...rest}
  >
    {children}
  </button>
);

// ---- Chip ---------------------------------------------------------------------------------

const CHIP: Record<Tone, string> = {
  default: 'bg-slate-800 text-slate-300 border-slate-700',
  ok: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  warn: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  bad: 'bg-red-500/15 text-red-300 border-red-500/30',
  info: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
};

export const Chip: React.FC<{ tone?: Tone; children: React.ReactNode; className?: string; icon?: React.ReactNode }> = ({ tone = 'default', children, className, icon }) => (
  <span className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap', CHIP[tone], className)}>
    {icon}
    {children}
  </span>
);

// ---- Segmented control --------------------------------------------------------------------

export function Segmented<T extends string>({ value, onChange, options, className }: {
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string; badge?: number | string }[];
  className?: string;
}) {
  return (
    <div role="tablist" className={cn('flex gap-1 rounded-xl bg-slate-900 border border-slate-800 p-1', className)}>
      {options.map(o => (
        <button
          key={o.id}
          role="tab"
          aria-selected={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            'flex-1 min-w-0 h-9 rounded-lg text-[13px] font-semibold transition-colors inline-flex items-center justify-center gap-1 px-1',
            value === o.id ? 'bg-slate-700 text-white shadow' : 'text-slate-400 hover:text-slate-200'
          )}
        >
          <span className="truncate">{o.label}</span>
          {o.badge !== undefined && o.badge !== 0 && (
            <span className={cn('rounded-full px-1.5 text-[10px] leading-4', value === o.id ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 text-slate-300')}>{o.badge}</span>
          )}
        </button>
      ))}
    </div>
  );
}

// ---- Switch -------------------------------------------------------------------------------

export const Switch: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string }> = ({ checked, onChange, label }) => (
  <button
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={cn('relative h-7 w-12 shrink-0 rounded-full transition-colors', checked ? 'bg-cyan-500' : 'bg-slate-700')}
  >
    <span className={cn('absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform', checked && 'translate-x-5')} />
  </button>
);

// ---- Rows & stats -------------------------------------------------------------------------

export const ListRow: React.FC<{
  icon?: React.ReactNode;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onClick?: () => void;
  tone?: Tone;
}> = ({ icon, title, subtitle, right, onClick, tone = 'default' }) => {
  const Tag: any = onClick ? 'button' : 'div';
  return (
    <Tag
      onClick={onClick}
      className={cn(
        'w-full flex items-center gap-3 px-4 py-3 text-left',
        onClick && 'hover:bg-slate-800/60 active:bg-slate-800 transition-colors',
        tone === 'bad' && 'text-red-200'
      )}
    >
      {icon && <span className="shrink-0 text-cyan-300">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-medium text-slate-100 truncate">{title}</span>
        {subtitle && <span className="block text-[13px] text-slate-400 truncate">{subtitle}</span>}
      </span>
      {right}
    </Tag>
  );
};

export const ListGroup: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <div className={cn('rounded-2xl border border-slate-800 bg-slate-900/70 divide-y divide-slate-800 overflow-hidden', className)}>{children}</div>
);

export const Stat: React.FC<{ label: string; value: React.ReactNode; unit?: string; tone?: Tone; sub?: string; className?: string }> = ({ label, value, unit, tone = 'default', sub, className }) => {
  const valLen = typeof value === 'string' || typeof value === 'number' ? String(value).length : 0;
  const valueSize = valLen >= 4 ? 'text-lg sm:text-xl' : 'text-xl sm:text-2xl';
  return (
    <div className={cn('rounded-2xl border px-2.5 py-2.5 sm:p-3 min-w-0', TONE_BORDER[tone], TONE_BG[tone], className)}>
      <div className="text-xs font-medium text-slate-400 truncate">{label}</div>
      <div className="mt-1 flex items-baseline gap-1 min-w-0">
        <span className={cn(valueSize, 'font-bold tabular-nums leading-tight text-white whitespace-nowrap')}>{value}</span>
        {unit && <span className="text-[11px] sm:text-xs text-slate-400 shrink-0">{unit}</span>}
      </div>
      {sub && <div className="mt-0.5 text-xs text-slate-400 truncate">{sub}</div>}
    </div>
  );
};

export const EmptyState: React.FC<{ icon: React.ReactNode; title: string; text?: string; action?: React.ReactNode }> = ({ icon, title, text, action }) => (
  <div className="flex flex-col items-center text-center px-6 py-10 gap-3">
    <div className="h-14 w-14 rounded-2xl bg-slate-800/80 flex items-center justify-center text-slate-400">{icon}</div>
    <div className="text-base font-semibold text-slate-100">{title}</div>
    {text && <p className="text-sm text-slate-400 max-w-xs">{text}</p>}
    {action}
  </div>
);

// ---- Sheet (bottom sheet on phones, centered dialog on wide screens) -----------------------

let activeSheetCount = 0;
let originalBodyOverflow: string | null = null;

export function acquireBodyScrollLock(): void {
  if (typeof document === 'undefined') return;
  if (activeSheetCount === 0) {
    originalBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  activeSheetCount++;
}

export function releaseBodyScrollLock(): void {
  if (typeof document === 'undefined') return;
  activeSheetCount = Math.max(0, activeSheetCount - 1);
  if (activeSheetCount === 0) {
    document.body.style.overflow = originalBodyOverflow ?? '';
    originalBodyOverflow = null;
  } else {
    // Failsafe: if all dialog elements have unmounted from DOM, force restore
    setTimeout(() => {
      if (typeof document !== 'undefined' && document.querySelectorAll('[role="dialog"]').length === 0) {
        activeSheetCount = 0;
        document.body.style.overflow = '';
        originalBodyOverflow = null;
      }
    }, 50);
  }
}

export const Sheet: React.FC<{
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  tall?: boolean;
}> = ({ title, subtitle, onClose, children, footer, tall }) => {
  const closeRef = React.useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => pushBackHandler(() => closeRef.current()), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    acquireBodyScrollLock();
    return () => {
      window.removeEventListener('keydown', onKey);
      releaseBodyScrollLock();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/70" onClick={onClose} />
      <div
        className={cn(
          'animate-sheet relative flex w-full flex-col bg-[#0d1320] border border-slate-800 shadow-2xl',
          'rounded-t-3xl sm:rounded-3xl sm:max-w-2xl',
          tall ? 'h-[92%] sm:h-[85%]' : 'max-h-[92%] sm:max-h-[85%]'
        )}
        style={{ paddingTop: 0 }}
      >
        <div className="flex items-start justify-between gap-3 px-4 pt-3 pb-2 shrink-0">
          <div className="min-w-0 pt-1">
            <div className="mx-auto sm:hidden absolute left-1/2 -translate-x-1/2 top-1.5 h-1 w-10 rounded-full bg-slate-700" />
            <h2 className="text-lg font-bold text-white truncate">{title}</h2>
            {subtitle && <p className="text-sm text-slate-400 truncate">{subtitle}</p>}
          </div>
          <IconButton label="Close" onClick={onClose}><X className="h-5 w-5" /></IconButton>
        </div>
        <div
          className="flex-1 overflow-y-auto px-4 pb-4 min-h-0"
          style={{ overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch' }}
        >
          {children}
        </div>
        {footer && <div className="shrink-0 border-t border-slate-800 px-4 pt-3 pb-safe pb-3 bg-[#0d1320] rounded-b-3xl">{footer}</div>}
        {!footer && <div className="pb-safe" />}
      </div>
    </div>
  );
};

export const Spinner: React.FC<{ className?: string }> = ({ className }) => <Loader2 className={cn('h-5 w-5 animate-spin text-cyan-300', className)} />;

/** Colour for a value that has not been refreshed recently. */
export function staleClass(ageMs: number | undefined): string {
  if (ageMs === undefined) return 'text-slate-600';
  return ageMs > 8000 ? 'text-slate-500' : 'text-white';
}
