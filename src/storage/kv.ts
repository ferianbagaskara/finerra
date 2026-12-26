import { createStore, del as idbDel, get as idbGet, set as idbSet, type UseStore } from 'idb-keyval';

export interface AtomicKvMutations<T = void> {
  writes?: Array<{ key: string; value: unknown }>;
  deletes?: string[];
  result: T;
}

export interface KeyValueStore {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  /**
   * Executes a single atomic read-modify-write transaction over `keys`.
   * Implementations MUST read all requested keys, invoke `fn` synchronously
   * with the snapshot, apply `writes`/`deletes` in the same transaction, and
   * roll back all changes if `fn` throws or the transaction fails.
   */
  runAtomic?<T>(
    keys: readonly string[],
    fn: (snapshot: ReadonlyMap<string, unknown>) => AtomicKvMutations<T>,
  ): Promise<T>;
}

/**
 * In-memory KeyValueStore implementation used in Vitest (Node environment)
 * and environments where IndexedDB is unavailable.
 */
export function createMemoryKvStore(): KeyValueStore {
  const map = new Map<string, unknown>();
  let txChain: Promise<void> = Promise.resolve();

  function serialize<T>(work: () => Promise<T> | T): Promise<T> {
    const next = txChain.then(work, work);
    txChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  return {
    async get<T = unknown>(key: string): Promise<T | undefined> {
      return map.get(key) as T | undefined;
    },
    async set(key: string, value: unknown): Promise<void> {
      map.set(key, value);
    },
    async del(key: string): Promise<void> {
      map.delete(key);
    },
    runAtomic<T>(
      keys: readonly string[],
      fn: (snapshot: ReadonlyMap<string, unknown>) => AtomicKvMutations<T>,
    ): Promise<T> {
      return serialize(() => {
        const backup = new Map(map);
        try {
          const snapshot = new Map<string, unknown>();
          for (const key of keys) {
            if (map.has(key)) {
              snapshot.set(key, map.get(key));
            }
          }
          const plan = fn(snapshot);
          if (plan.writes) {
            for (const entry of plan.writes) {
              map.set(entry.key, entry.value);
            }
          }
          if (plan.deletes) {
            for (const key of plan.deletes) {
              map.delete(key);
            }
          }
          return plan.result;
        } catch (err) {
          map.clear();
          for (const [k, v] of backup.entries()) {
            map.set(k, v);
          }
          throw err;
        }
      });
    },
  };
}

/**
 * Runs a single-transaction atomic read-modify-write against an IndexedDB
 * object store via `idb-keyval`'s `UseStore`, never interleaving unrelated
 * microtasks so transactions cannot auto-commit prematurely.
 */
async function runIdbAtomic<T>(
  store: UseStore,
  keys: readonly string[],
  fn: (snapshot: ReadonlyMap<string, unknown>) => AtomicKvMutations<T>,
): Promise<T> {
  return store('readwrite', (objectStore) => {
    const tx = objectStore.transaction;
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      let outcome: T;
      let hasOutcome = false;

      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        try {
          tx.abort();
        } catch {
          // Transaction may already be aborting or finished.
        }
        reject(err);
      };

      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        if (hasOutcome) {
          resolve(outcome);
        } else {
          reject(new Error('Atomic IndexedDB transaction completed without result.'));
        }
      };

      tx.onabort = () => {
        if (settled) return;
        settled = true;
        reject(tx.error ?? new Error('Atomic IndexedDB transaction aborted.'));
      };

      tx.onerror = () => {
        if (settled) return;
        settled = true;
        reject(tx.error ?? new Error('Atomic IndexedDB transaction failed.'));
      };

      const applyPlan = (snapshot: Map<string, unknown>) => {
        if (settled) return;
        let plan: AtomicKvMutations<T>;
        try {
          plan = fn(snapshot);
        } catch (err) {
          fail(err);
          return;
        }
        outcome = plan.result;
        hasOutcome = true;
        try {
          if (plan.writes) {
            for (const entry of plan.writes) {
              const req = objectStore.put(entry.value, entry.key);
              req.onerror = () => fail(req.error ?? new Error(`Failed writing key "${entry.key}".`));
            }
          }
          if (plan.deletes) {
            for (const key of plan.deletes) {
              const req = objectStore.delete(key);
              req.onerror = () => fail(req.error ?? new Error(`Failed deleting key "${key}".`));
            }
          }
        } catch (err) {
          fail(err);
        }
      };

      const snapshot = new Map<string, unknown>();
      if (keys.length === 0) {
        applyPlan(snapshot);
        return;
      }

      let remaining = keys.length;
      for (const key of keys) {
        let req: IDBRequest<unknown>;
        try {
          req = objectStore.get(key);
        } catch (err) {
          fail(err);
          return;
        }
        req.onsuccess = () => {
          if (req.result !== undefined) {
            snapshot.set(key, req.result);
          }
          remaining -= 1;
          if (remaining === 0) {
            applyPlan(snapshot);
          }
        };
        req.onerror = () => fail(req.error ?? new Error(`Failed reading key "${key}".`));
      }
    });
  });
}

