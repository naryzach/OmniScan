import React from 'react';
import { ChevronRight } from 'lucide-react';
import { DTC } from '../types/obd';
import { Chip } from '../ui/primitives';
import { SEVERITY_LABEL } from '../ui/format';
import { cn } from '../utils/cn';

const SEV_TONE = { critical: 'bad', moderate: 'warn', minor: 'info' } as const;
const TYPE_LABEL = { confirmed: 'Stored', pending: 'Pending', permanent: 'Permanent' } as const;

export const DtcRow: React.FC<{ dtc: DTC; onClick: () => void }> = ({ dtc, onClick }) => (
  <button
    onClick={onClick}
    className="flex w-full items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-3 text-left active:bg-slate-800"
  >
    <span
      className={cn(
        'shrink-0 rounded-lg border px-2.5 py-1.5 font-mono text-[15px] font-bold tracking-wide',
        dtc.severity === 'critical' ? 'border-red-500/40 bg-red-500/10 text-red-200' : dtc.severity === 'moderate' ? 'border-amber-500/40 bg-amber-500/10 text-amber-200' : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
      )}
    >
      {dtc.code}
    </span>
    <span className="min-w-0 flex-1">
      <span className="block text-[15px] font-semibold leading-snug text-slate-100">{dtc.description}</span>
      <span className="mt-1 flex flex-wrap items-center gap-1.5">
        <Chip tone={SEV_TONE[dtc.severity]}>{SEVERITY_LABEL[dtc.severity]}</Chip>
        <Chip>{TYPE_LABEL[dtc.type]}</Chip>
      </span>
    </span>
    <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" />
  </button>
);
