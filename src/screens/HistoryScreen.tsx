import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, CircleDot, Flag, Save, Trash2 } from 'lucide-react';
import { ObdSnapshot, obd } from '../state/obdController';
import { useEvents } from '../state/events';
import { EventStorage } from '../services/events/eventStorage';
import { DriveRecord, MAX_STORED_RECORDS, SessionStorage } from '../services/storage/sessionStorage';
import { Button, Chip, EmptyState, ListGroup, ListRow, SectionTitle, Sheet } from '../ui/primitives';
import { driveIssues, worstLevel } from '../services/report/liveSeverity';
import { cn } from '../utils/cn';
import { ScreenHeader } from '../shell/Shell';
import { DriveDetailSheet } from './DriveDetailSheet';
import { EventDetailSheet, EventRow } from './EventsSheet';
import { carTag, driveTitle } from '../ui/format';

interface Props {
  s: ObdSnapshot;
  onBuildReport: (rec: DriveRecord) => void;
}

const chevron = <ChevronRight className="h-5 w-5 shrink-0 text-sub" />;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** what was wrong on each drive seen this session: working it out reads every sample */
const issuesSeen = new Map<string, ReturnType<typeof driveIssues>>();
function issuesFor(r: DriveRecord) {
  const key = `${r.id}:${r.endTime}:${r.dtcCount}`;
  let found = issuesSeen.get(key);
  if (found) return found;
  try {
    // a throwaway copy, so the list does not hold on to every drive's samples
    found = driveIssues(SessionStorage.getRecord(r.id) ?? r);
  } catch (err) {
    // one drive with odd data must not take the whole list down
    console.warn(`Could not check drive ${r.id}:`, err);
    found = [];
  }
  issuesSeen.set(key, found);
  return found;
}

