import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, ChevronDown } from 'lucide-react';
import { cn } from '../utils/cn';
import { pushBackHandler } from './backStack';

// ---- Card ---------------------------------------------------------------------------------

type Tone = 'default' | 'ok' | 'warn' | 'bad' | 'info';

const TONE_BG: Record<Tone, string> = {
  default: 'bg-surface',
  ok: 'bg-ok/10',
  warn: 'bg-warn/10',
  bad: 'bg-bad/10',
  info: 'bg-accent/10',
};

export const Card: React.FC<React.HTMLAttributes<HTMLDivElement> & { tone?: Tone }> = ({ tone = 'default', className, ...rest }) => (
  <div className={cn('rounded-2xl p-4', TONE_BG[tone], className)} {...rest} />
);

export const SectionTitle: React.FC<{ children: React.ReactNode; action?: React.ReactNode; className?: string }> = ({ children, action, className }) => (
  <div className={cn('flex items-center justify-between gap-3 px-1 mb-2', className)}>
    <h2 className="text-sm font-semibold text-sub">{children}</h2>
    {action}
  </div>
);

// ---- Button -------------------------------------------------------------------------------

const BTN: Record<string, string> = {
  primary: 'bg-accent text-onaccent active:bg-accent/80',
  secondary: 'bg-surface2 text-ink active:bg-line',
  ghost: 'text-accent active:bg-accent/10',
  danger: 'bg-bad/10 text-bad active:bg-bad/20',
  solidDanger: 'bg-red-600 text-white active:bg-red-700',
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
    className={cn('h-10 w-10 inline-flex items-center justify-center rounded-xl text-ink2 active:bg-surface2 transition-colors', className)}
    {...rest}
  >
    {children}
  </button>
);

// ---- Chip ---------------------------------------------------------------------------------

const CHIP: Record<Tone, string> = {
  default: 'bg-surface2 text-ink2',
  ok: 'bg-ok/10 text-ok',
  warn: 'bg-warn/10 text-warn',
  bad: 'bg-bad/10 text-bad',
  info: 'bg-accent/10 text-accent',
};

export const Chip: React.FC<{ tone?: Tone; children: React.ReactNode; className?: string; icon?: React.ReactNode }> = ({ tone = 'default', children, className, icon }) => (
  <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap', CHIP[tone], className)}>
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
    <div role="tablist" className={cn('flex', className)}>
      {options.map(o => (
        <button
          key={o.id}
          role="tab"
          aria-selected={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            'flex-1 min-w-0 h-11 text-[15px] font-semibold transition-colors inline-flex items-center justify-center gap-1 px-1 border-b-[3px]',
            value === o.id ? 'border-accent text-accent' : 'border-line text-sub'
          )}
        >
          <span className="truncate">{o.label}</span>
          {o.badge !== undefined && o.badge !== 0 && (
            <span className={cn('rounded-full px-1.5 text-[10px] leading-4', value === o.id ? 'bg-accent text-onaccent' : 'bg-surface2 text-sub')}>{o.badge}</span>
          )}
        </button>
      ))}
    </div>
  );
}

// ---- Dropdown -----------------------------------------------------------------------------

/** One choice from a list: takes one line however many options there are. */
export function Dropdown<T extends string>({ label, value, onChange, options, className }: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string }[];
  className?: string;
}) {
  return (
    <div className={cn('relative min-w-0', className)}>
      <select
        aria-label={label}
        value={value}
        onChange={e => onChange(e.target.value as T)}
        className="h-11 w-full appearance-none truncate rounded-xl border border-line bg-surface pl-3.5 pr-10 text-[15px] font-semibold text-ink focus:border-accent focus:outline-none"
      >
        {options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-sub" />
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
    className={cn('relative h-7 w-12 shrink-0 rounded-full transition-colors', checked ? 'bg-accent' : 'bg-faint')}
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
        onClick && 'active:bg-surface2 transition-colors',
        tone === 'bad' && 'text-bad'
      )}
    >
      {icon && <span className="shrink-0 text-accent">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="text-base leading-snug text-ink line-clamp-2">{title}</span>
        {subtitle && <span className="text-[13px] leading-snug text-sub line-clamp-2">{subtitle}</span>}
      </span>
      {right}
    </Tag>
  );
};

export const ListGroup: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <div className={cn('rounded-2xl bg-surface divide-y divide-line overflow-hidden', className)}>{children}</div>
);

