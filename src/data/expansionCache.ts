// Local IndexedDB cache for verified international expansion batches.
// Stores compressed bytes (when gzipped) so 100% of the archive fits compactly (~34 MB),
// falls back gracefully to an in-memory Map when IndexedDB is unavailable, and uses strict
// timeouts so sandboxed iframes or blocked storage can NEVER hang app startup.

const DB_NAME = 'asc-expansion-cache-v1';
const DB_VERSION = 1;
const STORE_NAME = 'batches';
const IDB_TIMEOUT_MS = 650;

export interface CachedBatchEntry {
  id: string;
  sha256: string;
  decodedSha256: string;
  compressed: boolean;
  count: number;
  bytes: Uint8Array;
  savedAt: number;
}

const memoryFallback = new Map<string, CachedBatchEntry>();
let dbPromise: Promise<IDBDatabase | null> | null = null;
let dbUnavailable = false;

function withTimeout<T>(promise: Promise<T>, fallback: T, ms = IDB_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise.then(
      (val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      }
    );
  });
}

function openDb(): Promise<IDBDatabase | null> {
  if (dbUnavailable || typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  const raw = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        } catch {
          dbUnavailable = true;
          resolve(null);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbUnavailable = true;
        resolve(null);
      };
      req.onblocked = () => resolve(null);
    } catch {
      dbUnavailable = true;
      resolve(null);
    }
  });

  dbPromise = withTimeout(raw, null, IDB_TIMEOUT_MS).then((db) => {
    if (!db) {
      dbUnavailable = true;
    }
    return db;
  });
  return dbPromise;
}

export async function getCachedBatch(
  id: string,
  expectedSha256: string,
  expectedDecodedSha256: string
): Promise<CachedBatchEntry | null> {
  const mem = memoryFallback.get(id);
  if (mem && (mem.sha256 === expectedSha256 || mem.decodedSha256 === expectedDecodedSha256)) {
    return mem;
  }

  const db = await openDb();
  if (!db) return null;

  const read = new Promise<CachedBatchEntry | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => {
        const rec = req.result as
          | {
              id: string;
              sha256: string;
              decodedSha256: string;
              compressed: boolean;
              count: number;
              bytes: ArrayBuffer | Uint8Array;
              savedAt: number;
            }
          | undefined;
        if (!rec || !rec.bytes) {
          resolve(null);
          return;
        }
        const matches = rec.compressed
          ? rec.sha256 === expectedSha256
          : rec.decodedSha256 === expectedDecodedSha256;
        if (!matches) {
          resolve(null);
          return;
        }
        const u8 = rec.bytes instanceof Uint8Array ? rec.bytes : new Uint8Array(rec.bytes);
        const entry: CachedBatchEntry = {
          id: rec.id,
          sha256: rec.sha256,
          decodedSha256: rec.decodedSha256,
          compressed: rec.compressed,
          count: rec.count,
          bytes: u8,
          savedAt: rec.savedAt,
        };
        memoryFallback.set(id, entry);
        resolve(entry);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return withTimeout(read, null);
}

export async function putCachedBatch(entry: CachedBatchEntry): Promise<void> {
  memoryFallback.set(entry.id, entry);
  const db = await openDb();
  if (!db) return;

  const write = new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const buf = entry.bytes.buffer.slice(
        entry.bytes.byteOffset,
        entry.bytes.byteOffset + entry.bytes.byteLength
      );
      store.put({
        id: entry.id,
        sha256: entry.sha256,
        decodedSha256: entry.decodedSha256,
        compressed: entry.compressed,
        count: entry.count,
        bytes: buf,
        savedAt: entry.savedAt,
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });

  await withTimeout(write, undefined, 1500);
}

export async function listCachedBatchIds(): Promise<Set<string>> {
  const out = new Set<string>(memoryFallback.keys());
  const db = await openDb();
  if (!db) return out;

  const read = new Promise<Set<string>>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        for (const k of req.result || []) {
          if (typeof k === 'string') out.add(k);
        }
        resolve(out);
      };
      req.onerror = () => resolve(out);
    } catch {
      resolve(out);
    }
  });

  return withTimeout(read, out);
}

export async function getCacheStorageEstimate(): Promise<{
  count: number;
  bytes: number;
  persistentApi: boolean;
}> {
  let bytes = 0;
  for (const e of memoryFallback.values()) bytes += e.bytes.byteLength;
  const db = await openDb();
  if (!db) {
    return { count: memoryFallback.size, bytes, persistentApi: false };
  }

  const read = new Promise<{ count: number; bytes: number; persistentApi: boolean }>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const list = (req.result || []) as Array<{ bytes?: ArrayBuffer | Uint8Array }>;
        let total = 0;
        for (const item of list) {
          if (item.bytes instanceof Uint8Array) total += item.bytes.byteLength;
          else if (item.bytes) total += item.bytes.byteLength;
        }
        resolve({ count: list.length, bytes: total, persistentApi: true });
      };
      req.onerror = () => resolve({ count: memoryFallback.size, bytes, persistentApi: true });
    } catch {
      resolve({ count: memoryFallback.size, bytes, persistentApi: true });
    }
  });

  return withTimeout(read, { count: memoryFallback.size, bytes, persistentApi: false });
}

export async function clearExpansionCache(): Promise<void> {
  memoryFallback.clear();
  const db = await openDb();
  if (!db) return;

  const clear = new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });

  await withTimeout(clear, undefined, 1500);
}
