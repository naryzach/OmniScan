import React, { useState } from 'react';
import { CheckCircle2, ShieldAlert, ShieldCheck, ChevronDown, Wrench, Clock, DollarSign, AlertOctagon } from 'lucide-react';
import { DTC, FreezeFrameData } from '../types/obd';
import { getDtcInfo, hasFullGuide } from '../data/dtcDatabase';
import { Button, Card, Chip, SectionTitle, Sheet } from '../ui/primitives';
import { SEVERITY_LABEL } from '../ui/format';
import { cn } from '../utils/cn';

const SEV_TONE = { critical: 'bad', moderate: 'warn', minor: 'info' } as const;
const TYPE_LABEL = { confirmed: 'Stored', pending: 'Pending', permanent: 'Permanent' } as const;
const PROB_TONE = { 'Very Common': 'bad', Common: 'warn', 'Less Common': 'default' } as const;

interface Props {
  dtc: DTC;
  freezeFrame: FreezeFrameData | null;
  onClose: () => void;
  /** only while connected: asks the car for the snapshot it kept when a code set */
  onLoadFreezeFrame?: () => void;
  loadingFreezeFrame?: boolean;
  /** opened from a saved drive: say what that drive did not record */
  savedDrive?: boolean;
}

export const DtcDetailSheet: React.FC<Props> = ({ dtc, freezeFrame, onClose, onLoadFreezeFrame, loadingFreezeFrame, savedDrive }) => {
  const kept = hasFullGuide(dtc.details) ? dtc.details : undefined;
  const info = kept ?? (dtc.code ? getDtcInfo(dtc.code) : undefined);
  const [done, setDone] = useState<Record<number, boolean>>({});
  const [openStep, setOpenStep] = useState<number | null>(null);

  if (!info) {
    return (
      <Sheet title={dtc.code} subtitle={dtc.description} onClose={onClose}>
        <Card className="text-sm text-ink2">No repair guide is available for this code yet.</Card>
      </Sheet>
    );
  }

  const ff = freezeFrame && freezeFrame.dtc === dtc.code ? freezeFrame : null;
  const r = info.repairGuide;

  return (
    <Sheet title={dtc.code} subtitle={info.title} onClose={onClose} tall>
      <div className="space-y-5 pb-4">
        <div className="flex flex-wrap gap-1.5">
          <Chip tone={SEV_TONE[dtc.severity]}>{SEVERITY_LABEL[dtc.severity]}</Chip>
          <Chip>{dtc.lookedUp ? 'From the symptom guide' : TYPE_LABEL[dtc.type]}</Chip>
          <Chip>{info.category}</Chip>
          <Chip>{info.subsystem}</Chip>
        </div>

        {savedDrive && (dtc.guideNotRecorded || !kept) && (
          <Card tone="info" className="text-sm text-ink2">
            <span className="font-semibold text-ink">Not recorded: </span>
            this drive did not save the code&apos;s details. The guide below comes from the app&apos;s code list.
          </Card>
        )}

        <Card tone={info.safeToDrive ? 'ok' : 'bad'} className="flex gap-3">
          {info.safeToDrive ? <ShieldCheck className="h-6 w-6 shrink-0 text-ok" /> : <ShieldAlert className="h-6 w-6 shrink-0 text-bad" />}
          <div>
            <div className="font-semibold text-ink">{info.safeToDrive ? 'Usually safe to keep driving' : 'Do not keep driving'}</div>
            <p className="mt-1 text-sm text-ink2">{info.safeToDriveDetails}</p>
          </div>
        </Card>

        {!ff && onLoadFreezeFrame && (
          <div>
            <SectionTitle>When the code set</SectionTitle>
            <Card className="space-y-3 text-sm text-sub">
              <p>{freezeFrame ? `The car kept its snapshot for ${freezeFrame.dtc}, not for this code.` : 'The car may have kept a snapshot of the engine data from that moment.'}</p>
              {!freezeFrame && <Button size="sm" loading={loadingFreezeFrame} onClick={onLoadFreezeFrame}>Read the snapshot</Button>}
            </Card>
          </div>
        )}

        {!ff && savedDrive && (
          <div>
            <SectionTitle>When the code set</SectionTitle>
            <Card className="text-sm text-sub">Not recorded: no snapshot of the engine data was saved with this drive.</Card>
          </div>
        )}

        {ff && (
          <div>
            <SectionTitle>When the code set</SectionTitle>
            <div className="grid grid-cols-3 gap-2">
              {[
                ['RPM', ff.rpm], ['Speed', `${ff.speed} mph`], ['Coolant', `${ff.coolantTempF}°F`],
                ['Load', `${ff.engineLoadPct}%`], ['STFT', `${ff.stftBank1Pct}%`], ['LTFT', `${ff.ltftBank1Pct}%`],
              ].map(([k, v]) => (
                <div key={String(k)} className="rounded-xl bg-surface p-2.5">
                  <div className="text-[11px] text-sub">{k}</div>
                  <div className="text-[15px] font-bold tabular-nums text-ink">{v}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <SectionTitle>Symptoms you may notice</SectionTitle>
          <ul className="space-y-1.5 text-sm text-ink2">
            {info.symptoms.map(s => <li key={s} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-faint" />{s}</li>)}
          </ul>
        </div>

        <div>
          <SectionTitle>Likely causes, most common first</SectionTitle>
          <div className="space-y-2">
            {info.possibleCauses.map((c, i) => (
              <Card key={c.cause} className="p-3">
                <div className="text-sm font-medium text-ink"><span className="mr-2 text-sub">{i + 1}.</span>{c.cause}</div>
                <div className="mt-2 flex gap-1.5">
                  <Chip tone={PROB_TONE[c.probability]}>{c.probability}</Chip>
                  <Chip>Check: {c.difficultyToCheck}</Chip>
                </div>
              </Card>
            ))}
          </div>
        </div>

        <div>
          <SectionTitle action={<span className="text-xs text-sub">{Object.values(done).filter(Boolean).length}/{info.diagnosticSteps.length} done</span>}>Step-by-step checks</SectionTitle>
          <div className="space-y-2">
            {info.diagnosticSteps.map(st => {
              const open = openStep === st.step;
              return (
                <Card key={st.step} className="p-0 overflow-hidden">
                  <div className="flex items-center gap-3 p-3">
                    <button
                      aria-label={done[st.step] ? 'Mark as not done' : 'Mark as done'}
                      onClick={() => setDone(d => ({ ...d, [st.step]: !d[st.step] }))}
                      className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full border', done[st.step] ? 'border-ok/40 bg-ok/20 text-ok' : 'border-line text-transparent')}
                    >
                      <CheckCircle2 className="h-5 w-5" />
                    </button>
                    <button onClick={() => setOpenStep(open ? null : st.step)} className="-my-2 flex min-w-0 flex-1 items-center gap-2 py-2.5 text-left">
                      <span className={cn('flex-1 text-sm font-semibold', done[st.step] ? 'text-sub line-through' : 'text-ink')}>{st.step}. {st.title}</span>
                      <ChevronDown className={cn('h-4 w-4 shrink-0 text-sub transition-transform', open && 'rotate-180')} />
                    </button>
                  </div>
                  {open && (
                    <div className="space-y-2 border-t border-line bg-surface2/40 p-3 text-sm">
                      <p className="text-ink2">{st.instruction}</p>
                      <p><span className="font-semibold text-ok">Expected: </span><span className="text-ink2">{st.expectedResult}</span></p>
                      <p><span className="font-semibold text-warn">If not: </span><span className="text-ink2">{st.ifFails}</span></p>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        </div>

        <div>
          <SectionTitle>Repair guide</SectionTitle>
          <Card className="space-y-3">
            <p className="text-sm text-ink2">{r.diySummary}</p>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-surface2/60 p-2"><Wrench className="mx-auto h-4 w-4 text-accent" /><div className="mt-1 text-sm font-bold text-ink">{r.diyDifficulty}/5</div><div className="text-[11px] text-sub">Difficulty</div></div>
              <div className="rounded-xl bg-surface2/60 p-2"><Clock className="mx-auto h-4 w-4 text-accent" /><div className="mt-1 text-sm font-bold text-ink">{r.estimatedTime}</div><div className="text-[11px] text-sub">Time</div></div>
              <div className="rounded-xl bg-surface2/60 p-2"><DollarSign className="mx-auto h-4 w-4 text-accent" /><div className="mt-1 text-sm font-bold text-ink">{r.estimatedPartsCost}</div><div className="text-[11px] text-sub">DIY parts</div></div>
            </div>
            <div className="text-sm text-ink2"><span className="font-semibold text-ink">At a shop: </span>{r.estimatedShopCost}</div>
            {r.toolsNeeded.length > 0 && <div className="text-sm text-ink2"><span className="font-semibold text-ink">Tools: </span>{r.toolsNeeded.join(', ')}</div>}
            {r.recommendedParts.length > 0 && <div className="text-sm text-ink2"><span className="font-semibold text-ink">Parts: </span>{r.recommendedParts.join(', ')}</div>}
          </Card>
        </div>

        <Card tone="warn" className="flex gap-3">
          <AlertOctagon className="h-5 w-5 shrink-0 text-warn" />
          <div>
            <div className="text-sm font-semibold text-warn">If you ignore it</div>
            <p className="mt-1 text-sm text-ink2">{r.riskIfIgnored}</p>
          </div>
        </Card>
      </div>
    </Sheet>
  );
};
