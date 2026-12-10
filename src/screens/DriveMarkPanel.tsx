import React, { useEffect, useState } from 'react';
import { Check, Flag, Mic } from 'lucide-react';
import { ObdSnapshot } from '../state/obdController';
import { driveScreen, marker, useEvents, useMarker } from '../state/events';
import { ensureMicrophone } from '../services/events/triggers';
import { clock } from '../ui/format';
import { cn } from '../utils/cn';

const CONFIRM_MS = 4000;

/** The big button on Drive: a tap marks the moment, holding records a voice note. */
export const MarkPanel: React.FC<{ s: ObdSnapshot; compact?: boolean; quiet?: boolean }> = ({ s, compact, quiet }) => {
  const m = useMarker();
  const events = useEvents();
  const [micOff, setMicOff] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    driveScreen.open = true;
    void ensureMicrophone().then(ok => setMicOff(!ok));
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => {
      clearInterval(timer);
      marker.release('screen');
      driveScreen.open = false;
    };
  }, []);

  const recording = m.phase === 'recording';
  const marked = !recording && m.lastEventId !== null && (m.phase === 'pressed' || now - m.lastMarkAt < CONFIRM_MS);
  const count = s.recording.active ? events.filter(e => e.driveId === `rec_${s.recording.startedAt}`).length : null;

  const down = () => { marker.press('screen'); setNow(Date.now()); };
  const up = () => marker.release('screen');

  return (
    <>
      <button
        type="button"
        aria-label="Mark event. Hold to record a voice note."
        onPointerDown={e => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          down();
        }}
        onPointerUp={up}
        onPointerCancel={up}
        onLostPointerCapture={up}
        onKeyDown={e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); down(); } }}
        onKeyUp={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); up(); } }}
        onContextMenu={e => e.preventDefault()}
        style={{ touchAction: 'none', WebkitTouchCallout: 'none', height: quiet ? '16%' : compact ? '23%' : '28%', minHeight: quiet ? 84 : compact ? 104 : 120 }}
        className={cn(
          'flex shrink-0 flex-col items-center justify-center gap-1.5 rounded-[1.75rem] text-center transition-colors',
          recording ? 'bg-red-600 text-white' : marked ? 'bg-ok text-onaccent' : quiet ? 'bg-surface2 text-sub' : 'bg-accent text-onaccent'
        )}
      >
        {recording ? (
          <>
            <span className="flex items-center gap-3 text-4xl font-bold tabular-nums"><Mic className="h-9 w-9 animate-pulse" />{m.recordingSince ? clock(now - m.recordingSince) : 'Starting…'}</span>
            <span className="text-lg font-semibold">Let go to stop</span>
          </>
        ) : marked ? (
          <>
            <span className="flex items-center gap-3 text-4xl font-bold"><Check className="h-9 w-9" />Marked</span>
            <span className="text-lg font-semibold">{new Date(m.lastMarkAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</span>
          </>
        ) : (
          <>
            <span className="flex items-center gap-3 text-4xl font-bold"><Flag className="h-9 w-9" />Mark</span>
            <span className="text-lg font-semibold">{micOff ? 'microphone is off' : 'hold to talk'}</span>
          </>
        )}
      </button>
      <div className="shrink-0 px-1 pt-1.5 text-center text-xs text-sub">
        {count === null ? 'Not recording a drive' : `${count} marked this drive`}
      </div>
    </>
  );
};
