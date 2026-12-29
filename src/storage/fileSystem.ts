import { ZodError } from 'zod';
import {
  MAX_FINERRA_FILE_BYTES,
  parseFinerraData,
  parseUntrustedFinerraJson,
} from '../engine/schema';
import type { FinerraData } from '../engine/types';
import { getTranslations, type Language } from '../i18n';
import {
  assertNoWriteConflict,
  compareFileMeta,
  SyncConflictError,
  type MetaSnapshot,
} from './conflictGuard';
import { getDefaultKvStore, type KeyValueStore } from './kv';

export type FilePermissionMode = 'read' | 'readwrite';
export type FilePermissionState = 'granted' | 'denied' | 'prompt';

export interface FilePermissionDescriptor {
  mode?: FilePermissionMode;
}

export interface WritableFileStreamLike {
  write(data: string | Blob | BufferSource): Promise<void>;
  close(): Promise<void>;
  abort?(reason?: unknown): Promise<void>;
}

export interface FileHandleLike {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(options?: {
    keepExistingData?: boolean;
    mode?: 'exclusive' | 'siloed';
  }): Promise<WritableFileStreamLike>;
  queryPermission?(descriptor?: FilePermissionDescriptor): Promise<FilePermissionState>;
  requestPermission?(descriptor?: FilePermissionDescriptor): Promise<FilePermissionState>;
}

export class DiskWriteVerificationError extends Error {
  readonly code = 'DISK_WRITE_VERIFICATION_FAILED' as const;

  constructor(message = 'The saved file could not be verified on disk. Export a backup copy or retry saving.') {
    super(message);
    this.name = 'DiskWriteVerificationError';
    Object.setPrototypeOf(this, DiskWriteVerificationError.prototype);
  }
}

export class FilePermissionError extends Error {
  readonly code = 'FILE_PERMISSION_DENIED' as const;

  constructor(message: string) {
    super(message);
    this.name = 'FilePermissionError';
    Object.setPrototypeOf(this, FilePermissionError.prototype);
  }
}

export class NonEmptyTargetFileError extends Error {
  readonly code = 'NON_EMPTY_TARGET_FILE' as const;
  readonly fileName: string;
  readonly byteLength: number;

  constructor(fileName: string, byteLength: number) {
    super(
      `Choose a new empty file; "${fileName}" already contains data (${byteLength} bytes).`,
    );
    this.name = 'NonEmptyTargetFileError';
    this.fileName = fileName;
    this.byteLength = byteLength;
    Object.setPrototypeOf(this, NonEmptyTargetFileError.prototype);
  }
}

export interface FilePickerTypeOption {
  description?: string;
  accept: Record<string, string[]>;
}

export interface FilePickerHost {
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    excludeAcceptAllOption?: boolean;
    types?: FilePickerTypeOption[];
  }) => Promise<FileHandleLike[]>;
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    excludeAcceptAllOption?: boolean;
    types?: FilePickerTypeOption[];
  }) => Promise<FileHandleLike>;
}

export const FILE_HANDLE_STORAGE_KEY = 'finerra:file-handle:v1';
export const FILE_HANDLE_META_STORAGE_KEY = 'finerra:file-handle-meta:v1';
export const PRESERVED_FILE_HANDLE_KEY = 'finerra:preserved-file-handle:v1';
export const DEFAULT_FINERRA_FILENAME = 'finance-data.json';

export interface PersistedFileHandleMeta {
  fileName: string;
  lastOpenedAt: string;
}

export interface DroppedDataTransferItemLike {
  kind?: string;
  getAsFile?: () => File | null;
  getAsFileSystemHandle?: () => Promise<FileHandleLike | { kind: string } | null>;
}

export type DroppedJsonInput =
  | { kind: 'handle'; handle: FileHandleLike }
  | { kind: 'file'; file: File };

const JSON_PICKER_TYPES: FilePickerTypeOption[] = [
  {
    description: 'Finerra JSON Data',
    accept: { 'application/json': ['.json'] },
  },
];

