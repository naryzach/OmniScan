import React, { useMemo, useState } from 'react';
import {
  FileDown, Share2, Copy, ShieldCheck, ShieldAlert, SlidersHorizontal,
  Check, Car, Activity, Wrench, FileText, CheckCircle2, AlertCircle, ChevronDown, AlertTriangle
} from 'lucide-react';
import { VehicleProfile, VehicleTelemetry, DTC, ReadinessMonitor, FreezeFrameData } from '../types/obd';
import { DriveRecord, SessionStorage } from '../services/storage/sessionStorage';
import { shareOrSaveTextFile, shareOrSavePdfFile } from '../services/storage/fileExport';
import { generateDiagnosticPdf, ReportSectionsConfig } from '../services/report/pdfGenerator';
import { Button, Card, Chip, EmptyState, ListGroup, SectionTitle, Segmented, Sheet } from '../ui/primitives';
import { smogVerdict, vehicleName } from '../ui/format';
import { obd } from '../state/obdController';
import { cn } from '../utils/cn';

interface Props {
  vehicle: VehicleProfile;
  telemetry: VehicleTelemetry;
  dtcs: DTC[];
  monitors: ReadinessMonitor[];
  freezeFrame: FreezeFrameData | null;
  onClose: () => void;
  initialDriveRecord?: DriveRecord | null;
}

type ReportTemplate = 'full' | 'smog' | 'drive' | 'inspection' | 'custom';

const TEMPLATE_DEFAULTS: Record<ReportTemplate, ReportSectionsConfig> = {
  full: {
    vehicle: true,
    status: true,
    dtcs: true,
    monitors: true,
    freezeFrame: true,
    telemetry: true,
    driveStats: true,
    notes: true,
  },
  smog: {
    vehicle: true,
    status: true,
    dtcs: true,
    monitors: true,
    freezeFrame: false,
    telemetry: false,
    driveStats: false,
    notes: true,
  },
  drive: {
    vehicle: true,
    status: true,
    dtcs: true,
    monitors: true,
    freezeFrame: true,
    telemetry: true,
    driveStats: true,
    notes: true,
  },
  inspection: {
    vehicle: true,
    status: true,
    dtcs: true,
    monitors: true,
    freezeFrame: true,
    telemetry: true,
    driveStats: false,
    notes: true,
  },
  custom: {
    vehicle: true,
    status: true,
    dtcs: true,
    monitors: true,
    freezeFrame: true,
    telemetry: true,
    driveStats: true,
    notes: true,
  },
};

