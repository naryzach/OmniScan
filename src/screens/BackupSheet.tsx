import React, { useRef, useState } from 'react';
import {
  DownloadCloud, UploadCloud, Database, HardDrive, AlertTriangle,
  CheckCircle2, Trash2, RefreshCw, FileJson, Clock
} from 'lucide-react';
import { BackupRestoreService, OmniScanBackupData, BackupSummary } from '../services/storage/backupRestore';
import { SessionStorage } from '../services/storage/sessionStorage';
import { DeviceStorage } from '../services/obd/deviceStorage';
import { Button, Card, Chip, SectionTitle, Segmented, Sheet, Stat } from '../ui/primitives';
import { obd } from '../state/obdController';
import { cn } from '../utils/cn';

interface Props {
  onClose: () => void;
  onDataChanged?: () => void;
}

export const BackupSheet: React.FC<Props> = ({ onClose, onDataChanged }) => {
  const [busyExport, setBusyExport] = useState(false);
  const [pendingBackup, setPendingBackup] = useState<{
    data: OmniScanBackupData;
    summary: BackupSummary;
    filename: string;
  } | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [confirmClear, setConfirmClear] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Current storage stats
  const driveCount = SessionStorage.getRecords().length;
  const deviceCount = DeviceStorage.getSavedDevices().length;
  const lastBackup = BackupRestoreService.getLastBackupTime();
  const lastBackupText = lastBackup ? new Date(lastBackup).toLocaleString() : 'Never';

  // Export full backup
  const handleExport = async () => {
    setBusyExport(true);
    try {
      const res = await BackupRestoreService.exportBackupFile();
      obd.toast(res.success ? 'success' : 'error', res.message);
    } catch (err: any) {
      obd.toast('error', `Backup failed: ${err?.message || 'unknown error'}`);
    } finally {
      setBusyExport(false);
    }
  };

  // Trigger file chooser
  const handleTriggerFile = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  // File chosen by user
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = event => {
      const content = event.target?.result as string;
      if (!content) {
        obd.toast('error', 'Selected file is empty.');
        return;
      }

      const res = BackupRestoreService.parseAndValidate(content);
      if (!res.valid || !res.data || !res.summary) {
        obd.toast('error', res.error || 'Invalid backup file structure.');
        return;
      }

      setPendingBackup({
        data: res.data,
        summary: res.summary,
        filename: file.name,
      });
    };
    reader.onerror = () => {
      obd.toast('error', 'Could not read file from device.');
    };
    reader.readAsText(file);
  };

  // Perform restore
  const handleConfirmRestore = () => {
    if (!pendingBackup) return;

    const res = BackupRestoreService.restoreBackup(pendingBackup.data, importMode);
    if (res.success) {
      obd.toast(
        'success',
        `Successfully imported ${res.restoredRecords} drive records and configurations.`
      );
      setPendingBackup(null);
      if (onDataChanged) onDataChanged();
      onClose();
    } else {
      obd.toast('error', res.error || 'Failed to restore backup.');
    }
  };

  // Clear all data
  const handleClearAll = () => {
    BackupRestoreService.clearAllData();
    obd.toast('success', 'All OmniScan local storage and history cleared.');
    setConfirmClear(false);
    if (onDataChanged) onDataChanged();
    onClose();
  };

  return (
    <Sheet
      title="Backup & restore"
      subtitle="Back up all drives and settings or import an existing backup"
      onClose={onClose}
      tall
    >
      <div className="space-y-5 pb-3">
        {/* Hidden file input for native / web file picker */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={handleFileChange}
        />

        {/* Current Data Overview */}
        <div>
          <SectionTitle>Current app data</SectionTitle>
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Saved Drives" value={driveCount} tone={driveCount > 0 ? 'info' : 'default'} />
            <Stat label="Paired Adapters" value={deviceCount} />
            <Stat label="Last Backup" value={lastBackup ? 'Active' : 'None'} sub={lastBackup ? new Date(lastBackup).toLocaleDateString() : 'Never'} />
          </div>
        </div>

        {/* Export Backup Section */}
        <div>
          <SectionTitle>Export backup</SectionTitle>
          <Card className="space-y-3">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-cyan-500/10 p-2.5 text-cyan-400">
                <DownloadCloud className="h-6 w-6" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-white">Full application backup</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  Creates a JSON file containing all saved drives, adapter pairings, custom dashboard configs, and settings.
                </div>
              </div>
            </div>
            <Button
              variant="primary"
              block
              loading={busyExport}
              icon={<DownloadCloud className="h-4 w-4" />}
              onClick={handleExport}
            >
              Export & Share Backup
            </Button>
            {lastBackup && (
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 pt-0.5">
                <Clock className="h-3 w-3" />
                <span>Last exported: {lastBackupText}</span>
              </div>
            )}
          </Card>
        </div>

        {/* Import Backup Section */}
        <div>
          <SectionTitle>Import backup</SectionTitle>
          {!pendingBackup ? (
            <Card className="space-y-3">
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-emerald-500/10 p-2.5 text-emerald-400">
                  <UploadCloud className="h-6 w-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-white">Restore from backup file</div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    Select a previously exported OmniScan JSON file to restore your drives and configurations.
                  </div>
                </div>
              </div>
              <Button
                block
                icon={<UploadCloud className="h-4 w-4" />}
                onClick={handleTriggerFile}
              >
                Select Backup File
              </Button>
            </Card>
          ) : (
            <Card className="space-y-3 border-emerald-500/40 bg-emerald-500/[0.04]">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-white truncate">
                    Ready to import: {pendingBackup.filename}
                  </div>
                  <div className="text-xs text-emerald-300/80">
                    Exported {pendingBackup.summary.exportDate} (OmniScan v{pendingBackup.summary.appVersion})
                  </div>
                </div>
              </div>

              {/* Contents breakdown */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl bg-slate-950/70 p-2 border border-slate-800">
                  <span className="text-slate-400 block text-[11px]">Drive Records</span>
                  <span className="text-sm font-bold text-white">{pendingBackup.summary.recordCount} drives</span>
                </div>
                <div className="rounded-xl bg-slate-950/70 p-2 border border-slate-800">
                  <span className="text-slate-400 block text-[11px]">Paired Adapters</span>
                  <span className="text-sm font-bold text-white">{pendingBackup.summary.deviceCount} devices</span>
                </div>
                <div className="rounded-xl bg-slate-950/70 p-2 border border-slate-800">
                  <span className="text-slate-400 block text-[11px]">Pinned Sensors</span>
                  <span className="text-sm font-bold text-white">{pendingBackup.summary.pinnedCount} sensors</span>
                </div>
                <div className="rounded-xl bg-slate-950/70 p-2 border border-slate-800">
                  <span className="text-slate-400 block text-[11px]">Graph Series</span>
                  <span className="text-sm font-bold text-white">{pendingBackup.summary.graphCount} series</span>
                </div>
              </div>

              {/* Import Mode Selector */}
              <div className="space-y-1.5 pt-1">
                <label className="block text-xs font-medium text-slate-300">Import Method</label>
                <Segmented<'merge' | 'replace'>
                  value={importMode}
                  onChange={setImportMode}
                  options={[
                    { id: 'merge', label: 'Merge with current' },
                    { id: 'replace', label: 'Replace all data' },
                  ]}
                />
                <p className="text-[11px] text-slate-400 px-1">
                  {importMode === 'merge'
                    ? 'Recommended: keeps your current drive records and imports any new records and settings.'
                    : 'Overwrites existing drive records and settings with the backup file contents.'}
                </p>
              </div>

              <div className="flex gap-2 pt-1">
                <Button
                  variant="primary"
                  block
                  icon={<RefreshCw className="h-4 w-4" />}
                  onClick={handleConfirmRestore}
                >
                  Confirm & Import
                </Button>
                <Button onClick={() => setPendingBackup(null)}>
                  Cancel
                </Button>
              </div>
            </Card>
          )}
        </div>

        {/* Danger Zone: Erase Data */}
        <div>
          <SectionTitle>Danger zone</SectionTitle>
          <Card className="space-y-3 border-red-500/30 bg-red-500/[0.04]">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-red-500/10 p-2 text-red-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-white">Erase all local app data</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  Clears all saved drives, adapter pairings, and customized settings from this device.
                </div>
              </div>
            </div>

            {confirmClear ? (
              <div className="flex gap-2">
                <Button
                  variant="solidDanger"
                  size="sm"
                  block
                  onClick={handleClearAll}
                >
                  Yes, Erase Everything
                </Button>
                <Button
                  size="sm"
                  onClick={() => setConfirmClear(false)}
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
                onClick={() => setConfirmClear(true)}
              >
                Erase All App Data
              </Button>
            )}
          </Card>
        </div>
      </div>
    </Sheet>
  );
};
