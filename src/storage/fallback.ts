import {
  MAX_FINERRA_FILE_BYTES,
  parseFinerraData,
  parseUntrustedFinerraJson,
  safeParseFinerraData,
} from '../engine/schema';
import type { FinerraData } from '../engine/types';
import type { MetaSnapshot } from './conflictGuard';
import {
  downloadFinerraJsonBackup,
  triggerBlobDownload,
  type BlobDownloadTrigger,
} from './csvExport';
import { DEFAULT_FINERRA_FILENAME, serializeFinerraData } from './fileSystem';
import { getDefaultKvStore, type KeyValueStore } from './kv';

export const FALLBACK_WORKING_COPY_KEY = 'finerra:fallback-working-copy:v1';
export const PREVIOUS_WORKING_COPY_KEY = 'finerra:previous-working-copy:v1';
export const PRESERVED_INCOMPATIBLE_COPY_KEY = 'finerra:preserved-incompatible-copy:v1';

export interface PreservedIncompatibleCopy {
  rawRecord: unknown;
  preservedAt: string;
  reason: 'invalid_envelope' | 'schema_incompatible';
}

export interface FallbackWorkingCopy {
  data: FinerraData;
  isDirty: boolean;
  fileName: string;
  lastSavedAt: string;
  lastExportedMeta: MetaSnapshot | null;
  rawText?: string;
  copyVersion?: number;
}

export interface PreviousWorkingCopy {
  record: FallbackWorkingCopy;
  savedAt: string;
  reason: string;
}

export class StaleWorkingCopyError extends Error {
  readonly code = 'STALE_WORKING_COPY' as const;
  readonly expectedVersion: number | null | undefined;
  readonly actualVersion: number | null;
  readonly expectedRaw: string | null | undefined;
  readonly actualRaw: string | null;
  readonly currentRecord: FallbackWorkingCopy | null;

  constructor(params: {
    message?: string;
    expectedVersion?: number | null;
    actualVersion: number | null;
    expectedRaw?: string | null;
    actualRaw: string | null;
    currentRecord: FallbackWorkingCopy | null;
  }) {
    super(
      params.message ??
        'Another tab updated the browser working copy. Save paused to prevent overwriting newer changes.',
    );
    this.name = 'StaleWorkingCopyError';
    this.expectedVersion = params.expectedVersion;
    this.actualVersion = params.actualVersion;
    this.expectedRaw = params.expectedRaw;
    this.actualRaw = params.actualRaw;
    this.currentRecord = params.currentRecord;
    Object.setPrototypeOf(this, StaleWorkingCopyError.prototype);
  }
}

export interface BeforeUnloadEventLike {
  preventDefault(): void;
  returnValue?: unknown;
}

function normalizeWorkingCopyRecord(
  record: Partial<FallbackWorkingCopy>,
): FallbackWorkingCopy | null {
  if (typeof record !== 'object' || record === null || !('data' in record)) {
    return null;
  }
  const parsed = safeParseFinerraData(record.data);
  if (!parsed.success) {
    return null;
  }
  const data = parsed.data as FinerraData;
  const lastExportedMeta =
    record.lastExportedMeta &&
    typeof record.lastExportedMeta.revision === 'number' &&
    typeof record.lastExportedMeta.updatedAt === 'string'
      ? {
          revision: record.lastExportedMeta.revision,
          updatedAt: record.lastExportedMeta.updatedAt,
        }
      : null;

  const rawText =
    typeof record.rawText === 'string' && record.rawText.length > 0
      ? record.rawText
      : serializeFinerraData(data);

  const copyVersion =
    typeof record.copyVersion === 'number' &&
    Number.isInteger(record.copyVersion) &&
    record.copyVersion >= 0
      ? record.copyVersion
      : 0;

  return {
    data,
    isDirty: Boolean(record.isDirty),
    fileName:
      typeof record.fileName === 'string' && record.fileName.length > 0
        ? record.fileName
        : DEFAULT_FINERRA_FILENAME,
    lastSavedAt:
      typeof record.lastSavedAt === 'string' && record.lastSavedAt.length > 0
        ? record.lastSavedAt
        : data.meta.updatedAt,
    lastExportedMeta,
    rawText,
    copyVersion,
  };
}

