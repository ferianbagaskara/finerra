import type { FinerraData } from '../engine/types';
import { safeParseFinerraData } from '../engine/schema';
import {
  serializeFinerraData,
  FILE_HANDLE_STORAGE_KEY,
  FILE_HANDLE_META_STORAGE_KEY,
  type FileHandleLike,
} from './fileSystem';
import {
  FALLBACK_WORKING_COPY_KEY,
  PREVIOUS_WORKING_COPY_KEY,
  StaleWorkingCopyError,
  type FallbackWorkingCopy,
} from './fallback';
import type { KeyValueStore } from './kv';

export const RECOVERY_ARCHIVE_KEY = 'finerra:recovery-archive:v1';
export interface RecoveryCopy {
  fileName: string;
  rawText: string;
  savedAt: string;
}
function asCopy(record: unknown): RecoveryCopy | null {
  if (!record || typeof record !== 'object') return null;
  const value = record as Partial<FallbackWorkingCopy>;
  const parsed = safeParseFinerraData(value.data);
  if (!parsed.success) return null;
  return {
    fileName: value.fileName || 'finance-data.json',
    rawText: value.rawText ?? serializeFinerraData(parsed.data),
    savedAt: value.lastSavedAt ?? parsed.data.meta.updatedAt,
  };
}
export async function loadRecoveryArchives(
  kv: KeyValueStore,
): Promise<RecoveryCopy[]> {
  const saved = (await kv.get<unknown[]>(RECOVERY_ARCHIVE_KEY)) ?? [];
  const previous = await kv.get<{ record?: unknown }>(
    PREVIOUS_WORKING_COPY_KEY,
  );
  return [...saved, previous?.record]
    .map(asCopy)
    .filter((v): v is RecoveryCopy => v !== null);
}
/** Retire only our exact observed draft. Keep its original envelope and raw text,
 * and never rotate/delete the older recovery slot. A newer tab wins safely. */
export async function retireRecoveryCopy(
  kv: KeyValueStore,
  expectedVersion: number | null,
  expectedRaw: string | null,
  selection?: { handle: FileHandleLike; fileName: string; nowIso: string },
): Promise<void> {
  if (expectedVersion === null && !selection) return; // no authority to clear another tab's copy
  if (!kv.runAtomic)
    throw new Error(
      'Recovery storage is unavailable. Your copy was not removed.',
    );
  await kv.runAtomic(
    [
      FALLBACK_WORKING_COPY_KEY,
      RECOVERY_ARCHIVE_KEY,
      FILE_HANDLE_STORAGE_KEY,
      FILE_HANDLE_META_STORAGE_KEY,
    ],
    (snapshot) => {
      const existing = snapshot.get(FALLBACK_WORKING_COPY_KEY) as
        | FallbackWorkingCopy
        | undefined;
      const selectionWrites = selection
        ? [
            { key: FILE_HANDLE_STORAGE_KEY, value: selection.handle },
            {
              key: FILE_HANDLE_META_STORAGE_KEY,
              value: {
                fileName: selection.fileName,
                lastOpenedAt: selection.nowIso,
              },
            },
          ]
        : [];
      if (expectedVersion === null)
        return { writes: selectionWrites, result: undefined };
      const actualRaw = existing
        ? (existing.rawText ?? serializeFinerraData(existing.data))
        : null;
      if (
        !existing ||
        (existing.copyVersion ?? 0) !== expectedVersion ||
        actualRaw !== expectedRaw
      ) {
        throw new StaleWorkingCopyError({
          expectedVersion,
          expectedRaw,
          actualVersion: existing?.copyVersion ?? null,
          actualRaw,
          currentRecord: existing ?? null,
        });
      }
      const archive =
        (snapshot.get(RECOVERY_ARCHIVE_KEY) as unknown[] | undefined) ?? [];
      const next = archive.some(
        (item) => JSON.stringify(item) === JSON.stringify(existing),
      )
        ? archive
        : [...archive, existing];
      return {
        writes: [
          ...selectionWrites,
          { key: RECOVERY_ARCHIVE_KEY, value: next },
        ],
        deletes: [FALLBACK_WORKING_COPY_KEY],
        result: undefined,
      };
    },
  );
}
export async function archiveEmergencyCopy(
  kv: KeyValueStore,
  data: FinerraData,
  fileName: string,
  rawText?: string,
): Promise<void> {
  if (!kv.runAtomic)
    throw new Error(
      'Recovery storage is unavailable. Save your recovery to a new file first.',
    );
  const record: FallbackWorkingCopy = {
    data,
    fileName,
    rawText: rawText ?? serializeFinerraData(data),
    lastSavedAt: data.meta.updatedAt,
    lastExportedMeta: null,
    isDirty: true,
  };
  await kv.runAtomic([RECOVERY_ARCHIVE_KEY], (snapshot) => {
    const archive =
      (snapshot.get(RECOVERY_ARCHIVE_KEY) as unknown[] | undefined) ?? [];
    const next = archive.some(
      (item) => JSON.stringify(item) === JSON.stringify(record),
    )
      ? archive
      : [...archive, record];
    return {
      writes: [{ key: RECOVERY_ARCHIVE_KEY, value: next }],
      result: undefined,
    };
  });
}

/** Check the exact recovery identity before a retry touches disk and again
 * immediately before committing its staged write. A lost CAS is never retried. */
export async function assertRecoveryCurrent(
  kv: KeyValueStore,
  expectedVersion: number | null,
  expectedRaw: string | null,
): Promise<void> {
  if (expectedVersion === null) return;
  const existing = await kv.get<FallbackWorkingCopy>(FALLBACK_WORKING_COPY_KEY);
  const actualRaw = existing
    ? (existing.rawText ?? serializeFinerraData(existing.data))
    : null;
  if (
    !existing ||
    (existing.copyVersion ?? 0) !== expectedVersion ||
    actualRaw !== expectedRaw
  )
    throw new StaleWorkingCopyError({
      expectedVersion,
      expectedRaw,
      actualVersion: existing?.copyVersion ?? null,
      actualRaw,
      currentRecord: existing ?? null,
    });
}
