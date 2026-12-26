import { describe, expect, it, vi } from 'vitest';
import type { FinerraData } from '../engine/types';
import { computeWealthSummary } from '../engine/wealth';
import { SyncConflictError } from '../storage/conflictGuard';
import {
  savePersistedFileHandle,
  savePersistedFileHandleMeta,
  type FileHandleLike,
  type FilePermissionState,
  type FilePickerHost,
} from '../storage/fileSystem';
import { markFallbackDirty } from '../storage/fallback';
import { createMemoryKvStore } from '../storage/kv';
import { createFinerraStore } from './useFinerraStore';

function makeTestData(revision = 1, updatedAt = '2026-12-22T09:00:00.000Z'): FinerraData {
  return {
    schemaVersion: 1,
    meta: { revision, updatedAt, currency: 'IDR' },
    accounts: [{ id: 'acc-1', name: 'BCA Main', tier: 'full_liquid' }],
    snapshots: [{ id: 's-1', accountId: 'acc-1', date: '2026-12-22', balance: 15_000_000 }],
    selfDebtItems: [],
  };
}

function createMockHandle(initial: FinerraData, permission: FilePermissionState = 'granted') {
  let content = JSON.stringify(initial, null, 2);
  let lastModified = 1_700_000_000_000;
  let perm: FilePermissionState = permission;

  const createWritable = vi.fn(async () => {
    let buffer = '';
    return {
      async write(chunk: string | Blob | BufferSource) {
        buffer = typeof chunk === 'string' ? chunk : '';
      },
      async close() {
        content = buffer;
        lastModified += 1_000;
      },
      async abort() {},
    };
  });

  const handle: FileHandleLike = {
    kind: 'file',
    name: 'finance-data.json',
    async getFile() {
      return new File([content], handle.name, {
        type: 'application/json',
        lastModified,
      });
    },
    createWritable,
    async queryPermission() {
      return perm;
    },
    async requestPermission() {
      perm = 'granted';
      return perm;
    },
  };

  return {
    handle,
    getDiskData: () => JSON.parse(content) as FinerraData,
    setDiskData: (next: FinerraData) => {
      content = JSON.stringify(next, null, 2);
      lastModified += 5_000;
    },
    setPermission: (next: FilePermissionState) => {
      perm = next;
    },
    createWritable,
  };
}

