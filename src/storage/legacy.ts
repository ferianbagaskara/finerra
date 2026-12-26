import { safeParseFinerraData } from '../engine/schema';
import type { FinerraData } from '../engine/types';
import {
  commitFallbackWorkingCopyAtomic,
  loadFallbackWorkingCopy,
  type FallbackWorkingCopy,
} from './fallback';
import { DEFAULT_FINERRA_FILENAME, serializeFinerraData } from './fileSystem';
import type { KeyValueStore } from './kv';

export const LEGACY_IDB_DATABASE_NAME = 'finans-local-db';
export const LEGACY_IDB_STORE_NAME = 'finans-kv';
export const LEGACY_FALLBACK_WORKING_COPY_KEY = 'finans:fallback-working-copy:v1';

export interface LegacyWorkingCopySummary {
  data: FinerraData;
  rawText: string;
  fileName: string;
  lastSavedAt: string;
  isDirty: boolean;
  sourceDatabase: string;
}

/**
 * Checks whether the legacy FINANS IndexedDB database already exists without
 * creating an empty database as a side effect.
 */
async function legacyDatabaseExists(): Promise<boolean> {
  if (typeof indexedDB === 'undefined') {
    return false;
  }
  if (typeof indexedDB.databases !== 'function') {
    // Older browsers cannot list databases; skip implicit probe to avoid creating an empty DB.
    return false;
  }
  try {
    const dbs = await indexedDB.databases();
    return dbs.some((info) => info.name === LEGACY_IDB_DATABASE_NAME);
  } catch {
    return false;
  }
}

async function readLegacyRecordFromIdb(): Promise<unknown> {
  if (typeof indexedDB === 'undefined') {
    return undefined;
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: unknown) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    try {
      const req = indexedDB.open(LEGACY_IDB_DATABASE_NAME);
      req.onupgradeneeded = () => {
        // Never mutate or initialize the legacy DB schema.
        try {
          req.transaction?.abort();
        } catch {
          // Ignore abort failures.
        }
        finish(undefined);
      };
      req.onerror = () => finish(undefined);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(LEGACY_IDB_STORE_NAME)) {
          db.close();
          finish(undefined);
          return;
        }
        try {
          const tx = db.transaction(LEGACY_IDB_STORE_NAME, 'readonly');
          const getReq = tx
            .objectStore(LEGACY_IDB_STORE_NAME)
            .get(LEGACY_FALLBACK_WORKING_COPY_KEY);
          getReq.onsuccess = () => {
            const result = getReq.result;
            db.close();
            finish(result);
          };
          getReq.onerror = () => {
            db.close();
            finish(undefined);
          };
          tx.onerror = () => {
            db.close();
            finish(undefined);
          };
        } catch {
          db.close();
          finish(undefined);
        }
      };
    } catch {
      finish(undefined);
    }
  });
}

/**
 * Non-destructive, read-only inspection of any legacy FINANS working copy in
 * IndexedDB. Never renames, overwrites, or deletes the legacy database or keys.
 */
export async function inspectLegacyWorkingCopy(options?: {
  legacyKv?: KeyValueStore;
}): Promise<LegacyWorkingCopySummary | null> {
  let rawRecord: unknown;
  if (options?.legacyKv) {
    try {
      rawRecord = await options.legacyKv.get<unknown>(LEGACY_FALLBACK_WORKING_COPY_KEY);
    } catch {
      return null;
    }
  } else {
    const exists = await legacyDatabaseExists();
    if (!exists) {
      return null;
    }
    rawRecord = await readLegacyRecordFromIdb();
  }

  if (!rawRecord || typeof rawRecord !== 'object' || !('data' in rawRecord)) {
    return null;
  }

  const candidate = rawRecord as Partial<FallbackWorkingCopy>;
  const parsed = safeParseFinerraData(candidate.data);
  if (!parsed.success) {
    return null;
  }

  const data = parsed.data as FinerraData;
  return {
    data,
    rawText: serializeFinerraData(data),
    fileName:
      typeof candidate.fileName === 'string' && candidate.fileName.length > 0
        ? candidate.fileName
        : DEFAULT_FINERRA_FILENAME,
    lastSavedAt:
      typeof candidate.lastSavedAt === 'string' && candidate.lastSavedAt.length > 0
        ? candidate.lastSavedAt
        : data.meta.updatedAt,
    isDirty: Boolean(candidate.isDirty),
    sourceDatabase: LEGACY_IDB_DATABASE_NAME,
  };
}

/**
 * Copies a validated legacy FINANS working copy into Finerra's store atomically,
 * verifies exact raw readback before reporting success, and leaves the legacy
 * database untouched. Safe if interrupted mid-migration.
 */
export async function migrateLegacyWorkingCopyVerified(params: {
  legacy: LegacyWorkingCopySummary;
  targetKv: KeyValueStore;
  nowIso?: string;
}): Promise<FallbackWorkingCopy> {
  const expectedRaw = serializeFinerraData(params.legacy.data);
  const committed = await commitFallbackWorkingCopyAtomic(
    {
      data: params.legacy.data,
      isDirty: true,
      fileName: params.legacy.fileName,
      lastExportedMeta: null,
      nowIso: params.nowIso,
      expectedVersion: null,
      previousReason: 'legacy_migration',
    },
    params.targetKv,
  );

  const readback = await loadFallbackWorkingCopy(params.targetKv);
  if (!readback || readback.rawText !== expectedRaw) {
    throw new Error(
      'Legacy data copy could not be verified after import. The original legacy copy remains untouched.',
    );
  }

  return committed;
}