function resolvePickerHost(host?: FilePickerHost): FilePickerHost | null {
  if (host) return host;
  if (typeof window !== 'undefined') {
    return window as unknown as FilePickerHost;
  }
  return null;
}

export function isFileSystemAccessSupported(host?: FilePickerHost): boolean {
  const target = resolvePickerHost(host);
  return Boolean(
    target &&
      typeof target.showOpenFilePicker === 'function' &&
      typeof target.showSaveFilePicker === 'function',
  );
}

function isPickerAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export function serializeFinerraData(data: FinerraData): string {
  const validated = parseFinerraData(data);
  return `${JSON.stringify(validated, null, 2)}\n`;
}

export async function savePersistedFileHandle(
  handle: FileHandleLike,
  kv: KeyValueStore = getDefaultKvStore(),
): Promise<void> {
  await kv.set(FILE_HANDLE_STORAGE_KEY, handle);
}

function isValidFileHandleLike(value: unknown): value is FileHandleLike {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<FileHandleLike>;
  return (
    candidate.kind === 'file' &&
    typeof candidate.getFile === 'function' &&
    typeof candidate.createWritable === 'function'
  );
}

export async function loadPersistedFileHandle(
  kv: KeyValueStore = getDefaultKvStore(),
  options?: { onCorrupted?: () => void },
): Promise<FileHandleLike | null> {
  let stored: unknown;
  try {
    stored = await kv.get<unknown>(FILE_HANDLE_STORAGE_KEY);
  } catch {
    options?.onCorrupted?.();
    return null;
  }
  if (stored === undefined || stored === null) {
    return null;
  }
  if (!isValidFileHandleLike(stored)) {
    try {
      await kv.set(PRESERVED_FILE_HANDLE_KEY, {
        rawRecord: stored,
        preservedAt: new Date().toISOString(),
      });
      await kv.del(FILE_HANDLE_STORAGE_KEY).catch(() => {});
      await kv.del(FILE_HANDLE_META_STORAGE_KEY).catch(() => {});
    } catch {
      // Do not delete the stored entry if preserving it failed.
    }
    options?.onCorrupted?.();
    return null;
  }
  return stored;
}

export async function savePersistedFileHandleMeta(
  meta: PersistedFileHandleMeta,
  kv: KeyValueStore = getDefaultKvStore(),
): Promise<void> {
  await kv.set(FILE_HANDLE_META_STORAGE_KEY, meta);
}

export async function loadPersistedFileHandleMeta(
  kv: KeyValueStore = getDefaultKvStore(),
): Promise<PersistedFileHandleMeta | null> {
  let stored: Partial<PersistedFileHandleMeta> | undefined;
  try {
    stored = await kv.get<Partial<PersistedFileHandleMeta>>(FILE_HANDLE_META_STORAGE_KEY);
  } catch {
    return null;
  }
  if (stored === undefined || stored === null) {
    return null;
  }
  if (typeof stored.fileName !== 'string' || typeof stored.lastOpenedAt !== 'string') {
    await kv.del(FILE_HANDLE_META_STORAGE_KEY).catch(() => {});
    return null;
  }
  return {
    fileName: stored.fileName,
    lastOpenedAt: stored.lastOpenedAt,
  };
}

async function clearPersistedFileHandleMeta(
  kv: KeyValueStore = getDefaultKvStore(),
): Promise<void> {
  await kv.del(FILE_HANDLE_META_STORAGE_KEY);
}

export async function clearPersistedFileHandle(
  kv: KeyValueStore = getDefaultKvStore(),
): Promise<void> {
  await kv.del(FILE_HANDLE_STORAGE_KEY);
  await clearPersistedFileHandleMeta(kv);
}

export async function queryFileHandlePermission(
  handle: FileHandleLike,
  mode: FilePermissionMode = 'readwrite',
): Promise<FilePermissionState> {
  if (typeof handle.queryPermission !== 'function') {
    return 'granted';
  }
  return handle.queryPermission({ mode });
}