export async function loadFallbackWorkingCopy(
  kv: KeyValueStore = getDefaultKvStore(),
  options?: { onCorrupted?: () => void },
): Promise<FallbackWorkingCopy | null> {
  let record: Partial<FallbackWorkingCopy> | undefined;
  try {
    record = await kv.get<Partial<FallbackWorkingCopy>>(FALLBACK_WORKING_COPY_KEY);
  } catch {
    options?.onCorrupted?.();
    return null;
  }

  if (record === undefined || record === null) {
    return null;
  }

  if (typeof record !== 'object' || !('data' in record)) {
    const preserved: PreservedIncompatibleCopy = {
      rawRecord: record,
      preservedAt: new Date().toISOString(),
      reason: 'invalid_envelope',
    };
    try {
      if (typeof kv.runAtomic === 'function') {
        await kv.runAtomic(
          [FALLBACK_WORKING_COPY_KEY, PRESERVED_INCOMPATIBLE_COPY_KEY],
          () => ({
            writes: [{ key: PRESERVED_INCOMPATIBLE_COPY_KEY, value: preserved }],
            deletes: [FALLBACK_WORKING_COPY_KEY],
            result: undefined,
          }),
        );
      } else {
        await kv.set(PRESERVED_INCOMPATIBLE_COPY_KEY, preserved);
        await kv.del(FALLBACK_WORKING_COPY_KEY).catch(() => {});
      }
    } catch {
      // Do not delete the working copy if preserving the raw record failed.
    }
    options?.onCorrupted?.();
    return null;
  }

  const parsed = safeParseFinerraData(record.data);
  if (!parsed.success) {
    const preserved: PreservedIncompatibleCopy = {
      rawRecord: record,
      preservedAt: new Date().toISOString(),
      reason: 'schema_incompatible',
    };
    try {
      if (typeof kv.runAtomic === 'function') {
        await kv.runAtomic(
          [FALLBACK_WORKING_COPY_KEY, PRESERVED_INCOMPATIBLE_COPY_KEY],
          () => ({
            writes: [{ key: PRESERVED_INCOMPATIBLE_COPY_KEY, value: preserved }],
            deletes: [FALLBACK_WORKING_COPY_KEY],
            result: undefined,
          }),
        );
      } else {
        await kv.set(PRESERVED_INCOMPATIBLE_COPY_KEY, preserved);
        await kv.del(FALLBACK_WORKING_COPY_KEY).catch(() => {});
      }
    } catch {
      // Do not delete the working copy if preserving the raw record failed.
    }
    options?.onCorrupted?.();
    return null;
  }

  return normalizeWorkingCopyRecord({ ...record, data: parsed.data as FinerraData });
}

export interface AtomicWorkingCopyOptions {
  fileName?: string;
  lastExportedMeta?: MetaSnapshot | null;
  nowIso?: string;
  expectedVersion?: number | null;
  expectedRaw?: string | null;
  force?: boolean;
  allowRevisionReset?: boolean;
  previousReason?: string;
  kv?: KeyValueStore;
}

/**
 * Atomically checks the expected working-copy version/raw baseline, rejects
 * stale tabs or unintended revision rollbacks, stores the previous valid copy
 * in `PREVIOUS_WORKING_COPY_KEY`, and commits the new revision in one transaction.
 */
