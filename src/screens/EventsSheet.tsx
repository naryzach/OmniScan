import React, { useEffect, useRef, useState } from 'react';
import { Flag, Mic, Pause, Play, Trash2 } from 'lucide-react';
import { DriveEvent, EventReadings, EventStorage, SOURCE_LABEL } from '../services/events/eventStorage';
import { audioStore } from '../services/events/audioStore';
import { TelemetrySample } from '../services/storage/sessionStorage';
import { useEvents } from '../state/events';
import { Button, Chip, SectionTitle, Sheet, Stat } from '../ui/primitives';
import { clock } from '../ui/format';
import { obd } from '../state/obdController';

const timeOf = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayOf = (ts: number) => new Date(ts).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });

const READINGS: { key: keyof EventReadings; label: string; unit: string; decimals?: number }[] = [
  { key: 'coolantTempF', label: 'Coolant', unit: '°F' },
  { key: 'speedMph', label: 'Speed', unit: 'mph' },
  { key: 'rpm', label: 'RPM', unit: '' },
  { key: 'engineLoadPct', label: 'Load', unit: '%' },
  { key: 'throttlePosPct', label: 'Throttle', unit: '%' },
  { key: 'batteryVoltage', label: 'Battery', unit: 'V', decimals: 1 },
  { key: 'intakeAirTempF', label: 'Intake air', unit: '°F' },
  { key: 'ambientAirTempF', label: 'Outside air', unit: '°F' },
  { key: 'stftBank1Pct', label: 'Short trim', unit: '%', decimals: 1 },
  { key: 'ltftBank1Pct', label: 'Long trim', unit: '%', decimals: 1 },
];

/** One marked moment in a list: what was said about it, or that nothing has been yet. */
export const EventRow: React.FC<{ event: DriveEvent; onClick: () => void; timeOnly?: boolean; number?: number }> = ({ event, onClick, timeOnly, number }) => {
  const r = event.readings;
  const facts = [
    r.coolantTempF !== undefined && `Coolant ${Math.round(r.coolantTempF)}°F`,
    r.speedMph !== undefined && `${Math.round(r.speedMph)} mph`,
    event.codes?.join(', '),
  ].filter(Boolean).join(' · ');
  return (
    <button onClick={onClick} className="w-full rounded-2xl border border-line bg-surface px-3.5 py-3 text-left active:bg-surface2">
      <div className="flex items-center gap-2">
        {number === undefined
          ? <Flag className="h-4 w-4 shrink-0 text-warn" />
          : <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-warn text-xs font-bold text-surface">{number}</span>}
        <span className="text-sm font-semibold text-ink">{timeOf(event.timestamp)}</span>
        {!timeOnly && <span className="text-xs text-sub">{dayOf(event.timestamp)}</span>}
        {event.audio && (
          <Chip tone="info" className="ml-auto" icon={<Mic className="h-3 w-3" />}>{clock(event.audio.durationMs)}</Chip>
        )}
      </div>
      <div className={event.note ? 'mt-1 line-clamp-2 text-[15px] text-ink' : 'mt-1 text-sm text-sub'}>
        {event.note || (event.audio ? 'Voice note, nothing typed' : 'No note yet')}
      </div>
      {facts && <div className="mt-1 truncate text-xs text-sub">{facts}</div>}
    </button>
  );
};

const VoiceNote: React.FC<{ event: DriveEvent }> = ({ event }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [missing, setMissing] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    let made: string | null = null;
    let gone = false;
    audioStore.get(event.id).then(clip => {
      if (gone) return;
      if (!clip) return setMissing(true);
      made = URL.createObjectURL(new Blob([clip.bytes], { type: clip.mimeType }));
      setUrl(made);
    }).catch(() => { if (!gone) setMissing(true); });
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [event.id]);

  if (missing) return <p className="text-sm text-sub">The voice recording is not on this device.</p>;

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => obd.toast('error', 'Could not play the recording.'));
    else a.pause();
  };

  return (
    <>
      <Button block variant="secondary" disabled={!url} onClick={toggle} icon={playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}>
        {playing ? 'Pause' : 'Play voice note'} · {clock(event.audio!.durationMs)}
      </Button>
      {url && <audio ref={audioRef} src={url} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />}
    </>
  );
};

/** `zeroMeansUnread`: before a sensor's first reply the recording holds 0, which is not a reading. */
const TRACES: { key: keyof TelemetrySample; label: string; minSpan: number; decimals: number; zeroMeansUnread?: boolean }[] = [
  { key: 'coolantTempF', label: 'Coolant °F', minSpan: 20, decimals: 0, zeroMeansUnread: true },
  { key: 'speedMph', label: 'Speed mph', minSpan: 20, decimals: 0 },
  { key: 'rpm', label: 'RPM', minSpan: 1000, decimals: 0 },
  { key: 'engineLoadPct', label: 'Load %', minSpan: 20, decimals: 0, zeroMeansUnread: true },
  { key: 'batteryVoltage', label: 'Battery V', minSpan: 2, decimals: 1, zeroMeansUnread: true },
];