export async function requestFileHandlePermission(
  handle: FileHandleLike,
  mode: FilePermissionMode = 'readwrite',
): Promise<FilePermissionState> {
  const current = await queryFileHandlePermission(handle, mode);
  if (current === 'granted') {
    return 'granted';
  }
  if (typeof handle.requestPermission !== 'function') {
    return current;
  }
  return handle.requestPermission({ mode });
}

export type PersistedHandleInspection =
  | { status: 'none' }
  | { status: 'ready'; handle: FileHandleLike }
  | { status: 'needs_permission'; handle: FileHandleLike; permission: 'prompt' | 'denied' };

/**
 * Inspects any persisted file handle without triggering a browser permission prompt.
 * Distinguishes ready handles from those needing one-click permission re-grant.
 */
export async function inspectPersistedHandleState(
  kv: KeyValueStore = getDefaultKvStore(),
  options?: { onCorrupted?: () => void },
): Promise<PersistedHandleInspection> {
  const handle = await loadPersistedFileHandle(kv, options);
  if (!handle) {
    return { status: 'none' };
  }

  let permission: FilePermissionState;
  try {
    permission = await queryFileHandlePermission(handle, 'readwrite');
  } catch {
    // Permission loss or transient InvalidStateError must not delete the saved handle.
    return {
      status: 'needs_permission',
      handle,
      permission: 'prompt',
    };
  }

  if (permission === 'granted') {
    return { status: 'ready', handle };
  }

  return {
    status: 'needs_permission',
    handle,
    permission,
  };
}

export async function readRawTextFromHandle(handle: FileHandleLike): Promise<{
  rawText: string;
  lastModified: number;
  fileName: string;
}> {
  const file = await handle.getFile();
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
  const fileName = file.name || handle.name;
  return {
    rawText,
    lastModified: file.lastModified,
    fileName,
  };
}

export async function readFinerraDataFromHandle(handle: FileHandleLike): Promise<{
  data: FinerraData;
  lastModified: number;
  fileName: string;
  rawText: string;
}> {
  const { rawText, lastModified, fileName } = await readRawTextFromHandle(handle);
  const data = parseUntrustedFinerraJson(rawText, fileName);
  return {
    data,
    lastModified,
    fileName,
    rawText,
  };
}

/**
 * Safe read helper for window-focus checks: returns `null` if read permission
 * is not already granted, avoiding unexpected permission prompts.
 */
export async function readFinerraDataIfPermitted(handle: FileHandleLike): Promise<{
  data: FinerraData;
  lastModified: number;
  fileName: string;
  rawText: string;
} | null> {
  const permission = await queryFileHandlePermission(handle, 'read');
  if (permission !== 'granted') {
    return null;
  }
  return readFinerraDataFromHandle(handle);
}

async function assertRawBaseline(
  handle: FileHandleLike,
  expectedRaw: string,
  expectedMeta: MetaSnapshot | null,
): Promise<void> {
  const disk = await readRawTextFromHandle(handle);
  if (disk.rawText === expectedRaw) {
    return;
  }

  const fallbackExpectedMeta: MetaSnapshot = expectedMeta ?? {
    revision: -1,
    updatedAt: '',
  };

  let parsed: FinerraData;
  try {
    parsed = parseUntrustedFinerraJson(disk.rawText, disk.fileName);
  } catch {
    throw new SyncConflictError({
      message: `External file "${disk.fileName}" is unreadable or corrupted; write aborted to preserve data.`,
      expectedMeta: fallbackExpectedMeta,
      diskMeta: { revision: -1, updatedAt: '' },
      reason: 'unreadable_disk',
    });
  }

  const comparison = expectedMeta
    ? compareFileMeta(expectedMeta, parsed.meta)
    : null;
  const reason =
    comparison && comparison.reason !== 'none'
      ? comparison.reason
      : 'content_changed';

  throw new SyncConflictError({
    message:
      reason === 'content_changed'
        ? `External file "${disk.fileName}" content changed outside this tab; write aborted.`
        : undefined,
    expectedMeta: fallbackExpectedMeta,
    diskMeta: {
      revision: parsed.meta.revision,
      updatedAt: parsed.meta.updatedAt,
    },
    reason,
    diskData: parsed,
  });
}