function generatePlainTextReport(p: {
  vehicle: VehicleProfile;
  telemetry: VehicleTelemetry;
  dtcs: DTC[];
  monitors: ReadinessMonitor[];
  freezeFrame: FreezeFrameData | null;
  driveRecord?: DriveRecord | null;
  sections: ReportSectionsConfig;
  template: ReportTemplate;
  inspectorName?: string;
  facilityName?: string;
  notes?: string;
}): string {
  const { vehicle, telemetry, dtcs, monitors, freezeFrame, driveRecord, sections, template, inspectorName, facilityName, notes } = p;
  const line = '='.repeat(58);
  const title = template === 'smog' ? 'EMISSIONS & SMOG PRE-CHECK REPORT' :
    template === 'drive' ? 'ROAD TEST & DRIVE CYCLE REPORT' :
    template === 'inspection' ? 'PRE-PURCHASE INSPECTION REPORT' :
    'OMNISCAN DIAGNOSTIC DOSSIER';

  const recordedDateStr = driveRecord?.dateFormatted || new Date().toLocaleString();
  let r = `${line}\nOMNISCAN OBD PRO • ${title}\nRecorded: ${recordedDateStr}\n${line}\n\n`;

  if (sections.vehicle !== false) {
    r += `VEHICLE IDENTIFICATION\n`;
    r += `  Vehicle: ${vehicleName(vehicle) || 'Generic OBD-II Vehicle'}\n`;
    r += `  VIN: ${vehicle.vin || 'Not reported by ECU'}\n`;
    r += `  Engine: ${vehicle.engine || 'Standard Powertrain'}\n`;
    r += `  Protocol: ${vehicle.protocol || 'ISO 15765-4 (CAN)'}\n\n`;
  }

  if (sections.status !== false) {
    const isMilRecorded = driveRecord ? driveRecord.milActive !== undefined : typeof telemetry.milActive === 'boolean';
    const isMil = driveRecord ? driveRecord.milActive === true : telemetry.milActive;
    const totalCodes = dtcs.length || driveRecord?.dtcCount || 0;
    r += `DIAGNOSTIC STATUS\n`;
    r += `  Check engine light (MIL): ${!isMilRecorded ? 'Not recorded' : isMil ? 'ACTIVE (FAULT ON)' : 'OFF (NORMAL)'}\n`;
    const milDistStr = driveRecord?.distanceWithMILMiles !== undefined ? `${driveRecord.distanceWithMILMiles} miles` : telemetry.distanceWithMILMiles > 0 ? `${telemetry.distanceWithMILMiles} miles` : driveRecord ? 'Not recorded' : '0 miles';
    const clearDistStr = driveRecord?.distanceSinceClearMiles !== undefined ? `${driveRecord.distanceSinceClearMiles} miles` : telemetry.distanceSinceClearMiles > 0 ? `${telemetry.distanceSinceClearMiles} miles` : driveRecord ? 'Not recorded' : '0 miles';
    r += `  Distance with MIL: ${milDistStr}\n`;
    r += `  Distance since codes cleared: ${clearDistStr}\n`;
    r += `  Active trouble codes: ${driveRecord && driveRecord.dtcs === undefined && driveRecord.dtcCount > 0 ? `${driveRecord.dtcCount} (details not recorded)` : totalCodes}\n\n`;
  }

  if (sections.driveStats !== false && driveRecord) {
    r += `DRIVE CYCLE & PERFORMANCE SUMMARY\n`;
    r += `  Date: ${driveRecord.dateFormatted}\n`;
    r += `  Duration: ${driveRecord.durationFormatted} (${driveRecord.sampleCount} samples)\n`;
    r += `  Peak RPM: ${driveRecord.stats.peakRpm} RPM | Top Speed: ${driveRecord.stats.topSpeedMph} MPH\n`;
    r += `  Max Coolant: ${driveRecord.stats.maxCoolantF}°F | Avg Battery: ${driveRecord.stats.avgBatteryVolts.toFixed(1)} V\n`;
    r += `  Average Engine Load: ${driveRecord.stats.avgEngineLoadPct.toFixed(0)}%\n\n`;
  }

  if (sections.dtcs !== false) {
    const totalCodes = dtcs.length || driveRecord?.dtcCount || 0;
    r += `DIAGNOSTIC TROUBLE CODES (${totalCodes})\n`;
    if (totalCodes === 0) {
      r += `  ✓ Zero fault codes stored in powertrain memory.\n`;
    } else if (dtcs.length === 0 && driveRecord && driveRecord.dtcCount > 0) {
      r += `  ⚠ ${driveRecord.dtcCount} trouble code(s) recorded during drive cycle.\n`;
    } else {
      dtcs.forEach((d, i) => {
        r += `  [${i + 1}] ${d.code} (${d.type}) ${d.description}\n`;
        r += `      Severity: ${d.severity.toUpperCase()}\n`;
        if (d.details) {
          r += `      Safe to drive: ${d.details.safeToDrive ? 'Yes' : 'NO'}\n`;
          r += `      Top cause: ${d.details.possibleCauses[0]?.cause ?? 'ECU sensor out of bounds'}\n`;
          r += `      Estimated cost: DIY ${d.details.repairGuide.estimatedPartsCost}, Shop ${d.details.repairGuide.estimatedShopCost}\n`;
        }
      });
    }
    r += '\n';
  }

  if (sections.monitors !== false) {
    r += `I/M EMISSIONS READINESS (PID 0101)\n`;
    if (monitors.length === 0) {
      r += `  No readiness monitor data recorded.\n`;
    } else {
      monitors.forEach(m => {
        r += `  ${m.name.padEnd(28)} : ${m.status.toUpperCase()}\n`;
      });
    }
    r += '\n';
  }

  if (sections.freezeFrame !== false && freezeFrame) {
    r += `FREEZE FRAME SNAPSHOT (Trigger: ${freezeFrame.dtc})\n`;
    r += `  RPM: ${freezeFrame.rpm} | Speed: ${freezeFrame.speed} mph | Coolant: ${freezeFrame.coolantTempF}°F\n`;
    r += `  Engine Load: ${freezeFrame.engineLoadPct}% | STFT: ${freezeFrame.stftBank1Pct}% | LTFT: ${freezeFrame.ltftBank1Pct}%\n\n`;
  }

  if (sections.telemetry !== false) {
    r += `LIVE SENSOR TELEMETRY SNAPSHOT\n`;
    r += `  Battery: ${telemetry.batteryVoltage.toFixed(1)} V | Engine Speed: ${telemetry.rpm} RPM\n`;
    r += `  Coolant: ${telemetry.coolantTempF}°F | Vehicle Speed: ${telemetry.speedMph} mph\n`;
    r += `  Engine Load: ${telemetry.engineLoadPct}% | Throttle Pos: ${telemetry.throttlePosPct}%\n`;
    r += `  Intake Air: ${telemetry.intakeAirTempF}°F | MAF: ${telemetry.mafGramsSec} g/s\n\n`;
  }

  if (sections.notes !== false && (notes?.trim() || inspectorName?.trim() || facilityName?.trim())) {
    r += `TECHNICIAN INSPECTION NOTES\n`;
    if (inspectorName) r += `  Inspector: ${inspectorName}\n`;
    if (facilityName) r += `  Facility: ${facilityName}\n`;
    if (notes) r += `  Notes: ${notes}\n`;
    r += `  Authorized Sign-off: _______________________ Date: ${new Date().toLocaleDateString()}\n\n`;
  }

  return r;
}

