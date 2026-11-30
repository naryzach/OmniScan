import React, { useState } from 'react';
import { ScanLine, CheckCircle2, Trash2, Lightbulb, ChevronRight, Camera, Plug } from 'lucide-react';
import { DTC } from '../types/obd';
import { ObdSnapshot, obd } from '../state/obdController';
import { Button, Card, EmptyState, Segmented, SectionTitle, Sheet, Spinner } from '../ui/primitives';
import { DtcRow } from './DtcRow';
import { timeAgo } from '../ui/format';

type Filter = 'all' | 'confirmed' | 'pending' | 'permanent';

export const CodesScreen: React.FC<{ s: ObdSnapshot; openDtc: (d: DTC) => void; openSymptoms: () => void; goHome: () => void }> = ({ s, openDtc, openSymptoms, goHome }) => {
  const [filter, setFilter] = useState<Filter>('all');
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  const connected = s.link === 'ready';
  const count = (t: DTC['type']) => s.dtcs.filter(d => d.type === t).length;
  const list = filter === 'all' ? s.dtcs : s.dtcs.filter(d => d.type === filter);
  const scanning = s.scan === 'scanning';
  const carOff = connected && (s.vehicleState === 'asleep' || s.vehicleState === 'unknown');

  if (!connected && s.dtcs.length === 0) {
    return (
      <EmptyState
        icon={<Plug className="h-7 w-7" />}
        title="Not connected"
        text="Connect to your adapter to read trouble codes from the car."
        action={<Button variant="primary" onClick={goHome}>Connect</Button>}
      />
    );
  }

  const doClear = async () => {
    setClearing(true);
    const res = await obd.clearCodes();
    setClearing(false);
    if (res.ok) setConfirmClear(false);
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex items-start justify-between gap-3 px-1 pt-1">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-white">Trouble codes</h1>
          <p className="text-sm text-slate-400">{scanning ? 'Reading from the car…' : s.lastScanAt ? `Last scanned ${timeAgo(s.lastScanAt)}` : 'Not scanned yet'}</p>
        </div>
        <Button variant="primary" icon={<ScanLine className="h-5 w-5" />} loading={scanning} disabled={!connected || carOff} onClick={() => obd.rescanCodes()}>
          Scan
        </Button>
      </div>

      {carOff && <Card tone="warn" className="text-sm text-amber-100">The car is off. Turn the ignition on to scan for codes.</Card>}
      {s.dtcError && !scanning && <Card tone="bad" className="text-sm text-red-100"><div className="font-semibold">Could not read codes</div><div className="mt-1 text-red-200/90">{s.dtcError}</div></Card>}

      <Card tone={s.telemetry.milActive ? 'bad' : s.scan === 'done' ? 'ok' : 'default'} className="flex items-center gap-3">
        <Lightbulb className={s.telemetry.milActive ? 'h-6 w-6 text-red-300' : 'h-6 w-6 text-slate-400'} />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-white">Check engine light is {s.monitors.length === 0 && s.scan !== 'done' ? 'unknown' : s.telemetry.milActive ? 'ON' : 'off'}</div>
          <div className="text-sm text-slate-300">{count('confirmed')} stored · {count('pending')} pending · {count('permanent')} permanent</div>
        </div>
      </Card>

      <Segmented<Filter>
        value={filter}
        onChange={setFilter}
        options={[
          { id: 'all', label: 'All', badge: s.dtcs.length },
          { id: 'confirmed', label: 'Stored', badge: count('confirmed') },
          { id: 'pending', label: 'Pending', badge: count('pending') },
          { id: 'permanent', label: 'Perm.', badge: count('permanent') },
        ]}
      />

      {scanning && s.dtcs.length === 0 ? (
        <div className="flex items-center justify-center gap-3 py-10 text-slate-300"><Spinner /> Reading codes…</div>
      ) : list.length > 0 ? (
        <div className="space-y-2">{list.map(d => <DtcRow key={d.code + d.type} dtc={d} onClick={() => openDtc(d)} />)}</div>
      ) : (
        <EmptyState
          icon={<CheckCircle2 className="h-7 w-7 text-emerald-300" />}
          title={s.scan === 'done' ? (filter === 'all' ? 'No trouble codes' : 'Nothing in this list') : 'No codes read yet'}
          text={s.scan === 'done' ? 'The car reports no codes of this kind.' : 'Tap Scan to read codes from the car.'}
        />
      )}

      <FreezeFrame s={s} />

      <div className="space-y-2.5 pt-1">
        <button onClick={openSymptoms} className="flex w-full items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 text-left active:bg-slate-800">
          <Lightbulb className="h-6 w-6 shrink-0 text-cyan-300" />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-white">Symptom guide</span>
            <span className="block text-sm text-slate-400">Something feels wrong but there is no code? Start here.</span>
          </span>
          <ChevronRight className="h-5 w-5 text-slate-500" />
        </button>
        <Button variant="danger" block icon={<Trash2 className="h-5 w-5" />} disabled={!connected || carOff} onClick={() => setConfirmClear(true)}>
          Clear codes
        </Button>
      </div>

      {confirmClear && (
        <Sheet
          title="Clear all codes?"
          onClose={() => !clearing && setConfirmClear(false)}
          footer={
            <div className="grid grid-cols-2 gap-3">
              <Button onClick={() => setConfirmClear(false)} disabled={clearing}>Cancel</Button>
              <Button variant="solidDanger" loading={clearing} onClick={doClear}>Clear codes</Button>
            </div>
          }
        >
          <div className="space-y-3 text-sm text-slate-300">
            {s.vehicleState === 'running' && (
              <Card tone="warn" className="text-amber-100">The engine is running. Most cars refuse to clear codes then. Switch to ignition on with the engine off first.</Card>
            )}
            <p>This erases the stored codes, the freeze frame data and turns the check engine light off.</p>
            <p>All emissions monitors restart as <span className="font-semibold text-white">not ready</span>. A smog test needs a drive cycle first (typically 50 to 100 miles over a few days).</p>
            <p>If the problem is not fixed the light comes back. Write down the codes first if you want a record.</p>
          </div>
        </Sheet>
      )}
    </div>
  );
};

