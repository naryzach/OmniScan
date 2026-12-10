import React from 'react';
import { ChevronRight } from 'lucide-react';
import { DTC } from '../types/obd';
import { SEVERITY_LABEL } from '../ui/format';
import { cn } from '../utils/cn';

const TYPE_LABEL = { confirmed: 'Stored', pending: 'Pending', permanent: 'Permanent' } as const;
const SEV_COLOR = { critical: 'text-bad', moderate: 'text-warn', minor: 'text-accent' } as const;

/** One code, as a row of a ListGroup. */
export const DtcRow: React.FC<{ dtc: DTC; onClick: () => void }> = ({ dtc, onClick }) => (
  <button onClick={onClick} className="flex w-full items-center gap-3 bg-surface px-4 py-3 text-left active:bg-surface2">
    <span className={cn('w-[52px] shrink-0 text-[15px] font-bold', SEV_COLOR[dtc.severity])}>{dtc.code}</span>
    <span className="min-w-0 flex-1">
      <span className="block text-base leading-snug text-ink">{dtc.description}</span>
      <span className="block text-[13px] text-sub">{TYPE_LABEL[dtc.type]} · {SEVERITY_LABEL[dtc.severity]}</span>
    </span>
    <ChevronRight className="h-5 w-5 shrink-0 text-sub" />
  </button>
);
