import React, { useState } from 'react';
import { Download, Trash2, Save, FileJson, FileText, LineChart, AlertTriangle } from 'lucide-react';
import { DTC, FreezeFrameData, VehicleProfile, TerminalLog } from '../types/obd';
import { DriveRecord, SessionStorage, TelemetrySample } from '../services/storage/sessionStorage';
import { shareOrSavePdfFile, shareOrSaveTextFile } from '../services/storage/fileExport';
import { generateDriveDataPdf } from '../services/report/driveDataPdfGenerator';
import { Button, Card, Chip, EmptyState, SectionTitle, Sheet } from '../ui/primitives';
import { vehicleName } from '../ui/format';
import { obd } from '../state/obdController';
import { DriveDetailSheet } from './DriveDetailSheet';
import { DtcDetailSheet } from './DtcDetailSheet';

interface Props {
  vehicle: VehicleProfile;
  activeSamples: TelemetrySample[];
  logs: TerminalLog[];
  onClose: () => void;
  onBuildReport?: (rec?: DriveRecord) => void;
  onOpenBackup?: () => void;
}

export const RecordsSheet: React.FC<Props> = ({ vehicle, activeSamples, logs, onClose, onBuildReport, onOpenBackup }) => {
  const [records, setRecords] = useState<DriveRecord[]>(() => SessionStorage.getRecords());
  const [confirmAll, setConfirmAll] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<DriveRecord | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<DriveRecord | null>(null);
  const [selectedDtc, setSelectedDtc] = useState<{ dtc: DTC; freezeFrame: FreezeFrameData | null } | null>(null);
  const [exportingPdfId, setExportingPdfId] = useState<string | null>(null);

  const say = (res: { success: boolean; message: string }) => obd.toast(res.success ? 'success' : 'error', res.message);

  const exportDriveDataPdf = async (rec: DriveRecord) => {
    setExportingPdfId(rec.id);
    try {
      const doc = generateDriveDataPdf(rec);
      const vinTag = rec.vehicle.vin ? rec.vehicle.vin.slice(0, 8) : 'OBD';
      const filename = `OmniScan-DriveData-${vinTag}-${rec.id}.pdf`;
      say(await shareOrSavePdfFile(filename, doc.output('datauristring'), doc.output('blob'), 'Export Drive Data PDF'));
    } catch (err: any) {
      obd.toast('error', `Could not create drive data PDF: ${err?.message || 'unknown error'}`);
    } finally {
      setExportingPdfId(null);
    }
  };
  const stamp = Date.now();

  const exportActive = async () => {
    if (activeSamples.length === 0) return obd.toast('info', 'No data recorded in this session yet.');
    say(await shareOrSaveTextFile(`OmniScan-Drive-${vehicle.vin || 'OBD'}-${stamp}.csv`, SessionStorage.generateCsv(activeSamples, vehicle), 'text/csv', 'Export current drive'));
  };

  const exportLogs = async () => {
    if (logs.length === 0) return obd.toast('info', 'No adapter traffic logged yet.');
    const text = logs.map(l => `[${l.timestamp}] [${l.direction.toUpperCase()}] ${l.message}`).join('\n');
    say(await shareOrSaveTextFile(`OmniScan-AdapterLog-${stamp}.txt`, text, 'text/plain', 'Export adapter log'));
  };

  const saveNow = () => {
    if (obd.saveRecordingNow()) {
      setRecords(SessionStorage.getRecords());
      obd.toast('success', 'Saved to drive history.');
    } else {
      obd.toast('info', 'Not enough data to save yet.');
    }
  };

  const remove = (id: string) => {
    SessionStorage.deleteRecord(id);
    setRecords(SessionStorage.getRecords());
  };

  return (
    <>
      <Sheet title="Drive history" subtitle="Drives are saved automatically when the car is switched off" onClose={onClose} tall>
        <div className="space-y-5 pb-2">
          <div>
            <SectionTitle>Current session</SectionTitle>
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-300">
                  {activeSamples.length} samples recorded{activeSamples.length === 0 ? '. Recording starts when the engine starts.' : '.'}
                </span>
                {onBuildReport && activeSamples.length > 0 && (
                  <button
                    onClick={() => {
                      onClose();
                      const snap = obd.getCurrentDriveSnapshot();
                      onBuildReport(snap || undefined);
                    }}
                    className="text-xs font-semibold text-cyan-400 hover:text-cyan-300"
                  >
                    Build report &rarr;
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button size="sm" icon={<Download className="h-4 w-4" />} onClick={exportActive} disabled={activeSamples.length === 0}>CSV</Button>
                <Button size="sm" icon={<FileText className="h-4 w-4" />} onClick={exportLogs} disabled={logs.length === 0}>Adapter log</Button>
              </div>
              <Button size="sm" block icon={<Save className="h-4 w-4" />} onClick={saveNow} disabled={activeSamples.length < 5}>Save to history now</Button>
            </Card>
          </div>

          <div>
            <SectionTitle action={
              <div className="flex items-center gap-3">
                {onOpenBackup && (
                  <button
                    onClick={onOpenBackup}
                    className="text-xs font-semibold text-cyan-400 hover:text-cyan-300"
                  >
                    Backup / Restore
                  </button>
                )}
                {records.length > 0 && (
                  <button className="text-sm text-slate-400 hover:text-red-300" onClick={() => setConfirmAll(true)}>Delete all</button>
                )}
              </div>
            }>Saved drives</SectionTitle>
            {records.length === 0 ? (
              <EmptyState icon={<Save className="h-7 w-7" />} title="No saved drives yet" text="Take the car for a drive with the adapter connected. It is saved here by itself." />
            ) : (
              <div className="space-y-2">
                {records.map(rec => (
                  <Card
                    key={rec.id}
                    className="space-y-2.5 p-3.5 transition-colors hover:border-slate-700 cursor-pointer active:scale-[0.99]"
                    onClick={() => setSelectedRecord(rec)}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-white">{rec.dateFormatted}</span>
                          <Chip tone="info" className="py-0 text-[10px]"><LineChart className="h-3 w-3 mr-0.5 inline" />Charts</Chip>
                        </div>
                        <div className="truncate text-xs text-slate-400 mt-0.5">
                          {vehicleName(rec.vehicle) || 'Unknown vehicle'} · {rec.durationFormatted} ({rec.sampleCount} pts)
                        </div>
                      </div>
                      <button
                        aria-label="Delete drive"
                        onClick={(e) => { e.stopPropagation(); setPendingDelete(rec); }}
                        className="p-1.5 text-slate-500 hover:text-red-300 rounded-lg hover:bg-slate-800 shrink-0"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5 items-center">
                      {rec.stats.distanceMiles !== undefined && rec.stats.distanceMiles > 0 && (
                        <Chip tone="info" className="font-semibold">{rec.stats.distanceMiles.toFixed(1)} mi</Chip>
                      )}
                      <Chip>Peak {rec.stats.peakRpm} RPM</Chip>
                      <Chip>Top {rec.stats.topSpeedMph} mph</Chip>
                      <Chip>Max {rec.stats.maxCoolantF}°F</Chip>
                      {rec.milActive === true && (
                        <Chip tone="bad" className="font-semibold">
                          <AlertTriangle className="h-3 w-3 mr-0.5 inline text-red-400" />
                          CEL ON
                        </Chip>
                      )}
                      {rec.milActive === false && rec.dtcCount > 0 && (
                        <Chip tone="warn" className="text-slate-300">
                          CEL OFF
                        </Chip>
                      )}
                      {rec.dtcs && rec.dtcs.length > 0 ? (
                        Array.from(new Map(rec.dtcs.map(d => [d.code, d])).values()).map(d => (
                          <button
                            key={d.code}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedDtc({ dtc: d, freezeFrame: rec.freezeFrame ?? null });
                            }}
                            className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/15 hover:bg-red-500/25 active:bg-red-500/35 px-2.5 py-0.5 font-mono text-xs font-bold text-red-300 transition-colors cursor-pointer"
                          >
                            {d.code}
                          </button>
                        ))
                      ) : rec.dtcCount > 0 ? (
                        <Chip tone="warn">{rec.dtcCount} code{rec.dtcCount === 1 ? '' : 's'} (unrecorded)</Chip>
                      ) : (
                        <Chip tone="ok">Clean</Chip>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-0.5" onClick={(e) => e.stopPropagation()}>
                      <Button size="sm" icon={<LineChart className="h-3.5 w-3.5 text-cyan-300" />} loading={exportingPdfId === rec.id} onClick={() => void exportDriveDataPdf(rec)}>PDF</Button>
                      <Button size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={async () => say(await shareOrSaveTextFile(`OmniScan-Drive-${rec.id}.csv`, SessionStorage.generateCsv(rec.samples, rec.vehicle, rec), 'text/csv', 'Export drive'))}>CSV</Button>
                      <Button size="sm" icon={<FileJson className="h-3.5 w-3.5" />} onClick={async () => say(await shareOrSaveTextFile(`OmniScan-Drive-${rec.id}.json`, SessionStorage.generateJson(rec), 'application/json', 'Export drive'))}>JSON</Button>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        </div>
      </Sheet>

      {selectedRecord && (
        <DriveDetailSheet
          record={selectedRecord}
          onClose={() => setSelectedRecord(null)}
          onBuildReport={rec => {
            setSelectedRecord(null);
            if (onBuildReport) {
              onClose();
              onBuildReport(rec);
            }
          }}
          onDelete={id => {
            remove(id);
            setSelectedRecord(null);
          }}
        />
      )}

      {selectedDtc && (
        <DtcDetailSheet
          dtc={selectedDtc.dtc}
          freezeFrame={selectedDtc.freezeFrame}
          onClose={() => setSelectedDtc(null)}
        />
      )}

      {pendingDelete && (
        <Sheet
          title="Delete this drive?"
          subtitle={pendingDelete.dateFormatted}
          onClose={() => setPendingDelete(null)}
          footer={
            <div className="grid grid-cols-2 gap-3">
              <Button onClick={() => setPendingDelete(null)}>Cancel</Button>
              <Button
                variant="solidDanger"
                icon={<Trash2 className="h-4 w-4" />}
                onClick={() => {
                  remove(pendingDelete.id);
                  setPendingDelete(null);
                  obd.toast('info', 'Drive deleted.');
                }}
              >
                Delete drive
              </Button>
            </div>
          }
        >
          <div className="space-y-3 text-sm text-slate-300">
            <Card className="space-y-1 bg-slate-950/70">
              <div className="font-semibold text-white">{pendingDelete.dateFormatted}</div>
              <div className="text-xs text-slate-400">
                {vehicleName(pendingDelete.vehicle) || 'Unknown vehicle'} · {pendingDelete.durationFormatted} ({pendingDelete.sampleCount} pts)
              </div>
            </Card>
            <p>This permanently deletes the recorded drive and its telemetry data from your device. Export it to CSV or JSON first if you want to keep a copy.</p>
          </div>
        </Sheet>
      )}

      {confirmAll && (
        <Sheet
          title="Delete all saved drives?"
          subtitle={`${records.length} drive${records.length === 1 ? '' : 's'} will be removed`}
          onClose={() => setConfirmAll(false)}
          footer={
            <div className="grid grid-cols-2 gap-3">
              <Button onClick={() => setConfirmAll(false)}>Cancel</Button>
              <Button
                variant="solidDanger"
                icon={<Trash2 className="h-4 w-4" />}
                onClick={() => {
                  SessionStorage.clearAll();
                  setRecords([]);
                  setConfirmAll(false);
                  obd.toast('info', 'All saved drives deleted.');
                }}
              >
                Delete all
              </Button>
            </div>
          }
        >
          <div className="space-y-3 text-sm text-slate-300">
            <p>This permanently removes all <span className="font-semibold text-white">{records.length}</span> saved drives from your device. Consider creating a Backup first if you may need this history later.</p>
          </div>
        </Sheet>
      )}
    </>
  );
};