async function openExclusiveWritable(
  handle: FileHandleLike,
): Promise<WritableFileStreamLike> {
  try {
    return await handle.createWritable({ keepExistingData: false, mode: 'exclusive' });
  } catch (err) {
    if (err instanceof TypeError) {
      return handle.createWritable();
    }
    throw err;
  }
}

/**
 * Validates and writes `data` cleanly using an exclusive staging stream when
 * supported, optional exact raw baseline verification before/during write,
 * abort on failure, and verified disk readback after close.
 */
export async function writeRawFinerraDataToHandle(
  handle: FileHandleLike,
  data: FinerraData,
  options?: {
    requestPermission?: boolean;
    expectedRaw?: string | null;
    expectedMeta?: MetaSnapshot | null;
    beforeCommit?: () => Promise<void>;
  },
): Promise<{ data: FinerraData; lastModified: number; rawText: string }> {
  const permission = options?.requestPermission
    ? await requestFileHandlePermission(handle, 'readwrite')
    : await queryFileHandlePermission(handle, 'readwrite');
  if (permission !== 'granted') {
    throw new FilePermissionError(
      `Read/write permission is required to save "${handle.name}".`,
    );
  }

  const validated = parseFinerraData(data);
  const serialized = `${JSON.stringify(validated, null, 2)}\n`;
  parseUntrustedFinerraJson(serialized, handle.name);

  const checkBaseline = options?.expectedRaw !== undefined && options?.expectedRaw !== null;
  if (checkBaseline) {
    await assertRawBaseline(handle, options.expectedRaw!, options.expectedMeta ?? null);
  }

  await options?.beforeCommit?.();
  const writable = await openExclusiveWritable(handle);
  try {
    if (checkBaseline) {
      await assertRawBaseline(handle, options.expectedRaw!, options.expectedMeta ?? null);
    }
    await options?.beforeCommit?.();
    await writable.write(serialized);
    if (checkBaseline) {
      await assertRawBaseline(handle, options.expectedRaw!, options.expectedMeta ?? null);
    }
    await options?.beforeCommit?.();
    await writable.close();
  } catch (err) {
    if (typeof writable.abort === 'function') {
      await writable.abort(err).catch(() => {});
    }
    throw err;
  }

  const readback = await readRawTextFromHandle(handle);
  if (readback.rawText !== serialized) {
    throw new DiskWriteVerificationError();
  }
  return {
    data: validated,
    lastModified: readback.lastModified,
    rawText: readback.rawText,
  };
}

/**
 * Performs fail-closed exact raw baseline checks (falling back to metadata
 * validation + raw baseline staging when only `expectedMeta` is supplied) and
 * verified disk readback before reporting a save as successful.
 */
