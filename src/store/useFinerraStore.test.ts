import { describe, expect, it, vi } from 'vitest';
import type { FinerraData } from '../engine/types';
import { getSelfPlanItems, withSelfPlanItems } from '../engine/selfPlan';
import { computeSelfDebtTotals, evaluateSelfDebtItems } from '../engine/selfDebt';
import { computeWealthSummary } from '../engine/wealth';
import { SyncConflictError } from '../storage/conflictGuard';
import { createEmptyFinanceData, MAX_FINERRA_FILE_BYTES } from '../engine/schema';
import {
  FALLBACK_WORKING_COPY_KEY,
  PREVIOUS_WORKING_COPY_KEY,
} from '../storage/fallback';
import { RECOVERY_ARCHIVE_KEY, retireRecoveryCopy } from '../storage/recovery';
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

function makeTestData(
  revision = 1,
  updatedAt = '2026-12-22T09:00:00.000Z',
): FinerraData {
  return {
    schemaVersion: 1,
    meta: { revision, updatedAt, currency: 'IDR' },
    accounts: [{ id: 'acc-1', name: 'BCA Main', tier: 'full_liquid' }],
    snapshots: [
      {
        id: 's-1',
        accountId: 'acc-1',
        date: '2026-12-22',
        balance: 15_000_000,
      },
    ],
    selfDebtItems: [],
  };
}

function createMockHandle(
  initial: FinerraData | null,
  permission: FilePermissionState = 'granted',
) {
  let content = initial === null ? '' : JSON.stringify(initial, null, 2);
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
    setRaw: (raw: string) => {
      content = raw;
    },
    getRaw: () => content,
    setPermission: (next: FilePermissionState) => {
      perm = next;
    },
    createWritable,
  };
}