export async function commitFallbackWorkingCopyAtomic(
  params: {
    data: FinerraData;
    isDirty: boolean;
    fileName?: string;
    lastExportedMeta?: MetaSnapshot | null;
    nowIso?: string;
    expectedVersion?: number | null;
    expectedRaw?: string | null;
    force?: boolean;
    allowRevisionReset?: boolean;
    previousReason?: string;
  },
  kv: KeyValueStore = getDefaultKvStore(),
): Promise<FallbackWorkingCopy> {
  // Validate and serialize strictly before opening the IndexedDB transaction.
  const validated = parseFinerraData(params.data);
  const nextRaw = serializeFinerraData(validated);
  const savedAt = params.nowIso ?? new Date().toISOString();

  const planCommit = (snapshot: ReadonlyMap<string, unknown>) => {
    const rawExisting = snapshot.get(FALLBACK_WORKING_COPY_KEY) as
      | Partial<FallbackWorkingCopy>
      | undefined;

    const existing =
      rawExisting && typeof rawExisting === 'object'
        ? normalizeWorkingCopyRecord(rawExisting)
        : null;

    const actualVersion = existing ? (existing.copyVersion ?? 0) : null;
    const actualRaw = existing ? (existing.rawText ?? serializeFinerraData(existing.data)) : null;

    if (!params.force) {
      if (params.expectedVersion !== undefined) {
        if (params.expectedVersion !== actualVersion) {
          throw new StaleWorkingCopyError({
            expectedVersion: params.expectedVersion,
            actualVersion,
            expectedRaw: params.expectedRaw,
            actualRaw,
            currentRecord: existing,
          });
        }
      }

      if (params.expectedRaw !== undefined && params.expectedRaw !== null) {
        if (actualRaw !== params.expectedRaw) {
          throw new StaleWorkingCopyError({
            expectedVersion: params.expectedVersion,
            actualVersion,
            expectedRaw: params.expectedRaw,
            actualRaw,
            currentRecord: existing,
          });
        }
      }

      if (
        existing &&
        !params.allowRevisionReset &&
        validated.meta.revision < existing.data.meta.revision
      ) {
        throw new StaleWorkingCopyError({
          message: `Refused revision rollback from rev ${existing.data.meta.revision} to rev ${validated.meta.revision}.`,
          expectedVersion: params.expectedVersion,
          actualVersion,
          expectedRaw: params.expectedRaw,
          actualRaw,
          currentRecord: existing,
        });
      }
    }

    const writes: Array<{ key: string; value: unknown }> = [];
    if (existing) {
      const previousRecord: PreviousWorkingCopy = {
        record: existing,
        savedAt,
        reason: params.previousReason ?? (params.isDirty ? 'edit' : 'replace_or_export'),
      };
      writes.push({ key: PREVIOUS_WORKING_COPY_KEY, value: previousRecord });
    }

    const nextRecord: FallbackWorkingCopy = {
      data: validated,
      isDirty: params.isDirty,
      fileName: params.fileName ?? DEFAULT_FINERRA_FILENAME,
      lastSavedAt: savedAt,
      lastExportedMeta: params.lastExportedMeta ?? null,
      rawText: nextRaw,
      copyVersion: (actualVersion ?? 0) + 1,
    };

    writes.push({ key: FALLBACK_WORKING_COPY_KEY, value: nextRecord });
    return { writes, result: nextRecord };
  };

  if (typeof kv.runAtomic === 'function') {
    return kv.runAtomic([FALLBACK_WORKING_COPY_KEY, PREVIOUS_WORKING_COPY_KEY], planCommit);
  }

  // Fallback for minimal mock KV implementations lacking runAtomic.
  const snapshot = new Map<string, unknown>();
  const existingVal = await kv.get(FALLBACK_WORKING_COPY_KEY);
  if (existingVal !== undefined) {
    snapshot.set(FALLBACK_WORKING_COPY_KEY, existingVal);
  }
  const { writes, result } = planCommit(snapshot);
  for (const entry of writes) {
    await kv.set(entry.key, entry.value);
  }
  return result;
}

export async function markFallbackDirty(
  data: FinerraData,
  options?: AtomicWorkingCopyOptions,
): Promise<FallbackWorkingCopy> {
  return commitFallbackWorkingCopyAtomic(
    {
      data,
      isDirty: true,
      fileName: options?.fileName,
      lastExportedMeta: options?.lastExportedMeta,
      nowIso: options?.nowIso,
      expectedVersion: options?.expectedVersion,
      expectedRaw: options?.expectedRaw,
      force: options?.force,
      allowRevisionReset: options?.allowRevisionReset,
      previousReason: options?.previousReason ?? 'edit',
    },
    options?.kv,
  );
}

export async function markFallbackExported(
  data: FinerraData,
  options?: AtomicWorkingCopyOptions,
): Promise<FallbackWorkingCopy> {
  const validated = parseFinerraData(data);
  return commitFallbackWorkingCopyAtomic(
    {
      data: validated,
      isDirty: false,
      fileName: options?.fileName,
      lastExportedMeta: {
        revision: validated.meta.revision,
        updatedAt: validated.meta.updatedAt,
      },
      nowIso: options?.nowIso,
      expectedVersion: options?.expectedVersion,
      expectedRaw: options?.expectedRaw,
      force: options?.force,
      allowRevisionReset: options?.allowRevisionReset,
      previousReason: options?.previousReason ?? 'export',
    },
    options?.kv,
  );
}

