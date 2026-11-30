import React, { useState } from 'react';
import { RefreshCw, CheckCircle2, XCircle, MinusCircle, Plug, ClipboardCheck } from 'lucide-react';
import { ObdSnapshot, obd } from '../state/obdController';
import { Button, Card, Chip, EmptyState, ListGroup, Segmented, SectionTitle, Spinner } from '../ui/primitives';
import { smogVerdict } from '../ui/format';
import { cn } from '../utils/cn';

type View = 'readiness' | 'tests';

export const MonitorsScreen: React.FC<{ s: ObdSnapshot; goHome: () => void }> = ({ s, goHome }) => {
  const [view, setView] = useState<View>('readiness');
  const connected = s.link === 'ready';
  const verdict = smogVerdict(s.monitors, s.telemetry.milActive);
  const carOff = s.vehicleState === 'asleep' || s.vehicleState === 'unknown';

  if (!connected && s.monitors.length === 0) {
    return <EmptyState icon={<Plug className="h-7 w-7" />} title="Not connected" text="Connect to your adapter to check emissions readiness." action={<Button variant="primary" onClick={goHome}>Connect</Button>} />;
  }

  const counts = {
    ready: s.monitors.filter(m => m.status === 'ready').length,
    notReady: s.monitors.filter(m => m.status === 'not_ready').length,
    na: s.monitors.filter(m => m.status === 'not_supported').length,
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex items-start justify-between gap-3 px-1 pt-1">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-white">Monitors</h1>
          <p className="text-sm text-slate-400">Smog readiness and tests</p>
        </div>
        <Button icon={<RefreshCw className="h-4 w-4" />} disabled={!connected || carOff} onClick={() => (view === 'tests' ? obd.loadMode06() : obd.refreshReadiness())} loading={view === 'tests' && s.mode06State === 'scanning'}>
          Refresh
        </Button>
      </div>

      <Segmented<View> value={view} onChange={setView} options={[{ id: 'readiness', label: 'Readiness' }, { id: 'tests', label: 'On-board tests' }]} />

      {view === 'readiness' ? (
        <>
          <Card tone={verdict.state === 'pass' ? 'ok' : verdict.state === 'fail' ? 'warn' : 'default'} className="space-y-3">
            <div className="flex items-start gap-3">
              {verdict.state === 'pass' ? <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-300" /> : verdict.state === 'fail' ? <XCircle className="mt-0.5 h-6 w-6 shrink-0 text-amber-300" /> : <ClipboardCheck className="mt-0.5 h-6 w-6 shrink-0 text-slate-400" />}
              <div className="min-w-0">
                <div className="text-lg font-bold text-white">{verdict.title}</div>
                <p className="mt-1 text-sm text-slate-300">{verdict.detail}</p>
              </div>
            </div>
            {s.monitors.length > 0 && (
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-slate-800/60 py-2"><div className="text-xl font-bold text-emerald-300">{counts.ready}</div><div className="text-[11px] text-slate-400">Ready</div></div>
                <div className="rounded-xl bg-slate-800/60 py-2"><div className="text-xl font-bold text-amber-300">{counts.notReady}</div><div className="text-[11px] text-slate-400">Not ready</div></div>
                <div className="rounded-xl bg-slate-800/60 py-2"><div className="text-xl font-bold text-slate-300">{counts.na}</div><div className="text-[11px] text-slate-400">Not used</div></div>
              </div>
            )}
          </Card>

          {s.monitors.length === 0 ? (
            <EmptyState icon={<ClipboardCheck className="h-7 w-7" />} title="No readiness data" text={carOff ? 'Turn the ignition on, then tap Refresh.' : 'Tap Refresh to ask the car.'} />
          ) : (
            <>
              <SectionTitle>Continuous monitors</SectionTitle>
              <ListGroup>{s.monitors.filter(m => m.isContinuous).map(m => <MonitorRow key={m.id} m={m} />)}</ListGroup>
              <SectionTitle>Drive-cycle monitors</SectionTitle>
              <ListGroup>{s.monitors.filter(m => !m.isContinuous).map(m => <MonitorRow key={m.id} m={m} />)}</ListGroup>
              <p className="px-1 text-xs text-slate-500">Drive-cycle monitors finish on their own during normal driving. After clearing codes they restart.</p>
            </>
          )}
        </>
      ) : (
        <>
          {s.mode06State === 'scanning' ? (
            <div className="flex items-center justify-center gap-3 py-10 text-slate-300"><Spinner /> Reading on-board tests…</div>
          ) : s.mode06.length === 0 ? (
            <EmptyState
              icon={<ClipboardCheck className="h-7 w-7" />}
              title="On-board test results"
              text="The ECU keeps pass/fail results for misfire, catalyst, O2 sensor and EVAP tests. They can reveal a problem before a code sets."
              action={<Button variant="primary" disabled={!connected || carOff} loading={false} onClick={() => obd.loadMode06()}>Read tests</Button>}
            />
          ) : (
            <div className="space-y-2">
              {s.mode06.some(m => m.status === 'in_progress') && (
                <p className="px-1 text-xs text-slate-500">Older protocol: values are shown as the ECU reports them, without a pass or fail judgement.</p>
              )}
              {s.mode06.map(item => {
                const span = (item.maxLimit ?? 0) - (item.minLimit ?? 0);
                const frac = span > 0 ? (item.currentValue - (item.minLimit ?? 0)) / span : 0;
                return (
                  <Card key={item.id} tone={item.status === 'fail' ? 'bad' : 'default'} className="p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-100">{item.name}</div>
                        <div className="text-xs text-slate-400">{item.component}</div>
                      </div>
                      <Chip tone={item.status === 'pass' ? 'ok' : item.status === 'fail' ? 'bad' : 'default'}>{item.status === 'pass' ? 'Pass' : item.status === 'fail' ? 'Fail' : 'Raw'}</Chip>
                    </div>
                    {item.status !== 'in_progress' && (
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
                        <div className={cn('h-full rounded-full', item.status === 'pass' ? 'bg-emerald-400' : 'bg-red-400')} style={{ width: `${Math.max(3, Math.min(100, frac * 100))}%` }} />
                      </div>
                    )}
                    <div className="mt-1.5 flex justify-between text-xs text-slate-400">
                      <span>{item.minLimit !== undefined ? `Min ${item.minLimit}` : ''}</span>
                      <span className="font-semibold text-slate-200">{item.currentValue} {item.unit}</span>
                      <span>{item.maxLimit !== undefined ? `Max ${item.maxLimit}` : ''}</span>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};

const MonitorRow: React.FC<{ m: ObdSnapshot['monitors'][number] }> = ({ m }) => {
  const icon = m.status === 'ready' ? <CheckCircle2 className="h-5 w-5 text-emerald-300" /> : m.status === 'not_ready' ? <XCircle className="h-5 w-5 text-amber-300" /> : <MinusCircle className="h-5 w-5 text-slate-600" />;
  const label = m.status === 'ready' ? 'Ready' : m.status === 'not_ready' ? 'Not ready' : 'Not used';
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      {icon}
      <div className="min-w-0 flex-1">
        <div className={cn('truncate text-[15px] font-medium', m.status === 'not_supported' ? 'text-slate-500' : 'text-slate-100')}>{m.name}</div>
        <div className="truncate text-xs text-slate-500">{m.description}</div>
      </div>
      <Chip tone={m.status === 'ready' ? 'ok' : m.status === 'not_ready' ? 'warn' : 'default'}>{label}</Chip>
    </div>
  );
};