export const Stat: React.FC<{ label: string; value: React.ReactNode; unit?: string; tone?: Tone; sub?: string; className?: string }> = ({ label, value, unit, tone = 'default', sub, className }) => {
  const valLen = typeof value === 'string' || typeof value === 'number' ? String(value).length : 0;
  const valueSize = valLen >= 4 ? 'text-lg sm:text-xl' : 'text-xl sm:text-2xl';
  return (
    <div className={cn('rounded-2xl border-2 px-2.5 py-2 sm:p-3 min-w-0', TONE_BG[tone], tone === 'bad' ? 'border-bad/70' : tone === 'warn' ? 'border-warn/70' : 'border-transparent', className)}>
      <div className="text-xs font-medium text-sub truncate">{label}</div>
      <div className="mt-1 flex items-baseline gap-1 min-w-0">
        <span className={cn(valueSize, 'font-semibold tabular-nums leading-tight whitespace-nowrap', tone === 'bad' ? 'text-bad' : tone === 'warn' ? 'text-warn' : 'text-ink')}>{value}</span>
        {unit && <span className="text-[11px] sm:text-xs text-sub shrink-0">{unit}</span>}
      </div>
      {sub && <div className="mt-0.5 text-xs text-sub truncate">{sub}</div>}
    </div>
  );
};

export const EmptyState: React.FC<{ icon: React.ReactNode; title: string; text?: string; action?: React.ReactNode }> = ({ icon, title, text, action }) => (
  <div className="flex flex-col items-center text-center px-6 py-10 gap-3">
    <div className="h-14 w-14 rounded-2xl bg-surface2 flex items-center justify-center text-sub">{icon}</div>
    <div className="text-base font-semibold text-ink">{title}</div>
    {text && <p className="text-sm text-sub max-w-xs">{text}</p>}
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
  /** one button beside the close button */
  action?: React.ReactNode;
}> = ({ title, subtitle, onClose, children, footer, tall, action }) => {
  const closeRef = React.useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => pushBackHandler(() => closeRef.current()), []);

  const rootRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // only the top-most sheet answers Escape
      const open = document.querySelectorAll('[data-sheet]');
      if (e.key === 'Escape' && open[open.length - 1] === rootRef.current) closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    acquireBodyScrollLock();
    return () => {
      window.removeEventListener('keydown', onKey);
      releaseBodyScrollLock();
    };
  }, []);

  // Rendered into <body>: inside a screen, an animated (transformed) parent would otherwise become the
  // reference box for "fixed", leaving the sheet floating over part of the page.
  return createPortal(
    <div ref={rootRef} data-sheet className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/70" onClick={onClose} />
      <div
        className={cn(
          'animate-sheet relative flex w-full flex-col bg-bg shadow-2xl',
          'rounded-t-3xl sm:rounded-3xl sm:max-w-2xl',
          tall ? 'h-[92%] sm:h-[85%]' : 'max-h-[92%] sm:max-h-[85%]'
        )}
        style={{ paddingTop: 0 }}
      >
        <div className="flex items-start justify-between gap-3 px-4 pt-3 pb-2 shrink-0">
          <div className="min-w-0 pt-1">
            <div className="mx-auto sm:hidden absolute left-1/2 -translate-x-1/2 top-1.5 h-1 w-10 rounded-full bg-line" />
            <h2 className="line-clamp-2 text-xl font-semibold leading-snug text-ink">{title}</h2>
            {subtitle && <p className="text-sm text-sub line-clamp-2">{subtitle}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {action}
            <IconButton label="Close" onClick={onClose}><X className="h-5 w-5" /></IconButton>
          </div>
        </div>
        <div
          className="flex-1 overflow-y-auto px-4 pb-4 min-h-0"
          style={{ overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch' }}
        >
          {children}
        </div>
        {footer && <div className="shrink-0 border-t border-line px-4 pt-3 pb-safe pb-3 bg-surface sm:rounded-b-3xl">{footer}</div>}
        {!footer && <div className="pb-safe" />}
      </div>
    </div>,
    document.body
  );
};

export const Spinner: React.FC<{ className?: string }> = ({ className }) => <Loader2 className={cn('h-5 w-5 animate-spin text-accent', className)} />;

/** Color for a value that has not been refreshed recently. */
export function staleClass(ageMs: number | undefined): string {
  if (ageMs === undefined) return 'text-faint';
  return ageMs > 8000 ? 'text-sub' : 'text-ink';
}