export async function writeFinerraDataWithConflictGuard(params: {
  handle: FileHandleLike;
  data: FinerraData;
  expectedMeta: MetaSnapshot | null;
  expectedRaw?: string | null;
  forceOverwrite?: boolean;
  requestPermission?: boolean;
  jitterToleranceMs?: number;
  beforeCommit?: () => Promise<void>;
}): Promise<{ data: FinerraData; lastModified: number; rawText: string }> {
  const shouldRequest = params.requestPermission ?? Boolean(params.forceOverwrite);
  const permission = shouldRequest
    ? await requestFileHandlePermission(params.handle, 'readwrite')
    : await queryFileHandlePermission(params.handle, 'readwrite');
  if (permission !== 'granted') {
    throw new FilePermissionError(
      `Read/write permission is required to save "${params.handle.name}".`,
    );
  }

  if (!params.forceOverwrite) {
    if (
      params.expectedMeta !== null &&
      params.data.meta.revision < params.expectedMeta.revision
    ) {
      throw new SyncConflictError({
        expectedMeta: params.expectedMeta,
        diskMeta: {
          revision: params.data.meta.revision,
          updatedAt: params.data.meta.updatedAt,
        },
        reason: 'older_revision',
      });
    }

    if (params.expectedRaw !== undefined && params.expectedRaw !== null) {
      return writeRawFinerraDataToHandle(params.handle, params.data, {
        requestPermission: false,
        beforeCommit: params.beforeCommit,
        expectedRaw: params.expectedRaw,
        expectedMeta: params.expectedMeta,
      });
    }

    if (params.expectedMeta !== null) {
      const disk = await readFinerraDataFromHandle(params.handle);
      assertNoWriteConflict(params.expectedMeta, disk.data, params.jitterToleranceMs);
      return writeRawFinerraDataToHandle(params.handle, params.data, {
        requestPermission: false,
        beforeCommit: params.beforeCommit,
        expectedRaw: disk.rawText,
        expectedMeta: params.expectedMeta,
      });
    }
  }

  return writeRawFinerraDataToHandle(params.handle, params.data, {
    requestPermission: false,
        beforeCommit: params.beforeCommit,
  });
}

export async function pickExistingFinerraFile(options?: {
  host?: FilePickerHost;
  kv?: KeyValueStore;
  persistHandle?: boolean;
}): Promise<{
  handle: FileHandleLike;
  data: FinerraData;
  lastModified: number;
  fileName: string;
  rawText: string;
} | null> {
  const host = resolvePickerHost(options?.host);
  if (!host || typeof host.showOpenFilePicker !== 'function') {
    throw new Error('File System Access API is not supported in this browser.');
  }

  let handles: FileHandleLike[];
  try {
    handles = await host.showOpenFilePicker({
      multiple: false,
      types: JSON_PICKER_TYPES,
    });
  } catch (err) {
    if (isPickerAbortError(err)) {
      return null;
    }
    throw err;
  }

  const handle = handles[0];
  if (!handle) {
    return null;
  }

  if (await requestFileHandlePermission(handle, 'readwrite') !== 'granted') throw new FilePermissionError('readwrite');
  const readResult = await readFinerraDataFromHandle(handle);
  if (options?.persistHandle !== false) {
    await savePersistedFileHandle(handle, options?.kv);
  }

  return {
    handle,
    ...readResult,
  };
}

export async function pickSaveFinerraFile(
  initialData: FinerraData,
  options?: {
    host?: FilePickerHost;
    kv?: KeyValueStore;
    suggestedName?: string;
    requireEmpty?: boolean;
    allowOverwriteExisting?: boolean;
    persistHandle?: boolean;
  },
): Promise<{
  handle: FileHandleLike;
  data: FinerraData;
  lastModified: number;
  fileName: string;
  rawText: string;
} | null> {
  const host = resolvePickerHost(options?.host);
  if (!host || typeof host.showSaveFilePicker !== 'function') {
    throw new Error('File System Access API is not supported in this browser.');
  }

  let handle: FileHandleLike;
  try {
    handle = await host.showSaveFilePicker({
      suggestedName: options?.suggestedName ?? DEFAULT_FINERRA_FILENAME,
      types: JSON_PICKER_TYPES,
    });
  } catch (err) {
    if (isPickerAbortError(err)) {
      return null;
    }
    throw err;
  }

  const enforceEmpty = options?.allowOverwriteExisting
    ? false
    : (options?.requireEmpty ?? true);

  if (enforceEmpty) {
    const existing = await readRawTextFromHandle(handle);
    if (existing.rawText.length !== 0) {
      throw new NonEmptyTargetFileError(
        existing.fileName || handle.name,
        new TextEncoder().encode(existing.rawText).byteLength,
      );
    }
  }

  const writeResult = await writeRawFinerraDataToHandle(handle, initialData, {
    requestPermission: true,
    ...(enforceEmpty ? { expectedRaw: '' } : {}),
  });
  if (options?.persistHandle !== false) {
    await savePersistedFileHandle(handle, options?.kv);
  }

  return {
    handle,
    data: writeResult.data,
    lastModified: writeResult.lastModified,
    rawText: writeResult.rawText,
    fileName: handle.name || options?.suggestedName || DEFAULT_FINERRA_FILENAME,
  };
}

