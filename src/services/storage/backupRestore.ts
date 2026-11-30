import { DriveRecord, SessionStorage } from './sessionStorage';
import { SavedObdDevice, DeviceStorage } from '../obd/deviceStorage';
import { shareOrSaveTextFile } from './fileExport';
import { backgroundDriveService } from './backgroundDriveMode';
import pkg from '../../../package.json';

export interface OmniScanBackupData {
  schemaVersion: 1;
  appName: 'OmniScan OBD Pro';
  appVersion: string;
  exportDate: string;
  exportTimestamp: number;
  records: DriveRecord[];
  savedDevices: SavedObdDevice[];
  pinnedPids: string[];
  graphPids: string[];
  settings: {
    autoReconnect: boolean;
    backgroundDriveMode: boolean;
  };
  customStorage?: Record<string, string>;
}

export interface BackupSummary {
  recordCount: number;
  deviceCount: number;
  pinnedCount: number;
  graphCount: number;
  exportDate: string;
  appVersion: string;
}

const PIN_KEY = 'omniscan_pinned_pids';
const GRAPH_PIDS_KEY = 'omniscan_graph_pids';
const LAST_BACKUP_KEY = 'omniscan_last_backup_time';

export class BackupRestoreService {
  /**
   * Compiles all persistent OmniScan application data into a single structured backup object
   */
  public static createBackup(): OmniScanBackupData {
    // 1. Saved drives
    const records = SessionStorage.getRecords();

    // 2. Saved Bluetooth OBD adapters
    const savedDevices = DeviceStorage.getSavedDevices();

    // 3. Pinned live PIDs
    let pinnedPids: string[] = [];
    try {
      const raw = localStorage.getItem(PIN_KEY);
      if (raw) pinnedPids = JSON.parse(raw);
    } catch { /* ignore */ }

    // 4. Live graph PIDs
    let graphPids: string[] = [];
    try {
      const raw = localStorage.getItem(GRAPH_PIDS_KEY);
      if (raw) graphPids = JSON.parse(raw);
    } catch { /* ignore */ }

    // 5. Settings
    const settings = {
      autoReconnect: DeviceStorage.getAutoReconnect(),
      backgroundDriveMode: backgroundDriveService.isEnabled(),
    };

    // 6. Any other omniscan_* localStorage keys
    const customStorage: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (
        key &&
        key.startsWith('omniscan_') &&
        key !== 'omniscan_drive_records' &&
        key !== 'omniscan_saved_devices' &&
        key !== PIN_KEY &&
        key !== GRAPH_PIDS_KEY &&
        key !== 'omniscan_auto_reconnect' &&
        key !== 'omniscan_background_drive_mode'
      ) {
        const val = localStorage.getItem(key);
        if (val !== null) customStorage[key] = val;
      }
    }