export async function clearFallbackWorkingCopy(
  kv: KeyValueStore = getDefaultKvStore(),
): Promise<void> {
  await kv.del(FALLBACK_WORKING_COPY_KEY);
}

export async function loadPreviousWorkingCopy(
  kv: KeyValueStore = getDefaultKvStore(),
): Promise<PreviousWorkingCopy | null> {
  try {
    const stored = await kv.get<Partial<PreviousWorkingCopy>>(PREVIOUS_WORKING_COPY_KEY);
    if (!stored || typeof stored !== 'object' || !stored.record) {
      return null;
    }
    const normalized = normalizeWorkingCopyRecord(stored.record);
    if (!normalized) {
      return null;
    }
    return {
      record: normalized,
      savedAt:
        typeof stored.savedAt === 'string' && stored.savedAt.length > 0
          ? stored.savedAt
          : normalized.lastSavedAt,
      reason: typeof stored.reason === 'string' ? stored.reason : 'previous',
    };
  } catch {
    return null;
  }
}

export async function clearPreviousWorkingCopy(
  kv: KeyValueStore = getDefaultKvStore(),
): Promise<void> {
  await kv.del(PREVIOUS_WORKING_COPY_KEY);
}

export async function loadPreservedIncompatibleCopy(
  kv: KeyValueStore = getDefaultKvStore(),
): Promise<PreservedIncompatibleCopy | null> {
  try {
    const stored = await kv.get<Partial<PreservedIncompatibleCopy>>(
      PRESERVED_INCOMPATIBLE_COPY_KEY,
    );
    if (!stored || typeof stored !== 'object' || !('rawRecord' in stored)) {
      return null;
    }
    const reason =
      stored.reason === 'invalid_envelope' || stored.reason === 'schema_incompatible'
        ? stored.reason
        : 'schema_incompatible';
    return {
      rawRecord: stored.rawRecord,
      preservedAt:
        typeof stored.preservedAt === 'string' && stored.preservedAt.length > 0
          ? stored.preservedAt
          : new Date().toISOString(),
      reason,
    };
  } catch {
    return null;
  }
}

export async function clearPreservedIncompatibleCopy(
  kv: KeyValueStore = getDefaultKvStore(),
): Promise<void> {
  await kv.del(PRESERVED_INCOMPATIBLE_COPY_KEY);
}

export function exportPreservedIncompatibleCopy(
  preserved: PreservedIncompatibleCopy,
  options?: {
    filename?: string;
    downloadTrigger?: BlobDownloadTrigger;
  },
): { blob: Blob; filename: string; content: string } {
  const filename = options?.filename ?? 'finerra-preserved-data.json';
  let content: string;
  try {
    content = `${JSON.stringify(preserved, null, 2)}\n`;
  } catch {
    content = `${JSON.stringify(
      {
        preservedAt: preserved.preservedAt,
        reason: preserved.reason,
        rawRecord: String(preserved.rawRecord),
      },
      null,
      2,
    )}\n`;
  }
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const trigger = options?.downloadTrigger ?? triggerBlobDownload;
  trigger(blob, filename);
  return { blob, filename, content };
}

/**
 * Reads and strictly validates a JSON `File` without touching IndexedDB:
 * enforces the 10 MiB cap, strict UTF-8 decoding (rejecting invalid byte
 * sequences), duplicate-key rejection, and schemaVersion 1 or 2 validation.
 */
export async function readFinerraJsonFile(
  file: Pick<File, 'text' | 'name'> & {
    size?: number;
    arrayBuffer?: () => Promise<ArrayBuffer>;
  },
): Promise<{ data: FinerraData; fileName: string; rawText: string }> {
  if (typeof file.size === 'number' && file.size > MAX_FINERRA_FILE_BYTES) {
    throw new Error('File is too large (maximum size is 10 MB).');
  }
  let rawText: string;
  if (typeof file.arrayBuffer === 'function') {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength > MAX_FINERRA_FILE_BYTES) {
      throw new Error('File is too large (maximum size is 10 MB).');
    }
    rawText = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } else {
    rawText = await file.text();
    if (rawText.length > MAX_FINERRA_FILE_BYTES) {
      throw new Error('File is too large (maximum size is 10 MB).');
    }
  }
  const fileName = file.name || DEFAULT_FINERRA_FILENAME;
  const data = parseUntrustedFinerraJson(rawText, fileName);
  return { data, fileName, rawText };
}