export async function extractDroppedJsonInput(
  dataTransfer: {
    items?: ArrayLike<DroppedDataTransferItemLike> | null;
    files?: ArrayLike<File> | null;
  },
  allowFileSystemHandle: boolean,
): Promise<DroppedJsonInput | null> {
  let firstFileItem: DroppedDataTransferItemLike | null = null;
  if (dataTransfer.items) {
    for (let i = 0; i < dataTransfer.items.length; i += 1) {
      const candidate = dataTransfer.items[i];
      if (candidate && candidate.kind === 'file') {
        firstFileItem = candidate;
        break;
      }
    }
  }

  if (
    firstFileItem &&
    allowFileSystemHandle &&
    typeof firstFileItem.getAsFileSystemHandle === 'function'
  ) {
    try {
      const handle = await firstFileItem.getAsFileSystemHandle();
      if (handle) {
        if (handle.kind === 'file') {
          return { kind: 'handle', handle: handle as FileHandleLike };
        }
        throw new Error('Please drop a finance-data.json file, not a folder.');
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('not a folder')) {
        throw err;
      }
      // Fall back cleanly to reading as a plain File below
    }
  }

  const fallbackFromItem = firstFileItem?.getAsFile?.() ?? null;
  const fallbackFromFiles =
    dataTransfer.files && dataTransfer.files.length > 0 ? dataTransfer.files[0] ?? null : null;
  const file = fallbackFromItem ?? fallbackFromFiles;
  if (file) {
    return { kind: 'file', file };
  }

  return null;
}

export async function openDroppedFileHandle(
  handle: FileHandleLike,
  options?: {
    kv?: KeyValueStore;
    nowIso?: string;
    persistHandle?: boolean;
  },
): Promise<
  | {
      mode: 'file_system';
      handle: FileHandleLike;
      data: FinerraData;
      lastModified: number;
      fileName: string;
      rawText: string;
    }
  | {
      mode: 'fallback';
      file: File;
      data: FinerraData;
      fileName: string;
    }
> {
  const readResult = await readFinerraDataFromHandle(handle);
  const permission = await requestFileHandlePermission(handle, 'readwrite');
  if (permission === 'granted') {
    if (options?.persistHandle !== false) {
      const kv = options?.kv;
      const nowIso = options?.nowIso ?? new Date().toISOString();
      await savePersistedFileHandle(handle, kv);
      await savePersistedFileHandleMeta(
        { fileName: readResult.fileName, lastOpenedAt: nowIso },
        kv,
      );
    }
    return {
      mode: 'file_system',
      handle,
      ...readResult,
    };
  }

  const file = await handle.getFile();
  return {
    mode: 'fallback',
    file,
    data: readResult.data,
    fileName: readResult.fileName,
  };
}

export function formatFinerraFileError(error: unknown, lang: Language = 'en'): string {
  const errT = getTranslations(lang).errors;

  if (error instanceof ZodError) {
    const hasUnsupportedVersion = error.issues.some(
      (issue) => issue.path[0] === 'schemaVersion',
    );
    if (hasUnsupportedVersion) {
      return errT.unsupportedVersion;
    }
    const firstIssue = error.issues[0];
    const message = firstIssue?.message ?? errT.schemaValidationFailed;
    return errT.invalidStructure(message);
  }

  if (
    error instanceof SyntaxError ||
    (error instanceof Error && /^(Invalid JSON|Could not parse JSON)/i.test(error.message))
  ) {
    return errT.malformedJson;
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return errT.defaultOpenError;
}
