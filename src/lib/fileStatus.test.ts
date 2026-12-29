import { describe, expect, it } from 'vitest';
import { createFinerraStore } from '../store/useFinerraStore';
import { createEmptyFinanceData } from '../engine/schema';
import { createMemoryKvStore } from '../storage/kv';
import { markFallbackDirty } from '../storage/fallback';
import { savePersistedFileHandle } from '../storage/fileSystem';
import { deriveFileSaveStatus } from './fileStatus';
const base = {
  isSaving: false,
  diskWriteError: null,
  conflict: null,
  fileConnectionStatus: 'connected' as const,
  isDirty: false,
  hasUnpersistedEdits: false,
};
describe('truthful save status', () => {
  it('keeps an actually hydrated dirty linked copy pending after resume', async () => {
    const kv = createMemoryKvStore();
    const data = createEmptyFinanceData();
    let writes = 0;
    const handle = {
      kind: 'file' as const,
      name: 'existing.json',
      queryPermission: async () => 'granted' as const,
      getFile: async () => new File([JSON.stringify(data)], 'existing.json'),
      createWritable: async () => ({
        write: async () => {
          writes++;
        },
        close: async () => {},
      }),
    };
    await savePersistedFileHandle(handle, kv);
    await markFallbackDirty(data, { kv, fileName: 'existing.json' });
    const store = createFinerraStore({
      kv,
      legacyKv: createMemoryKvStore(),
      host: {
        showOpenFilePicker: async () => [handle],
        showSaveFilePicker: async () => handle,
      },
      tabStorage: null,
    });
    await store.getState().hydrateStorage();
    store.getState().resumeCurrentDocument();
    expect(store.getState().fileConnectionStatus).toBe('connected');
    expect(store.getState().isDirty).toBe(true);
    expect(store.getState().diskWriteError).toBe(null);
    expect(deriveFileSaveStatus(store.getState(), true)).toBe('browser');
    expect(writes).toBe(0);
  });
  it('labels a restored connected dirty browser copy as browser-saved, not disk-saved', () => {
    expect(deriveFileSaveStatus({ ...base, isDirty: true }, true)).toBe(
      'browser',
    );
  });
  it('cannot claim browser-saved when the restored dirty copy is volatile', () => {
    expect(deriveFileSaveStatus({ ...base, isDirty: true }, false)).toBe(
      'temporary',
    );
  });
  it('keeps a verified clean disk save truthful when browser persistence is unavailable', () => {
    expect(deriveFileSaveStatus(base, false)).toBe('disk');
  });
  it('requires persisted edits before claiming a clean disk save', () => {
    expect(
      deriveFileSaveStatus({ ...base, hasUnpersistedEdits: true }, true),
    ).toBe('temporary');
  });
  it('keeps saving, errors and permission loss distinct', () => {
    expect(deriveFileSaveStatus({ ...base, isSaving: true }, true)).toBe(
      'saving',
    );
    expect(
      deriveFileSaveStatus({ ...base, diskWriteError: 'failed' }, true),
    ).toBe('error');
    expect(
      deriveFileSaveStatus(
        { ...base, fileConnectionStatus: 'needs_permission' },
        true,
      ),
    ).toBe('reconnect');
  });
});