/** Past drives. Marks live with the drive they were made on. */
export const HistoryScreen: React.FC<Props> = ({ s, onBuildReport }) => {
  const [records, setRecords] = useState<DriveRecord[]>(() => SessionStorage.getRecords());
  const [selected, setSelected] = useState<DriveRecord | null>(null);
  const [eventId, setEventId] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const events = useEvents();

  // a drive that just ended has been saved by the time recording stops
  useEffect(() => { setRecords(SessionStorage.getRecords()); }, [s.recording.active]);

  const recordingId = s.recording.active ? `rec_${s.recording.startedAt}` : null;
  const saved = records.filter(r => r.id !== recordingId);
  const spans = recordingId ? [...saved, { id: recordingId, startTime: s.recording.startedAt, endTime: Date.now() }] : saved;
  const marks = EventStorage.byDrive(spans, events);
  const minutes = s.recording.active ? Math.floor((Date.now() - s.recording.startedAt) / 60000) : 0;

  const openCurrent = () => {
    const snapshot = obd.getCurrentDriveSnapshot();
    if (snapshot) setSelected(snapshot);
    else obd.toast('info', 'Not enough data recorded yet.');
  };

  /** A drive's marks go with it. */
  const forgetMarks = (ids: string[]) => EventStorage.deleteMany(ids.flatMap(id => (marks.drives.get(id) ?? []).map(e => e.id)));

  const markChip = (id: string) => {
    const own = marks.drives.get(id) ?? [];
    if (!own.length) return null;
    const open = own.filter(EventStorage.needsNote).length;
    return <Chip tone="info" icon={<Flag className="h-3 w-3" />}>{plural(own.length, 'mark')}{open ? ', add a note' : ''}</Chip>;
  };

  // analyzing every drive takes a moment, so only when the list changes
  const issues = useMemo(() => new Map(records.map(r => [r.id, issuesFor(r)])), [records]);

  const driveRow = (r: DriveRecord) => {
    const found = issues.get(r.id) ?? [];
    const level = worstLevel(...found.map(i => i.level));
    const facts = [carTag(r.vehicle), r.durationFormatted, r.stats.distanceMiles ? `${r.stats.distanceMiles.toFixed(1)} mi` : ''];
    const chip = markChip(r.id);
    return (
      <button key={r.id} onClick={() => setSelected(r)} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-surface2">
        <span className={cn('h-3 w-3 shrink-0 rounded-full', level === 'alert' ? 'bg-bad' : level === 'warn' ? 'bg-warn' : 'bg-ok')} />
        <span className="min-w-0 flex-1">
          <span className="block text-base leading-snug text-ink">{driveTitle(r.startTime)}</span>
          <span className="block text-[13px] text-sub">{facts.filter(Boolean).join(' · ')}</span>
          {(found.length > 0 || chip) && (
            <span className="mt-1.5 flex flex-wrap gap-1.5">
              {found.slice(0, 4).map(i => <Chip key={i.label} tone={i.level === 'alert' ? 'bad' : 'warn'}>{i.label}</Chip>)}
              {chip}
            </span>
          )}
          {found.length === 0 && <span className="sr-only">No issues</span>}
        </span>
        {chevron}
      </button>
    );
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <ScreenHeader title="History" subtitle="Drives save by themselves" />
      {saved.length === 0 && !recordingId ? (
        <EmptyState icon={<Save className="h-7 w-7" />} title="No saved drives yet" text="Take the car for a drive with the adapter connected. It is saved here by itself." />
      ) : (
        <>
          <ListGroup>
            {recordingId && (
              <ListRow
                icon={<CircleDot className="h-5 w-5 animate-pulse text-bad" />}
                title="Now, recording"
                subtitle={`${minutes} min · ${s.recording.samples} readings`}
                right={<span className="flex items-center gap-2">{markChip(recordingId)}{chevron}</span>}
                onClick={openCurrent}
              />
            )}
            {saved.map(driveRow)}
          </ListGroup>
          {saved.length > 0 && (
            <div className="flex flex-col items-center">
              <p className="text-xs text-sub">{plural(saved.length, 'drive')} saved. Up to {MAX_STORED_RECORDS} are kept.</p>
              <Button variant="ghost" size="sm" className="text-sub" onClick={() => setConfirmAll(true)}>Delete all drives</Button>
            </div>
          )}
        </>
      )}

      {marks.loose.length > 0 && (
        <div>
          <SectionTitle>Marks without a drive</SectionTitle>
          <div className="space-y-2">
            {[...marks.loose].reverse().map(e => <EventRow key={e.id} event={e} onClick={() => setEventId(e.id)} />)}
          </div>
        </div>
      )}

      {selected && (
        <DriveDetailSheet
          record={selected}
          onClose={() => setSelected(null)}
          onBuildReport={rec => { setSelected(null); onBuildReport(rec); }}
          onDelete={selected.id === recordingId ? undefined : id => {
            forgetMarks([id]);
            SessionStorage.deleteRecord(id);
            setRecords(SessionStorage.getRecords());
            setSelected(null);
            obd.toast('success', 'Drive deleted.');
          }}
        />
      )}

      {eventId && <EventDetailSheet id={eventId} onClose={() => setEventId(null)} />}

      {confirmAll && (
        <Sheet
          title="Delete all saved drives?"
          subtitle={`${plural(saved.length, 'drive')} will be removed`}
          onClose={() => setConfirmAll(false)}
          footer={
            <div className="grid grid-cols-2 gap-3">
              <Button onClick={() => setConfirmAll(false)}>Cancel</Button>
              <Button
                variant="solidDanger"
                icon={<Trash2 className="h-4 w-4" />}
                onClick={() => {
                  forgetMarks(saved.map(r => r.id));
                  SessionStorage.clearAll();
                  setRecords([]);
                  setConfirmAll(false);
                  obd.toast('success', 'All saved drives deleted.');
                }}
              >
                Delete all
              </Button>
            </div>
          }
        >
          <p className="text-sm text-ink2">This permanently removes every saved drive from this phone, with the marks and voice notes made on them. Make a backup first if you may need them later.</p>
        </Sheet>
      )}
    </div>
  );
};
