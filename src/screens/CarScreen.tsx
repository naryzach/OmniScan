import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, CircleDashed, Settings } from 'lucide-react';
import { DTC } from '../types/obd';
import { ObdSnapshot, obd } from '../state/obdController';
import { useLiveAnalysis } from '../state/useLiveAnalysis';
import { Button, Card, IconButton, ListGroup, ListRow, SectionTitle, Sheet, Spinner } from '../ui/primitives';
import { DriveAnalysisPanel } from '../components/DriveAnalysisPanel';
import { NoReadings, ScreenHeader, StatusDot, connectionLabel, liveness } from '../shell/Shell';
import { ConnectOptions } from './Connection';
import { timeAgo, vehicleName } from '../ui/format';
import { cn } from '../utils/cn';

interface Props {
  s: ObdSnapshot;
  openCodes: () => void;
  openConnection: () => void;
  openSettings: () => void;
  openReport: () => void;
  openDtc: (d: DTC) => void;
}

const chevron = <ChevronRight className="h-5 w-5 shrink-0 text-sub" />;

/** "Is my car all right?": the check engine light, what the readings say, and little else. */
export const CarScreen: React.FC<Props> = ({ s, openCodes, openConnection, openSettings, openReport, openDtc }) => {
  const { live, last } = useLiveAnalysis(s);
  const [showAnalysis, setShowAnalysis] = useState(false);

  const gear = <IconButton label="Settings" onClick={openSettings}><Settings className="h-6 w-6" /></IconButton>;
  const disconnected = s.link === 'idle' || s.link === 'closed';

  const extras = (
    <ListGroup>
      <ListRow title="Make a health report" right={chevron} onClick={openReport} />
    </ListGroup>
  );

  if (disconnected) {
    return (
      <div className="space-y-4 animate-fade-in">
        <ScreenHeader title="OmniScan" subtitle="Connect to your car to start" action={gear} />
        <ConnectOptions snapshot={s} />
        {extras}
      </div>
    );
  }

  if (s.link === 'connecting') {
    return (
      <div className="space-y-4 animate-fade-in">
        <ScreenHeader title="OmniScan" action={gear} />
        <Card className="flex flex-col items-center gap-3 py-10 text-center">
          <Spinner className="h-8 w-8" />
          <div className="text-lg font-semibold text-ink">Connecting…</div>
          <p className="max-w-xs text-sm text-sub">{s.linkMessage}</p>
          <Button variant="ghost" onClick={() => obd.disconnect()}>Cancel</Button>
        </Card>
      </div>
    );
  }

  const label = connectionLabel(s);
  const t = s.telemetry;
  const count = s.dtcs.length;
  const codes = `${count} code${count === 1 ? '' : 's'}`;
  const minutes = s.recording.active ? Math.floor((Date.now() - s.recording.startedAt) / 60000) : 0;

  const status = count > 0 || t.milActive
    ? { tone: t.milActive ? 'bad' as const : 'warn' as const, icon: <AlertTriangle className="h-7 w-7" />, title: t.milActive ? 'Check engine light on' : `${codes}, light off`, text: t.milActive ? codes : 'Tap to see them' }
    : s.scan === 'scanning'
      ? { tone: 'default' as const, icon: <Spinner className="h-7 w-7" />, title: 'Reading codes…', text: 'Asking the car' }
      : s.dtcError
        ? { tone: 'warn' as const, icon: <AlertTriangle className="h-7 w-7" />, title: 'Could not read codes', text: s.dtcError }
        : s.scan === 'done'
          ? { tone: 'ok' as const, icon: <CheckCircle2 className="h-7 w-7" />, title: 'No trouble codes', text: `Checked ${timeAgo(s.lastScanAt)}` }
          : { tone: 'default' as const, icon: <CircleDashed className="h-7 w-7" />, title: 'Codes not read yet', text: 'They are read when the car answers' };

  const flagged = last ? last.findings.filter(f => f.severity !== 'ok') : [];

  return (
    <div className="space-y-4 animate-fade-in">
      <div>
        <ScreenHeader title={vehicleName(s.vehicle) || 'Your car'} action={gear} />
        <button onClick={openConnection} className="flex min-h-11 items-center gap-2 px-1 text-[15px] text-sub" aria-label={`Connection: ${label.text}. Tap for details`}>
          <StatusDot tone={label.tone} />
          <span>{label.text}{s.recording.active ? ` · recording ${minutes} min` : ''}</span>
          <ChevronDown className="h-4 w-4" />
        </button>
      </div>

      {s.link === 'reconnecting' && (
        <Card tone="warn" className="flex items-center gap-3 text-sm text-ink">
          <Spinner className="shrink-0 text-warn" />
          <span className="min-w-0 flex-1">{s.linkMessage}</span>
          <button onClick={() => obd.disconnect()} className="hit shrink-0 font-semibold text-warn">Stop</button>
        </Card>
      )}

      {liveness(s) === 'off' && <NoReadings s={s} off="Watching for the ignition." />}

      <button onClick={openCodes} className="block w-full text-left">
        <Card tone={status.tone} className="flex items-center gap-3.5">
          <span className={cn('shrink-0', status.tone === 'bad' ? 'text-bad' : status.tone === 'warn' ? 'text-warn' : status.tone === 'ok' ? 'text-ok' : 'text-sub')}>{status.icon}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-semibold text-ink">{status.title}</span>
            <span className="block text-[15px] text-ink2">{status.text}</span>
          </span>
          {chevron}
        </Card>
      </button>

      {last && (
        <div className={cn(!live && 'opacity-60')}>
          <SectionTitle>{live ? 'What the readings say' : 'What the readings said'}</SectionTitle>
          <ListGroup>
            {(flagged.length ? flagged.slice(0, 3) : [null]).map((f, i) => (
              <ListRow
                key={f ? f.title + i : 'ok'}
                icon={<span className={cn('block h-2.5 w-2.5 rounded-full', !f ? 'bg-ok' : f.severity === 'alert' ? 'bg-bad' : 'bg-warn')} />}
                title={f ? f.title : 'Everything looks normal'}
                subtitle={f ? f.detail : 'Tap for the details'}
                right={chevron}
                onClick={() => setShowAnalysis(true)}
              />
            ))}
            {flagged.length > 3 && <ListRow title={`${flagged.length - 3} more`} right={chevron} onClick={() => setShowAnalysis(true)} />}
          </ListGroup>
        </div>
      )}

      {extras}

      {showAnalysis && last && (
        <Sheet title="What the readings say" subtitle={live ? 'Updating while you drive' : 'The car is off: showing the last readings'} onClose={() => setShowAnalysis(false)} tall>
          <DriveAnalysisPanel analysis={last} dtcs={s.dtcs} onSelectDtc={d => { setShowAnalysis(false); openDtc(d); }} live />
        </Sheet>
      )}
    </div>
  );
};