describe('useFinerraStore', () => {
  it('saves plans only on explicit edits and moves a purchased plan into one actual record in one verified write', async () => {
    const original = makeTestData(8);
    const mock = createMockHandle(original);
    const store = createFinerraStore({
      kv: createMemoryKvStore(), host: { showOpenFilePicker: async () => [mock.handle] },
      today: () => '2026-12-22',
    });
    await store.getState().openLocalFile();
    expect(mock.getDiskData()).toEqual(original);
    expect(mock.createWritable).not.toHaveBeenCalled();
    const before = store.getState().data;
    const plan = await store.getState().createSelfPlan({ name: 'Monitor', estimatedPrice: 7200, usefulLifeMonths: 24, note: 'Work' }, before);
    const planned = store.getState().data;
    expect(mock.getDiskData()).toEqual(planned);
    expect(planned.schemaVersion).toBe(2);
    expect(getSelfPlanItems(planned)).toEqual([plan]);
    expect(planned.accounts).toEqual(before.accounts);
    expect(planned.snapshots).toEqual(before.snapshots);
    expect(planned.selfDebtItems).toEqual(before.selfDebtItems);
    expect(computeWealthSummary(planned.accounts, planned.snapshots, '2026-12-22')).toEqual(computeWealthSummary(before.accounts, before.snapshots, '2026-12-22'));
    expect(computeSelfDebtTotals(evaluateSelfDebtItems(planned.selfDebtItems, '2026-12-22')).activeCount).toBe(0);
    await store.getState().updateSelfPlan(plan.id, { estimatedPrice: 7200 }, planned);
    expect(mock.createWritable).toHaveBeenCalledTimes(1);
    const updated = await store.getState().updateSelfPlan(plan.id, { category: 'Workspace' }, planned);
    const updatedDoc = store.getState().data;
    expect(updated.category).toBe('Workspace');
    const actual = { purchasePrice: 7000, boughtDate: '2026-12-20', usefulLifeMonths: 12 };
    await expect(store.getState().purchaseSelfPlan(plan.id, actual, planned)).rejects.toThrow(/changed/i);
    await expect(store.getState().purchaseSelfPlan(plan.id, { ...actual, boughtDate: '2027-01-01' }, updatedDoc)).rejects.toThrow();
    expect(mock.createWritable).toHaveBeenCalledTimes(2);
    const first = store.getState().purchaseSelfPlan(plan.id, actual, updatedDoc);
    const duplicate = expect(store.getState().purchaseSelfPlan(plan.id, actual, updatedDoc)).rejects.toThrow();
    await first;
    await duplicate;
    const purchased = mock.getDiskData();
    expect(getSelfPlanItems(purchased)).toEqual([]);
    expect(purchased.selfDebtItems).toHaveLength(1);
    expect(purchased.selfDebtItems[0]).toMatchObject({
      id: plan.id, purchasePrice: 7000, boughtDate: '2026-12-20', refreshDate: '2027-12-20',
      category: 'Workspace', note: 'Work', convertedFromPlan: updated,
    });
    expect(purchased.accounts).toEqual(original.accounts);
    expect(purchased.snapshots).toEqual(original.snapshots);
    expect(mock.createWritable).toHaveBeenCalledTimes(3);
    expect(purchased.meta.revision).toBe(original.meta.revision + 3);
  });

  it('rejects an over-limit plan change before disk write or invalid emergency copy', async () => {
    const original = { ...createEmptyFinanceData(), extension: 'x'.repeat(MAX_FINERRA_FILE_BYTES - 1024) };
    const mock = createMockHandle(original);
    const kv = createMemoryKvStore();
    const store = createFinerraStore({ kv, host: { showOpenFilePicker: async () => [mock.handle] } });
    await store.getState().openLocalFile();
    const baseline = store.getState().data;
    await expect(store.getState().createSelfPlan({ name: 'Monitor', estimatedPrice: 100, usefulLifeMonths: 12, note: 'x'.repeat(2048) }, baseline)).rejects.toThrow(/10 MB/);
    expect(store.getState().data).toBe(baseline);
    expect(store.getState().isDirty).toBe(false);
    expect(mock.createWritable).not.toHaveBeenCalled();
    expect(await kv.get(FALLBACK_WORKING_COPY_KEY)).toBeUndefined();
    expect(mock.getDiskData()).toEqual(original);
  });

  it('rejects an oversized ordinary finance edit in v2 without invalid recovery or plan changes', async () => {
    const original = withSelfPlanItems({ ...createEmptyFinanceData(), extension: 'x'.repeat(MAX_FINERRA_FILE_BYTES - 2048) }, [
      { id: 'plan', name: 'Preserve', estimatedPrice: 10, usefulLifeMonths: 12 },
    ]);
    const mock = createMockHandle(original);
    const kv = createMemoryKvStore();
    const store = createFinerraStore({ kv, host: { showOpenFilePicker: async () => [mock.handle] } });
    await store.getState().openLocalFile();
    const baseline = store.getState().data;
    await expect(store.getState().createSelfDebtItem({ name: 'Too large', purchasePrice: 100, boughtDate: '2026-12-22', refreshDate: '2027-12-22', note: 'x'.repeat(4096) }, baseline)).rejects.toThrow(/10 MB/);
    expect(store.getState().data).toBe(baseline);
    expect(store.getState().isDirty).toBe(false);
    expect(mock.createWritable).not.toHaveBeenCalled();
    expect(await kv.get(FALLBACK_WORKING_COPY_KEY)).toBeUndefined();
    expect(mock.getDiskData()).toEqual(original);
  });

  it('failed or externally stale conversion retains the last verified plan and one complete recovery proposal', async () => {
    for (const stale of [false, true]) {
      const plan = { id: 'plan-1', name: 'Desk', estimatedPrice: 123.456789, usefulLifeMonths: 24, extension: 'keep' };
      const original = withSelfPlanItems(makeTestData(), [plan]);
      const mock = createMockHandle(original);
      const kv = createMemoryKvStore();
      const store = createFinerraStore({ kv, host: { showOpenFilePicker: async () => [mock.handle] }, today: () => '2026-12-22', downloadTrigger: () => {} });
      await store.getState().openLocalFile();
      const baseline = store.getState().data;
      if (stale) mock.setDiskData({ ...original, extension: 'external' });
      else mock.createWritable.mockRejectedValueOnce(new Error('Disk unavailable'));
      const raw = mock.getRaw();
      await expect(store.getState().purchaseSelfPlan(plan.id, { purchasePrice: 100, boughtDate: '2026-12-22', usefulLifeMonths: 24 }, baseline)).rejects.toThrow();
      expect(mock.getRaw()).toBe(raw);
      expect(getSelfPlanItems(mock.getDiskData())).toEqual([plan]);
      expect(mock.getDiskData().selfDebtItems).toEqual([]);
      expect(store.getState().isDirty).toBe(true);
      const recovery = JSON.parse(store.getState().downloadRecoveryCopy().content);
      expect(getSelfPlanItems(recovery)).toEqual([]);
      expect(recovery.selfDebtItems).toEqual([{ id: plan.id, name: plan.name, purchasePrice: 100, boughtDate: '2026-12-22', refreshDate: '2028-12-22', convertedFromPlan: plan }]);
      expect(recovery.snapshots).toEqual(original.snapshots);
      await expect(store.getState().purchaseSelfPlan(plan.id, { purchasePrice: 100, boughtDate: '2026-12-22', usefulLifeMonths: 24 }, baseline)).rejects.toThrow();
      expect(mock.getRaw()).toBe(raw);
    }
  });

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
    const freshStore = createFinerraStore({
      kv: emptyKv,
      today: () => '2026-12-22',
    });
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
    // Old browser drafts are recovery-only, without edits or normal resume.
    expect(fallbackStore.getState().isDocumentOpen).toBe(false);
    expect(fallbackStore.getState().activeTab).toBe('insights');
    expect(fallbackStore.getState().data.meta.revision).toBe(4);
    fallbackStore.getState().resumeCurrentDocument();
    expect(fallbackStore.getState().isDocumentOpen).toBe(false);
    await expect(
      fallbackStore.getState().continueWithRecentFile(),
    ).rejects.toThrow(/recovery/i);
    await expect(fallbackStore.getState().setCurrency('USD')).rejects.toThrow(
      /paused/i,
    );

    // Even granted shared handles require explicit Open at startup (zero writes).
    const grantedKv = createMemoryKvStore();
    const grantedData = makeTestData(9);
    const grantedMock = createMockHandle(grantedData, 'granted');
    await savePersistedFileHandle(grantedMock.handle, grantedKv);
    await savePersistedFileHandleMeta(
      {
        fileName: 'finance-data.json',
        lastOpenedAt: '2026-12-22T09:00:00.000Z',
      },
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
    expect(grantedStore.getState().isDocumentOpen).toBe(false);
    expect(grantedStore.getState().fileHandle).toBe(grantedMock.handle);
    await grantedStore.getState().openLocalFile();
    expect(grantedStore.getState().isDocumentOpen).toBe(true);
    expect(grantedStore.getState().activeTab).toBe('overview');
    expect(grantedStore.getState().data.meta.revision).toBe(9);
    expect(grantedStore.getState().lastSyncedRaw).toBe(
      JSON.stringify(grantedData, null, 2),
    );
    expect(grantedMock.createWritable).not.toHaveBeenCalled();

    const fsKv = createMemoryKvStore();
    const diskData = makeTestData(7);
    const mockHandle = createMockHandle(diskData, 'prompt');
    await savePersistedFileHandle(mockHandle.handle, fsKv);
    await savePersistedFileHandleMeta(
      {
        fileName: 'finance-data.json',
        lastOpenedAt: '2026-12-22T08:00:00.000Z',
      },
      fsKv,
    );

    const host: FilePickerHost = {
      showOpenFilePicker: vi.fn(async () => [mockHandle.handle]),
      showSaveFilePicker: vi.fn(async () => mockHandle.handle),
    };
    const fsStore = createFinerraStore({
      kv: fsKv,
      host,
      today: () => '2026-12-22',
    });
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

  it('creates files through the native picker and rejects unsupported fallback creation', async () => {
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

    const createdFs = await fsStore
      .getState()
      .createNewFile('finance-data.json');
    expect(createdFs).toBe(true);
    expect(fsStore.getState().isDocumentOpen).toBe(true);
    expect(fsStore.getState().isDirty).toBe(false);
    expect(JSON.parse(emptyContent)).toEqual({
      schemaVersion: 1,
      meta: {
        revision: 1,
        updatedAt: '2026-12-22T12:00:00.000Z',
        currency: 'IDR',
      },
      accounts: [],
      snapshots: [],
      selfDebtItems: [],
    });

    const fallbackStore = createFinerraStore({
      kv: createMemoryKvStore(),
      today: () => '2026-12-22',
      nowIso: () => '2026-12-22T12:30:00.000Z',
    });
    await expect(fallbackStore.getState().createNewFile()).rejects.toThrow(
      /not supported/i,
    );
    expect(fallbackStore.getState().isDocumentOpen).toBe(false);
    expect(fallbackStore.getState().isDirty).toBe(false);

    // Reject invalid dropped file without opening the gate
    const gatedStore = createFinerraStore({
      kv: createMemoryKvStore(),
      today: () => '2026-12-22',
    });
    const badFile = new File(['{broken'], 'bad.json', {
      type: 'application/json',
    });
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

  it('rejects an old bulk form queued behind another same-session mutation before any stale write', async () => {
    const mock = createMockHandle(makeTestData());
    const store = createFinerraStore({
      kv: createMemoryKvStore(),
      host: { showOpenFilePicker: async () => [mock.handle] },
      today: () => '2026-12-22', nowIso: () => '2026-12-22T10:00:00.000Z',
    });
    await store.getState().openLocalFile();
    const expected = store.getState().data;
    const prior = store.getState().bulkUpdateBalances([{ accountId: 'acc-1', balance: 25 }], '2026-12-22');
    const stale = store.getState().bulkUpdateBalances([{ accountId: 'acc-1', balance: 99 }], '2026-12-22', expected);
    const rejection = expect(stale).rejects.toThrow('Data changed before balance updates could be saved');
    await prior;
    await rejection;
    expect(mock.getDiskData().snapshots[0]?.balance).toBe(25);
    expect(mock.getDiskData().meta.revision).toBe(expected.meta.revision + 1);
    expect(mock.createWritable).toHaveBeenCalledTimes(1);
  });

  it('rejects a stale queued historical editor and an occupied-date move without rewriting history', async () => {
    const original = makeTestData();
    original.snapshots.push({ id: 's-2', accountId: 'acc-1', date: '2026-12-15', balance: 200.12345, note: 'Keep precision' });
    const mock = createMockHandle(original);
    const store = createFinerraStore({
      kv: createMemoryKvStore(),
      host: { showOpenFilePicker: async () => [mock.handle] },
    });
    await store.getState().openLocalFile();
    const expected = store.getState().data;
    await expect(store.getState().updateSnapshot('s-2', { date: '2026-12-22' }, expected)).rejects.toThrow('already recorded');
    expect(mock.createWritable).not.toHaveBeenCalled();
    expect(mock.getDiskData()).toEqual(original);
    const first = store.getState().updateSnapshot('s-1', { balance: 12345 });
    const stale = store.getState().updateSnapshot('s-2', { balance: 1 }, expected);
    const rejected = expect(stale).rejects.toThrow('Data changed before the snapshot could be saved');
    await first;
    await rejected;
    expect(mock.getDiskData().snapshots).toEqual([{ ...original.snapshots[0], balance: 12345 }, original.snapshots[1]]);
    expect(mock.getDiskData().meta.revision).toBe(original.meta.revision + 1);
    expect(mock.createWritable).toHaveBeenCalledTimes(1);
  });

  it('does not stamp or write a no-op account/purchase update including exact imported fields', async () => {
    const original = makeTestData();
    original.accounts[0]!.category = '  imported category  ';
    original.selfDebtItems.push({ id: 'sd-existing', name: 'Precision', purchasePrice: 123.456789, boughtDate: '2026-01-01', refreshDate: '2027-01-01', note: '  imported note  ' });
    const mock = createMockHandle(original);
    const store = createFinerraStore({kv:createMemoryKvStore(),host:{showOpenFilePicker:async()=>[mock.handle]}});
    await store.getState().openLocalFile();
    const expected = store.getState().data;
    await store.getState().updateAccount('acc-1', {}, expected);
    await store.getState().updateSelfDebtItem('sd-existing', {purchasePrice:123.456789}, expected);
    expect(store.getState().data).toBe(expected);
    expect(mock.getDiskData()).toEqual(original);
    expect(mock.createWritable).not.toHaveBeenCalled();
  });

  it('rejects queued stale create, account metadata, purchase metadata and close-early operations before a second write', async () => {
    for (const kind of ['createAccount','account','createPurchase','purchase','close','deleteSnapshot','deleteAccount','deletePurchase','reopen'] as const) {
      const original=makeTestData();
      original.selfDebtItems.push({id:'sd-existing',name:'Precision',purchasePrice:123.456789,boughtDate:'2026-01-01',refreshDate:'2027-01-01'});
      const mock=createMockHandle(original);
      const store=createFinerraStore({kv:createMemoryKvStore(),host:{showOpenFilePicker:async()=>[mock.handle]}});
      await store.getState().openLocalFile();
      const expected=store.getState().data;
      const accepted=store.getState().updateSelfDebtItem('sd-existing',{note:'Newer verified edit'});
      const s=store.getState();
      const action=kind==='createAccount'?s.createAccount({name:'Stale',tier:'full_liquid',initialBalance:10},expected):
        kind==='account'?s.updateAccount('acc-1',{name:'Stale'},expected):
        kind==='createPurchase'?s.createSelfDebtItem({name:'Stale',purchasePrice:10,boughtDate:'2026-01-01',refreshDate:'2027-01-01'},expected):
        kind==='purchase'?s.updateSelfDebtItem('sd-existing',{purchasePrice:10},expected):
        kind==='close'?s.closeSelfDebtItemEarly('sd-existing','2026-12-20',0,expected):
        kind==='deleteSnapshot'?s.deleteSnapshot('s-1',expected):
        kind==='deleteAccount'?s.deleteAccount('acc-1',expected):
        kind==='deletePurchase'?s.deleteSelfDebtItem('sd-existing',expected):
        s.reopenSelfDebt('sd-existing',expected);
      const rejection=expect(action).rejects.toThrow('Data changed before the form could be saved');
      await accepted;
      await rejection;
      expect(mock.getDiskData().meta.revision).toBe(original.meta.revision+1);
      expect(mock.getDiskData().selfDebtItems).toEqual([{...original.selfDebtItems[0],note:'Newer verified edit'}]);
      expect(mock.getDiskData().accounts).toEqual(original.accounts);
      expect(mock.getDiskData().snapshots).toEqual(original.snapshots);
      expect(mock.createWritable).toHaveBeenCalledTimes(1);
    }
  });

  it('performs full Account, Snapshot, Bulk Update, and Self-Debt CRUD in a verified file', async () => {
    let clockTick = 0;
    const kv = createMemoryKvStore();
    const downloads: string[] = [];
    const mock = createMockHandle(
      createEmptyFinanceData('2026-12-22T12:00:00.000Z'),
    );
    const store = createFinerraStore({
      kv,
      host: {
        showOpenFilePicker: async () => [mock.handle],
        showSaveFilePicker: async () => mock.handle,
      },
      today: () => '2026-12-22',
      nowIso: () => {
        clockTick += 1;
        return `2026-12-22T12:00:${String(clockTick).padStart(2, '0')}.000Z`;
      },
      downloadTrigger: (_blob, filename) => downloads.push(filename),
    });

    await store.getState().openLocalFile();

    // Account create with initial balance
    const acc = await store.getState().createAccount({
      id: 'acc-test',
      name: 'SeaBank',
      tier: 'full_liquid',
      category: 'Digital Bank',
      initialBalance: 10_000_000,
    });
    expect(acc.id).toBe('acc-test');
    expect(store.getState().isDirty).toBe(false);
    expect(
      store
        .getState()
        .data.snapshots.some(
          (s) =>
            s.accountId === 'acc-test' &&
            s.date === '2026-12-22' &&
            s.balance === 10_000_000,
        ),
    ).toBe(true);

    // Same-day bulk update replaces snapshot instead of duplicating
    const revBeforeNoop = store.getState().data.meta.revision;
    await store.getState().bulkUpdateBalances([]);
    expect(store.getState().data.meta.revision).toBe(revBeforeNoop);

    await store
      .getState()
      .bulkUpdateBalances([
        { accountId: 'acc-test', balance: 12_500_000, note: 'Payday' },
      ]);
    const sameDaySnaps = store
      .getState()
      .data.snapshots.filter(
        (s) => s.accountId === 'acc-test' && s.date === '2026-12-22',
      );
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
    expect(
      store.getState().data.accounts.some((a) => a.id === 'acc-test'),
    ).toBe(false);
    expect(
      store.getState().data.snapshots.some((s) => s.accountId === 'acc-test'),
    ).toBe(false);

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
    expect(
      store.getState().data.selfDebtItems.some((i) => i.id === 'sd-test'),
    ).toBe(false);

    // Export fallback clears dirty state
    await store.getState().exportFallbackJson('finance-data.json');
    expect(store.getState().isDirty).toBe(false);
    expect(downloads).toEqual(['recovery-finance-data.json']);
    expect(mock.getDiskData()).toEqual(store.getState().data);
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

    // Known conflict blocks before any mutation; no blind force overwrite.
    await expect(
      store.getState().createAccount({
        id: 'acc-conflict',
        name: 'Conflict Account',
        tier: 'full_liquid',
      }),
    ).rejects.toThrow(/paused/i);
    expect(store.getState().data).toEqual(initial);
    expect(mock.getDiskData().meta.revision).toBe(5);
    await expect(store.getState().overwriteDiskWithLocal()).rejects.toThrow(
      /disabled/i,
    );
    store.getState().downloadConflictLocalBackup();
    expect(downloaded[0]).toBe('finance-data-local-backup-2026-12-22.json');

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
    const mock = createMockHandle(
      makeTestData(1, '2026-12-22T09:00:00.000Z'),
      'granted',
    );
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
    const fullLiquidIds = summary.byTier.full_liquid.accounts.map(
      (v) => v.account.id,
    );
    const overviewTopIds = summary.byTier.full_liquid.topAccounts.map(
      (v) => v.account.id,
    );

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
    const mock = createMockHandle(null);
    const store = createFinerraStore({
      kv,
      host: {
        showOpenFilePicker: async () => [mock.handle],
        showSaveFilePicker: async () => mock.handle,
      },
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
    expect(store.getState().isDirty).toBe(false);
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
    expect(connectedStore.getState().toasts[0]?.message).toBe(
      'Saved to finance-data.json',
    );

    // Downloading recovery does not clear dirty status or pretend to save a file.
    const rescueKv = createMemoryKvStore();
    await markFallbackDirty(makeTestData(), { kv: rescueKv });
    const fallbackDownload = vi.fn();
    const recovery = createFinerraStore({
      kv: rescueKv,
      downloadTrigger: fallbackDownload,
    });
    await recovery.getState().hydrateStorage();
    expect(await recovery.getState().quickSave()).toBe(false);
    expect(fallbackDownload).not.toHaveBeenCalled();
    await recovery.getState().exportFallbackJson();
    expect(fallbackDownload).toHaveBeenCalledTimes(1);
    expect(recovery.getState().isDirty).toBe(true);
    expect(recovery.getState().isDocumentOpen).toBe(false);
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
    expect(
      store.getState().data.accounts.some((a) => a.id === 'acc-retry'),
    ).toBe(true);

    // Retry after disk recovers
    shouldFailWrite = false;
    const saved = await store.getState().retryDiskSave();
    expect(saved).toBe(true);
    expect(store.getState().isDirty).toBe(false);
    expect(store.getState().diskWriteError).toBeNull();
    expect(
      JSON.parse(content).accounts.some(
        (a: { id: string }) => a.id === 'acc-retry',
      ),
    ).toBe(true);
  });

  it('rejects stale second-tab linked writes without overwriting disk or another recovery', async () => {
    const kv = createMemoryKvStore();
    const mock = createMockHandle(makeTestData());
    const host = {
      showOpenFilePicker: async () => [mock.handle],
      showSaveFilePicker: async () => mock.handle,
    };
    const a = createFinerraStore({ kv, host });
    const b = createFinerraStore({ kv, host });
    await a.getState().openLocalFile();
    await b.getState().openLocalFile();
    await a
      .getState()
      .createAccount({ id: 'a', name: 'A', tier: 'full_liquid' });
    await expect(
      b.getState().createAccount({ id: 'b', name: 'B', tier: 'full_liquid' }),
    ).rejects.toThrow(SyncConflictError);
    expect(mock.getDiskData().accounts.some((x) => x.id === 'a')).toBe(true);
    expect(mock.getDiskData().accounts.some((x) => x.id === 'b')).toBe(false);
    const rescue = await kv.get(FALLBACK_WORKING_COPY_KEY);
    await a.getState().setCurrency('USD');
    expect(await kv.get(FALLBACK_WORKING_COPY_KEY)).toEqual(rescue);
    await expect(b.getState().setCurrency('EUR')).rejects.toThrow(/paused/);
  });

  it('validates picked JSON and preserves recovery until explicit confirmed file replacement', async () => {
    const kv = createMemoryKvStore();
    const original = makeTestData(7);
    await markFallbackDirty(original, { kv });
    const record = await kv.get(FALLBACK_WORKING_COPY_KEY);
    await kv.set(PREVIOUS_WORKING_COPY_KEY, {
      record,
      savedAt: 'older',
      reason: 'prior',
    });
    const mock = createMockHandle(makeTestData(2));
    const host = {
      showOpenFilePicker: async () => [mock.handle],
      showSaveFilePicker: async () => mock.handle,
    };
    const store = createFinerraStore({ kv, host });
    await store.getState().hydrateStorage();
    const raw = mock.getRaw();
    mock.setRaw(
      raw.replace('"schemaVersion": 1', '"schemaVersion":1,"schemaVersion":1'),
    );
    await expect(store.getState().openLocalFile()).rejects.toThrow(
      /duplicate/i,
    );
    expect(await kv.get(FALLBACK_WORKING_COPY_KEY)).toEqual(record);
    mock.setRaw(raw);
    expect(await store.getState().openLocalFile()).toBe(false);
    expect(store.getState().pendingReplacement).not.toBeNull();
    store.getState().cancelPendingReplacement();
    expect(await kv.get(FALLBACK_WORKING_COPY_KEY)).toEqual(record);
    await store.getState().openLocalFile();
    await store.getState().confirmPendingReplacement();
    expect(store.getState().data.meta.revision).toBe(2);
    expect(await kv.get(FALLBACK_WORKING_COPY_KEY)).toBeUndefined();
    expect(await kv.get(RECOVERY_ARCHIVE_KEY)).toEqual([record]);
    expect(
      (await kv.get<{ record: unknown }>(PREVIOUS_WORKING_COPY_KEY))?.record,
    ).toEqual(record);
  });

  it('refuses nonempty target files on saveAsNewLocalFile while preserving active handle', async () => {
    const kv = createMemoryKvStore();
    const initial = makeTestData(1, '2026-12-22T09:00:00.000Z');
    const activeMock = createMockHandle(initial, 'granted');
    const occupiedMock = createMockHandle(
      makeTestData(9, '2026-12-23T00:00:00.000Z'),
      'granted',
    );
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
    await expect(
      store.getState().saveAsNewLocalFile('occupied.json'),
    ).rejects.toMatchObject({
      name: 'NonEmptyTargetFileError',
    });
    expect(store.getState().fileHandle).toBe(activeMock.handle);
    expect(occupiedMock.getDiskData().meta.revision).toBe(9);
  });
  for (const dirty of [false, true])
    it(`recovers pre-upgrade ${dirty ? 'dirty' : 'clean'} drafts without raw/version, retaining original envelope and prior slot`, async () => {
      const kv = createMemoryKvStore();
      const mock = createMockHandle(null);
      const rawOriginal = {
        data: makeTestData(3),
        isDirty: dirty,
        fileName: 'old.json',
        lastSavedAt: '2026-12-22T09:00:00Z',
        opaqueLegacy: 'keep',
      };
      await kv.set(FALLBACK_WORKING_COPY_KEY, rawOriginal);
      const previous = {
        record: { ...rawOriginal, data: makeTestData(2) },
        savedAt: 'old',
        reason: 'before',
      };
      await kv.set(PREVIOUS_WORKING_COPY_KEY, previous);
      const store = createFinerraStore({
        kv,
        host: {
          showOpenFilePicker: async () => [mock.handle],
          showSaveFilePicker: async () => mock.handle,
        },
      });
      await store.getState().hydrateStorage();
      expect(store.getState().isDocumentOpen).toBe(false);
      expect(await store.getState().saveAsNewLocalFile()).toBe(true);
      expect(store.getState().isDocumentOpen).toBe(false);
      expect(store.getState().isSwitchingDocument).toBe(true);
      expect(mock.getDiskData()).toEqual(rawOriginal.data);
      expect(await kv.get(FALLBACK_WORKING_COPY_KEY)).toBeUndefined();
      expect(await kv.get(RECOVERY_ARCHIVE_KEY)).toEqual([rawOriginal]);
      expect(await kv.get(PREVIOUS_WORKING_COPY_KEY)).toEqual(previous);
      expect(store.getState().recoveryArchives).toHaveLength(2);
    });

  it('refuses retirement when another tab changed the recovery bytes or version', async () => {
    const kv = createMemoryKvStore();
    const a = await markFallbackDirty(makeTestData(1), { kv });
    const b = await markFallbackDirty(makeTestData(2), { kv });
    await expect(
      retireRecoveryCopy(kv, a.copyVersion!, a.rawText!),
    ).rejects.toMatchObject({ name: 'StaleWorkingCopyError' });
    expect(await kv.get(FALLBACK_WORKING_COPY_KEY)).toEqual(b);
    expect(await kv.get(RECOVERY_ARCHIVE_KEY)).toBeUndefined();
  });

  it('downloads exact raw recovery and leaves dirty state and all storage untouched', async () => {
    const kv = createMemoryKvStore();
    const raw = JSON.stringify(makeTestData(), null, '	') + '\n\n';
    const record = {
      data: makeTestData(),
      rawText: raw,
      fileName: 'raw.json',
      copyVersion: 1,
      isDirty: true,
      lastSavedAt: 'old',
      lastExportedMeta: null,
    };
    await kv.set(FALLBACK_WORKING_COPY_KEY, record);
    const trigger = vi.fn();
    const store = createFinerraStore({ kv, downloadTrigger: trigger });
    await store.getState().hydrateStorage();
    const downloaded = store.getState().downloadRecoveryCopy();
    expect(await downloaded.blob.text()).toBe(raw);
    expect(await kv.get(FALLBACK_WORKING_COPY_KEY)).toEqual(record);
    expect(store.getState().isDirty).toBe(true);
    expect(store.getState().toasts).toEqual([]);
  });

  it('does not grant an editable session to a read-only selected file', async () => {
    const kv = createMemoryKvStore();
    const mock = createMockHandle(makeTestData(), 'denied');
    mock.handle.requestPermission = async () => 'denied';
    const store = createFinerraStore({
      kv,
      host: {
        showOpenFilePicker: async () => [mock.handle],
        showSaveFilePicker: async () => mock.handle,
      },
    });
    await expect(store.getState().openLocalFile()).rejects.toThrow();
    expect(store.getState().isDocumentOpen).toBe(false);
    expect(mock.createWritable).not.toHaveBeenCalled();
  });

  it('rechecks staged candidate bytes and write permission before touching recovery', async () => {
    const kv = createMemoryKvStore();
    const rescue = await markFallbackDirty(makeTestData(4), { kv });
    const mock = createMockHandle(makeTestData(1));
    const store = createFinerraStore({
      kv,
      host: {
        showOpenFilePicker: async () => [mock.handle],
        showSaveFilePicker: async () => mock.handle,
      },
    });
    await store.getState().hydrateStorage();
    await store.getState().openLocalFile();
    mock.setDiskData(makeTestData(9));
    await expect(store.getState().confirmPendingReplacement()).rejects.toThrow(
      /changed/,
    );
    expect(await kv.get(FALLBACK_WORKING_COPY_KEY)).toEqual(rescue);
    store.getState().cancelPendingReplacement();
    await store.getState().openLocalFile();
    mock.setPermission('denied');
    await expect(store.getState().confirmPendingReplacement()).rejects.toThrow(
      /permission/,
    );
    expect(await kv.get(FALLBACK_WORKING_COPY_KEY)).toEqual(rescue);
  });

  it('rejects browser-copy imports, disconnect-to-edit and every mutation after permission loss', async () => {
    const kv = createMemoryKvStore();
    const mock = createMockHandle(makeTestData());
    const store = createFinerraStore({
      kv,
      host: {
        showOpenFilePicker: async () => [mock.handle],
        showSaveFilePicker: async () => mock.handle,
      },
    });
    await store.getState().openLocalFile();
    const original = store.getState().data;
    await expect(
      store.getState().importFallbackJson(JSON.stringify(original)),
    ).rejects.toThrow(/removed/);
    await store.getState().disconnectLocalFile();
    await expect(store.getState().setCurrency('EUR')).rejects.toThrow(/paused/);
    store.getState().resumeCurrentDocument();
    mock.setPermission('denied');
    await expect(
      store
        .getState()
        .createAccount({ name: 'Lost permission', tier: 'full_liquid' }),
    ).rejects.toThrow();
    const rescue = store.getState().data;
    await expect(
      store.getState().updateAccount('acc-1', { name: 'No' }),
    ).rejects.toThrow(/paused/);
    await expect(store.getState().deleteAccount('acc-1')).rejects.toThrow(
      /paused/,
    );
    await expect(store.getState().setCurrency('USD')).rejects.toThrow(/paused/);
    expect(store.getState().data).toBe(rescue);
    expect(mock.getDiskData()).toEqual(original);
  });

  it('keeps unrelated newer rescue when a file write fails and blocks unsafe switching until recovery is retained', async () => {
    const kv = createMemoryKvStore();
    const mock = createMockHandle(makeTestData());
    const store = createFinerraStore({
      kv,
      downloadTrigger: vi.fn(),
      host: {
        showOpenFilePicker: async () => [mock.handle],
        showSaveFilePicker: async () => mock.handle,
      },
    });
    await store.getState().openLocalFile();
    const other = await markFallbackDirty(makeTestData(9), { kv });
    mock.createWritable.mockRejectedValueOnce(new Error('Disk full'));
    await expect(store.getState().setCurrency('USD')).rejects.toThrow(
      'Disk full',
    );
    expect(await kv.get(FALLBACK_WORKING_COPY_KEY)).toEqual(other);
    expect(store.getState().hasUnpersistedEdits).toBe(true);
    expect(store.getState().downloadRecoveryCopy().content).toContain('USD');
  });

  it('serializes immediate concurrent file edits without hiding or dropping the first successful write', async () => {
    const kv = createMemoryKvStore();
    const mock = createMockHandle(makeTestData());
    const store = createFinerraStore({
      kv,
      host: {
        showOpenFilePicker: async () => [mock.handle],
        showSaveFilePicker: async () => mock.handle,
      },
    });
    await store.getState().openLocalFile();
    await Promise.all([
      store
        .getState()
        .createAccount({ id: 'first', name: 'First', tier: 'full_liquid' }),
      store
        .getState()
        .createAccount({ id: 'second', name: 'Second', tier: 'full_liquid' }),
    ]);
    expect(mock.getDiskData().accounts.map((x) => x.id)).toContain('first');
    expect(mock.getDiskData().accounts.map((x) => x.id)).toContain('second');
    expect(mock.getDiskData()).toEqual(store.getState().data);
  });

  it('never allows the obsolete nonempty overwrite override for recovery Save As', async () => {
    const kv = createMemoryKvStore();
    const mock = createMockHandle(makeTestData(9));
    await markFallbackDirty(makeTestData(2), { kv });
    const store = createFinerraStore({
      kv,
      host: {
        showOpenFilePicker: async () => [mock.handle],
        showSaveFilePicker: async () => mock.handle,
      },
    });
    await store.getState().hydrateStorage();
    await expect(
      store
        .getState()
        .saveAsNewLocalFile('occupied.json', { allowOverwriteExisting: true }),
    ).rejects.toMatchObject({ name: 'NonEmptyTargetFileError' });
    expect(mock.getDiskData().meta.revision).toBe(9);
    expect(store.getState().data.meta.revision).toBe(2);
  });

  it('checks recovery CAS before retry opens a stream and again before close', async () => {
    const kv = createMemoryKvStore();
    const mock = createMockHandle(makeTestData());
    const store = createFinerraStore({
      kv,
      host: {
        showOpenFilePicker: async () => [mock.handle],
        showSaveFilePicker: async () => mock.handle,
      },
    });
    await store.getState().openLocalFile();
    mock.createWritable.mockRejectedValueOnce(new Error('Disk failure'));
    await expect(store.getState().setCurrency('USD')).rejects.toThrow();
    const own = await kv.get(FALLBACK_WORKING_COPY_KEY);
    const diskBefore = mock.getRaw();
    const streams = mock.createWritable.mock.calls.length;
    const newer = await markFallbackDirty(makeTestData(99), {
      kv,
      force: true,
    });
    await expect(store.getState().retryDiskSave()).rejects.toMatchObject({
      name: 'StaleWorkingCopyError',
    });
    expect(mock.createWritable.mock.calls.length).toBe(streams);
    expect(mock.getRaw()).toBe(diskBefore);
    // Restore exact owner, then race another tab while the retry stream is staged.
    await kv.set(FALLBACK_WORKING_COPY_KEY, own);
    const real = mock.createWritable.getMockImplementation()!;
    mock.createWritable.mockImplementationOnce(async () => {
      const writer = await real();
      return {
        ...writer,
        write: async (value) => {
          await writer.write(value);
          await kv.set(FALLBACK_WORKING_COPY_KEY, newer);
        },
      };
    });
    await expect(store.getState().retryDiskSave()).rejects.toMatchObject({
      name: 'StaleWorkingCopyError',
    });
    expect(mock.getRaw()).toBe(diskBefore);
    expect(await kv.get(FALLBACK_WORKING_COPY_KEY)).toEqual(newer);
  });

  it('keeps transition lock until asynchronous emergency persistence publishes recovery', async () => {
    const base = createMemoryKvStore();
    let release!: () => void;
    let started!: () => void;
    const waiting = new Promise<void>((r) => (started = r));
    const pause = new Promise<void>((r) => (release = r));
    let block = false;
    const kv = {
      ...base,
      runAtomic: async <T>(
        keys: readonly string[],
        fn: Parameters<NonNullable<typeof base.runAtomic<T>>>[1],
      ) => {
        if (block && keys.length === 2) {
          started();
          await pause;
        }
        return base.runAtomic!(keys, fn);
      },
    };
    const mock = createMockHandle(makeTestData());
    const store = createFinerraStore({
      kv,
      host: {
        showOpenFilePicker: async () => [mock.handle],
        showSaveFilePicker: async () => mock.handle,
      },
    });
    await store.getState().openLocalFile();
    mock.createWritable.mockRejectedValueOnce(new Error('Full'));
    block = true;
    const failed = store.getState().setCurrency('USD');
    const rejection = expect(failed).rejects.toThrow('Full');
    await waiting;
    expect(store.getState().isSaving).toBe(true);
    store.getState().closeActiveDocument();
    expect(store.getState().isDocumentOpen).toBe(true);
    await expect(store.getState().reloadFromDisk()).rejects.toThrow(/Wait/);
    await expect(store.getState().saveAsNewLocalFile()).rejects.toThrow(/Wait/);
    release();
    await rejection;
    expect(store.getState().isSaving).toBe(false);
    expect(store.getState().isDirty).toBe(true);
    expect(store.getState().data.meta.currency).toBe('USD');
  });
  for (const revoke of [false, true])
    it(`keeps recovery and refuses activation after ${revoke ? 'permission loss' : 'file change'} during handle transaction`, async () => {
      const base = createMemoryKvStore();
      const candidate = createMockHandle(makeTestData(5));
      const original = await markFallbackDirty(makeTestData(3), { kv: base });
      let armed = false;
      const kv = {
        ...base,
        runAtomic: async <T>(
          keys: readonly string[],
          fn: Parameters<NonNullable<typeof base.runAtomic<T>>>[1],
        ) => {
          const result = await base.runAtomic!(keys, fn);
          if (armed && keys.length === 4) {
            armed = false;
            if (revoke) candidate.setPermission('denied');
            else candidate.setDiskData(makeTestData(99));
          }
          return result;
        },
      };
      const store = createFinerraStore({
        kv,
        downloadTrigger: vi.fn(),
        host: {
          showOpenFilePicker: async () => [candidate.handle],
          showSaveFilePicker: async () => candidate.handle,
        },
      });
      await store.getState().hydrateStorage();
      await store.getState().openLocalFile();
      armed = true;
      await expect(
        store.getState().confirmPendingReplacement(),
      ).rejects.toThrow(/Editing is paused/);
      expect(store.getState().isDocumentOpen).toBe(false);
      expect(store.getState().isDirty).toBe(true);
      expect(store.getState().lastSyncedRaw).toBeNull();
      expect(store.getState().data.meta.revision).toBe(5);
      expect(await kv.get(RECOVERY_ARCHIVE_KEY)).toContainEqual(original);
      expect(
        (await kv.get<{ data: FinerraData }>(FALLBACK_WORKING_COPY_KEY))?.data
          .meta.revision,
      ).toBe(5);
      await expect(store.getState().setCurrency('USD')).rejects.toThrow(
        /paused/,
      );
      expect(candidate.getDiskData().meta.revision).toBe(revoke ? 5 : 99);
    });
});
