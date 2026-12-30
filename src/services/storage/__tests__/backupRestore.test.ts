import { describe, it, expect, beforeEach } from 'vitest';
import { BackupRestoreService, OmniScanBackupData } from '../backupRestore';
import { SessionStorage, DriveRecord } from '../sessionStorage';
import { DeviceStorage } from '../../obd/deviceStorage';
import { EventStorage } from '../../events/eventStorage';
import { audioStore } from '../../events/audioStore';

function createMemoryStorage() {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => (key in store ? store[key] : null),
    setItem: (key: string, value: string) => {
      store[key] = String(value);
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
    key: (index: number) => Object.keys(store)[index] ?? null,
    get length() {
      return Object.keys(store).length;
    },
  };
}

describe('BackupRestoreService', () => {
  beforeEach(() => {
    const mem = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: mem,
      writable: true,
      configurable: true,
    });
  });

  const sampleDrive: DriveRecord = {
    id: 'drive_101',
    startTime: 1700000000000,
    endTime: 1700000600000,
    dateFormatted: 'Nov 14, 2024, 10:00 AM',
    durationFormatted: '10 min',
    vehicle: { vin: '1HGCR2F83HA123456', make: 'Honda', model: 'Accord', year: '2017' },
    sampleCount: 50,
    stats: {
      peakRpm: 3200,
      topSpeedMph: 65,
      maxCoolantF: 195,
      avgBatteryVolts: 14.1,
      avgEngineLoadPct: 35,
    },
    dtcCount: 0,
    samples: [],
  };

  it('creates a complete structured backup from local storage', () => {
    SessionStorage.saveRecord(sampleDrive);
    DeviceStorage.saveDevice({ deviceId: 'BLE_1122', name: 'Veepeak BLE' });
    localStorage.setItem('omniscan_pinned_pids', JSON.stringify(['010C', '010D']));

    const backup = BackupRestoreService.createBackup();

    expect(backup.schemaVersion).toBe(1);
    expect(backup.appName).toBe('OmniScan OBD Pro');
    expect(backup.records.length).toBe(1);
    expect(backup.records[0].id).toBe('drive_101');
    expect(backup.savedDevices.length).toBe(1);
    expect(backup.savedDevices[0].deviceId).toBe('BLE_1122');
    expect(backup.pinnedPids).toContain('010C');
  });

  it('validates and extracts summary from valid backup JSON', () => {
    const rawBackup: OmniScanBackupData = {
      schemaVersion: 1,
      appName: 'OmniScan OBD Pro',
      appVersion: '1.1.0',
      exportDate: 'Nov 10, 2026',
      exportTimestamp: 1731234567890,
      records: [sampleDrive],
      savedDevices: [{ deviceId: 'DEV_1', name: 'OBDLink CX', lastConnected: '' }],
      pinnedPids: ['010C'],
      graphPids: ['010C', '010D'],
      settings: { autoReconnect: true, backgroundDriveMode: false },
    };

    const result = BackupRestoreService.parseAndValidate(JSON.stringify(rawBackup));
    expect(result.valid).toBe(true);
    expect(result.summary?.recordCount).toBe(1);
    expect(result.summary?.deviceCount).toBe(1);
    expect(result.summary?.pinnedCount).toBe(1);
  });

  it('rejects invalid JSON or malformed backup payloads', () => {
    expect(BackupRestoreService.parseAndValidate('invalid json').valid).toBe(false);
    expect(BackupRestoreService.parseAndValidate('{}').valid).toBe(false);
    expect(BackupRestoreService.parseAndValidate(JSON.stringify({ records: 'not an array' })).valid).toBe(false);
  });

  it('refuses a file from somewhere else, and leaves out damaged drives', () => {
    expect(BackupRestoreService.parseAndValidate(JSON.stringify({ records: [{ name: 'a song' }, null] })).valid).toBe(false);

    const mixed = BackupRestoreService.parseAndValidate(JSON.stringify({ records: [sampleDrive, null, { name: 'x' }] }));
    expect(mixed.valid).toBe(true);
    expect(mixed.summary?.recordCount).toBe(1);
    expect(mixed.data?.records.map(r => r.id)).toEqual([sampleDrive.id]);
  });

  it('restores backup in merge mode without duplicating existing drives', () => {
    SessionStorage.saveRecord(sampleDrive);

    const drive2: DriveRecord = {
      ...sampleDrive,
      id: 'drive_202',
      dateFormatted: 'Nov 15, 2024, 11:00 AM',
    };

    const backupData: OmniScanBackupData = {
      schemaVersion: 1,
      appName: 'OmniScan OBD Pro',
      appVersion: '1.1.0',
      exportDate: 'Nov 15, 2024',
      exportTimestamp: 1700100000000,
      records: [sampleDrive, drive2],
      savedDevices: [],
      pinnedPids: ['0105'],
      graphPids: [],
      settings: { autoReconnect: true, backgroundDriveMode: true },
    };

    const result = BackupRestoreService.restoreBackup(backupData, 'merge');
    expect(result.success).toBe(true);

    const stored = SessionStorage.getRecords();
    expect(stored.length).toBe(2);
    expect(stored.map(r => r.id)).toContain('drive_101');
    expect(stored.map(r => r.id)).toContain('drive_202');
  });

  it('restores backup in replace mode completely overwriting data', () => {
    SessionStorage.saveRecord(sampleDrive);

    const newDrive: DriveRecord = {
      ...sampleDrive,
      id: 'drive_replacement',
      dateFormatted: 'Dec 1, 2024',
    };

    const backupData: OmniScanBackupData = {
      schemaVersion: 1,
      appName: 'OmniScan OBD Pro',
      appVersion: '1.1.0',
      exportDate: 'Dec 1, 2024',
      exportTimestamp: 1702000000000,
      records: [newDrive],
      savedDevices: [],
      pinnedPids: [],
      graphPids: [],
      settings: { autoReconnect: false, backgroundDriveMode: false },
    };

    const result = BackupRestoreService.restoreBackup(backupData, 'replace');
    expect(result.success).toBe(true);

    const stored = SessionStorage.getRecords();
    expect(stored.length).toBe(1);
    expect(stored[0].id).toBe('drive_replacement');
  });

  it('clears all OmniScan local data when clearAllData is called', () => {
    SessionStorage.saveRecord(sampleDrive);
    DeviceStorage.saveDevice({ deviceId: 'DEV_X', name: 'OBD' });
    localStorage.setItem('other_non_app_key', 'keep_me');

    BackupRestoreService.clearAllData();

    expect(SessionStorage.getRecords().length).toBe(0);
    expect(DeviceStorage.getSavedDevices().length).toBe(0);
    expect(localStorage.getItem('other_non_app_key')).toBe('keep_me');
  });

  it('carries marked events and their voice notes through a backup', async () => {
    const event = { id: 'evt_1', timestamp: 1700000100000, source: 'screen' as const, note: 'heater cold', carState: 'Engine running', readings: { coolantTempF: 150 }, context: [], audio: { durationMs: 2000, mimeType: 'audio/webm' } };
    EventStorage.save(event);
    await audioStore.put('evt_1', { mimeType: 'audio/webm', bytes: new Uint8Array([9, 8, 7]).buffer });

    const backup = BackupRestoreService.createBackup();
    backup.eventAudio = await BackupRestoreService.collectAudio(backup.events ?? []);
    expect(backup.customStorage?.omniscan_events).toBeUndefined();
    const parsed = BackupRestoreService.parseAndValidate(JSON.stringify(backup));
    expect(parsed.summary?.eventCount).toBe(1);

    BackupRestoreService.clearAllData();
    expect(EventStorage.getAll()).toHaveLength(0);
    EventStorage.save({ ...event, id: 'evt_2', note: 'newer', audio: undefined });

    BackupRestoreService.restoreBackup(parsed.data!, 'merge');
    await new Promise(r => setTimeout(r, 0));
    expect(EventStorage.getAll().map(e => e.id).sort()).toEqual(['evt_1', 'evt_2']);
    expect(EventStorage.get('evt_1')!.note).toBe('heater cold');
    expect(Array.from(new Uint8Array((await audioStore.get('evt_1'))!.bytes))).toEqual([9, 8, 7]);
  });
});