export const ReportSheet: React.FC<Props> = props => {
  const { vehicle, telemetry, dtcs, monitors, freezeFrame, onClose, initialDriveRecord } = props;

  // Saved drives for source selection
  const savedRecords = useMemo(() => SessionStorage.getRecords(), []);
  const [selectedRecordId, setSelectedRecordId] = useState<string>(initialDriveRecord?.id || 'live');

  // Report configuration
  const [template, setTemplate] = useState<ReportTemplate>(initialDriveRecord ? 'drive' : 'full');
  const [sections, setSections] = useState<ReportSectionsConfig>(() => TEMPLATE_DEFAULTS[initialDriveRecord ? 'drive' : 'full']);
  const [inspectorName, setInspectorName] = useState('');
  const [facilityName, setFacilityName] = useState('');
  const [customNotes, setCustomNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'build' | 'preview'>('build');

  // Active source DriveRecord if selected
  const activeDriveRecord = useMemo(() => {
    if (selectedRecordId === 'live') return initialDriveRecord || null;
    return savedRecords.find(r => r.id === selectedRecordId) || initialDriveRecord || null;
  }, [selectedRecordId, savedRecords, initialDriveRecord]);

  // Active vehicle and telemetry depending on whether a saved drive is selected
  const activeVehicle = activeDriveRecord ? activeDriveRecord.vehicle : vehicle;
  const activeTelemetry: VehicleTelemetry = useMemo(() => {
    if (activeDriveRecord) {
      const isMil = activeDriveRecord.milActive ?? (typeof telemetry.milActive === 'boolean' ? telemetry.milActive : false);
      return {
        ...telemetry,
        rpm: activeDriveRecord.stats.peakRpm,
        speedMph: activeDriveRecord.stats.topSpeedMph,
        coolantTempF: activeDriveRecord.stats.maxCoolantF,
        batteryVoltage: activeDriveRecord.stats.avgBatteryVolts,
        engineLoadPct: activeDriveRecord.stats.avgEngineLoadPct,
        milActive: isMil,
        distanceWithMILMiles: activeDriveRecord.distanceWithMILMiles ?? telemetry.distanceWithMILMiles,
        distanceSinceClearMiles: activeDriveRecord.distanceSinceClearMiles ?? telemetry.distanceSinceClearMiles,
      };
    }
    return telemetry;
  }, [activeDriveRecord, telemetry]);

  const activeDtcs: DTC[] = useMemo(() => {
    if (activeDriveRecord) {
      if (activeDriveRecord.dtcs && activeDriveRecord.dtcs.length > 0) {
        return activeDriveRecord.dtcs;
      }
      return [];
    }
    return dtcs;
  }, [activeDriveRecord, dtcs]);

  const activeMonitors: ReadinessMonitor[] = useMemo(() => {
    if (activeDriveRecord?.monitors && activeDriveRecord.monitors.length > 0) {
      return activeDriveRecord.monitors;
    }
    return monitors;
  }, [activeDriveRecord, monitors]);

  const activeFreezeFrame: FreezeFrameData | null = useMemo(() => {
    if (activeDriveRecord?.freezeFrame !== undefined) {
      return activeDriveRecord.freezeFrame;
    }
    return freezeFrame;
  }, [activeDriveRecord, freezeFrame]);

  const verdict = smogVerdict(activeMonitors, activeTelemetry.milActive);
  const name = vehicleName(activeVehicle);

  const applyTemplate = (t: ReportTemplate) => {
    setTemplate(t);
    setSections(TEMPLATE_DEFAULTS[t]);
  };

  const toggleSection = (key: keyof ReportSectionsConfig) => {
    setSections(prev => ({ ...prev, [key]: !prev[key] }));
    setTemplate('custom');
  };

  // Compile full report data for generator
  const getReportPayload = () => ({
    vehicle: activeVehicle,
    telemetry: activeTelemetry,
    dtcs: activeDtcs,
    monitors: activeMonitors,
    freezeFrame: activeFreezeFrame ?? undefined,
    reportType: template,
    inspectorName: inspectorName.trim() || undefined,
    facilityName: facilityName.trim() || undefined,
    customNotes: customNotes.trim() || undefined,
    driveRecord: activeDriveRecord ?? undefined,
    sections,
  });

  const sharePdf = async () => {
    setBusy(true);
    try {
      const doc = generateDiagnosticPdf(getReportPayload());
      const filename = `OmniScan-Report-${activeVehicle.vin ? activeVehicle.vin.slice(0, 8) : 'OBD'}-${Date.now()}.pdf`;
      const res = await shareOrSavePdfFile(filename, doc.output('datauristring'), doc.output('blob'), 'OmniScan diagnostic report');
      obd.toast(res.success ? 'success' : 'error', res.message);
    } catch (err: any) {
      obd.toast('error', `Could not create the PDF: ${err?.message || 'unknown error'}`);
    } finally {
      setBusy(false);
    }
  };

  const shareText = async () => {
    const text = generatePlainTextReport({
      vehicle: activeVehicle,
      telemetry: activeTelemetry,
      dtcs: activeDtcs,
      monitors: activeMonitors,
      freezeFrame: activeFreezeFrame,
      driveRecord: activeDriveRecord,
      sections,
      template,
      inspectorName: inspectorName.trim(),
      facilityName: facilityName.trim(),
      notes: customNotes.trim(),
    });
    const res = await shareOrSaveTextFile(
      `OmniScan-Report-${activeVehicle.vin || 'OBD'}-${Date.now()}.txt`,
      text,
      'text/plain',
      'Share diagnostic report'
    );
    obd.toast(res.success ? 'success' : 'error', res.message);
  };

  const copy = async () => {
    try {
      const text = generatePlainTextReport({
        vehicle: activeVehicle,
        telemetry: activeTelemetry,
        dtcs: activeDtcs,
        monitors: activeMonitors,
        freezeFrame: activeFreezeFrame,
        driveRecord: activeDriveRecord,
        sections,
        template,
        inspectorName: inspectorName.trim(),
        facilityName: facilityName.trim(),
        notes: customNotes.trim(),
      });
      await navigator.clipboard.writeText(text);
      obd.toast('success', 'Report copied to clipboard.');
    } catch {
      obd.toast('error', 'Could not access the clipboard.');
    }
  };

  const SECTION_LABELS: { key: keyof ReportSectionsConfig; label: string; icon: React.ReactNode }[] = [
    { key: 'vehicle', label: 'Vehicle Info', icon: <Car className="h-3.5 w-3.5" /> },
    { key: 'status', label: 'Diagnostic Status', icon: <Activity className="h-3.5 w-3.5" /> },
    { key: 'driveStats', label: 'Drive Summary', icon: <Activity className="h-3.5 w-3.5" /> },
    { key: 'dtcs', label: 'Trouble Codes', icon: <AlertCircle className="h-3.5 w-3.5" /> },
    { key: 'monitors', label: 'Emissions Readiness', icon: <ShieldCheck className="h-3.5 w-3.5" /> },
    { key: 'freezeFrame', label: 'Freeze Frame', icon: <FileText className="h-3.5 w-3.5" /> },
    { key: 'telemetry', label: 'Sensor Snapshot', icon: <SlidersHorizontal className="h-3.5 w-3.5" /> },
    { key: 'notes', label: 'Technician Notes', icon: <Wrench className="h-3.5 w-3.5" /> },
  ];

  return (
    <Sheet
      title="Report builder"
      subtitle={name || 'Vehicle not identified yet'}
      onClose={onClose}
      tall
      footer={
        <div className="space-y-2">
          <Button variant="primary" block loading={busy} icon={<FileDown className="h-5 w-5" />} onClick={sharePdf}>
            Save / Share PDF report
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button icon={<Share2 className="h-4 w-4" />} onClick={shareText}>Share text</Button>
            <Button icon={<Copy className="h-4 w-4" />} onClick={copy}>Copy</Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 pb-2">
        {/* Source Selector (if saved drives exist) */}
        {savedRecords.length > 0 && (
          <div>
            <SectionTitle>Data source</SectionTitle>
            <div className="relative">
              <select
                aria-label="Select report data source"
                value={selectedRecordId}
                onChange={e => {
                  setSelectedRecordId(e.target.value);
                  if (e.target.value !== 'live') {
                    setSections(prev => ({ ...prev, driveStats: true }));
                  }
                }}
                className="w-full rounded-xl border border-slate-800 bg-slate-900/90 py-2.5 px-3 text-sm font-medium text-white appearance-none focus:border-cyan-500 focus:outline-none"
              >
                <option value="live">⚡ Current Live Session Snapshot</option>
                {savedRecords.map(r => (
                  <option key={r.id} value={r.id}>
                    📁 Saved Drive: {r.dateFormatted} ({r.durationFormatted}, {r.sampleCount} pts)
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-slate-400" />
            </div>
          </div>
        )}

        {/* View mode switcher */}
        <Segmented<'build' | 'preview'>
          value={tab}
          onChange={setTab}
          options={[
            { id: 'build', label: 'Configure Report' },
            { id: 'preview', label: 'Live Preview' },
          ]}
        />

        {/* TAB 1: BUILD & CONFIGURE */}
        {tab === 'build' && (
          <div className="space-y-4 animate-fade-in">
            {/* Template Presets */}
            <div>
              <SectionTitle>Report template</SectionTitle>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {[
                  { id: 'full', label: 'Full Dossier' },
                  { id: 'smog', label: 'Smog Pre-Check' },
                  { id: 'drive', label: 'Drive Cycle' },
                  { id: 'inspection', label: 'Inspection' },
                ].map(t => (
                  <button
                    key={t.id}
                    onClick={() => applyTemplate(t.id as ReportTemplate)}
                    className={cn(
                      'rounded-xl border py-2 px-2.5 text-center text-xs font-semibold transition-colors',
                      template === t.id
                        ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                        : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Included Sections Toggles */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <SectionTitle className="mb-0">Sections to include</SectionTitle>
                <span className="text-xs text-slate-500">
                  {Object.values(sections).filter(Boolean).length} of {SECTION_LABELS.length} selected
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {SECTION_LABELS.map(s => {
                  const active = sections[s.key] !== false;
                  return (
                    <button
                      key={s.key}
                      onClick={() => toggleSection(s.key)}
                      className={cn(
                        'flex items-center justify-between rounded-xl border p-2.5 text-left text-xs transition-colors',
                        active
                          ? 'border-cyan-500/30 bg-slate-900 text-slate-100'
                          : 'border-slate-800/80 bg-slate-950/60 text-slate-500'
                      )}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span className={active ? 'text-cyan-400' : 'text-slate-600'}>{s.icon}</span>
                        <span className="font-medium truncate">{s.label}</span>
                      </div>
                      <span className={cn('h-4 w-4 rounded-md border flex items-center justify-center shrink-0 ml-1', active ? 'border-cyan-500 bg-cyan-500/20 text-cyan-300' : 'border-slate-700 bg-transparent')}>
                        {active && <Check className="h-3 w-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Technician Notes & Attribution */}
            {sections.notes !== false && (
              <div className="space-y-3">
                <SectionTitle>Technician & inspection notes</SectionTitle>
                <Card className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">Inspector / Technician</label>
                      <input
                        type="text"
                        value={inspectorName}
                        onChange={e => setInspectorName(e.target.value)}
                        placeholder="e.g. Master Tech J. Smith"
                        className="w-full rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-slate-100 placeholder-slate-600 focus:border-cyan-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">Facility / Shop / RO#</label>
                      <input
                        type="text"
                        value={facilityName}
                        onChange={e => setFacilityName(e.target.value)}
                        placeholder="e.g. SpeedLab Diagnostics #4092"
                        className="w-full rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-slate-100 placeholder-slate-600 focus:border-cyan-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">Inspection Findings & Recommendations</label>
                    <textarea
                      rows={3}
                      value={customNotes}
                      onChange={e => setCustomNotes(e.target.value)}
                      placeholder="Add observations, road test results, repair recommendations, or warranty notes..."
                      className="w-full rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs text-slate-100 placeholder-slate-600 focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                </Card>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: LIVE PREVIEW */}
        {tab === 'preview' && (
          <div className="space-y-3 animate-fade-in">
            {/* Vehicle Section */}
            {sections.vehicle !== false && (
              <Card className="space-y-1.5 text-xs">
                <div className="font-semibold text-cyan-400 uppercase tracking-wider text-[11px] mb-1">Vehicle Identification</div>
                <Row k="Vehicle" v={name || 'Generic OBD-II'} />
                <Row k="VIN" v={activeVehicle.vin || 'Not reported'} mono />
                {activeVehicle.engine && <Row k="Engine" v={activeVehicle.engine} />}
                <Row k="Protocol" v={activeVehicle.protocol || 'ISO 15765-4 (CAN)'} />
              </Card>
            )}

            {/* Diagnostic Status */}
            {sections.status !== false && (
              <Card
                tone={activeDriveRecord && activeDriveRecord.milActive === undefined ? 'default' : activeTelemetry.milActive ? 'bad' : 'ok'}
                className="flex items-center gap-3"
              >
                {activeDriveRecord && activeDriveRecord.milActive === undefined ? (
                  <AlertTriangle className="h-6 w-6 text-slate-400" />
                ) : activeTelemetry.milActive ? (
                  <ShieldAlert className="h-6 w-6 text-red-300" />
                ) : (
                  <ShieldCheck className="h-6 w-6 text-emerald-300" />
                )}
                <div>
                  <div className="font-semibold text-white">
                    Check engine light {activeDriveRecord && activeDriveRecord.milActive === undefined ? 'not recorded' : activeTelemetry.milActive ? 'is ON' : 'is off'}
                  </div>
                  <div className="text-xs text-slate-300">
                    {activeDriveRecord && activeDriveRecord.dtcs === undefined && activeDriveRecord.dtcCount > 0
                      ? `${activeDriveRecord.dtcCount} trouble codes (details not recorded)`
                      : `${activeDtcs.length} trouble code${activeDtcs.length === 1 ? '' : 's'}`}
                    {activeDriveRecord?.distanceSinceClearMiles !== undefined
                      ? ` · ${activeDriveRecord.distanceSinceClearMiles} mi since cleared`
                      : activeTelemetry.distanceSinceClearMiles > 0
                      ? ` · ${activeTelemetry.distanceSinceClearMiles} mi since cleared`
                      : ''}
                  </div>
                </div>
              </Card>
            )}

            {/* Drive Cycle Summary */}
            {sections.driveStats !== false && activeDriveRecord && (
              <Card className="space-y-2 text-xs">
                <div className="font-semibold text-cyan-400 uppercase tracking-wider text-[11px]">Drive Cycle Summary</div>
                <div className="grid grid-cols-3 gap-2 py-1 text-center">
                  <div className="rounded-lg bg-slate-950/70 p-2">
                    <div className="text-[10px] text-slate-400">Peak RPM</div>
                    <div className="font-bold text-white text-sm">{activeDriveRecord.stats.peakRpm}</div>
                  </div>
                  <div className="rounded-lg bg-slate-950/70 p-2">
                    <div className="text-[10px] text-slate-400">Top Speed</div>
                    <div className="font-bold text-white text-sm">{activeDriveRecord.stats.topSpeedMph} mph</div>
                  </div>
                  <div className="rounded-lg bg-slate-950/70 p-2">
                    <div className="text-[10px] text-slate-400">Max Coolant</div>
                    <div className="font-bold text-white text-sm">{activeDriveRecord.stats.maxCoolantF}°F</div>
                  </div>
                </div>
                <div className="text-slate-400 text-[11px] pt-1">
                  Recorded: {activeDriveRecord.dateFormatted} · Duration: {activeDriveRecord.durationFormatted} ({activeDriveRecord.sampleCount} pts)
                </div>
              </Card>
            )}

            {/* Trouble Codes */}
            {sections.dtcs !== false && (
              <div>
                <SectionTitle>Trouble codes ({activeDtcs.length})</SectionTitle>
                {activeDtcs.length === 0 ? (
                  <Card className="text-xs text-emerald-300 border-emerald-500/20 bg-emerald-500/[0.04]">
                    ✓ Zero fault codes stored in powertrain memory.
                  </Card>
                ) : (
                  <div className="space-y-2">
                    {activeDtcs.map((d, idx) => (
                      <Card key={d.code + d.type + idx} className="space-y-1.5 p-3 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-white">{d.code}</span>
                          <Chip tone={d.severity === 'critical' ? 'bad' : d.severity === 'moderate' ? 'warn' : 'info'}>{d.severity}</Chip>
                          <Chip>{d.type === 'confirmed' ? 'stored' : d.type}</Chip>
                        </div>
                        <div className="text-slate-200">{d.description}</div>
                        {d.details && (
                          <div className="text-[11px] text-slate-400">
                            {d.details.safeToDrive ? 'Safe to drive' : 'Do not drive'} · Top cause: {d.details.possibleCauses[0]?.cause}
                          </div>
                        )}
                      </Card>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Emissions Readiness */}
            {sections.monitors !== false && (
              <div>
                <SectionTitle>Emissions readiness</SectionTitle>
                <Card tone={verdict.state === 'pass' ? 'ok' : verdict.state === 'fail' ? 'warn' : 'default'} className="mb-2 text-xs text-slate-200">
                  {verdict.title}
                </Card>
                {activeMonitors.length > 0 && (
                  <ListGroup>
                    {activeMonitors.map(m => (
                      <div key={m.id} className="flex items-center justify-between px-3 py-2 text-xs">
                        <span className="text-slate-200">{m.name}</span>
                        <Chip tone={m.status === 'ready' ? 'ok' : m.status === 'not_ready' ? 'warn' : 'default'}>
                          {m.status === 'ready' ? 'Ready' : m.status === 'not_ready' ? 'Not ready' : 'Not used'}
                        </Chip>
                      </div>
                    ))}
                  </ListGroup>
                )}
              </div>
            )}

            {/* Freeze Frame */}
            {sections.freezeFrame !== false && activeFreezeFrame && (
              <Card className="space-y-1.5 text-xs">
                <div className="font-semibold text-cyan-400 uppercase tracking-wider text-[11px]">Freeze Frame ({activeFreezeFrame.dtc})</div>
                <div className="grid grid-cols-2 gap-2 text-slate-300 pt-1">
                  <div>RPM: {activeFreezeFrame.rpm}</div>
                  <div>Speed: {activeFreezeFrame.speed} mph</div>
                  <div>Coolant: {activeFreezeFrame.coolantTempF}°F</div>
                  <div>Load: {activeFreezeFrame.engineLoadPct}%</div>
                </div>
              </Card>
            )}

            {/* Sensor Telemetry Snapshot */}
            {sections.telemetry !== false && (
              <Card className="space-y-1.5 text-xs">
                <div className="font-semibold text-cyan-400 uppercase tracking-wider text-[11px]">Telemetry Snapshot</div>
                <div className="grid grid-cols-2 gap-2 text-slate-300 pt-1">
                  <div>Battery: {activeTelemetry.batteryVoltage.toFixed(1)} V</div>
                  <div>Engine Speed: {activeTelemetry.rpm} RPM</div>
                  <div>Coolant: {activeTelemetry.coolantTempF}°F</div>
                  <div>Vehicle Speed: {activeTelemetry.speedMph} mph</div>
                </div>
              </Card>
            )}

            {/* Technician Notes Preview */}
            {sections.notes !== false && (customNotes || inspectorName || facilityName) && (
              <Card className="space-y-1.5 text-xs border-cyan-500/30">
                <div className="font-semibold text-cyan-400 uppercase tracking-wider text-[11px]">Inspection Notes & Sign-Off</div>
                {inspectorName && <div className="text-slate-300"><span className="text-slate-500">Inspector:</span> {inspectorName}</div>}
                {facilityName && <div className="text-slate-300"><span className="text-slate-500">Facility:</span> {facilityName}</div>}
                {customNotes && <div className="text-slate-200 mt-1 whitespace-pre-line">{customNotes}</div>}
              </Card>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
};

const Row: React.FC<{ k: string; v: string; mono?: boolean }> = ({ k, v, mono }) => (
  <div className="flex justify-between gap-4">
    <span className="text-slate-400">{k}</span>
    <span className={mono ? 'break-all text-right font-mono text-slate-100' : 'text-right text-slate-100'}>{v}</span>
  </div>
);
