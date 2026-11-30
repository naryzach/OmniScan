import React from 'react';
import { Car, Moon, KeyRound, Search, ScanLine, FileText, History, CheckCircle2, CircleDot, Save, Gauge as GaugeIcon } from 'lucide-react';
import { DTC } from '../types/obd';
import { ObdSnapshot, obd } from '../state/obdController';
import { Button, Card, Chip, SectionTitle, Spinner, Stat } from '../ui/primitives';
import { ValueTile } from '../ui/widgets';
import { ConnectOptions } from './Connection';
import { DtcRow } from './DtcRow';
import { smogVerdict, vehicleName, timeAgo, isPidStale } from '../ui/format';
import { TabId } from '../shell/Shell';
import { cn } from '../utils/cn';

interface Props {
  s: ObdSnapshot;
  go: (t: TabId) => void;
  openDtc: (d: DTC) => void;
  openReport: () => void;
  openRecords: () => void;
}

export const HomeScreen: React.FC<Props> = ({ s, go, openDtc, openReport, openRecords }) => {
  if (s.link === 'idle' || s.link === 'closed') {
    return (
      <div className="space-y-5 animate-fade-in">
        <div className="px-1 pt-2">
          <h1 className="text-2xl font-bold text-white">Connect your car</h1>
          <p className="mt-1 text-[15px] text-slate-400">Read trouble codes, watch live engine data and check emissions readiness.</p>
        </div>
        <ConnectOptions snapshot={s} />
      </div>
    );
  }

  if (s.link === 'connecting') {
    return (
      <Card className="mt-6 flex flex-col items-center gap-3 py-10 text-center animate-fade-in">
        <Spinner className="h-8 w-8" />
        <div className="text-lg font-semibold text-white">Connecting…</div>
        <p className="max-w-xs text-sm text-slate-400">{s.linkMessage}</p>
        <Button variant="ghost" onClick={() => obd.disconnect()}>Cancel</Button>
      </Card>
    );
  }

  const running = s.vehicleState === 'running';
  const name = vehicleName(s.vehicle);
  const t = s.telemetry;
  const monitors = s.monitors;
  const verdict = smogVerdict(monitors, t.milActive);
  const readyCount = monitors.filter(m => m.status === 'ready').length;
  const supportedCount = monitors.filter(m => m.status !== 'not_supported').length;
  const volts = t.batteryVoltage;
  const stale = (pid: string) => (!running && (pid === '010C' || pid === '010D')) || isPidStale(pid, s.pidTimes[pid]);

  const status = {
    unknown: { icon: <Search className="h-7 w-7" />, title: 'Looking for the car…', text: 'The adapter is connected. Checking whether the car answers.', tone: 'default' as const },
    asleep: { icon: <Moon className="h-7 w-7" />, title: 'The car is off', text: 'OmniScan keeps watching and picks up as soon as you turn the ignition on or start the engine.', tone: 'default' as const },
    ignition_on: { icon: <KeyRound className="h-7 w-7" />, title: 'Ignition on', text: 'Engine is off. Start the car to see live engine data.', tone: 'info' as const },
    running: { icon: <Car className="h-7 w-7" />, title: 'Engine running', text: `${t.rpm.toLocaleString()} RPM · ${t.speedMph} mph`, tone: 'ok' as const },
  }[s.vehicleState];

  const codeCount = s.dtcs.length;
  const shown = s.dtcs.slice(0, 3);

  return (
    <div className="space-y-5 animate-fade-in">
      {s.link === 'reconnecting' && (
        <Card tone="warn" className="flex items-center gap-3 text-sm text-amber-100">
          <Spinner className="shrink-0 text-amber-300" />
          <span className="min-w-0 flex-1">{s.linkMessage}</span>
          <button onClick={() => obd.disconnect()} className="shrink-0 font-semibold text-amber-200">Stop</button>
        </Card>
      )}

      {/* Car status */}
      <Card tone={status.tone === 'default' ? 'default' : status.tone} className="space-y-3">
        <div className="flex items-center gap-3">
          <div className={cn('flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl', running ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-300')}>
            {status.icon}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xl font-bold text-white">{status.title}</div>
            <div className="text-sm text-slate-300">{status.text}</div>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {name && <Chip tone="info">{name}</Chip>}
          {s.vehicle.vin && <Chip>VIN {s.vehicle.vin}</Chip>}
          {s.vehicle.protocol && <Chip>{s.vehicle.protocol}</Chip>}
          <Chip>{s.adapterName}</Chip>
        </div>
      </Card>

      {/* Health row */}
      <div className="grid grid-cols-3 gap-2.5">
        <button onClick={() => go('codes')} className="text-left">
          <Stat
            label="Check engine"
            value={s.monitors.length === 0 && s.scan !== 'done' ? '—' : t.milActive ? 'On' : 'Off'}
            tone={t.milActive ? 'bad' : s.scan === 'done' ? 'ok' : 'default'}
            sub={s.scan === 'done' ? `${codeCount} code${codeCount === 1 ? '' : 's'}` : 'Not scanned'}
          />
        </button>
        <button onClick={() => go('monitors')} className="text-left">
          <Stat
            label="Emissions"
            value={supportedCount ? `${readyCount}/${supportedCount}` : '—'}
            tone={verdict.state === 'pass' ? 'ok' : verdict.state === 'fail' ? 'warn' : 'default'}
            sub={verdict.state === 'unknown' ? 'No data' : verdict.state === 'pass' ? 'Ready' : 'Not ready'}
          />
        </button>
        <Stat
          label="Battery"
          value={volts ? volts.toFixed(1) : '—'}
          unit={volts ? 'V' : undefined}
          tone={volts && volts < 11.8 ? 'bad' : volts && volts >= 13.2 ? 'ok' : 'default'}
          sub={!volts ? '' : volts >= 13.2 ? 'Charging' : volts < 11.8 ? 'Low' : 'Resting'}
        />
      </div>

      {/* Live snapshot */}
      <div>
        <SectionTitle action={<button onClick={() => go('live')} className="text-sm font-semibold text-cyan-300">All sensors</button>}>Live</SectionTitle>
        <div className="grid grid-cols-2 gap-2.5">
          <ValueTile label="Engine speed" value={Math.round(t.rpm).toLocaleString()} unit="RPM" frac={t.rpm / 7000} stale={stale('010C')} tone={t.rpm > 6000 ? 'bad' : 'default'} onClick={() => go('live')} />
          <ValueTile label="Vehicle speed" value={String(Math.round(t.speedMph))} unit="mph" frac={t.speedMph / 120} stale={stale('010D')} onClick={() => go('live')} />
          <ValueTile label="Coolant" value={t.coolantTempF ? String(Math.round(t.coolantTempF)) : '—'} unit="°F" frac={(t.coolantTempF - 100) / 140} stale={stale('0105') || !t.coolantTempF} tone={t.coolantTempF > 230 ? 'bad' : t.coolantTempF > 215 ? 'warn' : 'default'} onClick={() => go('live')} />
          <ValueTile label="Throttle" value={String(Math.round(t.throttlePosPct))} unit="%" frac={t.throttlePosPct / 100} stale={stale('0111')} onClick={() => go('live')} />
        </div>
        {s.recording.active && (
          <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
            <CircleDot className="h-4 w-4 animate-pulse text-red-400" />
            <span className="flex-1">Recording this drive · {s.recording.samples} samples</span>
            <button onClick={() => (obd.saveRecordingNow() ? obd.toast('success', 'Drive saved to history.') : obd.toast('info', 'Not enough data to save yet.'))} className="inline-flex items-center gap-1 font-semibold text-red-200">
              <Save className="h-4 w-4" /> Save now
            </button>
          </div>
        )}
      </div>

      {/* Trouble codes */}
      <div>
        <SectionTitle action={codeCount > 3 ? <button onClick={() => go('codes')} className="text-sm font-semibold text-cyan-300">All {codeCount}</button> : undefined}>Trouble codes</SectionTitle>
        {s.scan === 'scanning' && s.dtcs.length === 0 ? (
          <Card className="flex items-center gap-3 text-sm text-slate-300"><Spinner /> Reading codes from the car…</Card>
        ) : shown.length > 0 ? (
          <div className="space-y-2">{shown.map(d => <DtcRow key={d.code + d.type} dtc={d} onClick={() => openDtc(d)} />)}</div>
        ) : s.dtcError ? (
          <Card tone="warn" className="text-sm text-amber-100">
            Could not read codes: {s.dtcError}
            <Button className="mt-3" size="sm" onClick={() => obd.rescanCodes()}>Try again</Button>
          </Card>
        ) : s.scan === 'done' ? (
          <Card tone="ok" className="flex items-center gap-3 text-emerald-100">
            <CheckCircle2 className="h-6 w-6 text-emerald-300" />
            <div>
              <div className="font-semibold">No trouble codes</div>
              <div className="text-sm text-emerald-200/80">Checked {timeAgo(s.lastScanAt)}</div>
            </div>
          </Card>
        ) : (
          <Card className="text-sm text-slate-400">Codes are read automatically when the car answers. Turn the ignition on to scan.</Card>
        )}
      </div>

      {/* Quick actions */}
      <div>
        <SectionTitle>Quick actions</SectionTitle>
        <div className="grid grid-cols-2 gap-2.5">
          <Button size="lg" variant="secondary" icon={<ScanLine className="h-5 w-5 text-cyan-300" />} onClick={() => obd.rescanCodes()}>Scan codes</Button>
          <Button size="lg" variant="secondary" icon={<GaugeIcon className="h-5 w-5 text-cyan-300" />} onClick={() => go('live')}>Live gauges</Button>
          <Button size="lg" variant="secondary" icon={<FileText className="h-5 w-5 text-cyan-300" />} onClick={openReport}>Health report</Button>
          <Button size="lg" variant="secondary" icon={<History className="h-5 w-5 text-cyan-300" />} onClick={openRecords}>Drive history</Button>
        </div>
      </div>
    </div>
  );
};
