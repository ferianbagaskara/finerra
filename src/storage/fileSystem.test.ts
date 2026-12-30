import { describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import type { FinerraData } from '../engine/types';
import { SyncConflictError } from './conflictGuard';
import {
  clearPersistedFileHandle,
  DiskWriteVerificationError,
  extractDroppedJsonInput,
  FilePermissionError,
  formatFinerraFileError,
  inspectPersistedHandleState,
  loadPersistedFileHandle,
  loadPersistedFileHandleMeta,
  NonEmptyTargetFileError,
  openDroppedFileHandle,
  pickExistingFinerraFile,
  pickSaveFinerraFile,
  readFinerraDataFromHandle,
  readFinerraDataIfPermitted,
  savePersistedFileHandle,
  savePersistedFileHandleMeta,
  writeFinerraDataWithConflictGuard,
  writeRawFinerraDataToHandle,
  type FileHandleLike,
  type FilePermissionState,
  type FilePickerHost,
} from './fileSystem';
import { createMemoryKvStore } from './kv';

function makeTestData(revision = 1, updatedAt = '2026-12-22T09:00:00.000Z'): FinerraData {
  return {
    schemaVersion: 1,
    meta: { revision, updatedAt, currency: 'IDR' },
    accounts: [{ id: 'acc-1', name: 'BCA Main', tier: 'full_liquid' }],
    snapshots: [{ id: 's-1', accountId: 'acc-1', date: '2026-12-22', balance: 15_000_000 }],
    selfDebtItems: [],
  };
}

function createMockFileHandle(options: {
  name?: string;
  initialContent?: string;
  initialLastModified?: number;
  permission?: FilePermissionState;
  requestResult?: FilePermissionState;
  failWrite?: Error;
}) {
  let content = options.initialContent ?? '{}';
  let lastModified = options.initialLastModified ?? 1_700_000_000_000;
  let permission: FilePermissionState = options.permission ?? 'granted';

  const createWritable = vi.fn(async () => {
    let buffer = '';
    const abort = vi.fn(async () => {});
    const write = vi.fn(async (chunk: string | Blob | BufferSource) => {
      if (options.failWrite) {
        throw options.failWrite;
      }
      if (typeof chunk === 'string') {
        buffer = chunk;
      } else if (chunk instanceof Blob) {
        buffer = await chunk.text();
      }
    });
    const close = vi.fn(async () => {
      content = buffer;
      lastModified += 1_000;
    });
    return { write, close, abort };
  });

  const queryPermission = vi.fn(async () => permission);
  const requestPermission = vi.fn(async () => {
    permission = options.requestResult ?? 'granted';
    return permission;
  });

  const handle: FileHandleLike = {
    kind: 'file',
    name: options.name ?? 'finance-data.json',
    async getFile() {
      return new File([content], handle.name, {
        type: 'application/json',
        lastModified,
      });
    },
    createWritable,
    queryPermission,
    requestPermission,
  };

  return {
    handle,
    getContent: () => content,
    setContent: (next: string, nextLastModified?: number) => {
      content = next;
      if (nextLastModified !== undefined) {
        lastModified = nextLastModified;
      }
    },
    setPermission: (next: FilePermissionState) => {
      permission = next;
    },
    createWritable,
    queryPermission,
    requestPermission,
  };
}

describe('fileSystem adapter', () => {
  it('persists, inspects, and clears file handles for one-click permission re-grant', async () => {
    const kv = createMemoryKvStore();
    expect(await inspectPersistedHandleState(kv)).toEqual({ status: 'none' });

    const mock = createMockFileHandle({ permission: 'prompt' });
    await savePersistedFileHandle(mock.handle, kv);
    expect(await loadPersistedFileHandle(kv)).toBe(mock.handle);

    const needsPrompt = await inspectPersistedHandleState(kv);
    expect(needsPrompt).toEqual({
      status: 'needs_permission',
      handle: mock.handle,
      permission: 'prompt',
    });
    // Must not call requestPermission during passive inspection
    expect(mock.requestPermission).not.toHaveBeenCalled();

    mock.setPermission('granted');
    expect(await inspectPersistedHandleState(kv)).toEqual({
      status: 'ready',
      handle: mock.handle,
    });

    await clearPersistedFileHandle(kv);
    expect(await inspectPersistedHandleState(kv)).toEqual({ status: 'none' });
  });

  it('returns null cleanly when user cancels open/save file pickers', async () => {
    const kv = createMemoryKvStore();
    const abortError = new DOMException('User cancelled', 'AbortError');
    const host: FilePickerHost = {
      showOpenFilePicker: vi.fn(async () => {
        throw abortError;
      }),
      showSaveFilePicker: vi.fn(async () => {
        throw abortError;
      }),
    };

    const data = makeTestData();
    expect(await pickExistingFinerraFile({ host, kv })).toBeNull();
    expect(await pickSaveFinerraFile(data, { host, kv })).toBeNull();
    expect(await loadPersistedFileHandle(kv)).toBeNull();
  });

  it('picks, reads, and writes finance-data.json while preserving unknown fields', async () => {
    const kv = createMemoryKvStore();
    const fixture = makeTestData() as FinerraData & {
      futureExt: string;
    };
    fixture.futureExt = 'preserve-me';
    fixture.meta.deviceTag = 'macbook-pro';

    const mock = createMockFileHandle({
      initialContent: JSON.stringify(fixture),
      permission: 'granted',
    });
    const host: FilePickerHost = {
      showOpenFilePicker: vi.fn(async () => [mock.handle]),
      showSaveFilePicker: vi.fn(async () => mock.handle),
    };

    const opened = await pickExistingFinerraFile({ host, kv });
    expect(opened).not.toBeNull();
    expect(opened!.data.futureExt).toBe('preserve-me');
    expect(opened!.data.meta.deviceTag).toBe('macbook-pro');
    expect(await loadPersistedFileHandle(kv)).toBe(mock.handle);

    const updated = {
      ...opened!.data,
      meta: {
        ...opened!.data.meta,
        revision: 2,
        updatedAt: '2026-12-22T11:00:00.000Z',
      },
    };
    const saved = await pickSaveFinerraFile(updated, {
      host,
      kv,
      allowOverwriteExisting: true,
    });
    expect(saved).not.toBeNull();

    const diskParsed = JSON.parse(mock.getContent()) as Record<string, unknown>;
    expect(diskParsed.futureExt).toBe('preserve-me');
    expect((diskParsed.meta as Record<string, unknown>).deviceTag).toBe('macbook-pro');
    expect((diskParsed.meta as Record<string, unknown>).revision).toBe(2);
  });

  it('ignores OS File.lastModified changes when meta matches within jitter tolerance', async () => {
    const fixture = makeTestData(3, '2026-12-22T10:00:00.000Z');

    const mock = createMockFileHandle({
      initialContent: JSON.stringify({
        ...fixture,
        meta: { ...fixture.meta, updatedAt: '2026-12-22T10:00:01.500Z' },
      }),
      // OS / cloud sync touched file mtime hours later
      initialLastModified: 1_900_000_000_000,
    });

    const nextData: FinerraData = {
      ...fixture,
      meta: {
        ...fixture.meta,
        revision: 4,
        updatedAt: '2026-12-22T10:05:00.000Z',
      },
    };

    const result = await writeFinerraDataWithConflictGuard({
      handle: mock.handle,
      data: nextData,
      expectedMeta: { revision: 3, updatedAt: '2026-12-22T10:00:00.000Z' },
    });

    expect(result.data.meta.revision).toBe(4);
    expect(mock.createWritable).toHaveBeenCalledTimes(1);
    expect(JSON.parse(mock.getContent()).meta.revision).toBe(4);
  });

  it('throws SyncConflictError and never opens createWritable() on external modification', async () => {
    const fixture = makeTestData(10, '2026-12-22T10:15:00.000Z');

    const mock = createMockFileHandle({
      initialContent: JSON.stringify(fixture),
    });

    const localEdit: FinerraData = {
      ...fixture,
      meta: {
        ...fixture.meta,
        revision: 9,
        updatedAt: '2026-12-22T10:12:00.000Z',
      },
    };

    await expect(
      writeFinerraDataWithConflictGuard({
        handle: mock.handle,
        data: localEdit,
        expectedMeta: { revision: 8, updatedAt: '2026-12-22T10:00:00.000Z' },
      }),
    ).rejects.toThrow(SyncConflictError);

    expect(mock.createWritable).not.toHaveBeenCalled();
    expect(JSON.parse(mock.getContent()).meta.revision).toBe(10);
  });

  it('returns null on readFinerraDataIfPermitted when read permission is not granted', async () => {
    const fixture = makeTestData();
    const mock = createMockFileHandle({
      initialContent: JSON.stringify(fixture),
      permission: 'prompt',
    });

    expect(await readFinerraDataIfPermitted(mock.handle)).toBeNull();
    expect(mock.requestPermission).not.toHaveBeenCalled();
  });

  it('aborts the writable stream if write throws', async () => {
    const fixture = makeTestData();
    const mock = createMockFileHandle({
      initialContent: JSON.stringify(fixture),
      failWrite: new Error('Disk full'),
    });

    await expect(writeRawFinerraDataToHandle(mock.handle, fixture)).rejects.toThrow(
      'Disk full',
    );
    const stream = await mock.createWritable.mock.results[0]?.value;
    expect(stream.abort).toHaveBeenCalledTimes(1);
  });

  it('persists and clears handle metadata alongside the file handle', async () => {
    const kv = createMemoryKvStore();
    const mock = createMockFileHandle({ permission: 'granted' });
    await savePersistedFileHandle(mock.handle, kv);
    await savePersistedFileHandleMeta(
      { fileName: 'finance-data.json', lastOpenedAt: '2026-12-22T09:00:00.000Z' },
      kv,
    );

    expect(await loadPersistedFileHandleMeta(kv)).toEqual({
      fileName: 'finance-data.json',
      lastOpenedAt: '2026-12-22T09:00:00.000Z',
    });

    await clearPersistedFileHandle(kv);
    expect(await loadPersistedFileHandle(kv)).toBeNull();
    expect(await loadPersistedFileHandleMeta(kv)).toBeNull();
  });

  it('extracts dropped handles or falls back to plain File and rejects folders', async () => {
    const fixture = makeTestData();
    const mock = createMockFileHandle({ initialContent: JSON.stringify(fixture) });
    const plainFile = new File([JSON.stringify(fixture)], 'dropped.json', {
      type: 'application/json',
    });

    const handleDrop = await extractDroppedJsonInput(
      {
        items: [
          {
            kind: 'file',
            getAsFileSystemHandle: async () => mock.handle,
            getAsFile: () => plainFile,
          },
        ],
        files: [plainFile],
      },
      true,
    );
    expect(handleDrop).toEqual({ kind: 'handle', handle: mock.handle });

    const fallbackDrop = await extractDroppedJsonInput(
      {
        items: [
          {
            kind: 'file',
            getAsFileSystemHandle: async () => mock.handle,
            getAsFile: () => plainFile,
          },
        ],
        files: [plainFile],
      },
      false,
    );
    expect(fallbackDrop).toEqual({ kind: 'file', file: plainFile });

    await expect(
      extractDroppedJsonInput(
        {
          items: [
            {
              kind: 'file',
              getAsFileSystemHandle: async () => ({ kind: 'directory' }),
            },
          ],
        },
        true,
      ),
    ).rejects.toThrow(/not a folder/i);
  });

  it('opens valid dropped handles, falls back when permission denied, and rejects invalid JSON', async () => {
    const kv = createMemoryKvStore();
    const fixture = makeTestData(2);
    const grantedMock = createMockFileHandle({
      initialContent: JSON.stringify(fixture),
      permission: 'granted',
    });

    const opened = await openDroppedFileHandle(grantedMock.handle, {
      kv,
      nowIso: '2026-12-22T12:00:00.000Z',
    });
    expect(opened.mode).toBe('file_system');
    expect(await loadPersistedFileHandleMeta(kv)).toEqual({
      fileName: 'finance-data.json',
      lastOpenedAt: '2026-12-22T12:00:00.000Z',
    });

    const deniedMock = createMockFileHandle({
      initialContent: JSON.stringify(fixture),
      permission: 'denied',
      requestResult: 'denied',
    });
    const fallbackOpened = await openDroppedFileHandle(deniedMock.handle, {
      kv: createMemoryKvStore(),
    });
    expect(fallbackOpened.mode).toBe('fallback');

    const malformedMock = createMockFileHandle({ initialContent: '{bad json' });
    await expect(openDroppedFileHandle(malformedMock.handle, { kv })).rejects.toThrow(
      /Invalid JSON/i,
    );

    const badVersionMock = createMockFileHandle({
      initialContent: JSON.stringify({ ...fixture, schemaVersion: 99 }),
    });
    await expect(openDroppedFileHandle(badVersionMock.handle, { kv })).rejects.toThrow(
      ZodError,
    );
    expect(
      formatFinerraFileError(
        new ZodError([
          {
            code: 'invalid_literal',
            expected: 1,
            path: ['schemaVersion'],
            message: 'Invalid literal value',
          } as never,
        ]),
      ),
    ).toContain('schemaVersion 1 or 2');
    expect(formatFinerraFileError(new Error('Invalid JSON in "x.json": bad'))).toContain(
      'Malformed JSON',
    );
  });

  it('rejects files larger than 10 MB before reading contents', async () => {
    const oversizedHandle = {
      kind: 'file' as const,
      name: 'huge.json',
      async getFile() {
        return {
          name: 'huge.json',
          size: 10 * 1024 * 1024 + 1,
          lastModified: 0,
          async text() {
            throw new Error('Should not read oversized file');
          },
        } as unknown as File;
      },
      async createWritable() {
        throw new Error('unused');
      },
    };

    await expect(readFinerraDataFromHandle(oversizedHandle)).rejects.toThrow(
      /too large/i,
    );
    expect(formatFinerraFileError(new Error('File is too large (maximum size is 10 MB).'))).toContain(
      '10 MB',
    );
  });

  it('aborts write on mid-write raw baseline change and fails closed on unreadable disk', async () => {
    const initial = makeTestData(2, '2026-12-22T09:00:00.000Z');
    const baselineRaw = `${JSON.stringify(initial, null, 2)}\n`;
    const nextData: FinerraData = {
      ...initial,
      meta: { ...initial.meta, revision: 3, updatedAt: '2026-12-22T10:00:00.000Z' },
    };

    // Case 1: Content modified externally AFTER createWritable() opens and write() stages, before close()
    let diskContent = baselineRaw;
    const externalRaw = `${JSON.stringify({ ...initial, meta: { ...initial.meta, revision: 2, updatedAt: '2026-12-22T09:00:00.000Z' }, externalNote: 'race' }, null, 2)}\n`;
    const abort = vi.fn(async () => {});
    const close = vi.fn(async () => {});
    const write = vi.fn(async () => {
      diskContent = externalRaw;
    });
    const racingHandle: FileHandleLike = {
      kind: 'file',
      name: 'finance-data.json',
      async getFile() {
        return new File([diskContent], 'finance-data.json', {
          type: 'application/json',
          lastModified: 1_700_000_000_000,
        });
      },
      createWritable: vi.fn(async () => ({ write, close, abort })),
      queryPermission: vi.fn(async () => 'granted' as const),
      requestPermission: vi.fn(async () => 'granted' as const),
    };

    await expect(
      writeFinerraDataWithConflictGuard({
        handle: racingHandle,
        data: nextData,
        expectedMeta: initial.meta,
        expectedRaw: baselineRaw,
      }),
    ).rejects.toMatchObject({ name: 'SyncConflictError', reason: 'content_changed' });
    expect(close).not.toHaveBeenCalled();
    expect(abort).toHaveBeenCalledTimes(1);
    expect(diskContent).toBe(externalRaw);

    // Case 2: Unreadable/corrupted external disk aborts BEFORE opening createWritable
    const corruptHandle = createMockFileHandle({ initialContent: '{truncated' });
    await expect(
      writeFinerraDataWithConflictGuard({
        handle: corruptHandle.handle,
        data: nextData,
        expectedMeta: initial.meta,
        expectedRaw: baselineRaw,
      }),
    ).rejects.toMatchObject({ name: 'SyncConflictError', reason: 'unreadable_disk' });
    expect(corruptHandle.createWritable).not.toHaveBeenCalled();
  });

  it('throws DiskWriteVerificationError when disk readback does not match written bytes', async () => {
    const initial = makeTestData(1);
    const baselineRaw = `${JSON.stringify(initial, null, 2)}\n`;
    let diskContent = baselineRaw;
    const handle: FileHandleLike = {
      kind: 'file',
      name: 'finance-data.json',
      async getFile() {
        return new File([diskContent], 'finance-data.json', {
          type: 'application/json',
          lastModified: 1_700_000_000_000,
        });
      },
      createWritable: vi.fn(async () => ({
        async write() {},
        async close() {
          // Simulate silent truncation / stale readback on disk
          diskContent = '{"partial":true}';
        },
        async abort() {},
      })),
      queryPermission: vi.fn(async () => 'granted' as const),
    };

    await expect(
      writeFinerraDataWithConflictGuard({
        handle,
        data: { ...initial, meta: { ...initial.meta, revision: 2 } },
        expectedMeta: initial.meta,
        expectedRaw: baselineRaw,
      }),
    ).rejects.toBeInstanceOf(DiskWriteVerificationError);
  });

  it('never prompts for permission during background saves and throws FilePermissionError', async () => {
    const initial = makeTestData(1);
    const mock = createMockFileHandle({
      initialContent: `${JSON.stringify(initial, null, 2)}\n`,
      permission: 'prompt',
      requestResult: 'granted',
    });

    await expect(
      writeFinerraDataWithConflictGuard({
        handle: mock.handle,
        data: { ...initial, meta: { ...initial.meta, revision: 2 } },
        expectedMeta: initial.meta,
        expectedRaw: mock.getContent(),
        requestPermission: false,
      }),
    ).rejects.toBeInstanceOf(FilePermissionError);

    expect(mock.requestPermission).not.toHaveBeenCalled();
    expect(mock.createWritable).not.toHaveBeenCalled();
  });

  it('refuses nonempty targets by default on pickSaveFinerraFile and allows explicit overwrite', async () => {
    const existingData = makeTestData(1);
    const existingRaw = `${JSON.stringify(existingData, null, 2)}\n`;
    const mock = createMockFileHandle({ initialContent: existingRaw });
    const kv = createMemoryKvStore();
    const host: FilePickerHost = {
      showSaveFilePicker: vi.fn(async () => mock.handle),
    };

    await expect(
      pickSaveFinerraFile(makeTestData(2), { host, kv, persistHandle: false }),
    ).rejects.toBeInstanceOf(NonEmptyTargetFileError);
    expect(mock.getContent()).toBe(existingRaw);
    expect(mock.createWritable).not.toHaveBeenCalled();
    expect(await loadPersistedFileHandle(kv)).toBeNull();

    // Explicit confirmed overwrite succeeds and verifies readback
    const overwritten = await pickSaveFinerraFile(makeTestData(2), {
      host,
      kv,
      allowOverwriteExisting: true,
      persistHandle: false,
    });
    expect(overwritten?.data.meta.revision).toBe(2);
    expect(JSON.parse(mock.getContent()).meta.revision).toBe(2);
    expect(await loadPersistedFileHandle(kv)).toBeNull();
  });

  it('aborts pickSaveFinerraFile if an initially empty target becomes nonempty mid-write', async () => {
    let content = '';
    const abort = vi.fn(async () => {});
    const close = vi.fn(async () => {});
    const handle: FileHandleLike = {
      kind: 'file',
      name: 'new-file.json',
      async getFile() {
        return new File([content], 'new-file.json', { type: 'application/json' });
      },
      createWritable: vi.fn(async () => {
        // Race: another process writes before staging completes
        content = '{"race":true}';
        return {
          async write() {},
          close,
          abort,
        };
      }),
      queryPermission: vi.fn(async () => 'granted' as const),
      requestPermission: vi.fn(async () => 'granted' as const),
    };
    const host: FilePickerHost = {
      showSaveFilePicker: vi.fn(async () => handle),
    };

    await expect(
      pickSaveFinerraFile(makeTestData(1), { host, kv: createMemoryKvStore() }),
    ).rejects.toMatchObject({ name: 'SyncConflictError', reason: 'unreadable_disk' });
    expect(close).not.toHaveBeenCalled();
    expect(abort).toHaveBeenCalledTimes(1);
    expect(content).toBe('{"race":true}');
  });
});
