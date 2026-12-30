/**
 * Where saved drives live on the device: IndexedDB. localStorage, which held them before,
 * has room for only a couple of dozen long drives and the oldest were dropped to fit.
 */
import type { DriveRecord } from './sessionStorage';

export interface StoredDrive {
  id: string;
  /** everything about the drive except its samples */
  meta: Omit<DriveRecord, 'samples' | 'samplesTabular'>;
  /** the samples, packed into columns, as JSON: small to hold and only read when a drive is looked at */
  samples: string;
}

export interface DriveDb {
  loadAll(): Promise<StoredDrive[]>;
  /** resolves once the drives are written */
  put(drives: StoredDrive[]): Promise<void>;
  remove(ids: string[]): Promise<void>;
  clear(): Promise<void>;
  /** these drives instead of the ones there; if that fails, the ones there stay */
  replaceAll(drives: StoredDrive[]): Promise<void>;
}

const DB_NAME = 'omniscan_drives';
const STORE = 'drives';

export async function openDriveDb(): Promise<DriveDb> {
  if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is not available');
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('The drive database is in use'));
  });

  // one connection stays open, so writes happen in the order they were asked for
  const run = <T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T> | void) =>
    new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      let req: IDBRequest<T> | void;
      try {
        req = work(tx.objectStore(STORE));
      } catch (err) {
        tx.abort(); // or the part already asked for would still be done
        reject(err);
        return;
      }
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });

  return {
    loadAll: async () => (await run<StoredDrive[]>('readonly', s => s.getAll())) ?? [],
    put: async drives => { await run('readwrite', s => { drives.forEach(d => s.put(d)); }); },
    remove: async ids => { await run('readwrite', s => { ids.forEach(id => s.delete(id)); }); },
    clear: async () => { await run('readwrite', s => { s.clear(); }); },
    replaceAll: async drives => { await run('readwrite', s => { s.clear(); drives.forEach(d => s.put(d)); }); },
  };
}