/**
 * Parses and validates imported JSON text, persisting it as a clean fallback
 * working copy in IndexedDB (preserving unknown fields and previous copy).
 */
export async function importFinerraJsonText(
  rawJson: string,
  options?: {
    fileName?: string;
    nowIso?: string;
    kv?: KeyValueStore;
    force?: boolean;
    allowRevisionReset?: boolean;
    previousReason?: string;
  },
): Promise<FallbackWorkingCopy> {
  const data = parseUntrustedFinerraJson(rawJson, options?.fileName);
  return markFallbackExported(data, {
    fileName: options?.fileName ?? DEFAULT_FINERRA_FILENAME,
    nowIso: options?.nowIso,
    kv: options?.kv,
    force: options?.force,
    allowRevisionReset: options?.allowRevisionReset ?? true,
    previousReason: options?.previousReason ?? 'import',
  });
}

export async function importFinerraJsonFile(
  file: Pick<File, 'text' | 'name'> & {
    size?: number;
    arrayBuffer?: () => Promise<ArrayBuffer>;
  },
  options?: {
    nowIso?: string;
    kv?: KeyValueStore;
    force?: boolean;
    allowRevisionReset?: boolean;
    previousReason?: string;
  },
): Promise<FallbackWorkingCopy> {
  const { data, fileName } = await readFinerraJsonFile(file);
  return markFallbackExported(data, {
    fileName,
    nowIso: options?.nowIso,
    kv: options?.kv,
    force: options?.force,
    allowRevisionReset: options?.allowRevisionReset ?? true,
    previousReason: options?.previousReason ?? 'import',
  });
}

/**
 * Downloads an updated `finance-data.json` copy in universal fallback mode
 * and marks the IndexedDB working copy as clean/exported.
 */
export async function exportFinerraJsonFallback(
  data: FinerraData,
  options?: {
    fileName?: string;
    nowIso?: string;
    kv?: KeyValueStore;
    expectedVersion?: number | null;
    expectedRaw?: string | null;
    force?: boolean;
    downloadTrigger?: BlobDownloadTrigger;
  },
): Promise<{
  blob: Blob;
  fileName: string;
  content: string;
  workingCopy: FallbackWorkingCopy;
}> {
  const targetName = options?.fileName ?? DEFAULT_FINERRA_FILENAME;
  const downloadResult = downloadFinerraJsonBackup(data, {
    filename: targetName,
    downloadTrigger: options?.downloadTrigger,
  });

  const workingCopy = await markFallbackExported(data, {
    fileName: downloadResult.filename,
    nowIso: options?.nowIso,
    kv: options?.kv,
    expectedVersion: options?.expectedVersion,
    expectedRaw: options?.expectedRaw,
    force: options?.force,
    previousReason: 'export',
  });

  return {
    blob: downloadResult.blob,
    fileName: downloadResult.filename,
    content: downloadResult.content,
    workingCopy,
  };
}

/**
 * Creates a `beforeunload` handler that prompts users before closing the tab
 * strictly when `isDirtyGetter()` returns `true`.
 */
export function createBeforeUnloadHandler(
  isDirtyGetter: () => boolean,
): (event: BeforeUnloadEventLike) => string | undefined {
  return (event: BeforeUnloadEventLike) => {
    if (!isDirtyGetter()) {
      return undefined;
    }
    event.preventDefault();
    event.returnValue = '';
    return '';
  };
}

/**
 * Registers the unsaved-changes `beforeunload` guard on `window` (or custom target).
 * Returns an unsubscribe callback.
 */
export function registerBeforeUnloadGuard(
  isDirtyGetter: () => boolean,
  target?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> | null,
): () => void {
  const eventTarget =
    target !== undefined ? target : typeof window !== 'undefined' ? window : null;

  if (!eventTarget) {
    return () => {};
  }

  const handler = createBeforeUnloadHandler(isDirtyGetter) as EventListener;
  eventTarget.addEventListener('beforeunload', handler);
  return () => {
    eventTarget.removeEventListener('beforeunload', handler);
  };
}
