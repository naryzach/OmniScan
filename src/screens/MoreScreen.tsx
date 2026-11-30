import React, { useEffect, useRef, useState } from 'react';
import { FileText, History, Lightbulb, TerminalSquare, Bluetooth, BatteryCharging, ChevronRight, Send, Trash2, HardDrive } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import pkg from '../../package.json';
import { ObdSnapshot, obd } from '../state/obdController';
import { Button, ListGroup, ListRow, SectionTitle, Sheet, Switch } from '../ui/primitives';
import { DemoControls } from './Connection';
import { DeviceStorage } from '../services/obd/deviceStorage';
import { backgroundDriveService } from '../services/storage/backgroundDriveMode';
import { cn } from '../utils/cn';

interface Props {
  s: ObdSnapshot;
  openReport: () => void;
  openRecords: () => void;
  openSymptoms: () => void;
  openTerminal: () => void;
  openBackup: () => void;
}

export const MoreScreen: React.FC<Props> = ({ s, openReport, openRecords, openSymptoms, openTerminal, openBackup }) => {
  const [autoConnect, setAutoConnect] = useState(DeviceStorage.getAutoReconnect());
  const [background, setBackground] = useState(backgroundDriveService.isEnabled());
  const native = Capacitor.isNativePlatform();

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="px-1 pt-1">
        <h1 className="text-2xl font-bold text-white">More</h1>
      </div>

      <div>
        <SectionTitle>Reports and history</SectionTitle>
        <ListGroup>
          <ListRow icon={<FileText className="h-5 w-5" />} title="Health report" subtitle="PDF with codes and readiness" right={<ChevronRight className="h-5 w-5 text-slate-500" />} onClick={openReport} />
          <ListRow icon={<History className="h-5 w-5" />} title="Drive history" subtitle="Saved drives, CSV and JSON export" right={<ChevronRight className="h-5 w-5 text-slate-500" />} onClick={openRecords} />
          <ListRow icon={<HardDrive className="h-5 w-5" />} title="Backup & restore" subtitle="Export or import all app data and drives" right={<ChevronRight className="h-5 w-5 text-slate-500" />} onClick={openBackup} />
        </ListGroup>
      </div>

      <div>
        <SectionTitle>Help and tools</SectionTitle>
        <ListGroup>
          <ListRow icon={<Lightbulb className="h-5 w-5" />} title="Symptom guide" subtitle="Find likely causes when there is no code" right={<ChevronRight className="h-5 w-5 text-slate-500" />} onClick={openSymptoms} />
          <ListRow icon={<TerminalSquare className="h-5 w-5" />} title="Adapter terminal" subtitle="Send raw AT and OBD commands" right={<ChevronRight className="h-5 w-5 text-slate-500" />} onClick={openTerminal} />
        </ListGroup>
      </div>

      <div>
        <SectionTitle>Settings</SectionTitle>
        <ListGroup>
          <ListRow
            icon={<Bluetooth className="h-5 w-5" />}
            title="Connect on launch"
            subtitle="Reconnect to your adapter automatically"
            right={<Switch label="Connect on launch" checked={autoConnect} onChange={v => { DeviceStorage.setAutoReconnect(v); setAutoConnect(v); }} />}
          />
          {native && (
            <ListRow
              icon={<BatteryCharging className="h-5 w-5" />}
              title="Keep recording with the screen off"
              subtitle="Shows a notification while connected"
              right={
                <Switch
                  label="Keep recording with the screen off"
                  checked={background}
                  onChange={v => { backgroundDriveService.setEnabled(v); setBackground(v); if (v && s.link === 'ready') void backgroundDriveService.start(); }}
                />
              }
            />
          )}
        </ListGroup>
        {native && background && (
          <Button className="mt-2" size="sm" variant="ghost" onClick={() => backgroundDriveService.requestBatteryOptimizationExemption()}>
            Allow long drives (battery optimisation)
          </Button>
        )}
      </div>

      {s.demo && <DemoControls snapshot={s} />}

      <div className="px-1 pb-2 text-center text-xs text-slate-500">
        OmniScan {pkg.version}
        <br />
        Works with ELM327-compatible Bluetooth LE OBD-II adapters.
      </div>
    </div>
  );
};

export const TerminalSheet: React.FC<{ s: ObdSnapshot; onClose: () => void }> = ({ s, onClose }) => {
  const [cmd, setCmd] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const connected = s.link === 'ready';

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [s.logs.length]);

  const send = (text: string) => {
    const c = text.trim();
    if (!c) return;
    void obd.terminal(c);
    setCmd('');
  };

  return (
    <Sheet
      title="Adapter terminal"
      subtitle={connected ? s.adapterName : 'Not connected'}
      onClose={onClose}
      tall
      footer={
        <form onSubmit={e => { e.preventDefault(); send(cmd); }} className="flex gap-2">
          <input
            value={cmd}
            onChange={e => setCmd(e.target.value)}
            placeholder="ATZ, 010C, 03 …"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            className="h-11 min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 font-mono text-[15px] uppercase text-white placeholder:normal-case placeholder:text-slate-500 focus:border-cyan-500/60 focus:outline-none"
          />
          <Button variant="primary" type="submit" disabled={!connected || !cmd.trim()} icon={<Send className="h-4 w-4" />}>Send</Button>
        </form>
      }
    >
      <div className="-mx-1 mb-3 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-none">
        {['ATZ', 'ATRV', 'ATDP', '0100', '010C', '0105', '03', '07', '0902'].map(m => (
          <button key={m} disabled={!connected} onClick={() => send(m)} className="h-8 shrink-0 rounded-lg border border-slate-700 bg-slate-800 px-3 font-mono text-xs font-semibold text-slate-200 disabled:opacity-40">{m}</button>
        ))}
        <button onClick={() => obd.clearLogs()} className="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-700 px-3 text-xs font-semibold text-slate-400"><Trash2 className="h-3.5 w-3.5" />Clear</button>
      </div>
      <div className="min-h-[200px] rounded-xl border border-slate-800 bg-black/40 p-3 font-mono text-[13px] leading-relaxed">
        {s.logs.length === 0 && <div className="text-slate-500">Commands you send and the adapter's replies appear here. Routine background polling is not logged.</div>}
        {s.logs.map(l => (
          <div key={l.id} className={cn('break-words whitespace-pre-wrap', l.direction === 'tx' ? 'text-cyan-300' : l.direction === 'rx' ? 'text-emerald-300' : 'text-slate-400')}>
            <span className="mr-2 text-slate-600">{l.timestamp}</span>
            {l.direction === 'tx' ? '> ' : l.direction === 'rx' ? '< ' : '· '}
            {l.message}
          </div>
        ))}
        <div ref={endRef} />
      </div>
    </Sheet>
  );
};