let defaultKvStoreInstance: KeyValueStore | null = null;
let fallbackMemoryStore: KeyValueStore | null = null;
let idbStoreHandle: UseStore | null = null;
let idbFallbackTriggered = false;
let persistentKvOverrideForTest: boolean | null = null;

function resolveIdbStore(): UseStore | null {
  if (typeof indexedDB === 'undefined') {
    return null;
  }
  if (!idbStoreHandle) {
    idbStoreHandle = createStore('finerra-local-db', 'finerra-kv');
  }
  return idbStoreHandle;
}

function getFallbackMemoryStore(): KeyValueStore {
  if (!fallbackMemoryStore) {
    fallbackMemoryStore = createMemoryKvStore();
  }
  return fallbackMemoryStore;
}

/**
 * Returns `true` when Finerra's IndexedDB store is available and has not fallen back
 * to volatile in-memory storage. Used to gate automatic deployment reloads when edits
 * are pending.
 */
export function isPersistentKvAvailable(): boolean {
  if (persistentKvOverrideForTest !== null) {
    return persistentKvOverrideForTest;
  }
  return typeof indexedDB !== 'undefined' && !idbFallbackTriggered;
}

export function setPersistentKvAvailableForTest(value: boolean | null): void {
  persistentKvOverrideForTest = value;
}

/**
 * Returns the lazily initialized default KeyValueStore backed by IndexedDB
 * (`idb-keyval`), falling back to a singleton in-memory store when IndexedDB
 * is unavailable (e.g., Node/Vitest or restricted private browsing contexts).
 */
export function getDefaultKvStore(): KeyValueStore {
  if (!defaultKvStoreInstance) {
    defaultKvStoreInstance = {
      async get<T = unknown>(key: string): Promise<T | undefined> {
        const store = resolveIdbStore();
        if (!store) {
          return getFallbackMemoryStore().get<T>(key);
        }
        try {
          return await idbGet<T>(key, store);
        } catch {
          idbFallbackTriggered = true;
          return getFallbackMemoryStore().get<T>(key);
        }
      },
      async set(key: string, value: unknown): Promise<void> {
        const store = resolveIdbStore();
        if (!store) {
          return getFallbackMemoryStore().set(key, value);
        }
        try {
          return await idbSet(key, value, store);
        } catch {
          idbFallbackTriggered = true;
          return getFallbackMemoryStore().set(key, value);
        }
      },
      async del(key: string): Promise<void> {
        const store = resolveIdbStore();
        if (!store) {
          return getFallbackMemoryStore().del(key);
        }
        try {
          return await idbDel(key, store);
        } catch {
          idbFallbackTriggered = true;
          return getFallbackMemoryStore().del(key);
        }
      },
      async runAtomic<T>(
        keys: readonly string[],
        fn: (snapshot: ReadonlyMap<string, unknown>) => AtomicKvMutations<T>,
      ): Promise<T> {
        const store = resolveIdbStore();
        if (!store) {
          return getFallbackMemoryStore().runAtomic!(keys, fn);
        }
        try {
          return await runIdbAtomic(store, keys, fn);
        } catch (err) {
          // Never mask logical conflicts/aborts thrown by `fn` as IDB unavailability.
          if (err instanceof Error && err.name === 'StaleWorkingCopyError') {
            throw err;
          }
          if (err instanceof DOMException && err.name === 'AbortError') {
            throw err;
          }
          idbFallbackTriggered = true;
          return getFallbackMemoryStore().runAtomic!(keys, fn);
        }
      },
    };
  }
  return defaultKvStoreInstance;
}
