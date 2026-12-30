import React, { useMemo, useState } from 'react';
import {
  Download, FileJson, Trash2, FileText, LineChart, Table,
  Search, ChevronLeft, ChevronRight, AlertTriangle
} from 'lucide-react';
import { DTC } from '../types/obd';
import { DriveRecord, SessionStorage } from '../services/storage/sessionStorage';
import { shareOrSavePdfFile, shareOrSaveTextFile } from '../services/storage/fileExport';
import { generateDriveDataPdf } from '../services/report/driveDataPdfGenerator';
import { analyzeDriveTelemetry, SeverityLevel } from '../services/report/driveAnalytics';
import { worstLevel } from '../services/report/liveSeverity';
import { DriveHistoricalGraph } from '../components/DriveHistoricalGraph';
import { DriveAnalysisPanel, severityToTone } from '../components/DriveAnalysisPanel';
import { Button, Card, Chip, Dropdown, EmptyState, ListGroup, ListRow, SectionTitle, Segmented, Sheet, Stat } from '../ui/primitives';
import { driveTitle, notRecorded, vehicleName } from '../ui/format';
import { useDriveReadings } from '../ui/useCarReadings';
import { codeForField } from '../services/storage/carReadings';
import { obd } from '../state/obdController';
import { DtcRow } from './DtcRow';
import { DtcDetailSheet } from './DtcDetailSheet';
import { useEvents } from '../state/events';
import { EventStorage } from '../services/events/eventStorage';
import { eventMarkers } from '../services/events/eventExport';
import { EventDetailSheet, EventRow } from './EventsSheet';

type DetailTab = 'summary' | 'charts' | 'data';
type FilterMode = 'all' | 'moving' | 'load' | 'accel';

/** Color only what is a problem; healthy boxes stay plain. */
const problemTone = (level: SeverityLevel | undefined) => (level === 'alert' ? 'bad' : level === 'warn' ? 'warn' : 'default');

interface Props {
  record: DriveRecord;
  onClose: () => void;
  onBuildReport: (rec: DriveRecord) => void;
  /** absent for the drive still being recorded */
  onDelete?: (id: string) => void;
}

