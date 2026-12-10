import React, { useState } from 'react';
import { CheckCircle2, ChevronRight, Plug, ScanLine, Trash2 } from 'lucide-react';
import { DTC } from '../types/obd';
import { ObdSnapshot, obd } from '../state/obdController';
import { Button, Card, EmptyState, ListGroup, ListRow, SectionTitle, Sheet, Spinner } from '../ui/primitives';
import { NoReadings, ScreenHeader } from '../shell/Shell';
import { DtcRow } from './DtcRow';
import { MonitorsSheet, MonitorView } from './MonitorsSheet';
import { smogVerdict, timeAgo } from '../ui/format';

const chevron = <ChevronRight className="h-5 w-5 shrink-0 text-sub" />;

/** Everything about faults: codes, emissions readiness, the symptom guide and clearing. */
export const CodesScreen: React.FC<{ s: ObdSnapshot; openDtc: (d: DTC) => void; openSymptoms: () => void; goCar: () => void }> = ({ s, openDtc, openSymptoms, goCar }) => {
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [emissions, setEmissions] = useState<MonitorView | null>(null);

  const connected = s.link === 'ready';
  const scanning = s.scan === 'scanning';
  const carOff = connected && (s.vehicleState === 'asleep' || s.vehicleState === 'unknown');
  const nothingYet = !connected && s.dtcs.length === 0 && s.monitors.length === 0;

  const verdict = smogVerdict(s.monitors, s.telemetry.milActive);
  const supported = s.monitors.filter(m => m.status !== 'not_supported').length;
  const ready = s.monitors.filter(m => m.status === 'ready').length;

  const doClear = async () => {
    setClearing(true);
    const res = await obd.clearCodes();
    setClearing(false);
    if (res.ok) setConfirmClear(false);
  };

  const symptomRow = <ListRow title="No code? Symptom guide" subtitle="Find likely causes for what you notice" right={chevron} onClick={openSymptoms} />;

  return (
    <div className="space-y-4 animate-fade-in">
      <ScreenHeader
        title="Codes"
        subtitle={nothingYet ? 'Read from the car once connected' : scanning ? 'Reading from the car…' : s.lastScanAt ? `Scanned ${timeAgo(s.lastScanAt)}` : 'Not scanned yet'}
        action={!nothingYet && (
          <Button variant="primary" icon={<ScanLine className="h-5 w-5" />} loading={scanning} disabled={!connected || carOff} onClick={() => obd.rescanCodes()}>
            Scan
          </Button>
        )}
      />

      {nothingYet ? (
        <>
          <EmptyState icon={<Plug className="h-7 w-7" />} title="Not connected" text="Connect to your adapter to read trouble codes from the car." action={<Button variant="primary" onClick={goCar}>Connect</Button>} />
          <ListGroup>{symptomRow}</ListGroup>
        </>
      ) : (
        <>
          <NoReadings s={s} off="Showing what was read last. Turn the key to scan." />
          {s.dtcError && !scanning && <Card tone="bad" className="text-sm text-ink"><div className="font-semibold">Could not read codes</div><div className="mt-1 text-ink2">{s.dtcError}</div></Card>}

          {s.dtcs.length > 0 ? (
            <ListGroup>{s.dtcs.map(d => <DtcRow key={d.code + d.type} dtc={d} onClick={() => openDtc(d)} />)}</ListGroup>
          ) : scanning ? (
            <Card className="flex items-center gap-3 text-sm text-ink2"><Spinner /> Reading codes…</Card>
          ) : s.scan === 'done' ? (
            <Card tone="ok" className="flex items-center gap-3">
              <CheckCircle2 className="h-6 w-6 text-ok" />
              <span className="font-semibold text-ink">No trouble codes</span>
            </Card>
          ) : (
            <Card className="text-sm text-sub">Tap Scan to read codes from the car.</Card>
          )}

          <div>
            <SectionTitle>Emissions</SectionTitle>
            <ListGroup>
              <ListRow
                title={supported ? `Readiness: ${ready} of ${supported}` : 'Readiness'}
                subtitle={verdict.title}
                right={chevron}
                onClick={() => setEmissions('readiness')}
              />
              <ListRow title="On-board test results" right={chevron} onClick={() => setEmissions('tests')} />
            </ListGroup>
          </div>

          <ListGroup>{symptomRow}</ListGroup>

          <div className="flex justify-center">
            <Button variant="ghost" className="text-bad" icon={<Trash2 className="h-5 w-5" />} disabled={!connected || carOff} onClick={() => setConfirmClear(true)}>
              Clear codes
            </Button>
          </div>
        </>
      )}

      {emissions && <MonitorsSheet s={s} initial={emissions} onClose={() => setEmissions(null)} />}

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
          <div className="space-y-3 text-sm text-ink2">
            {s.vehicleState === 'running' && (
              <Card tone="warn" className="text-ink">The engine is running. Most cars refuse to clear codes then. Switch to ignition on with the engine off first.</Card>
            )}
            <p>This erases the stored codes, the freeze frame data and turns the check engine light off.</p>
            <p>All emissions monitors restart as <span className="font-semibold text-ink">not ready</span>. A smog test needs a drive cycle first (typically 50 to 100 miles over a few days).</p>
            <p>If the problem is not fixed the light comes back. Write down the codes first if you want a record.</p>
          </div>
        </Sheet>
      )}
    </div>
  );
};