    return {
      schemaVersion: 1,
      appName: 'OmniScan OBD Pro',
      appVersion: pkg.version || '1.1.0',
      exportDate: new Date().toLocaleString(),
      exportTimestamp: Date.now(),
      records,
      savedDevices,
      pinnedPids,
      graphPids,
      settings,
      customStorage,
    };
  }

  /**
   * Exports backup to a JSON file and prompts share/download
   */
  public static async exportBackupFile(): Promise<{ success: boolean; message: string }> {
    const backup = this.createBackup();
    const d = new Date();
    const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const filename = `OmniScan-Backup-${dateStr}-${Date.now().toString().slice(-4)}.json`;
    const json = JSON.stringify(backup, null, 2);

    const res = await shareOrSaveTextFile(
      filename,
      json,
      'application/json',
      'Share OmniScan Backup'
    );

    if (res.success) {
      try {
        localStorage.setItem(LAST_BACKUP_KEY, String(Date.now()));
      } catch { /* ignore */ }
    }

    return res;
  }

  public static getLastBackupTime(): number | null {
    try {
      const raw = localStorage.getItem(LAST_BACKUP_KEY);
      return raw ? parseInt(raw, 10) : null;
    } catch {
      return null;
    }
  }

  /**
   * Validates and parses a raw JSON string into an OmniScanBackupData object
   */
  public static parseAndValidate(jsonString: string): {
    valid: boolean;
    data?: OmniScanBackupData;
    summary?: BackupSummary;
    error?: string;
  } {
    try {
      const parsed = JSON.parse(jsonString);

      if (!parsed || typeof parsed !== 'object') {
        return { valid: false, error: 'File is not a valid JSON object' };
      }

      // Check required fields
      if (!Array.isArray(parsed.records)) {
        return { valid: false, error: 'Backup is missing or has invalid "records" array' };
      }

      const summary: BackupSummary = {
        recordCount: parsed.records.length,
        deviceCount: Array.isArray(parsed.savedDevices) ? parsed.savedDevices.length : 0,
        pinnedCount: Array.isArray(parsed.pinnedPids) ? parsed.pinnedPids.length : 0,
        graphCount: Array.isArray(parsed.graphPids) ? parsed.graphPids.length : 0,
        exportDate: parsed.exportDate || 'Unknown date',
        appVersion: parsed.appVersion || 'Unknown version',
      };

      return {
        valid: true,
        data: parsed as OmniScanBackupData,
        summary,
      };
    } catch (err: any) {
      return { valid: false, error: `Invalid JSON syntax: ${err?.message || 'parse failure'}` };
    }
  }

  /**
   * Restores backup data into local storage
   */
  public static restoreBackup(
    data: OmniScanBackupData,
    mode: 'merge' | 'replace' = 'merge'
  ): { success: boolean; restoredRecords: number; error?: string } {
    try {
      // 1. Restore drive records
      let finalRecords: DriveRecord[] = [];
      if (mode === 'replace') {
        finalRecords = (data.records || []).map(r => SessionStorage.unpackRecord(r));
      } else {
        // Merge mode: deduplicate by id
        const existing = SessionStorage.getRecords();
        const existingIds = new Set(existing.map(r => r.id));
        const newRecords = (data.records || [])
          .map(r => SessionStorage.unpackRecord(r))
          .filter(r => !existingIds.has(r.id));
        finalRecords = [...newRecords, ...existing];
      }

      // Save records in compact tabular format
      SessionStorage.saveAllRecords(finalRecords);

      // 2. Restore paired devices
      if (Array.isArray(data.savedDevices)) {
        if (mode === 'replace') {
          localStorage.setItem('omniscan_saved_devices', JSON.stringify(data.savedDevices));
        } else {
          const existingDevices = DeviceStorage.getSavedDevices();
          const existingDeviceIds = new Set(existingDevices.map(d => d.deviceId));
          const newDevices = data.savedDevices.filter(d => !existingDeviceIds.has(d.deviceId));
          localStorage.setItem(
            'omniscan_saved_devices',
            JSON.stringify([...newDevices, ...existingDevices].slice(0, 10))
          );
        }
      }

      // 3. Restore pinned live PIDs
      if (Array.isArray(data.pinnedPids) && data.pinnedPids.length > 0) {
        if (mode === 'replace') {
          localStorage.setItem(PIN_KEY, JSON.stringify(data.pinnedPids));
        } else {
          try {
            const raw = localStorage.getItem(PIN_KEY);
            const cur: string[] = raw ? JSON.parse(raw) : [];
            const merged = Array.from(new Set([...cur, ...data.pinnedPids]));
            localStorage.setItem(PIN_KEY, JSON.stringify(merged));
          } catch {
            localStorage.setItem(PIN_KEY, JSON.stringify(data.pinnedPids));
          }
        }
      }

      // 4. Restore graph PIDs
      if (Array.isArray(data.graphPids) && data.graphPids.length > 0) {
        if (mode === 'replace') {
          localStorage.setItem(GRAPH_PIDS_KEY, JSON.stringify(data.graphPids));
        } else {
          try {
            const raw = localStorage.getItem(GRAPH_PIDS_KEY);
            const cur: string[] = raw ? JSON.parse(raw) : [];
            const merged = Array.from(new Set([...cur, ...data.graphPids])).slice(0, 6);
            localStorage.setItem(GRAPH_PIDS_KEY, JSON.stringify(merged));
          } catch {
            localStorage.setItem(GRAPH_PIDS_KEY, JSON.stringify(data.graphPids));
          }
        }
      }

      // 5. Restore settings
      if (data.settings) {
        if (typeof data.settings.autoReconnect === 'boolean') {
          DeviceStorage.setAutoReconnect(data.settings.autoReconnect);
        }
        if (typeof data.settings.backgroundDriveMode === 'boolean') {
          backgroundDriveService.setEnabled(data.settings.backgroundDriveMode);
        }
      }

      // 6. Restore custom storage items
      if (data.customStorage && typeof data.customStorage === 'object') {
        for (const [key, val] of Object.entries(data.customStorage)) {
          if (mode === 'replace' || localStorage.getItem(key) === null) {
            localStorage.setItem(key, val);
          }
        }
      }

      return {
        success: true,
        restoredRecords: (data.records || []).length,
      };
    } catch (err: any) {
      console.error('Failed to restore backup:', err);
      return { success: false, restoredRecords: 0, error: err?.message || 'Restore failed' };
    }
  }

  /**
   * Resets and clears all OmniScan data from localStorage
   */
  public static clearAllData(): void {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('omniscan_')) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach(k => localStorage.removeItem(k));
  }
}