export const DriveDetailSheet: React.FC<Props> = ({ record, onClose, onBuildReport, onDelete }) => {
  const [tab, setTab] = useState<DetailTab>('summary');
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [page, setPage] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [allDetails, setAllDetails] = useState(false);
  const [selectedDtc, setSelectedDtc] = useState<DTC | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [eventId, setEventId] = useState<string | null>(null);
  const pageSize = 50;
  const events = useEvents();
  const driveEvents = useMemo(() => EventStorage.forDrive(record, events), [record, events]);
  const markerTimes = useMemo(() => driveEvents.map(e => e.timestamp), [driveEvents]);
  // numbered like the flags on the charts
  const markList = driveEvents.length > 0 && (
    <div>
      <SectionTitle>Marks on this drive</SectionTitle>
      <div className="space-y-2">
        {driveEvents.map((e, i) => <EventRow key={e.id} event={e} number={i + 1} timeOnly onClick={() => setEventId(e.id)} />)}
      </div>
    </div>
  );

  const analysis = useMemo(() => analyzeDriveTelemetry(record), [record]);
  const longTrim = useMemo(() => {
    const values = record.samples.map(s => s.ltftBank1Pct).filter(v => Number.isFinite(v) && v !== 0);
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  }, [record]);
  const flaggedCount = useMemo(
    () => analysis.findings.filter(f => f.severity !== 'ok').length,
    [analysis]
  );

  const say = (res: { success: boolean; message: string }) =>
    obd.toast(res.success ? 'success' : 'error', res.message);

  const exportCsv = async () => {
    const csv = SessionStorage.generateCsv(record.samples, record.vehicle, record, eventMarkers(driveEvents));
    say(await shareOrSaveTextFile(`OmniScan-Drive-${record.id}.csv`, csv, 'text/csv', 'Export drive CSV'));
  };

  const exportJson = async () => {
    const json = SessionStorage.generateJson(record, driveEvents);
    say(await shareOrSaveTextFile(`OmniScan-Drive-${record.id}.json`, json, 'application/json', 'Export drive JSON'));
  };

  const exportDataPdf = async () => {
    setExportingPdf(true);
    try {
      const doc = generateDriveDataPdf(record, eventMarkers(driveEvents));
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
  const missing = notRecorded(record);
  const car = useDriveReadings(record);

  return (
    <>
      <Sheet
        title={driveTitle(record.startTime)}
        subtitle={carTitle}
        onClose={onClose}
        tall
        action={<Button size="sm" variant="primary" onClick={() => setSharing(true)}>Share</Button>}
      >
      <div className="space-y-4 pb-2">
        {/* Tab Selector */}
        <Segmented<DetailTab>
          value={tab}
          onChange={t => { setTab(t); setPage(0); }}
          options={[
            { id: 'summary', label: 'Summary', badge: flaggedCount || undefined },
            { id: 'charts', label: 'Charts' },
            { id: 'data', label: 'Data' },
          ]}
        />

        {/* Summary */}
        {tab === 'summary' && (
          <div className="space-y-4 animate-fade-in">
            <div className="grid grid-cols-3 gap-2">
              <Stat label="Time" value={record.durationFormatted} />
              <Stat label="Distance" value={record.stats.distanceMiles !== undefined ? record.stats.distanceMiles.toFixed(1) : '—'} unit="mi" />
              <Stat label="Codes" value={record.dtcCount} tone={record.dtcCount > 0 ? (record.milActive === true ? 'bad' : 'warn') : 'default'} />
              <Stat label="Hottest" value={record.stats.maxCoolantF || '—'} unit="°F" tone={problemTone(analysis.kpiStatus.coolant)} />
              <Stat label="Battery" value={record.stats.avgBatteryVolts ? record.stats.avgBatteryVolts.toFixed(1) : '—'} unit="V" tone={problemTone(analysis.kpiStatus.battery)} />
              <Stat label="Fuel trim" value={longTrim === null ? '—' : `${longTrim > 0 ? '+' : ''}${Math.round(longTrim)}`} unit="%" tone={problemTone(worstLevel(analysis.sensorStatus.ltftBank1Pct, analysis.sensorStatus.stftBank1Pct))} />
            </div>

            {(record.milActive === true || (record.dtcCount > 0) || (record.dtcs && record.dtcs.length > 0)) && (
              <div className="rounded-2xl bg-bad/10 p-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-bad shrink-0" />
                    <span className="font-semibold text-bad">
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
                        className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-lg bg-surface px-2 font-mono text-[11px] font-semibold text-bad active:bg-surface2"
                      >
                        {d.code}
                        {d.type && <span className="text-[10px] text-bad font-normal">({d.type})</span>}
                        <ChevronRight className="h-3 w-3 text-bad" />
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-ink2">
                    {record.dtcCount} trouble code{record.dtcCount === 1 ? '' : 's'} recorded during this drive (individual code details were not saved in this recording).
                  </p>
                )}
              </div>
            )}

            {missing.length > 0 && (
              <Card tone="info" className="text-sm text-ink2">
                <span className="font-semibold text-ink">Not recorded on this drive: </span>{missing.join(', ')}.
              </Card>
            )}

            {markList}

            <DriveAnalysisPanel
              analysis={analysis}
              dtcs={record.dtcs}
              onSelectDtc={d => setSelectedDtc(d)}
            />

            <button type="button" onClick={() => setAllDetails(v => !v)} aria-expanded={allDetails} className="w-full rounded-2xl bg-surface px-4 py-3 text-left text-base text-ink active:bg-surface2">
              {allDetails ? 'Hide details' : 'All details'}
            </button>
            {allDetails && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2">
                  <Stat label="Top Speed" value={record.stats.topSpeedMph} unit="mph" tone="info" />
                  <Stat label="Peak RPM" value={record.stats.peakRpm} unit="rpm" tone={analysis.kpiStatus.rpm === 'ok' ? 'default' : severityToTone(analysis.kpiStatus.rpm)} />
                  <Stat label="Max Coolant" value={record.stats.maxCoolantF} unit="°F" tone={severityToTone(analysis.kpiStatus.coolant)} />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <Stat label="Avg Battery" value={record.stats.avgBatteryVolts.toFixed(1)} unit="V" tone={analysis.kpiStatus.battery === 'ok' ? 'default' : severityToTone(analysis.kpiStatus.battery)} />
                  <Stat label="Avg Load" value={`${record.stats.avgEngineLoadPct.toFixed(0)}%`} tone={analysis.kpiStatus.load === 'ok' ? 'default' : severityToTone(analysis.kpiStatus.load)} />
                  <Stat label="DTCs" value={record.dtcCount} tone={record.dtcCount > 0 ? 'bad' : 'ok'} />
                </div>

            <div>
              <SectionTitle>Vehicle Information</SectionTitle>
              <Card className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-sub">Vehicle</span>
                  <span className="font-semibold text-ink">{carTitle}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sub">VIN</span>
                  <span className="font-mono text-ink">{record.vehicle.vin || 'Not reported'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sub">Protocol</span>
                  <span className="text-ink">{record.vehicle.protocol || 'ISO 15765-4 (CAN)'}</span>
                </div>
                {record.vehicle.engine && (
                  <div className="flex justify-between">
                    <span className="text-sub">Engine</span>
                    <span className="text-ink">{record.vehicle.engine}</span>
                  </div>
                )}
              </Card>
            </div>

            <div>
              <SectionTitle>Drive Details</SectionTitle>
              <Card className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-sub">Date & Time</span>
                  <span className="text-ink">{record.dateFormatted}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sub">Duration</span>
                  <span className="font-semibold text-ink">{record.durationFormatted}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sub">Total Samples</span>
                  <span className="text-ink">{record.sampleCount}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sub">Check Engine Light (MIL)</span>
                  <span className={record.milActive === true ? 'font-semibold text-bad' : record.milActive === false ? 'text-ok' : 'text-sub italic'}>
                    {record.milActive === true ? 'ON (Fault Active)' : record.milActive === false ? 'OFF (Normal)' : 'Not recorded'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sub">Trouble Codes</span>
                  <span className={record.dtcs && record.dtcs.length > 0 ? 'font-semibold text-bad' : record.dtcCount > 0 ? 'font-semibold text-warn' : record.dtcCount === 0 ? 'text-ok' : 'text-sub italic'}>
                    {record.dtcs && record.dtcs.length > 0
                      ? `${record.dtcs.length} codes recorded`
                      : record.dtcCount > 0
                      ? `${record.dtcCount} codes (details not recorded)`
                      : record.dtcCount === 0
                      ? '0 codes (Clean)'
                      : 'Not recorded'}
                  </span>
                </div>
                {([
                  ['0121', 'Distance with MIL', record.distanceWithMILMiles],
                  ['0131', 'Distance Since Cleared', record.distanceSinceClearMiles],
                ] as const).filter(([code]) => car.show(code)).map(([code, name, miles]) => (
                  <div key={code} className="flex justify-between gap-3">
                    <span className="text-sub">{name}</span>
                    <span className="text-right text-ink">{!car.has(code) ? 'Not sent by this car' : miles !== undefined ? `${miles} miles` : 'Not recorded'}</span>
                  </div>
                ))}
              </Card>
            </div>

            <div>
              <SectionTitle>Drive Dynamics & Performance</SectionTitle>
              <Card className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-sub">Total Distance</span>
                  <span className="font-semibold text-ink">
                    {record.stats.distanceMiles !== undefined ? `${record.stats.distanceMiles.toFixed(2)} miles` : 'Not recorded'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sub">Drive / Idle Time</span>
                  <span className="text-ink">
                    {record.stats.driveTimeSeconds === undefined ? 'Not recorded' : (
                      <>{record.stats.driveTimeSeconds ? `${Math.floor(record.stats.driveTimeSeconds / 60)}m ${record.stats.driveTimeSeconds % 60}s` : '—'} driving · {record.stats.idleTimeSeconds ? `${Math.floor(record.stats.idleTimeSeconds / 60)}m ${record.stats.idleTimeSeconds % 60}s` : '—'} idle</>
                    )}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sub">Driving Events</span>
                  <span className="text-ink">
                    {record.stats.hardBrakingCount === undefined && record.samples.length < 5
                      ? 'Not recorded'
                      : `${analysis.metrics.hardStops} hard stops · ${analysis.metrics.rapidAccels} rapid accels`}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sub">Coolant Range</span>
                  <span className="text-ink">
                    {record.stats.minCoolantF ? `${record.stats.minCoolantF}°F – ${record.stats.maxCoolantF}°F` : `${record.stats.maxCoolantF}°F`} {record.stats.avgCoolantF ? `(avg ${record.stats.avgCoolantF}°F)` : ''}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sub">Battery Range</span>
                  <span className="text-ink">
                    {record.stats.minBatteryVolts ? `${record.stats.minBatteryVolts.toFixed(1)}V – ${record.stats.maxBatteryVolts?.toFixed(1) ?? '—'}V` : `${record.stats.avgBatteryVolts.toFixed(1)}V`} (avg {record.stats.avgBatteryVolts.toFixed(1)}V)
                  </span>
                </div>
                {record.stats.keyOffBatteryVolts !== undefined && (
                  <div className="flex justify-between">
                    <span className="text-sub">Engine-Off / Aux Battery</span>
                    <span className="text-ink">{record.stats.keyOffBatteryVolts.toFixed(1)}V</span>
                  </div>
                )}
                {record.stats.crankMinVolts !== undefined && (
                  <div className="flex justify-between">
                    <span className="text-sub">Startup Crank Dip</span>
                    <span className="text-ink">{record.stats.crankMinVolts.toFixed(1)}V</span>
                  </div>
                )}
              </Card>
            </div>

            {record.dtcs && record.dtcs.length > 0 && (
              <div>
                <SectionTitle>Recorded Trouble Codes ({record.dtcs.length})</SectionTitle>
                <ListGroup>
                  {record.dtcs.map((d, i) => (
                    <DtcRow key={d.code + d.type + i} dtc={d} onClick={() => setSelectedDtc(d)} />
                  ))}
                </ListGroup>
              </div>
            )}

            {record.monitors && record.monitors.length > 0 && (
              <div>
                <SectionTitle>Emissions Readiness Monitors ({record.monitors.length})</SectionTitle>
                <div className="grid grid-cols-2 gap-2">
                  {record.monitors.map(m => (
                    <Card key={m.id} className="p-2 text-xs flex items-center justify-between">
                      <span className="text-ink2 truncate mr-1">{m.name}</span>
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
                    <span className="text-sub">Triggering Code</span>
                    <span className="font-mono font-bold text-warn">{record.freezeFrame.dtc}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-sub">RPM at Freeze</span>
                    <span className="text-ink">{record.freezeFrame.rpm} RPM</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-sub">Speed at Freeze</span>
                    <span className="text-ink">{record.freezeFrame.speed} mph</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-sub">Coolant Temp</span>
                    <span className="text-ink">{record.freezeFrame.coolantTempF}°F</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-sub">Engine Load</span>
                    <span className="text-ink">{record.freezeFrame.engineLoadPct}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-sub">Short-Term Fuel Trim</span>
                    <span className="text-ink">{record.freezeFrame.stftBank1Pct}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-sub">Long-Term Fuel Trim</span>
                    <span className="text-ink">{record.freezeFrame.ltftBank1Pct}%</span>
                  </div>
                </Card>
              </div>
            )}

              </div>
            )}

            {onDelete && (
              <div className="flex justify-center">
                <Button variant="ghost" size="sm" className="text-bad" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmDelete(true)}>Delete this drive</Button>
              </div>
            )}
          </div>
        )}

        {/* Charts */}
        {tab === 'charts' && (
          <div className="space-y-3 animate-fade-in">
            {record.samples.length < 2 ? (
              <EmptyState
                icon={<LineChart className="h-7 w-7" />}
                title="No chart data recorded"
                text="This drive ended before sufficient samples were gathered."
              />
            ) : (
              <DriveHistoricalGraph
                samples={record.samples}
                height={260}
                markers={markerTimes}
                onMarker={i => setEventId(driveEvents[i].id)}
                show={key => { const code = codeForField(key); return !code || car.show(code); }}
                baseline={analysis.baseline}
              />
            )}
            {markList}
          </div>
        )}

        {/* Tab 2: Tabular Data Log */}
        {tab === 'data' && (
          <div className="space-y-3 animate-fade-in">
            {/* Search and filters */}
            <div className="space-y-2">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-sub" />
                <input
                  type="text"
                  value={search}
                  onChange={e => { setSearch(e.target.value); setPage(0); }}
                  aria-label="Filter the readings" placeholder="Filter by time, rpm, or speed..."
                  className="w-full rounded-xl border border-line bg-surface py-2.5 pl-9 pr-3 text-sm text-ink placeholder-sub focus:border-accent/40 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-3">
                <Dropdown<FilterMode>
                  className="flex-1"
                  label="Which readings to show"
                  value={filterMode}
                  onChange={m => { setFilterMode(m); setPage(0); }}
                  options={[
                    { id: 'all', label: `All readings (${record.samples.length})` },
                    { id: 'moving', label: 'While moving' },
                    { id: 'accel', label: 'High RPM or throttle' },
                    { id: 'load', label: 'Load 40% and up' },
                  ]}
                />
                <span className="shrink-0 text-xs text-sub">{filteredSamples.length} matches</span>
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
              <div className="overflow-x-auto rounded-xl border border-line bg-surface2/80">
                <table className="w-full text-left text-xs">
                  <thead className="bg-surface text-sub border-b border-line">
                    <tr>
                      <th className="px-2.5 py-2 font-medium">Time</th>
                      <th className="px-2.5 py-2 font-medium text-right text-accent">RPM</th>
                      <th className="px-2.5 py-2 font-medium text-right text-warn">MPH</th>
                      <th className="px-2.5 py-2 font-medium text-right text-ok">Thr %</th>
                      <th className="px-2.5 py-2 font-medium text-right text-sub">Cool °F</th>
                      <th className="px-2.5 py-2 font-medium text-right text-sub">Load %</th>
                      <th className="px-2.5 py-2 font-medium text-right text-sub">Batt V</th>
                      <th className="px-2.5 py-2 font-medium text-right text-sub">STFT</th>
                      <th className="px-2.5 py-2 font-medium text-right text-sub">LTFT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line text-ink tabular-nums">
                    {pageSamples.map((s, idx) => (
                      <tr key={s.timestamp + '-' + idx} className="hover:bg-surface transition-colors">
                        <td className="px-2.5 py-1.5 font-mono text-[11px] text-sub whitespace-nowrap">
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
              <div className="flex items-center justify-between px-1 text-xs text-sub">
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

      </div>
      </Sheet>

      {sharing && (
        <Sheet title="Share this drive" subtitle={driveTitle(record.startTime)} onClose={() => setSharing(false)}>
          <div className="space-y-4 pb-3">
            <ListGroup>
              <ListRow title="Health report" subtitle="Codes, readiness and notes" onClick={() => { setSharing(false); onBuildReport(record); }} />
              <ListRow title="Drive data PDF" subtitle={exportingPdf ? 'Making the PDF…' : 'Charts and findings'} onClick={() => { void exportDataPdf(); }} />
              <ListRow title="Spreadsheet (CSV)" subtitle="Every reading, one row each" onClick={() => { void exportCsv(); }} />
              <ListRow title="Raw data (JSON)" onClick={() => { void exportJson(); }} />
            </ListGroup>
          </div>
        </Sheet>
      )}

      {onDelete && confirmDelete && (
        <Sheet
          title="Delete this drive?"
          subtitle={driveTitle(record.startTime)}
          onClose={() => setConfirmDelete(false)}
          footer={
            <div className="grid grid-cols-2 gap-3">
              <Button onClick={() => setConfirmDelete(false)}>Cancel</Button>
              <Button variant="solidDanger" onClick={() => onDelete(record.id)}>{driveEvents.length ? 'Delete both' : 'Delete drive'}</Button>
            </div>
          }
        >
          <p className="text-sm text-ink2">
            {driveEvents.length
              ? `This permanently removes the drive and its ${driveEvents.length} mark${driveEvents.length === 1 ? '' : 's'}, with their voice notes.`
              : 'This permanently removes the drive from this phone.'}
          </p>
        </Sheet>
      )}

      {eventId && <EventDetailSheet id={eventId} onClose={() => setEventId(null)} />}

      {selectedDtc && (
        <DtcDetailSheet
          dtc={selectedDtc}
          freezeFrame={record.freezeFrame ?? null}
          onClose={() => setSelectedDtc(null)}
          savedDrive
        />
      )}
    </>
  );
};