/** Small plots of the readings around the mark; the vertical line is the moment itself. */
const Traces: React.FC<{ event: DriveEvent }> = ({ event }) => {
  const samples = event.context;
  const t0 = Math.min(samples[0].timestamp, event.timestamp);
  const t1 = Math.max(samples[samples.length - 1].timestamp, event.timestamp);
  const x = (t: number) => ((t - t0) / (t1 - t0 || 1)) * 300;
  return (
    <div className="space-y-3 rounded-2xl border border-line bg-surface p-3">
      {TRACES.map(tr => {
        const all = samples.filter(s => typeof s[tr.key] === 'number').map(s => ({ t: s.timestamp, v: s[tr.key] as number }));
        const first = tr.zeroMeansUnread ? all.findIndex(p => p.v !== 0) : 0;
        const points = first < 0 ? [] : all.slice(first);
        if (points.length < 2 || points.every(p => p.v === 0)) return null;
        const lo = Math.min(...points.map(p => p.v));
        const hi = Math.max(...points.map(p => p.v));
        const pad = Math.max(0, tr.minSpan - (hi - lo)) / 2;
        const y = (v: number) => 34 - ((v - (lo - pad)) / (hi - lo + pad * 2 || 1)) * 32;
        return (
          <div key={tr.key as string}>
            <div className="flex justify-between text-xs text-sub">
              <span>{tr.label}</span>
              <span className="tabular-nums">{lo.toFixed(tr.decimals)} – {hi.toFixed(tr.decimals)}</span>
            </div>
            <svg viewBox="0 0 300 36" preserveAspectRatio="none" className="mt-1 h-9 w-full" aria-hidden="true">
              <line x1={x(event.timestamp)} x2={x(event.timestamp)} y1={0} y2={36} stroke="rgb(var(--c-warn))" strokeWidth={2} vectorEffect="non-scaling-stroke" />
              <polyline points={points.map(p => `${x(p.t)},${y(p.v)}`).join(' ')} fill="none" stroke="rgb(var(--c-accent))" strokeWidth={2} vectorEffect="non-scaling-stroke" />
            </svg>
          </div>
        );
      })}
      <div className="flex justify-between text-[11px] text-sub">
        <span>{Math.round((event.timestamp - t0) / 1000)} s before</span>
        <span>{Math.round((t1 - event.timestamp) / 1000)} s after</span>
      </div>
    </div>
  );
};

/** Fill in what happened, listen back, and see what the car was doing. */
export const EventDetailSheet: React.FC<{ id: string; onClose: () => void }> = ({ id, onClose }) => {
  const event = useEvents().find(e => e.id === id);
  const [note, setNote] = useState(event?.note ?? '');
  const [confirm, setConfirm] = useState(false);
  const [allReadings, setAllReadings] = useState(false);
  if (!event) return null;
  const readings = READINGS.filter(r => event.readings[r.key] !== undefined);
  const shown = allReadings ? readings : readings.slice(0, 6);

  return (
    <Sheet title={`Event at ${timeOf(event.timestamp)}`} subtitle={`${dayOf(event.timestamp)} · ${event.carState}`} onClose={onClose} tall>
      <div className="space-y-4 pb-2">
        {event.audio && <VoiceNote event={event} />}

        <div>
          <SectionTitle>What happened?</SectionTitle>
          <textarea
            value={note}
            onChange={e => { setNote(e.target.value); EventStorage.update(event.id, { note: e.target.value }); }}
            rows={4}
            placeholder="For example: heater blew cold with the dial on high"
            className="w-full resize-none rounded-xl border border-line bg-surface p-3 text-[15px] text-ink placeholder:text-sub focus:border-accent/60 focus:outline-none"
          />
        </div>

        {readings.length > 0 && (
          <div>
            <SectionTitle action={readings.length > 6 ? <button className="hit text-sm font-semibold text-accent" onClick={() => setAllReadings(v => !v)}>{allReadings ? 'Show less' : 'Show all'}</button> : undefined}>
              At that moment
            </SectionTitle>
            <div className="grid grid-cols-3 gap-2">
              {shown.map(r => (
                <Stat key={r.key} label={r.label} value={event.readings[r.key]!.toFixed(r.decimals ?? 0)} unit={r.unit || undefined} />
              ))}
            </div>
          </div>
        )}

        {event.context.length >= 2 && (
          <div>
            <SectionTitle>Around that moment</SectionTitle>
            <Traces event={event} />
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          <Chip>{SOURCE_LABEL[event.source]}</Chip>
          {event.vehicleName && <Chip>{event.vehicleName}</Chip>}
          {event.codes?.map(c => <Chip key={c} tone="bad">{c}</Chip>)}
        </div>

        {confirm ? (
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={() => setConfirm(false)}>Cancel</Button>
            <Button variant="solidDanger" onClick={() => { onClose(); EventStorage.delete(event.id); obd.toast('success', 'Event deleted.'); }}>Delete event</Button>
          </div>
        ) : (
          <Button variant="danger" block icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirm(true)}>Delete</Button>
        )}
      </div>
    </Sheet>
  );
};
