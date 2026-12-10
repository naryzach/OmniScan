/**
 * Voice notes. Audio is far too big for localStorage, so each clip is kept in IndexedDB under the
 * id of its event. Where there is no IndexedDB (unit tests) clips are held in memory.
 */
export interface StoredClip {
  mimeType: string;
  bytes: ArrayBuffer;
}

const DB_NAME = 'omniscan_audio';
const STORE = 'clips';

const memory = new Map<string, StoredClip>();
const hasIdb = () => typeof indexedDB !== 'undefined';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const audioStore = {
  async put(id: string, clip: StoredClip): Promise<void> {
    if (!hasIdb()) { memory.set(id, clip); return; }
    await run('readwrite', s => s.put(clip, id));
  },
  async get(id: string): Promise<StoredClip | null> {
    if (!hasIdb()) return memory.get(id) ?? null;
    return (await run<StoredClip | undefined>('readonly', s => s.get(id))) ?? null;
  },
  async delete(id: string): Promise<void> {
    if (!hasIdb()) { memory.delete(id); return; }
    await run('readwrite', s => s.delete(id));
  },
  async clear(): Promise<void> {
    if (!hasIdb()) { memory.clear(); return; }
    await run('readwrite', s => s.clear());
  },
};

export function bytesToBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < view.length; i += 0x8000) bin += String.fromCharCode(...view.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function base64ToBytes(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const view = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) view[i] = bin.charCodeAt(i);
  return view.buffer;
}
