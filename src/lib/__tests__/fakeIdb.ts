/** Just enough IndexedDB for `bigStorage`: one store, and readwrite transactions that run one at a time, in the order they were made. */
export function fakeIdb() {
  const data = new Map<string, unknown>();
  let turn: Promise<void> = Promise.resolve();
  let failing = false;
  /** every value written, for "nothing was written" */
  const writes: string[] = [];
  const transaction = () => {
    const ops: (() => void)[] = [];
    let aborted = false;
    const tx = {
      oncomplete: null as null | (() => void),
      onabort: null as null | (() => void),
      abort: () => void (aborted = true),
      objectStore: () => store,
    };
    const undo: (() => void)[] = [];
    const ask = (op: () => unknown) => {
      const req = { result: undefined as unknown, error: null as unknown, onsuccess: null as null | (() => void), onerror: null as null | (() => void) };
      ops.push(() => {
        req.result = op();
        req.onsuccess?.();
      });
      return req;
    };
    const set = (key: string, value: unknown) => {
      const had = data.has(key);
      const old = data.get(key);
      undo.push(() => (had ? data.set(key, old) : data.delete(key)));
      if (value === undefined) data.delete(key);
      else {
        writes.push(key);
        data.set(key, structuredClone(value));
      }
    };
    const store = {
      get: (key: string) => ask(() => structuredClone(data.get(key))),
      put: (value: unknown, key: string) => ask(() => set(key, value)),
      delete: (key: string) => ask(() => set(key, undefined)),
    };
    turn = turn.then(async () => {
      await Promise.resolve();
      while (ops.length && !aborted && !failing) {
        ops.shift()!();
        await Promise.resolve();
      }
      if (aborted || failing) {
        undo.reverse().forEach((f) => f());
        tx.onabort?.();
      } else tx.oncomplete?.();
    });
    return tx;
  };
  const indexedDB = {
    open: () => {
      const req = { result: { transaction, close() {}, onversionchange: null }, onsuccess: null as null | (() => void) };
      queueMicrotask(() => req.onsuccess?.());
      return req;
    },
  };
  return { indexedDB, data, writes, fail: (on: boolean) => void (failing = on) };
}

/** A localStorage for node. */
export function fakeLocal() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; }, clear: () => m.clear() };
}
