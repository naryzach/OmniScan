import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DriveRecord, MAX_STORED_RECORDS, SessionStorage, TelemetrySample } from '../sessionStorage';
import { DriveDb, StoredDrive } from '../driveDb';
import { BackupRestoreService } from '../backupRestore';
import { getDtcInfo, hasFullGuide } from '../../../data/dtcDatabase';
import { notRecorded } from '../../../ui/format';

function memoryStorage() {
  let store: Record<string, string> = {};
  return {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => { store[k] = String(v); },
    removeItem: (k: string) => { delete store[k]; },
    clear: () => { store = {}; },
    key: (i: number) => Object.keys(store)[i] ?? null,
    get length() { return Object.keys(store).length; },
  };
}

/** Stands in for IndexedDB, which the test runner does not have. */
function memoryDb() {
  const rows = new Map<string, StoredDrive>();
  const db: DriveDb = {
    loadAll: async () => [...rows.values()],
    put: async drives => { drives.forEach(d => rows.set(d.id, structuredClone(d))); },
    remove: async ids => { ids.forEach(id => rows.delete(id)); },
    clear: async () => { rows.clear(); },
    replaceAll: async drives => { rows.clear(); drives.forEach(d => rows.set(d.id, structuredClone(d))); },
  };
  return { rows, db, open: async () => db };
}

const START = 1_700_000_000_000;

/** drive number n, a day after drive n - 1 */
function drive(n: number): DriveRecord {
  const startTime = START + n * 86_400_000;
  return {
    id: `rec_${startTime}`,
    startTime,
    endTime: startTime + 600_000,
    dateFormatted: `day ${n}`,
    durationFormatted: '10m 0s',
    vehicle: { vin: 'TESTVIN123', year: '2004', make: 'Honda', model: 'Civic' },
    sampleCount: 1,
    stats: { peakRpm: 3000, topSpeedMph: 40, maxCoolantF: 190, avgBatteryVolts: 14, avgEngineLoadPct: 30 },
    dtcCount: 0,
    samples: [{ timestamp: startTime, rpm: 700 + n } as TelemetrySample],
  };
}
const drives = (from: number, count: number) => Array.from({ length: count }, (_, i) => drive(from + i));
const ids = () => SessionStorage.getRecords().map(r => r.id);

