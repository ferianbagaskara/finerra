import { describe, expect, it, vi } from 'vitest';
import type { FinerraData } from '../engine/types';

function makeTestData(revision = 1, updatedAt = '2026-12-22T09:00:00.000Z'): FinerraData {
  return {
    schemaVersion: 1,
    meta: { revision, updatedAt, currency: 'IDR' },
    accounts: [{ id: 'acc-1', name: 'BCA Main', tier: 'full_liquid' }],
    snapshots: [{ id: 's-1', accountId: 'acc-1', date: '2026-12-22', balance: 15_000_000 }],
    selfDebtItems: [
      {
        id: 'sd-1',
        name: 'Laptop',
        purchasePrice: 12_000_000,
        boughtDate: '2026-06-01',
        refreshDate: '2027-06-01',
      },
    ],
  };
}
import {
  clearFallbackWorkingCopy,
  commitFallbackWorkingCopyAtomic,
  createBeforeUnloadHandler,
  exportFinerraJsonFallback,
  importFinerraJsonFile,
  importFinerraJsonText,
  loadFallbackWorkingCopy,
  loadPreviousWorkingCopy,
  markFallbackDirty,
  readFinerraJsonFile,
  registerBeforeUnloadGuard,
  StaleWorkingCopyError,
} from './fallback';
import { createMemoryKvStore } from './kv';

