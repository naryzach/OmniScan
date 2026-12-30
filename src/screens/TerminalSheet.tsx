import React, { useEffect, useRef, useState } from 'react';
import { Download, Send, Trash2 } from 'lucide-react';
import { ObdSnapshot, obd } from '../state/obdController';
import { shareOrSaveTextFile } from '../services/storage/fileExport';
import { Button, Sheet } from '../ui/primitives';
import { cn } from '../utils/cn';

const QUICK = ['ATZ', 'ATRV', 'ATDP', '0100', '010C', '0105', '03', '07', '0902'];

/** Raw commands to the adapter, and the log of what was said. */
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

  const exportLog = async () => {
    const text = s.logs.map(l => `[${l.timestamp}] [${l.direction.toUpperCase()}] ${l.message}`).join('\n');
    const res = await shareOrSaveTextFile(`OmniScan-AdapterLog-${Date.now()}.txt`, text, 'text/plain', 'Export adapter log');
    obd.toast(res.success ? 'success' : 'error', res.message);
  };

  return (
    <Sheet
      title="Adapter terminal"
      subtitle={connected ? s.adapterName : 'Not connected'}
      onClose={onClose}
      tall
      action={<Button size="sm" variant="ghost" icon={<Download className="h-4 w-4" />} disabled={s.logs.length === 0} onClick={() => void exportLog()}>Export log</Button>}
      footer={
        <form onSubmit={e => { e.preventDefault(); send(cmd); }} className="flex gap-2">
          <input
            value={cmd}
            onChange={e => setCmd(e.target.value)}
            placeholder="ATZ, 010C, 03 …"
            aria-label="Command"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            className="h-11 min-w-0 flex-1 rounded-xl bg-surface2 px-3 font-mono text-[15px] uppercase text-ink placeholder:normal-case placeholder:text-sub focus:outline-none focus:ring-2 focus:ring-accent"
          />
          <Button variant="primary" type="submit" disabled={!connected || !cmd.trim()} icon={<Send className="h-4 w-4" />}>Send</Button>
        </form>
      }
    >
      <div className="-mx-1 mb-3 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-none">
        {QUICK.map(m => (
          <button key={m} disabled={!connected} onClick={() => send(m)} className="h-10 shrink-0 rounded-lg bg-surface px-3 font-mono text-xs font-semibold text-ink disabled:opacity-40">{m}</button>
        ))}
        <button onClick={() => obd.clearLogs()} className="flex h-10 shrink-0 items-center gap-1 rounded-lg px-3 text-xs font-semibold text-sub"><Trash2 className="h-3.5 w-3.5" />Clear</button>
      </div>
      <div className="min-h-[200px] rounded-xl bg-surface p-3 font-mono text-[13px] leading-relaxed">
        {s.logs.length === 0 && <div className="text-sub">Commands you send and the adapter's replies appear here. Routine background polling is not logged.</div>}
        {s.logs.map(l => (
          <div key={l.id} className={cn('break-words whitespace-pre-wrap', l.direction === 'tx' ? 'text-accent' : l.direction === 'rx' ? 'text-ok' : 'text-sub')}>
            <span className="mr-2 text-faint">{l.timestamp}</span>
            {l.direction === 'tx' ? '> ' : l.direction === 'rx' ? '< ' : '· '}
            {l.message}
          </div>
        ))}
        <div ref={endRef} />
      </div>
    </Sheet>
  );
};