const FreezeFrame: React.FC<{ s: ObdSnapshot }> = ({ s }) => {
  const ff = s.freezeFrame;
  return (
    <div>
      <SectionTitle action={<Button size="sm" variant="ghost" icon={<Camera className="h-4 w-4" />} loading={s.freezeFrameState === 'scanning'} disabled={s.link !== 'ready'} onClick={() => obd.loadFreezeFrame()}>{ff ? 'Reload' : 'Load'}</Button>}>Freeze frame</SectionTitle>
      {ff ? (
        <Card className="space-y-3">
          <div className="text-sm text-slate-300">Snapshot taken by the ECU when <span className="font-mono font-bold text-white">{ff.dtc}</span> set:</div>
          <div className="grid grid-cols-3 gap-2">
            {([
              ['RPM', ff.rpm], ['Speed', `${ff.speed} mph`], ['Coolant', `${ff.coolantTempF}°F`],
              ['Load', `${ff.engineLoadPct}%`], ['Throttle', `${ff.throttlePosPct}%`], ['STFT', `${ff.stftBank1Pct}%`],
              ['LTFT', `${ff.ltftBank1Pct}%`], ['Fuel PSI', ff.fuelPressurePsi ?? '—'], ['Intake', ff.intakeTempF !== undefined ? `${ff.intakeTempF}°F` : '—'],
            ] as [string, string | number][]).map(([k, v]) => (
              <div key={k} className="rounded-xl bg-slate-800/60 p-2.5">
                <div className="text-[11px] text-slate-400">{k}</div>
                <div className="text-[15px] font-bold tabular-nums text-white">{v}</div>
              </div>
            ))}
          </div>
        </Card>
      ) : (
        <Card className="text-sm text-slate-400">The ECU saves a snapshot of engine data when a code sets. Load it to see the conditions at that moment.</Card>
      )}
    </div>
  );
};