describe('drives kept in the database', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', { value: memoryStorage(), writable: true, configurable: true });
    SessionStorage.close();
  });
  afterEach(() => { SessionStorage.close(); SessionStorage.onSaveError = null; });

  it('moves the drives out of localStorage, newest first, samples intact', async () => {
    SessionStorage.saveRecord(drive(1));
    SessionStorage.saveRecord(drive(2));
    const mem = memoryDb();

    expect(await SessionStorage.init(mem.open)).toBe(true);

    expect(mem.rows.size).toBe(2);
    expect(localStorage.getItem('omniscan_drive_records')).toBeNull();
    expect(ids()).toEqual([drive(2).id, drive(1).id]);
    expect(SessionStorage.getRecords()[0].samples[0].rpm).toBe(702);
    expect(SessionStorage.getRecord(drive(1).id)!.samples[0].rpm).toBe(701);
  });

  it('leaves localStorage alone when the drives cannot be written', async () => {
    SessionStorage.saveRecord(drive(1));
    const mem = memoryDb();
    mem.db.put = async () => { throw new Error('full'); };

    expect(await SessionStorage.init(mem.open)).toBe(false);

    expect(localStorage.getItem('omniscan_drive_records')).not.toBeNull();
    expect(ids()).toEqual([drive(1).id]);
  });

  it('does not throw away text it cannot read', async () => {
    localStorage.setItem('omniscan_drive_records', '[{"id":');
    await SessionStorage.init(memoryDb().open);
    expect(localStorage.getItem('omniscan_drive_records')).toBe('[{"id":');
  });

  it('keeps far more than twenty drives, across restarts', async () => {
    const mem = memoryDb();
    await SessionStorage.init(mem.open);
    drives(0, 60).forEach(d => SessionStorage.saveRecord(d));

    await SessionStorage.init(mem.open);

    expect(ids()).toHaveLength(60);
  });

  it('drops only the oldest once past the limit', async () => {
    const mem = memoryDb();
    await SessionStorage.init(mem.open);
    SessionStorage.saveAllRecords(drives(1, MAX_STORED_RECORDS));
    SessionStorage.saveRecord(drive(MAX_STORED_RECORDS + 1));

    expect(ids()).toHaveLength(MAX_STORED_RECORDS);
    expect(ids()).not.toContain(drive(1).id);
    expect(mem.rows.has(drive(1).id)).toBe(false);
    expect(ids()[0]).toBe(drive(MAX_STORED_RECORDS + 1).id);
  });

  it('deletes one drive, and all of them', async () => {
    const mem = memoryDb();
    await SessionStorage.init(mem.open);
    drives(0, 3).forEach(d => SessionStorage.saveRecord(d));

    SessionStorage.deleteRecord(drive(1).id);
    expect(ids()).toEqual([drive(2).id, drive(0).id]);
    expect(mem.rows.size).toBe(2);

    SessionStorage.clearAll();
    expect(ids()).toEqual([]);
    expect(mem.rows.size).toBe(0);
  });

  it('says so when a drive cannot be written', async () => {
    const mem = memoryDb();
    await SessionStorage.init(mem.open);
    let told = 0;
    SessionStorage.onSaveError = () => { told++; };
    mem.db.put = async () => { throw new Error('full'); };

    SessionStorage.saveRecord(drive(1));
    await new Promise(r => setTimeout(r, 0));

    expect(told).toBe(1);
  });

  it('keeps the drives it has when a backup cannot be written in their place', async () => {
    const mem = memoryDb();
    await SessionStorage.init(mem.open);
    SessionStorage.saveRecord(drive(1));
    let told = 0;
    SessionStorage.onSaveError = () => { told++; };
    mem.db.put = mem.db.replaceAll = async () => { throw new Error('full'); };

    BackupRestoreService.restoreBackup({ ...BackupRestoreService.createBackup(), records: drives(5, 3) }, 'replace');
    await new Promise(r => setTimeout(r, 0));

    expect([...mem.rows.keys()]).toEqual([drive(1).id]);
    expect(ids()).toEqual([drive(1).id]);
    expect(told).toBe(1);
  });

  // 14 recent drives in the app, 19 older ones in a backup: with a limit of 20, restoring used to push 13 recent drives out
  it('adds a backup of older drives without losing recent ones', async () => {
    await SessionStorage.init(memoryDb().open);
    drives(100, 14).forEach(d => SessionStorage.saveRecord(d));
    const backup = { ...BackupRestoreService.createBackup(), records: drives(0, 19) };

    const result = BackupRestoreService.restoreBackup(backup, 'merge');

    expect(result.restoredRecords).toBe(19);
    expect(ids()).toHaveLength(33);
    expect(ids()[0]).toBe(drive(113).id);
    expect(ids()[32]).toBe(drive(0).id);
  });

  it('writes backups with packed samples that restore in full', async () => {
    await SessionStorage.init(memoryDb().open);
    SessionStorage.saveRecord(drive(5));
    const text = JSON.stringify(BackupRestoreService.createBackup());
    expect(JSON.parse(text).records[0].samples).toBeUndefined();

    BackupRestoreService.clearAllData();
    expect(ids()).toEqual([]);
    BackupRestoreService.restoreBackup(BackupRestoreService.parseAndValidate(text).data!, 'merge');

    expect(SessionStorage.getRecords()[0].samples[0].rpm).toBe(705);
  });

  // what early versions saved, and what 1.4.1 made of it (whole at the top, still cut down inside)
  const scrap = { safeToDrive: true, possibleCauses: [{ cause: 'Converter', likelihood: 'High' }], repairGuide: { summary: 'x', estimatedPartsCost: '$1', estimatedShopCost: '$2' } };
  it.each([['as first saved', scrap], ['as 1.4.1 left it', { ...getDtcInfo('P0420'), ...scrap }]])(
    'fills in cut-down code details and notes that it did (%s)', async (_, details) => {
      const dtc = { code: 'P0420', type: 'confirmed', description: 'Catalyst', severity: 'moderate', details };
      const mem = memoryDb();
      await SessionStorage.init(mem.open);

      BackupRestoreService.restoreBackup({ ...BackupRestoreService.createBackup(), records: [{ ...drive(1), dtcCount: 1, dtcs: [dtc] } as unknown as DriveRecord] }, 'merge');
      await SessionStorage.init(mem.open);

      const saved = SessionStorage.getRecords()[0].dtcs![0];
      expect(saved.guideNotRecorded).toBe(true);
      expect(hasFullGuide(saved.details)).toBe(true);
      expect(saved.details!.repairGuide.toolsNeeded.length).toBeGreaterThan(0);
      expect(notRecorded(SessionStorage.getRecords()[0])).toContain('code repair details');
    });

  it('leaves complete code details alone', async () => {
    const dtc = { code: 'P0420', type: 'confirmed' as const, description: 'Catalyst', severity: 'moderate' as const, details: getDtcInfo('P0420') };
    await SessionStorage.init(memoryDb().open);
    SessionStorage.saveRecord({ ...drive(1), dtcCount: 1, dtcs: [dtc] });
    expect(SessionStorage.getRecords()[0].dtcs![0].guideNotRecorded).toBeUndefined();
  });

  it('names what an early drive never recorded', () => {
    expect(notRecorded(drive(1))).toEqual(['distance', 'driving and idle time', 'hard stops and quick starts', 'check engine light', 'emissions readiness']);
  });

  it('without a database, a restore of old drives still keeps the newest', () => {
    drives(100, 14).forEach(d => SessionStorage.saveRecord(d));
    const backup = { ...BackupRestoreService.createBackup(), records: drives(0, 19) };

    BackupRestoreService.restoreBackup(backup, 'merge');

    drives(100, 14).forEach(d => expect(ids()).toContain(d.id));
    expect(ids()).toHaveLength(20);
  });
});
