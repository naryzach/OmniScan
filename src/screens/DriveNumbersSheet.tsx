import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { ObdSnapshot, obd } from '../state/obdController';
import { PID_DEFINITIONS } from '../services/obd/pidDefinitions';
import { Button, ListGroup, Segmented, Sheet } from '../ui/primitives';
import { MAX_EXTRA, MAX_ON_DRIVE, sensorValue } from '../ui/sensorChoices';
import { formatPid } from '../ui/format';
import { useLiveReadings } from '../ui/useCarReadings';
import { cn } from '../utils/cn';

type View = 'main' | 'others' | 'extra';

/** the usual choices first, then everything else the car reports */
const COMMON = ['0105', '010C', '010D', '0142', '0107', '0106', '0104', '0111', '010F', '012F', '0146'];

interface Props {
  s: ObdSnapshot;
  initialView?: View;
  /** the first one is the main number */
  chosen: string[];
  onChange: (next: string[]) => void;
  /** the lower numbers, when Drive shows them instead of the Mark button */
  extra?: string[];
  onExtra?: (next: string[]) => void;
  onClose: () => void;
}

export const DriveNumbersSheet: React.FC<Props> = ({ s, initialView = 'main', chosen, onChange, extra, onExtra, onClose }) => {
  const [view, setView] = useState<View>(initialView === 'extra' && !extra ? 'main' : initialView);

  const car = useLiveReadings(s);
  const codes = [...COMMON, ...Object.keys(PID_DEFINITIONS).filter(c => !COMMON.includes(c))].filter(c => PID_DEFINITIONS[c] && car.show(c));

  // Only count sensors that are actually visible on this car (and never duplicate upper sensors in lower)
  const visibleChosen = chosen.filter(c => PID_DEFINITIONS[c] && car.show(c)).slice(0, MAX_ON_DRIVE);
  const [main, ...others] = visibleChosen;
  const visibleExtra = (extra ?? []).filter(c => PID_DEFINITIONS[c] && car.show(c) && !visibleChosen.includes(c)).slice(0, MAX_EXTRA);

  const pickMain = (code: string) => {
    // a number already on screen swaps places; a new one replaces the main number
    const nextChosen = visibleChosen.includes(code)
      ? visibleChosen.map(c => (c === code ? main : c === main ? code : c))
      : [code, ...others];
    onChange(nextChosen);
    if (extra && onExtra && extra.includes(code)) {
      onExtra(visibleExtra.filter(c => c !== code));
    }
    onClose();
  };

  const toggle = (code: string) => {
    if (view === 'extra' && extra && onExtra) {
      if (visibleExtra.includes(code)) {
        if (visibleExtra.length > 1) onExtra(visibleExtra.filter(c => c !== code));
      } else if (visibleExtra.length >= MAX_EXTRA) {
        obd.toast('info', `The lower part holds ${MAX_EXTRA} numbers. Remove one first.`);
      } else {
        onExtra([...visibleExtra, code]);
      }
    } else if (others.includes(code)) {
      onChange(visibleChosen.filter(c => c !== code));
    } else if (visibleChosen.length >= MAX_ON_DRIVE) {
      obd.toast('info', `Drive holds ${MAX_ON_DRIVE} numbers up top. Remove one first.`);
    } else {
      onChange([...visibleChosen, code]);
      if (extra && onExtra && extra.includes(code)) {
        onExtra(visibleExtra.filter(c => c !== code));
      }
    }
  };

  return (
    <Sheet title="Drive numbers" onClose={onClose} tall footer={<Button variant="primary" block onClick={onClose}>Done</Button>}>
      <div className="space-y-3 pb-2">
        <Segmented<View>
          value={view}
          onChange={setView}
          options={[
            { id: 'main', label: 'Main' },
            { id: 'others', label: `Smaller (${others.length})` },
            ...(extra ? [{ id: 'extra' as const, label: `Lower (${visibleExtra.length})` }] : []),
          ]}
        />
        <ListGroup>
          {codes.filter(c => view === 'main' || (view === 'extra' ? !visibleChosen.includes(c) : c !== main)).map(code => {
            const def = PID_DEFINITIONS[code];
            const on = view === 'main' ? code === main : view === 'extra' ? visibleExtra.includes(code) : others.includes(code);
            const value = sensorValue(s, code);
            return (
              <button key={code} role={view === 'main' ? 'radio' : 'checkbox'} aria-checked={on} onClick={() => (view === 'main' ? pickMain(code) : toggle(code))} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-surface2">
                <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center', view === 'main' ? 'rounded-full' : 'rounded-lg', on ? 'bg-accent text-onaccent' : 'bg-surface2')}>
                  {on && <Check className="h-4 w-4 stroke-[3]" />}
                </span>
                <span className="min-w-0 flex-1 text-base leading-snug text-ink">{def.name}</span>
                <span className="shrink-0 text-sm tabular-nums text-sub">{value === undefined ? '' : `${formatPid(def, value)} ${def.unit}`}</span>
              </button>
            );
          })}
        </ListGroup>
      </div>
    </Sheet>
  );
};
