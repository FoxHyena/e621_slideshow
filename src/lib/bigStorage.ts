/**
 * IndexedDB key-value storage for data too big for localStorage (per-favorite
 * tags for the learned ranking). Everything fails soft: without IndexedDB
 * (private windows, old browsers) reads return undefined and writes false, and
 * Recommended falls back to lift ranking.
 */
const DB_NAME = "e6ss";
const STORE = "kv";

/**
 * How long an open may take before it counts as failed (long: a large database on a phone can open slowly, and giving up early
 * would leave the learned ranking unread). Safari and some private modes never answer `indexedDB.open` (no
 * success, error or blocked), and everything waiting on it, For You's learned ranking included, would wait with it.
 */
export const OPEN_TIMEOUT_MS = 10_000;
/** After a timeout, calls fail at once for this long instead of piling up more `indexedDB.open` requests on a browser that isn't answering. */
export const OPEN_BACKOFF_MS = 30_000;
let backoffUntil = 0;

let db: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (db) return db;
  if (Date.now() < backoffUntil) return Promise.reject(new Error("IndexedDB did not answer lately"));
  const attempt = new Promise<IDBDatabase>((resolve, reject) => {
    // settled: answered, or given up on (a success after that is a late connection nobody wants)
    let settled = false;
    const giveUp = (e: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(e instanceof Error ? e : new Error("IndexedDB did not open"));
    };
    const timer = setTimeout(() => {
      backoffUntil = Date.now() + OPEN_BACKOFF_MS;
      giveUp(new Error("IndexedDB open timed out"));
    }, OPEN_TIMEOUT_MS);
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => {
        if (settled) {
          req.result.close();
          return;
        }
        settled = true;
        clearTimeout(timer);
        // another tab upgrading, or the browser clearing the data: let go, and the next call opens afresh
        req.result.onversionchange = () => {
          req.result.close();
          if (db === attempt) db = null;
        };
        resolve(req.result);
      };
      req.onerror = () => giveUp(req.error);
      req.onblocked = () => giveUp(new Error("IndexedDB open blocked"));
    } catch (e) {
      giveUp(e);
    }
  });
  db = attempt;
  // a failed open is not kept: the next call tries again
  attempt.catch(() => {
    if (db === attempt) db = null;
  });
  return attempt;
}

function run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return open().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const req = op(d.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result as T);
        req.onerror = () => reject(req.error);
      }),
  );
}

export const bigStorage = {
  /** Whether IndexedDB works here at all. */
  async available(): Promise<boolean> {
    try {
      await open();
      return true;
    } catch {
      return false;
    }
  },
  async get<T>(key: string): Promise<T | undefined> {
    try {
      return await run<T | undefined>("readonly", (s) => s.get(key));
    } catch {
      return undefined;
    }
  },
  /** Like `get`, but tells "nothing stored" (`ok: true`, value undefined) from "couldn't read" (`ok: false`). */
  async getChecked<T>(key: string): Promise<{ ok: true; value: T | undefined } | { ok: false }> {
    try {
      return { ok: true, value: await run<T | undefined>("readonly", (s) => s.get(key)) };
    } catch {
      return { ok: false };
    }
  },
  /**
   * Read `keys`, decide, and write, all in one transaction: IndexedDB runs those one at a time across tabs, so nothing another tab
   * wrote (or deleted) in between is lost or brought back. `fn` answers what to put under each key (undefined deletes it, a key left
   * out stays), or null to change nothing. It must not wait for anything. Resolves once it is on disk; false when it couldn't be.
   */
  async update(keys: readonly string[], fn: (values: unknown[]) => Record<string, unknown> | null): Promise<boolean> {
    try {
      const d = await open();
      return await new Promise<boolean>((resolve) => {
        const tx = d.transaction(STORE, "readwrite");
        const s = tx.objectStore(STORE);
        const values: unknown[] = new Array(keys.length);
        let left = keys.length;
        tx.oncomplete = () => resolve(true);
        tx.onabort = () => resolve(false);
        keys.forEach((k, i) => {
          const req = s.get(k);
          req.onsuccess = () => {
            values[i] = req.result;
            if (--left) return;
            try {
              for (const [key, v] of Object.entries(fn(values) ?? {})) {
                if (v === undefined) s.delete(key);
                else s.put(v, key);
              }
            } catch {
              tx.abort();
            }
          };
        });
      });
    } catch {
      return false;
    }
  },
  async del(key: string): Promise<void> {
    try {
      await run("readwrite", (s) => s.delete(key));
    } catch {
      // nothing kept, or nothing to drop
    }
  },
  async set(key: string, value: unknown): Promise<boolean> {
    try {
      await run("readwrite", (s) => s.put(value, key));
      return true;
    } catch {
      return false;
    }
  },
};