describe('fallback adapter', () => {
  it('imports JSON text/file, validates schemaVersion 1, and preserves unknown fields', async () => {
    const kv = createMemoryKvStore();
    const raw = makeTestData();
    const extended = {
      ...raw,
      extraRoot: { note: 'keep' },
      meta: { ...raw.meta, revision: 3, customMeta: true },
    };

    const imported = await importFinerraJsonText(JSON.stringify(extended), {
      fileName: 'my-finerra.json',
      nowIso: '2026-12-22T12:00:00.000Z',
      kv,
    });

    expect(imported.isDirty).toBe(false);
    expect(imported.fileName).toBe('my-finerra.json');
    expect(imported.lastExportedMeta).toEqual({
      revision: 3,
      updatedAt: raw.meta.updatedAt,
    });
    expect(imported.data.extraRoot).toEqual({ note: 'keep' });
    expect(imported.data.meta.customMeta).toBe(true);

    const file = new File([JSON.stringify(extended)], 'mobile-backup.json', {
      type: 'application/json',
    });
    const importedFromFile = await importFinerraJsonFile(file, {
      nowIso: '2026-12-22T12:05:00.000Z',
      kv,
    });
    expect(importedFromFile.fileName).toBe('mobile-backup.json');
    expect(importedFromFile.isDirty).toBe(false);
  });

  it('rejects malformed JSON and unsupported schemaVersion on import', async () => {
    const kv = createMemoryKvStore();

    await expect(
      importFinerraJsonText('{not valid json', { kv }),
    ).rejects.toThrow(/Invalid JSON/i);

    await expect(
      importFinerraJsonFile(
        {
          name: 'oversized.json',
          size: 10 * 1024 * 1024 + 1,
          async text() {
            throw new Error('Should not read oversized file');
          },
        },
        { kv },
      ),
    ).rejects.toThrow(/too large/i);

    const badVersion = { ...makeTestData(), schemaVersion: 2 };
    await expect(
      importFinerraJsonText(JSON.stringify(badVersion), { kv }),
    ).rejects.toThrow();

    const badFile = new File([JSON.stringify(badVersion)], 'legacy.json', {
      type: 'application/json',
    });
    await expect(importFinerraJsonFile(badFile, { kv })).rejects.toThrow();
    expect(await loadFallbackWorkingCopy(kv)).toBeNull();
  });

  it('tracks dirty state across IndexedDB reloads and clears it on JSON export', async () => {
    const kv = createMemoryKvStore();
    const fixture = makeTestData();

    await markFallbackDirty(fixture, {
      fileName: 'finance-data.json',
      lastExportedMeta: { revision: 1, updatedAt: fixture.meta.updatedAt },
      nowIso: '2026-12-22T13:00:00.000Z',
      kv,
    });

    const reloaded = await loadFallbackWorkingCopy(kv);
    expect(reloaded?.isDirty).toBe(true);
    expect(reloaded?.lastSavedAt).toBe('2026-12-22T13:00:00.000Z');

    const updatedData = {
      ...fixture,
      meta: {
        ...fixture.meta,
        revision: 2,
        updatedAt: '2026-12-22T13:10:00.000Z',
      },
    };

    let downloadedBlob: Blob | null = null;
    let downloadedName = '';
    const exported = await exportFinerraJsonFallback(updatedData, {
      fileName: 'finance-data.json',
      nowIso: '2026-12-22T13:11:00.000Z',
      kv,
      downloadTrigger: (blob, filename) => {
        downloadedBlob = blob;
        downloadedName = filename;
      },
    });

    expect(downloadedName).toBe('finance-data.json');
    expect(downloadedBlob).toBeInstanceOf(Blob);
    expect(await downloadedBlob!.text()).toContain('"revision": 2');
    expect(exported.workingCopy.isDirty).toBe(false);
    expect(exported.workingCopy.lastExportedMeta).toEqual({
      revision: 2,
      updatedAt: '2026-12-22T13:10:00.000Z',
    });

    const afterExport = await loadFallbackWorkingCopy(kv);
    expect(afterExport?.isDirty).toBe(false);

    await clearFallbackWorkingCopy(kv);
    expect(await loadFallbackWorkingCopy(kv)).toBeNull();
  });

  it('triggers beforeunload warning strictly when dirty and unsubscribes cleanly', () => {
    let dirty = false;
    const handler = createBeforeUnloadHandler(() => dirty);

    const cleanEvent = { preventDefault: vi.fn(), returnValue: undefined as unknown };
    expect(handler(cleanEvent)).toBeUndefined();
    expect(cleanEvent.preventDefault).not.toHaveBeenCalled();

    dirty = true;
    const dirtyEvent = { preventDefault: vi.fn(), returnValue: undefined as unknown };
    expect(handler(dirtyEvent)).toBe('');
    expect(dirtyEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(dirtyEvent.returnValue).toBe('');

    const listeners = new Map<string, EventListener[]>();
    const fakeWindow = {
      addEventListener(type: string, listener: EventListener) {
        listeners.set(type, [...(listeners.get(type) ?? []), listener]);
      },
      removeEventListener(type: string, listener: EventListener) {
        listeners.set(
          type,
          (listeners.get(type) ?? []).filter((l) => l !== listener),
        );
      },
    };

    const unsubscribe = registerBeforeUnloadGuard(() => dirty, fakeWindow);
    expect(listeners.get('beforeunload')).toHaveLength(1);
    unsubscribe();
    expect(listeners.get('beforeunload')).toHaveLength(0);
  });

  it('commits atomically, saves previous copy, and rejects stale tabs and revision rollbacks', async () => {
    const kv = createMemoryKvStore();
    const v1 = makeTestData(1, '2026-12-22T09:00:00.000Z');
    const c1 = await commitFallbackWorkingCopyAtomic(
      { data: v1, isDirty: true, fileName: 'finance-data.json', expectedVersion: null },
      kv,
    );
    expect(c1.copyVersion).toBe(1);
    expect(await loadPreviousWorkingCopy(kv)).toBeNull();

    // Tab A advances to rev 2 / copyVersion 2
    const v2 = makeTestData(2, '2026-12-22T10:00:00.000Z');
    const c2 = await commitFallbackWorkingCopyAtomic(
      {
        data: v2,
        isDirty: true,
        fileName: 'finance-data.json',
        expectedVersion: c1.copyVersion,
        expectedRaw: c1.rawText,
      },
      kv,
    );
    expect(c2.copyVersion).toBe(2);
    const prev = await loadPreviousWorkingCopy(kv);
    expect(prev?.record.data.meta.revision).toBe(1);

    // Tab B tries to save from stale copyVersion 1 -> rejected atomically
    const staleWrite = makeTestData(2, '2026-12-22T10:01:00.000Z');
    await expect(
      commitFallbackWorkingCopyAtomic(
        {
          data: staleWrite,
          isDirty: true,
          fileName: 'finance-data.json',
          expectedVersion: c1.copyVersion,
          expectedRaw: c1.rawText,
        },
        kv,
      ),
    ).rejects.toBeInstanceOf(StaleWorkingCopyError);

    // Revision rollback rejected even when expectedVersion matches
    const rollbackData = makeTestData(1, '2026-12-22T10:02:00.000Z');
    await expect(
      commitFallbackWorkingCopyAtomic(
        {
          data: rollbackData,
          isDirty: true,
          fileName: 'finance-data.json',
          expectedVersion: c2.copyVersion,
          expectedRaw: c2.rawText,
        },
        kv,
      ),
    ).rejects.toThrow(/revision rollback/i);

    const intact = await loadFallbackWorkingCopy(kv);
    expect(intact?.data.meta.revision).toBe(2);
    expect(intact?.copyVersion).toBe(2);
  });

  it('rejects invalid UTF-8 bytes during strict readFinerraJsonFile without modifying kv', async () => {
    const kv = createMemoryKvStore();
    const badBytes = new Uint8Array([0xff, 0xfe, 0x00, 0x01]);
    await expect(
      readFinerraJsonFile({
        name: 'corrupt-utf8.json',
        size: badBytes.byteLength,
        async arrayBuffer() {
          return badBytes.buffer;
        },
        async text() {
          return '';
        },
      }),
    ).rejects.toThrow();
    expect(await loadFallbackWorkingCopy(kv)).toBeNull();
  });
});
