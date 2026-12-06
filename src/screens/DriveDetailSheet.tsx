import React, { useMemo, useState } from 'react';
import {
  Download, FileJson, Trash2, FileText, LineChart, Table,
  Search, ChevronLeft, ChevronRight, AlertTriangle
} from 'lucide-react';
import { DTC } from '../types/obd';
import { DriveRecord, SessionStorage } from '../services/storage/sessionStorage';
import { shareOrSavePdfFile, shareOrSaveTextFile } from '../services/storage/fileExport';
import { generateDriveDataPdf } from '../services/report/driveDataPdfGenerator';
import { DriveHistoricalGraph } from '../components/DriveHistoricalGraph';
import { Button, Card, Chip, EmptyState, SectionTitle, Segmented, Sheet, Stat } from '../ui/primitives';
import { vehicleName } from '../ui/format';
import { obd } from '../state/obdController';
import { cn } from '../utils/cn';
import { DtcRow } from './DtcRow';
import { DtcDetailSheet } from './DtcDetailSheet';

type DetailTab = 'charts' | 'data' | 'summary';

interface Props {
  record: DriveRecord;
  onClose: () => void;
  onBuildReport: (rec: DriveRecord) => void;
  onDelete: (id: string) => void;
}

export const DriveDetailSheet: React.FC<Props> = ({ record, onClose, onBuildReport, onDelete }) => {
  const [tab, setTab] = useState<DetailTab>('charts');
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'moving' | 'load' | 'accel'>('all');
  const [page, setPage] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [selectedDtc, setSelectedDtc] = useState<DTC | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const pageSize = 50;

  const say = (res: { success: boolean; message: string }) =>
    obd.toast(res.success ? 'success' : 'error', res.message);

  const exportCsv = async () => {
    const csv = SessionStorage.generateCsv(record.samples, record.vehicle, record);
    say(await shareOrSaveTextFile(`OmniScan-Drive-${record.id}.csv`, csv, 'text/csv', 'Export drive CSV'));
  };

  const exportJson = async () => {
    const json = SessionStorage.generateJson(record);
    say(await shareOrSaveTextFile(`OmniScan-Drive-${record.id}.json`, json, 'application/json', 'Export drive JSON'));
  };

  const exportDataPdf = async () => {
    setExportingPdf(true);
    try {
      const doc = generateDriveDataPdf(record);
      const vinTag = record.vehicle.vin ? record.vehicle.vin.slice(0, 8) : 'OBD';
      const filename = `OmniScan-DriveData-${vinTag}-${record.id}.pdf`;
      const res = await shareOrSavePdfFile(filename, doc.output('datauristring'), doc.output('blob'), 'Export Drive Data PDF');
      say(res);
    } catch (err: any) {
      obd.toast('error', `Could not create drive data PDF: ${err?.message || 'unknown error'}`);
    } finally {
      setExportingPdf(false);
    }
  };

  // Filtered samples for data log table
  const filteredSamples = useMemo(() => {
    let result = record.samples;

    if (filterMode === 'moving') {
      result = result.filter(s => s.speedMph > 0);
    } else if (filterMode === 'load') {
      result = result.filter(s => s.engineLoadPct >= 40);
    } else if (filterMode === 'accel') {
      result = result.filter(s => s.rpm >= 2800 || s.throttlePosPct >= 40);
    }

    if (search.trim()) {
      const q = search.toLowerCase().trim();
      result = result.filter(s =>
        s.timeFormatted.toLowerCase().includes(q) ||
        String(s.rpm).includes(q) ||
        String(s.speedMph).includes(q)
      );
    }

    return result;
  }, [record.samples, filterMode, search]);

  const totalPages = Math.max(1, Math.ceil(filteredSamples.length / pageSize));
  const currentPage = Math.min(page, totalPages - 1);
  const pageSamples = useMemo(() => {
    const start = currentPage * pageSize;
    return filteredSamples.slice(start, start + pageSize);
  }, [filteredSamples, currentPage, pageSize]);

  const carTitle = vehicleName(record.vehicle) || 'OBD-II Vehicle';

  return (
    <>
      <Sheet
        title={record.dateFormatted}
        subtitle={`${carTitle} · ${record.durationFormatted} (${record.sampleCount} pts)`}
        onClose={onClose}
        tall
        footer={
          <div className="space-y-2">
            <Button
              variant="primary"
              block
              icon={<FileText className="h-4 w-4" />}
              onClick={() => onBuildReport(record)}
            >
              Build Diagnostic Report
            </Button>
            <div className="grid grid-cols-3 gap-2">
              <Button
                size="sm"
                loading={exportingPdf}
                icon={<LineChart className="h-4 w-4 text-cyan-300" />}
                onClick={exportDataPdf}
              >
                PDF
              </Button>
              <Button size="sm" icon={<Download className="h-4 w-4" />} onClick={exportCsv}>
                CSV
              </Button>
              <Button size="sm" icon={<FileJson className="h-4 w-4" />} onClick={exportJson}>
                JSON
              </Button>
            </div>
          </div>
        }
      >
      <div className="space-y-4 pb-2">
        {/* Metric summary grid */}
        <div className="grid grid-cols-3 gap-2">
          <Stat label="Top Speed" value={record.stats.topSpeedMph} unit="mph" tone="info" />
          <Stat label="Peak RPM" value={record.stats.peakRpm} unit="rpm" tone="default" />
          <Stat label="Max Coolant" value={record.stats.maxCoolantF} unit="°F" tone={record.stats.maxCoolantF >= 225 ? 'bad' : record.stats.maxCoolantF >= 210 ? 'warn' : 'ok'} />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Stat label="Avg Battery" value={record.stats.avgBatteryVolts.toFixed(1)} unit="V" />
          <Stat label="Avg Load" value={`${record.stats.avgEngineLoadPct.toFixed(0)}%`} />
          <Stat label="DTCs" value={record.dtcCount} tone={record.dtcCount > 0 ? 'bad' : 'ok'} />
        </div>

        {/* CEL / DTC Alert Banner */}
        {(record.milActive === true || (record.dtcCount > 0) || (record.dtcs && record.dtcs.length > 0)) && (
          <div className="rounded-xl border border-red-500/40 bg-red-950/30 p-3 text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-red-400 shrink-0" />
                <span className="font-semibold text-red-300">
                  {record.milActive === true
                    ? 'Check Engine Light (MIL) ON'
                    : record.milActive === false
                    ? 'Diagnostic Trouble Codes (CEL is OFF)'
                    : 'Diagnostic Trouble Codes (CEL status not saved)'}
                </span>
              </div>
              <Chip tone={record.milActive === true ? 'bad' : 'warn'}>
                {record.dtcs?.length ?? record.dtcCount} DTC{(record.dtcs?.length ?? record.dtcCount) === 1 ? '' : 's'}
              </Chip>
            </div>
            {record.dtcs && record.dtcs.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {record.dtcs.map((d, i) => (
                  <button
                    key={d.code + d.type + i}
                    type="button"
                    onClick={() => setSelectedDtc(d)}
                    className="inline-flex items-center gap-1 rounded bg-red-900/40 hover:bg-red-900/70 active:bg-red-900/90 px-2 py-0.5 font-mono text-[11px] font-semibold text-red-200 border border-red-700/50 transition-colors cursor-pointer"
                  >
                    {d.code}
                    {d.type && <span className="text-[10px] text-red-400 font-normal">({d.type})</span>}
                    <ChevronRight className="h-3 w-3 text-red-400" />
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-slate-300">
                {record.dtcCount} trouble code{record.dtcCount === 1 ? '' : 's'} recorded during this drive (individual code details were not saved in this recording).
              </p>
            )}
          </div>
        )}

        {/* Tab Selector */}
        <Segmented<DetailTab>
          value={tab}
          onChange={t => { setTab(t); setPage(0); }}
          options={[
            { id: 'charts', label: 'Charts' },
            { id: 'data', label: 'Data Log', badge: record.samples.length },
            { id: 'summary', label: 'Overview' },
          ]}
        />

        {/* Tab 1: Interactive Charts */}
        {tab === 'charts' && (
          <div className="space-y-3 animate-fade-in">
            {record.samples.length < 2 ? (
              <EmptyState
                icon={<LineChart className="h-7 w-7" />}
                title="No chart data recorded"
                text="This drive ended before sufficient samples were gathered."
              />
            ) : (
              <DriveHistoricalGraph samples={record.samples} height={260} />
            )}
          </div>
        )}

        {/* Tab 2: Tabular Data Log */}
        {tab === 'data' && (
          <div className="space-y-3 animate-fade-in">
            {/* Search and filters */}
            <div className="space-y-2">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type="text"
                  value={search}
                  onChange={e => { setSearch(e.target.value); setPage(0); }}
                  placeholder="Filter by time, rpm, or speed..."
                  className="w-full rounded-xl border border-slate-800 bg-slate-900/90 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                <div className="flex gap-1">
                  <button
                    onClick={() => { setFilterMode('all'); setPage(0); }}
                    className={cn(
                      'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                      filterMode === 'all' ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40' : 'bg-slate-900 text-slate-400 hover:text-white'
                    )}
                  >
                    All ({record.samples.length})
                  </button>
                  <button
                    onClick={() => { setFilterMode('moving'); setPage(0); }}
                    className={cn(
                      'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                      filterMode === 'moving' ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40' : 'bg-slate-900 text-slate-400 hover:text-white'
                    )}
                  >
                    Moving
                  </button>
                  <button
                    onClick={() => { setFilterMode('accel'); setPage(0); }}
                    className={cn(
                      'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                      filterMode === 'accel' ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40' : 'bg-slate-900 text-slate-400 hover:text-white'
                    )}
                  >
                    High RPM
                  </button>
                  <button
                    onClick={() => { setFilterMode('load'); setPage(0); }}
                    className={cn(
                      'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                      filterMode === 'load' ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40' : 'bg-slate-900 text-slate-400 hover:text-white'
                    )}
                  >
                    Load &ge; 40%
                  </button>
                </div>
                <span className="text-slate-500">
                  {filteredSamples.length} matches
                </span>
              </div>
            </div>

            {/* Table Container */}
            {filteredSamples.length === 0 ? (
              <EmptyState
                icon={<Table className="h-6 w-6" />}
                title="No samples match filter"
                text="Try adjusting your search criteria."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/80">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900/90 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="px-2.5 py-2 font-medium">Time</th>
                      <th className="px-2.5 py-2 font-medium text-right text-cyan-400">RPM</th>
                      <th className="px-2.5 py-2 font-medium text-right text-amber-400">MPH</th>
                      <th className="px-2.5 py-2 font-medium text-right text-emerald-400">Thr %</th>
                      <th className="px-2.5 py-2 font-medium text-right text-pink-400">Cool °F</th>
                      <th className="px-2.5 py-2 font-medium text-right text-purple-400">Load %</th>
                      <th className="px-2.5 py-2 font-medium text-right text-orange-400">Batt V</th>
                      <th className="px-2.5 py-2 font-medium text-right text-blue-400">STFT</th>
                      <th className="px-2.5 py-2 font-medium text-right text-indigo-400">LTFT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900 text-slate-200 tabular-nums">
                    {pageSamples.map((s, idx) => (
                      <tr key={s.timestamp + '-' + idx} className="hover:bg-slate-900/40 transition-colors">
                        <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                          {s.timeFormatted}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-medium">{s.rpm}</td>
                        <td className="px-2.5 py-1.5 text-right font-medium">{s.speedMph}</td>
                        <td className="px-2.5 py-1.5 text-right">{s.throttlePosPct}%</td>
                        <td className="px-2.5 py-1.5 text-right">{s.coolantTempF}°</td>
                        <td className="px-2.5 py-1.5 text-right">{s.engineLoadPct}%</td>
                        <td className="px-2.5 py-1.5 text-right">{s.batteryVoltage.toFixed(1)}</td>
                        <td className="px-2.5 py-1.5 text-right">{s.stftBank1Pct > 0 ? `+${s.stftBank1Pct}` : s.stftBank1Pct}%</td>
                        <td className="px-2.5 py-1.5 text-right">{s.ltftBank1Pct > 0 ? `+${s.ltftBank1Pct}` : s.ltftBank1Pct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination footer */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between px-1 text-xs text-slate-400">
                <Button
                  size="sm"
                  disabled={currentPage === 0}
                  onClick={() => setPage(p => Math.max(0, p - 1))}
                  icon={<ChevronLeft className="h-4 w-4" />}
                >
                  Prev
                </Button>
                <span>
                  Page {currentPage + 1} of {totalPages}
                </span>
                <Button
                  size="sm"
                  disabled={currentPage >= totalPages - 1}
                  onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
                  icon={<ChevronRight className="h-4 w-4" />}
                >
                  Next
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Overview & Stats */}
        {tab === 'summary' && (
          <div className="space-y-4 animate-fade-in">
            <div>
              <SectionTitle>Vehicle Information</SectionTitle>
              <Card className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-400">Vehicle</span>
                  <span className="font-semibold text-white">{carTitle}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">VIN</span>
                  <span className="font-mono text-slate-200">{record.vehicle.vin || 'Not reported'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Protocol</span>
                  <span className="text-slate-200">{record.vehicle.protocol || 'ISO 15765-4 (CAN)'}</span>
                </div>
                {record.vehicle.engine && (
                  <div className="flex justify-between">
                    <span className="text-slate-400">Engine</span>
                    <span className="text-slate-200">{record.vehicle.engine}</span>
                  </div>
                )}
              </Card>
            </div>

            <div>
              <SectionTitle>Drive Details</SectionTitle>
              <Card className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-400">Date & Time</span>
                  <span className="text-slate-200">{record.dateFormatted}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Duration</span>
                  <span className="font-semibold text-white">{record.durationFormatted}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Total Samples</span>
                  <span className="text-slate-200">{record.sampleCount}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Check Engine Light (MIL)</span>
                  <span className={record.milActive === true ? 'font-semibold text-red-400' : record.milActive === false ? 'text-emerald-400' : 'text-slate-400 italic'}>
                    {record.milActive === true ? 'ON (Fault Active)' : record.milActive === false ? 'OFF (Normal)' : 'Not recorded'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Trouble Codes</span>
                  <span className={record.dtcs && record.dtcs.length > 0 ? 'font-semibold text-red-400' : record.dtcCount > 0 ? 'font-semibold text-amber-400' : record.dtcCount === 0 ? 'text-emerald-400' : 'text-slate-400 italic'}>
                    {record.dtcs && record.dtcs.length > 0
                      ? `${record.dtcs.length} codes recorded`
                      : record.dtcCount > 0
                      ? `${record.dtcCount} codes (details not recorded)`
                      : record.dtcCount === 0
                      ? '0 codes (Clean)'
                      : 'Not recorded'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Distance with MIL</span>
                  <span className="text-slate-200">
                    {record.distanceWithMILMiles !== undefined ? `${record.distanceWithMILMiles} miles` : 'Not recorded'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Distance Since Cleared</span>
                  <span className="text-slate-200">
                    {record.distanceSinceClearMiles !== undefined ? `${record.distanceSinceClearMiles} miles` : 'Not recorded'}
                  </span>
                </div>
              </Card>
            </div>

            <div>
              <SectionTitle>Drive Dynamics & Performance</SectionTitle>
              <Card className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-400">Total Distance</span>
                  <span className="font-semibold text-white">
                    {record.stats.distanceMiles !== undefined ? `${record.stats.distanceMiles.toFixed(2)} miles` : 'Not recorded'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Drive / Idle Time</span>
                  <span className="text-slate-200">
                    {record.stats.driveTimeSeconds ? `${Math.floor(record.stats.driveTimeSeconds / 60)}m ${record.stats.driveTimeSeconds % 60}s` : '—'} driving · {record.stats.idleTimeSeconds ? `${Math.floor(record.stats.idleTimeSeconds / 60)}m ${record.stats.idleTimeSeconds % 60}s` : '—'} idle
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Driving Events</span>
                  <span className="text-slate-200">
                    {record.stats.hardBrakingCount ?? 0} hard stops · {record.stats.rapidAccelCount ?? 0} rapid accels
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Coolant Range</span>
                  <span className="text-slate-200">
                    {record.stats.minCoolantF ? `${record.stats.minCoolantF}°F – ${record.stats.maxCoolantF}°F` : `${record.stats.maxCoolantF}°F`} {record.stats.avgCoolantF ? `(avg ${record.stats.avgCoolantF}°F)` : ''}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Battery Range</span>
                  <span className="text-slate-200">
                    {record.stats.minBatteryVolts ? `${record.stats.minBatteryVolts.toFixed(1)}V – ${record.stats.maxBatteryVolts?.toFixed(1) ?? '—'}V` : `${record.stats.avgBatteryVolts.toFixed(1)}V`} (avg {record.stats.avgBatteryVolts.toFixed(1)}V)
                  </span>
                </div>
              </Card>
            </div>

            {record.dtcs && record.dtcs.length > 0 && (
              <div>
                <SectionTitle>Recorded Trouble Codes ({record.dtcs.length})</SectionTitle>
                <div className="space-y-2">
                  {record.dtcs.map((d, i) => (
                    <DtcRow key={d.code + d.type + i} dtc={d} onClick={() => setSelectedDtc(d)} />
                  ))}
                </div>
              </div>
            )}

            {record.monitors && record.monitors.length > 0 && (
              <div>
                <SectionTitle>Emissions Readiness Monitors ({record.monitors.length})</SectionTitle>
                <div className="grid grid-cols-2 gap-2">
                  {record.monitors.map(m => (
                    <Card key={m.id} className="p-2 text-xs flex items-center justify-between">
                      <span className="text-slate-300 truncate mr-1">{m.name}</span>
                      <Chip tone={m.status === 'ready' ? 'ok' : m.status === 'not_ready' ? 'bad' : 'default'}>
                        {m.status === 'ready' ? 'Ready' : m.status === 'not_ready' ? 'Incomplete' : 'N/A'}
                      </Chip>
                    </Card>
                  ))}
                </div>
              </div>
            )}

            {record.freezeFrame && (
              <div>
                <SectionTitle>Freeze Frame Data ({record.freezeFrame.dtc})</SectionTitle>
                <Card className="space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Triggering Code</span>
                    <span className="font-mono font-bold text-amber-400">{record.freezeFrame.dtc}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">RPM at Freeze</span>
                    <span className="text-white">{record.freezeFrame.rpm} RPM</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Speed at Freeze</span>
                    <span className="text-white">{record.freezeFrame.speed} mph</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Coolant Temp</span>
                    <span className="text-white">{record.freezeFrame.coolantTempF}°F</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Engine Load</span>
                    <span className="text-white">{record.freezeFrame.engineLoadPct}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Short-Term Fuel Trim</span>
                    <span className="text-white">{record.freezeFrame.stftBank1Pct}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Long-Term Fuel Trim</span>
                    <span className="text-white">{record.freezeFrame.ltftBank1Pct}%</span>
                  </div>
                </Card>
              </div>
            )}

            <div>
              <SectionTitle>Delete Drive</SectionTitle>
              <Card className="space-y-3 border-red-500/30 bg-red-500/[0.04]">
                <p className="text-xs text-slate-400">
                  Permanently remove this drive record from device storage.
                </p>
                {confirmDelete ? (
                  <div className="flex gap-2">
                    <Button
                      variant="solidDanger"
                      size="sm"
                      block
                      onClick={() => onDelete(record.id)}
                    >
                      Confirm Delete
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => setConfirmDelete(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="danger"
                    size="sm"
                    block
                    icon={<Trash2 className="h-4 w-4" />}
                    onClick={() => setConfirmDelete(true)}
                  >
                    Delete this Drive
                  </Button>
                )}
              </Card>
            </div>
          </div>
        )}
      </div>
      </Sheet>

      {selectedDtc && (
        <DtcDetailSheet
          dtc={selectedDtc}
          freezeFrame={record.freezeFrame ?? null}
          onClose={() => setSelectedDtc(null)}
        />
      )}
    </>
  );
};