describe('useFinerraStore', () => {
  it('keeps UI session state separate from persisted data and revision', () => {
    const store = createFinerraStore({
      kv: createMemoryKvStore(),
      today: () => '2026-12-22',
      nowIso: () => '2026-12-22T10:00:00.000Z',
    });

    const initialRev = store.getState().data.meta.revision;
    store.getState().setActiveTab('insights');
    store.getState().setInsightsRange('ALL');
    store.getState().togglePrivacyBlur();
    const toast = store.getState().pushToast('Saved', 'success');

    expect(store.getState().activeTab).toBe('insights');
    expect(store.getState().insightsRange).toBe('ALL');
    expect(store.getState().privacyBlur).toBe(true);
    expect(store.getState().toasts).toHaveLength(1);
    expect(store.getState().data.meta.revision).toBe(initialRev);
    expect(store.getState().isDirty).toBe(false);

    store.getState().dismissToast(toast.id);
    expect(store.getState().toasts).toHaveLength(0);
  });

  it('never auto-loads sample data and exposes recent file metadata without bypassing the gate', async () => {
    const emptyKv = createMemoryKvStore();
    const freshStore = createFinerraStore({ kv: emptyKv, today: () => '2026-12-22' });
    await freshStore.getState().hydrateStorage();
    expect(freshStore.getState().isHydrated).toBe(true);
    expect(freshStore.getState().isDocumentOpen).toBe(false);
    expect(freshStore.getState().recentFile).toBeNull();
    expect(freshStore.getState().data.accounts).toEqual([]);
    expect(freshStore.getState().data.snapshots).toEqual([]);
    expect(freshStore.getState().data.selfDebtItems).toEqual([]);
    expect(freshStore.getState().storageMode).toBe('fallback');

    const fallbackKv = createMemoryKvStore();
    const customData = makeTestData(4);
    await markFallbackDirty(customData, {
      fileName: 'tablet.json',
      lastExportedMeta: { revision: 3, updatedAt: customData.meta.updatedAt },
      nowIso: '2026-12-22T11:00:00.000Z',
      kv: fallbackKv,
    });

    const fallbackStore = createFinerraStore({
      kv: fallbackKv,
      tabStorage: {
        getItem: () => 'insights',
        setItem: () => {},
        removeItem: () => {},
      },
      today: () => '2026-12-22',
    });
    await fallbackStore.getState().hydrateStorage();
    // Safe refresh resumes valid browser working copy and last selected tab
    expect(fallbackStore.getState().isDocumentOpen).toBe(true);
    expect(fallbackStore.getState().isSwitchingDocument).toBe(false);
    expect(fallbackStore.getState().activeTab).toBe('insights');
    expect(fallbackStore.getState().recentFile).toEqual({
      source: 'fallback_copy',
      fileName: 'tablet.json',
      lastOpenedAt: '2026-12-22T11:00:00.000Z',
      isDirty: true,
    });
    expect(fallbackStore.getState().isDirty).toBe(true);
    expect(fallbackStore.getState().data.meta.revision).toBe(4);

    // Close / Switch retains data and resumeCurrentDocument returns without writes
    fallbackStore.getState().closeActiveDocument();
    expect(fallbackStore.getState().isDocumentOpen).toBe(false);
    expect(fallbackStore.getState().isSwitchingDocument).toBe(true);
    expect(fallbackStore.getState().recentFile?.fileName).toBe('tablet.json');
    fallbackStore.getState().resumeCurrentDocument();
    expect(fallbackStore.getState().isDocumentOpen).toBe(true);
    expect(fallbackStore.getState().isSwitchingDocument).toBe(false);

    fallbackStore.getState().closeActiveDocument();
    const continuedFallback = await fallbackStore.getState().continueWithRecentFile();
    expect(continuedFallback).toBe(true);
    expect(fallbackStore.getState().isDocumentOpen).toBe(true);

    // Granted persisted handle auto-resumes with zero writes on boot
    const grantedKv = createMemoryKvStore();
    const grantedData = makeTestData(9);
    const grantedMock = createMockHandle(grantedData, 'granted');
    await savePersistedFileHandle(grantedMock.handle, grantedKv);
    await savePersistedFileHandleMeta(
      { fileName: 'finance-data.json', lastOpenedAt: '2026-12-22T09:00:00.000Z' },
      grantedKv,
    );
    const grantedHost: FilePickerHost = {
      showOpenFilePicker: vi.fn(async () => [grantedMock.handle]),
      showSaveFilePicker: vi.fn(async () => grantedMock.handle),
    };
    const grantedStore = createFinerraStore({
      kv: grantedKv,
      host: grantedHost,
      tabStorage: {
        getItem: () => 'wealth',
        setItem: () => {},
        removeItem: () => {},
      },
      today: () => '2026-12-22',
    });
    await grantedStore.getState().hydrateStorage();
    expect(grantedStore.getState().isDocumentOpen).toBe(true);
    expect(grantedStore.getState().activeTab).toBe('wealth');
    expect(grantedStore.getState().data.meta.revision).toBe(9);
    expect(grantedStore.getState().lastSyncedRaw).toBe(JSON.stringify(grantedData, null, 2));
    expect(grantedMock.createWritable).not.toHaveBeenCalled();

    const fsKv = createMemoryKvStore();
    const diskData = makeTestData(7);
    const mockHandle = createMockHandle(diskData, 'prompt');
    await savePersistedFileHandle(mockHandle.handle, fsKv);
    await savePersistedFileHandleMeta(
      { fileName: 'finance-data.json', lastOpenedAt: '2026-12-22T08:00:00.000Z' },
      fsKv,
    );

    const host: FilePickerHost = {
      showOpenFilePicker: vi.fn(async () => [mockHandle.handle]),
      showSaveFilePicker: vi.fn(async () => mockHandle.handle),
    };
    const fsStore = createFinerraStore({ kv: fsKv, host, today: () => '2026-12-22' });
    await fsStore.getState().hydrateStorage();
    expect(fsStore.getState().storageMode).toBe('file_system');
    expect(fsStore.getState().fileConnectionStatus).toBe('needs_permission');
    expect(fsStore.getState().isDocumentOpen).toBe(false);
    expect(fsStore.getState().recentFile).toEqual({
      source: 'file_handle',
      fileName: 'finance-data.json',
      lastOpenedAt: '2026-12-22T08:00:00.000Z',
      isDirty: false,
    });

    const continuedHandle = await fsStore.getState().continueWithRecentFile();
    expect(continuedHandle).toBe(true);
    expect(fsStore.getState().fileConnectionStatus).toBe('connected');
    expect(fsStore.getState().isDocumentOpen).toBe(true);
    expect(fsStore.getState().data.meta.revision).toBe(7);

    fsStore.getState().closeActiveDocument();
    expect(fsStore.getState().isDocumentOpen).toBe(false);
    expect(fsStore.getState().recentFile?.source).toBe('file_handle');
  });

  it('creates empty files cleanly in both file system and fallback modes and validates drops', async () => {
    const fsKv = createMemoryKvStore();
    const initialMock = createMockHandle(makeTestData(), 'granted');
    let emptyContent = '';
    const emptySaveHandle: FileHandleLike = {
      kind: 'file',
      name: 'finance-data.json',
      async getFile() {
        return new File([emptyContent], 'finance-data.json', {
          type: 'application/json',
          lastModified: 1_700_000_000_000,
        });
      },
      createWritable: vi.fn(async () => {
        let buffer = '';
        return {
          async write(chunk: string | Blob | BufferSource) {
            buffer = typeof chunk === 'string' ? chunk : '';
          },
          async close() {
            emptyContent = buffer;
          },
          async abort() {},
        };
      }),
      async queryPermission() {
        return 'granted';
      },
      async requestPermission() {
        return 'granted';
      },
    };
    const host: FilePickerHost = {
      showOpenFilePicker: vi.fn(async () => [initialMock.handle]),
      showSaveFilePicker: vi.fn(async () => emptySaveHandle),
    };
    const fsStore = createFinerraStore({
      kv: fsKv,
      host,
      today: () => '2026-12-22',
      nowIso: () => '2026-12-22T12:00:00.000Z',
    });

    const createdFs = await fsStore.getState().createNewFile('finance-data.json');
    expect(createdFs).toBe(true);
    expect(fsStore.getState().isDocumentOpen).toBe(true);
    expect(fsStore.getState().isDirty).toBe(false);
    expect(JSON.parse(emptyContent)).toEqual({
      schemaVersion: 1,
      meta: { revision: 1, updatedAt: '2026-12-22T12:00:00.000Z', currency: 'IDR' },
      accounts: [],
      snapshots: [],
      selfDebtItems: [],
    });

    const fallbackStore = createFinerraStore({
      kv: createMemoryKvStore(),
      today: () => '2026-12-22',
      nowIso: () => '2026-12-22T12:30:00.000Z',
    });
    const createdFallback = await fallbackStore.getState().createNewFile();
    expect(createdFallback).toBe(true);
    expect(fallbackStore.getState().isDocumentOpen).toBe(true);
    expect(fallbackStore.getState().isDirty).toBe(true);
    expect(fallbackStore.getState().data.accounts).toEqual([]);

    // Reject invalid dropped file without opening the gate
    const gatedStore = createFinerraStore({
      kv: createMemoryKvStore(),
      today: () => '2026-12-22',
    });
    const badFile = new File(['{broken'], 'bad.json', { type: 'application/json' });
    await expect(
      gatedStore.getState().openDroppedFile({ kind: 'file', file: badFile }),
    ).rejects.toThrow();
    expect(gatedStore.getState().isDocumentOpen).toBe(false);

    // Accept valid dropped Chromium handle
    const validMock = createMockHandle(makeTestData(3), 'granted');
    const dropStore = createFinerraStore({
      kv: createMemoryKvStore(),
      host,
      today: () => '2026-12-22',
      nowIso: () => '2026-12-22T13:00:00.000Z',
    });
    const droppedOk = await dropStore
      .getState()
      .openDroppedFile({ kind: 'handle', handle: validMock.handle });
    expect(droppedOk).toBe(true);
    expect(dropStore.getState().isDocumentOpen).toBe(true);
    expect(dropStore.getState().fileConnectionStatus).toBe('connected');
    expect(dropStore.getState().data.meta.revision).toBe(3);
  });

  it('performs full Account, Snapshot, Bulk Update, and Self-Debt CRUD in fallback mode', async () => {
    let clockTick = 0;
    const kv = createMemoryKvStore();
    const downloads: string[] = [];
    const store = createFinerraStore({
      kv,
      today: () => '2026-12-22',
      nowIso: () => {
        clockTick += 1;
        return `2026-12-22T12:00:${String(clockTick).padStart(2, '0')}.000Z`;
      },
      downloadTrigger: (_blob, filename) => downloads.push(filename),
    });

    await store.getState().hydrateStorage();

    // Account create with initial balance
    const acc = await store.getState().createAccount({
      id: 'acc-test',
      name: 'SeaBank',
      tier: 'full_liquid',
      category: 'Digital Bank',
      initialBalance: 10_000_000,
    });
    expect(acc.id).toBe('acc-test');
    expect(store.getState().isDirty).toBe(true);
    expect(
      store.getState().data.snapshots.some(
        (s) => s.accountId === 'acc-test' && s.date === '2026-12-22' && s.balance === 10_000_000,
      ),
    ).toBe(true);

    // Same-day bulk update replaces snapshot instead of duplicating
    const revBeforeNoop = store.getState().data.meta.revision;
    await store.getState().bulkUpdateBalances([]);
    expect(store.getState().data.meta.revision).toBe(revBeforeNoop);

    await store.getState().bulkUpdateBalances([
      { accountId: 'acc-test', balance: 12_500_000, note: 'Payday' },
    ]);
    const sameDaySnaps = store
      .getState()
      .data.snapshots.filter((s) => s.accountId === 'acc-test' && s.date === '2026-12-22');
    expect(sameDaySnaps).toHaveLength(1);
    expect(sameDaySnaps[0]?.balance).toBe(12_500_000);

    // Account update clearing optional field
    const updatedAcc = await store.getState().updateAccount('acc-test', {
      name: 'SeaBank Tabungan',
      category: null,
    });
    expect(updatedAcc.name).toBe('SeaBank Tabungan');
    expect('category' in updatedAcc).toBe(false);

    // Snapshot edit and delete
    const snapId = sameDaySnaps[0]!.id;
    const editedSnap = await store.getState().updateSnapshot(snapId, {
      balance: 13_000_000,
      note: null,
    });
    expect(editedSnap.balance).toBe(13_000_000);
    expect('note' in editedSnap).toBe(false);

    // Hard delete account cascades snapshots
    await store.getState().deleteAccount('acc-test');
    expect(store.getState().data.accounts.some((a) => a.id === 'acc-test')).toBe(false);
    expect(store.getState().data.snapshots.some((s) => s.accountId === 'acc-test')).toBe(
      false,
    );

    // Self-debt create, edit, close early, reopen, delete
    const sd = await store.getState().createSelfDebtItem({
      id: 'sd-test',
      name: 'Standing Desk',
      category: 'Workspace',
      purchasePrice: 6_000_000,
      boughtDate: '2026-10-01',
      refreshDate: '2027-10-01',
    });
    expect(sd.id).toBe('sd-test');

    const sdEdited = await store.getState().updateSelfDebtItem('sd-test', {
      purchasePrice: 6_500_000,
      note: 'With cable tray',
    });
    expect(sdEdited.purchasePrice).toBe(6_500_000);

    const closed = await store
      .getState()
      .closeSelfDebtItemEarly('sd-test', '2026-12-22', 2_500_000);
    expect(closed.closedEarlyDate).toBe('2026-12-22');
    expect(closed.resalePrice).toBe(2_500_000);

    const reopened = await store.getState().reopenSelfDebt('sd-test');
    expect('closedEarlyDate' in reopened).toBe(false);
    expect('resalePrice' in reopened).toBe(false);

    await store.getState().deleteSelfDebtItem('sd-test');
    expect(store.getState().data.selfDebtItems.some((i) => i.id === 'sd-test')).toBe(false);

    // Export fallback clears dirty state
    await store.getState().exportFallbackJson('finance-data.json');
    expect(store.getState().isDirty).toBe(false);
    expect(downloads).toEqual(['finance-data.json']);
  });

  it('detects window-focus external changes and handles SyncConflictError recovery', async () => {
    const kv = createMemoryKvStore();
    const initial = makeTestData(1, '2026-12-22T09:00:00.000Z');

    const mock = createMockHandle(initial, 'granted');
    const host: FilePickerHost = {
      showOpenFilePicker: vi.fn(async () => [mock.handle]),
      showSaveFilePicker: vi.fn(async () => mock.handle),
    };
    const downloaded: string[] = [];

    const store = createFinerraStore({
      kv,
      host,
      today: () => '2026-12-22',
      nowIso: () => '2026-12-22T10:00:00.000Z',
      downloadTrigger: (_blob, filename) => downloaded.push(filename),
    });

    const opened = await store.getState().openLocalFile();
    expect(opened).toBe(true);
    expect(store.getState().fileConnectionStatus).toBe('connected');

    // Simulate another device writing revision 5 externally
    const externalData: FinerraData = {
      ...initial,
      meta: {
        ...initial.meta,
        revision: 5,
        updatedAt: '2026-12-22T09:30:00.000Z',
      },
    };
    mock.setDiskData(externalData);

    // Focus check flags non-blocking newerDiskFile banner
    const focusRes = await store.getState().checkDiskOnWindowFocus();
    expect(focusRes.status).toBe('external_change');
    expect(store.getState().newerDiskFile?.diskMeta.revision).toBe(5);

    // Attempting to save triggers SyncConflictError and populates conflict state
    await expect(
      store.getState().createAccount({
        id: 'acc-conflict',
        name: 'Conflict Account',
        tier: 'full_liquid',
      }),
    ).rejects.toThrow(SyncConflictError);

    expect(store.getState().conflict?.diskMeta.revision).toBe(5);
    expect(store.getState().isDirty).toBe(true);
    // Disk remains untouched at revision 5
    expect(mock.getDiskData().meta.revision).toBe(5);

    // Download local backup before deciding
    store.getState().downloadConflictLocalBackup();
    expect(downloaded[0]).toBe('finance-data-local-backup-2026-12-22.json');

    // Force overwrite writes revision 6 and clears conflict
    await store.getState().overwriteDiskWithLocal();
    expect(store.getState().conflict).toBeNull();
    expect(store.getState().isDirty).toBe(false);
    expect(mock.getDiskData().meta.revision).toBe(6);
    expect(mock.getDiskData().accounts.some((a) => a.id === 'acc-conflict')).toBe(true);

    // Reload from disk adopts external revision 9
    const rev9: FinerraData = {
      ...mock.getDiskData(),
      meta: {
        ...mock.getDiskData().meta,
        revision: 9,
        updatedAt: '2026-12-22T11:00:00.000Z',
      },
    };
    mock.setDiskData(rev9);
    await store.getState().reloadFromDisk();
    expect(store.getState().data.meta.revision).toBe(9);
    expect(store.getState().lastSyncedMeta?.revision).toBe(9);
  });

  it('surfaces newly created accounts immediately in Wealth summary, Overview top-3, and persists to disk', async () => {
    const kv = createMemoryKvStore();
    const mock = createMockHandle(makeTestData(1, '2026-12-22T09:00:00.000Z'), 'granted');
    const host: FilePickerHost = {
      showOpenFilePicker: vi.fn(async () => [mock.handle]),
      showSaveFilePicker: vi.fn(async () => mock.handle),
    };

    const store = createFinerraStore({
      kv,
      host,
      today: () => '2026-12-22',
      nowIso: () => '2026-12-22T10:00:00.000Z',
    });

    await store.getState().openLocalFile();

    // Create account with initial balance high enough to rank in Overview top-3
    await store.getState().createAccount({
      id: 'acc-new-funded',
      name: 'Blu Savings',
      tier: 'full_liquid',
      initialBalance: 25_000_000,
    });

    // Create account without initial balance
    await store.getState().createAccount({
      id: 'acc-new-empty',
      name: 'Jago Pocket',
      tier: 'full_liquid',
    });

    const { accounts, snapshots } = store.getState().data;
    const summary = computeWealthSummary(accounts, snapshots, '2026-12-22');
    const fullLiquidIds = summary.byTier.full_liquid.accounts.map((v) => v.account.id);
    const overviewTopIds = summary.byTier.full_liquid.topAccounts.map((v) => v.account.id);

    // Both appear immediately in Wealth tier list (and BulkUpdateDrawer)
    expect(fullLiquidIds).toContain('acc-new-funded');
    expect(fullLiquidIds).toContain('acc-new-empty');
    // Funded account appears in Overview top-3 (first by balance)
    expect(overviewTopIds[0]).toBe('acc-new-funded');
    expect(overviewTopIds).toContain('acc-new-empty');

    // Persisted straight to the connected local file
    const disk = mock.getDiskData();
    expect(disk.accounts.map((a) => a.id)).toEqual(
      expect.arrayContaining(['acc-new-funded', 'acc-new-empty']),
    );
    expect(
      disk.snapshots.some(
        (s) => s.accountId === 'acc-new-funded' && s.balance === 25_000_000,
      ),
    ).toBe(true);
    expect(store.getState().isDirty).toBe(false);
  });

  it('supports creating files with a chosen currency and changing meta.currency without altering raw numbers', async () => {
    const kv = createMemoryKvStore();
    const store = createFinerraStore({
      kv,
      today: () => '2026-12-22',
      nowIso: () => '2026-12-22T14:00:00.000Z',
    });

    await store.getState().createNewFile('finance-data.json', 'EUR');
    expect(store.getState().data.meta.currency).toBe('EUR');

    await store.getState().createAccount({
      id: 'acc-eur',
      name: 'Main Checking',
      tier: 'full_liquid',
      initialBalance: 1250.5,
    });
    await store.getState().createSelfDebtItem({
      id: 'sd-eur',
      name: 'Phone',
      purchasePrice: 899.99,
      boughtDate: '2026-12-01',
      refreshDate: '2027-12-01',
    });

    const revBeforeSame = store.getState().data.meta.revision;
    await store.getState().setCurrency('EUR');
    expect(store.getState().data.meta.revision).toBe(revBeforeSame);

    await store.getState().setCurrency('USD');
    expect(store.getState().data.meta.currency).toBe('USD');
    expect(store.getState().data.meta.revision).toBe(revBeforeSame + 1);
    expect(store.getState().data.snapshots[0]?.balance).toBe(1250.5);
    expect(store.getState().data.selfDebtItems[0]?.purchasePrice).toBe(899.99);
    expect(store.getState().isDirty).toBe(true);
  });

  it('quickSave shows a quiet saved toast when connected and downloads JSON when in dirty fallback mode', async () => {
    const kv = createMemoryKvStore();
    const mock = createMockHandle(makeTestData(1), 'granted');
    const host: FilePickerHost = {
      showOpenFilePicker: vi.fn(async () => [mock.handle]),
      showSaveFilePicker: vi.fn(async () => mock.handle),
    };
    const downloadTrigger = vi.fn();

    const connectedStore = createFinerraStore({
      kv,
      host,
      today: () => '2026-12-22',
      nowIso: () => '2026-12-22T14:00:00.000Z',
      downloadTrigger,
    });

    // Returns false when no document is open
    expect(await connectedStore.getState().quickSave()).toBe(false);

    await connectedStore.getState().openLocalFile();
    connectedStore.getState().clearToasts();

    expect(await connectedStore.getState().quickSave()).toBe(true);
    expect(downloadTrigger).not.toHaveBeenCalled();
    expect(connectedStore.getState().toasts[0]?.message).toBe('Saved to finance-data.json');

    // Fallback dirty mode triggers JSON download and resets isDirty
    const fallbackDownload = vi.fn();
    const fallbackStore = createFinerraStore({
      kv: createMemoryKvStore(),
      today: () => '2026-12-22',
      nowIso: () => '2026-12-22T15:00:00.000Z',
      downloadTrigger: fallbackDownload,
    });

    await fallbackStore.getState().createNewFile('finance-data.json', 'IDR');
    await fallbackStore.getState().createAccount({
      id: 'acc-fb',
      name: 'Cash',
      tier: 'full_liquid',
      initialBalance: 1000,
    });
    expect(fallbackStore.getState().isDirty).toBe(true);
    fallbackStore.getState().clearToasts();

    expect(await fallbackStore.getState().quickSave()).toBe(true);
    expect(fallbackDownload).toHaveBeenCalledTimes(1);
    expect(fallbackStore.getState().isDirty).toBe(false);
    expect(fallbackStore.getState().toasts[0]?.message).toBe('Saved to finance-data.json');
  });

  it('preserves dirty working copy in IndexedDB on failed disk write and recovers via retryDiskSave', async () => {
    const kv = createMemoryKvStore();
    const initial = makeTestData(1, '2026-12-22T09:00:00.000Z');
    let content = `${JSON.stringify(initial, null, 2)}\n`;
    let shouldFailWrite = true;

    const handle: FileHandleLike = {
      kind: 'file',
      name: 'finance-data.json',
      async getFile() {
        return new File([content], 'finance-data.json', {
          type: 'application/json',
          lastModified: 1_700_000_000_000,
        });
      },
      createWritable: vi.fn(async () => {
        let buffer = '';
        return {
          async write(chunk: string | Blob | BufferSource) {
            if (shouldFailWrite) throw new Error('Disk I/O failure');
            buffer = typeof chunk === 'string' ? chunk : '';
          },
          async close() {
            content = buffer;
          },
          async abort() {},
        };
      }),
      async queryPermission() {
        return 'granted';
      },
      async requestPermission() {
        return 'granted';
      },
    };
    const host: FilePickerHost = {
      showOpenFilePicker: vi.fn(async () => [handle]),
      showSaveFilePicker: vi.fn(async () => handle),
    };

    const store = createFinerraStore({
      kv,
      host,
      today: () => '2026-12-22',
      nowIso: () => '2026-12-22T12:00:00.000Z',
    });
    await store.getState().openLocalFile();

    await expect(
      store.getState().createAccount({
        id: 'acc-retry',
        name: 'Retry Bank',
        tier: 'full_liquid',
        initialBalance: 500_000,
      }),
    ).rejects.toThrow('Disk I/O failure');

    expect(store.getState().isDirty).toBe(true);
    expect(store.getState().diskWriteError).toBe('Disk I/O failure');
    expect(store.getState().data.accounts.some((a) => a.id === 'acc-retry')).toBe(true);

    // Retry after disk recovers
    shouldFailWrite = false;
    const saved = await store.getState().retryDiskSave();
    expect(saved).toBe(true);
    expect(store.getState().isDirty).toBe(false);
    expect(store.getState().diskWriteError).toBeNull();
    expect(JSON.parse(content).accounts.some((a: { id: string }) => a.id === 'acc-retry')).toBe(
      true,
    );
  });

  it('rejects stale second-tab fallback writes without overwriting newer revisions or reporting Saved', async () => {
    const kv = createMemoryKvStore();
    const seed = makeTestData(1, '2026-12-22T09:00:00.000Z');
    await markFallbackDirty(seed, {
      fileName: 'finance-data.json',
      nowIso: '2026-12-22T09:00:00.000Z',
      kv,
    });

    const tabA = createFinerraStore({
      kv,
      today: () => '2026-12-22',
      nowIso: () => '2026-12-22T10:00:00.000Z',
    });
    const tabB = createFinerraStore({
      kv,
      today: () => '2026-12-22',
      nowIso: () => '2026-12-22T10:05:00.000Z',
    });

    await tabA.getState().hydrateStorage();
    await tabB.getState().hydrateStorage();

    await tabA.getState().createAccount({
      id: 'acc-tab-a',
      name: 'Tab A Bank',
      tier: 'full_liquid',
    });
    expect(tabA.getState().data.meta.revision).toBe(2);

    await expect(
      tabB.getState().createAccount({
        id: 'acc-tab-b',
        name: 'Tab B Bank',
        tier: 'full_liquid',
      }),
    ).rejects.toMatchObject({ name: 'StaleWorkingCopyError' });

    expect(tabB.getState().conflict?.reason).toBe('stale_tab');
    expect(tabB.getState().hasUnpersistedEdits).toBe(true);
    expect(tabB.getState().isDirty).toBe(true);

    // Reloading Tab B pulls Tab A's newer revision cleanly
    await tabB.getState().reloadFromDisk();
    expect(tabB.getState().conflict).toBeNull();
    expect(tabB.getState().data.accounts.some((a) => a.id === 'acc-tab-a')).toBe(true);
    expect(tabB.getState().data.accounts.some((a) => a.id === 'acc-tab-b')).toBe(false);
  });

  it('validates invalid imports before mutating active handle and requires confirmation for dirty replacement', async () => {
    const {
      loadFallbackWorkingCopy,
      loadPersistedFileHandle,
      loadPreviousWorkingCopy,
    } = await import('../storage/fallback').then(async (fb) => {
      const fs = await import('../storage/fileSystem');
      return {
        loadFallbackWorkingCopy: fb.loadFallbackWorkingCopy,
        loadPreviousWorkingCopy: fb.loadPreviousWorkingCopy,
        loadPersistedFileHandle: fs.loadPersistedFileHandle,
      };
    });

    const kv = createMemoryKvStore();
    const initial = makeTestData(1, '2026-12-22T09:00:00.000Z');
    const mock = createMockHandle(initial, 'granted');
    const host: FilePickerHost = {
      showOpenFilePicker: vi.fn(async () => [mock.handle]),
      showSaveFilePicker: vi.fn(async () => mock.handle),
    };
    const store = createFinerraStore({
      kv,
      host,
      today: () => '2026-12-22',
      nowIso: () => '2026-12-22T12:00:00.000Z',
    });

    await store.getState().openLocalFile();
    expect(store.getState().fileHandle).toBe(mock.handle);

    // Invalid JSON import (duplicate key) must preserve active data AND persisted file handle
    const dupJson = JSON.stringify(makeTestData(5)).replace(
      '"schemaVersion":1',
      '"schemaVersion":1,"schemaVersion":1',
    );
    await expect(store.getState().importFallbackJson(dupJson)).rejects.toThrow(/duplicate key/i);
    expect(store.getState().fileHandle).toBe(mock.handle);
    expect(await loadPersistedFileHandle(kv)).toBe(mock.handle);

    // Dirty state: importing valid alternate file stages preview confirmation
    await store.getState().disconnectLocalFile();
    const setSpy = vi.spyOn(kv, 'set');
    const delSpy = vi.spyOn(kv, 'del');
    await store.getState().importFallbackJson(JSON.stringify(makeTestData(2)));
    setSpy.mockClear();
    delSpy.mockClear();

    // Close / Resume without edits performs ZERO kv writes or deletes
    store.getState().closeActiveDocument();
    store.getState().resumeCurrentDocument();
    expect(setSpy).not.toHaveBeenCalled();
    expect(delSpy).not.toHaveBeenCalled();

    // Make dirty, then try to import another valid file -> stages pendingReplacement
    await store.getState().createAccount({
      id: 'acc-dirty',
      name: 'Unsaved Bank',
      tier: 'full_liquid',
    });
    const replacement = {
      ...makeTestData(1),
      accounts: [{ id: 'acc-new', name: 'New Imported Bank', tier: 'full_liquid' as const }],
      snapshots: [{ id: 's-new', accountId: 'acc-new', date: '2026-12-22', balance: 1_000 }],
    };
    const appliedImmediately = await store.getState().importFallbackJson(
      JSON.stringify(replacement),
    );
    expect(appliedImmediately).toBe(false);
    expect(store.getState().pendingReplacement?.accountCount).toBe(1);
    expect(store.getState().data.accounts.some((a) => a.id === 'acc-dirty')).toBe(true);

    // Cancel preserves dirty copy
    store.getState().cancelPendingReplacement();
    expect(store.getState().pendingReplacement).toBeNull();
    expect(store.getState().data.accounts.some((a) => a.id === 'acc-dirty')).toBe(true);

    // Stage again and confirm -> replaces while saving previous copy durably
    await store.getState().importFallbackJson(JSON.stringify(replacement));
    expect(await store.getState().confirmPendingReplacement()).toBe(true);
    expect(store.getState().data.accounts[0]?.id).toBe('acc-new');
    const prev = await loadPreviousWorkingCopy(kv);
    expect(prev?.record.data.accounts.some((a) => a.id === 'acc-dirty')).toBe(true);
    expect((await loadFallbackWorkingCopy(kv))?.data.accounts[0]?.id).toBe('acc-new');
  });

  it('refuses nonempty target files on saveAsNewLocalFile while preserving active handle', async () => {
    const kv = createMemoryKvStore();
    const initial = makeTestData(1, '2026-12-22T09:00:00.000Z');
    const activeMock = createMockHandle(initial, 'granted');
    const occupiedMock = createMockHandle(makeTestData(9, '2026-12-23T00:00:00.000Z'), 'granted');
    const host: FilePickerHost = {
      showOpenFilePicker: vi.fn(async () => [activeMock.handle]),
      showSaveFilePicker: vi.fn(async () => occupiedMock.handle),
    };
    const store = createFinerraStore({
      kv,
      host,
      today: () => '2026-12-22',
      nowIso: () => '2026-12-22T12:00:00.000Z',
    });

    await store.getState().openLocalFile();
    await expect(store.getState().saveAsNewLocalFile('occupied.json')).rejects.toMatchObject({
      name: 'NonEmptyTargetFileError',
    });
    expect(store.getState().fileHandle).toBe(activeMock.handle);
    expect(occupiedMock.getDiskData().meta.revision).toBe(9);
  });
});
