import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { DEFAULT_CURRENCY, type CurrencyCode } from '../engine/currency';
import { todayISODate } from '../engine/dates';
import {
  createEmptyFinanceData,
  normalizeSnapshotNote,
  parseFinerraData,
  parseUntrustedFinerraJson,
} from '../engine/schema';
import { closeSelfDebtEarly, reopenSelfDebtItem } from '../engine/selfDebt';
import type {
  Account,
  FinerraData,
  InsightsRange,
  ISODate,
  LiquidityTier,
  SelfDebtItem,
  Snapshot,
} from '../engine/types';
import { upsertSnapshotsBulk } from '../engine/wealth';
import {
  DEFAULT_TIMESTAMP_JITTER_MS,
  inspectDiskForExternalUpdate,
  nextMeta,
  SyncConflictError,
  type ConflictReason,
  type FocusRefreshCheckResult,
  type MetaSnapshot,
} from '../storage/conflictGuard';
import {
  downloadFinerraJsonBackup,
  downloadSelfDebtCsv,
  downloadSnapshotsCsv,
  type BlobDownloadTrigger,
} from '../storage/csvExport';
import {
  clearFallbackWorkingCopy,
  clearPreservedIncompatibleCopy,
  exportFinerraJsonFallback,
  exportPreservedIncompatibleCopy,
  loadFallbackWorkingCopy,
  loadPreservedIncompatibleCopy,
  markFallbackDirty,
  markFallbackExported,
  readFinerraJsonFile,
  StaleWorkingCopyError,
  type PreservedIncompatibleCopy,
} from '../storage/fallback';
import {
  inspectLegacyWorkingCopy,
  migrateLegacyWorkingCopyVerified,
  type LegacyWorkingCopySummary,
} from '../storage/legacy';
import {
  DiskWriteVerificationError,
  FilePermissionError,
  clearPersistedFileHandle,
  DEFAULT_FINERRA_FILENAME,
  inspectPersistedHandleState,
  isFileSystemAccessSupported,
  loadPersistedFileHandleMeta,
  openDroppedFileHandle,
  pickExistingFinerraFile,
  pickSaveFinerraFile,
  readFinerraDataFromHandle,
  readFinerraDataIfPermitted,
  requestFileHandlePermission,
  savePersistedFileHandle,
  savePersistedFileHandleMeta,
  serializeFinerraData,
  writeFinerraDataWithConflictGuard,
  type DroppedJsonInput,
  type FileHandleLike,
  type FilePickerHost,
} from '../storage/fileSystem';
import {
  readStoredActiveTab,
  writeStoredActiveTab,
  type SessionStorageLike,
} from '../lib/session';
import {
  getDefaultKvStore,
  isPersistentKvAvailable,
  type KeyValueStore,
} from '../storage/kv';
import { getTranslations } from '../i18n';
import { useLanguageStore } from './useLanguageStore';

const toastText = () => getTranslations(useLanguageStore.getState().lang).toasts;

export type FinerraTab = 'overview' | 'wealth' | 'self_debt' | 'insights';
export type StorageMode = 'file_system' | 'fallback';
export type FileConnectionStatus = 'disconnected' | 'needs_permission' | 'connected';
export type RecentFileSource = 'file_handle' | 'fallback_copy';
export type ToastKind = 'success' | 'info' | 'warning' | 'error';

export interface RecentFileSummary {
  source: RecentFileSource;
  fileName: string;
  lastOpenedAt: string | null;
  isDirty: boolean;
}

export interface ToastItem {
  id: string;
  message: string;
  kind: ToastKind;
  durationMs: number;
  createdAt: number;
}

export interface ConflictState {
  reason: Exclude<ConflictReason, 'none'>;
  expectedMeta: MetaSnapshot;
  diskMeta: MetaSnapshot;
  diskData?: FinerraData;
  detectedAt: string;
}

export interface NewerDiskBannerState {
  isNewerOnDisk: boolean;
  reason: Exclude<ConflictReason, 'none'>;
  diskMeta: MetaSnapshot;
  detectedAt: string;
}

export interface CreateAccountInput {
  id?: string;
  name: string;
  tier: LiquidityTier;
  category?: string;
  maturityDate?: ISODate;
  initialBalance?: number;
  initialSnapshotDate?: ISODate;
}

export interface UpdateAccountInput {
  name?: string;
  tier?: LiquidityTier;
  category?: string | null;
  maturityDate?: ISODate | null;
}

export interface BulkBalanceUpdateEntry {
  accountId: string;
  balance: number;
  note?: string | null;
}

export interface UpdateSnapshotInput {
  date?: ISODate;
  balance?: number;
  note?: string | null;
}

export interface CreateSelfDebtInput {
  id?: string;
  name: string;
  category?: string;
  purchasePrice: number;
  boughtDate: ISODate;
  refreshDate: ISODate;
  note?: string;
}

export interface UpdateSelfDebtInput {
  name?: string;
  category?: string | null;
  purchasePrice?: number;
  boughtDate?: ISODate;
  refreshDate?: ISODate;
  note?: string | null;
}

export interface CandidateDocumentPreview {
  kind: 'file_handle' | 'fallback_import' | 'new_file';
  fileName: string;
  currency: CurrencyCode;
  accountCount: number;
  snapshotCount: number;
  selfDebtCount: number;
  revision: number;
  updatedAt: string;
  currentFileName: string;
  currentIsDirty: boolean;
  currentHasError: boolean;
}

export interface OpenDocumentOptions {
  confirmReplace?: boolean;
  allowOverwriteExisting?: boolean;
}

type StagedReplacement =
  | {
      kind: 'file_handle';
      handle: FileHandleLike;
      data: FinerraData;
      rawText: string;
      fileName: string;
      nowIso: string;
    }
  | {
      kind: 'fallback_import';
      data: FinerraData;
      rawText: string;
      fileName: string;
      nowIso: string;
    }
  | {
      kind: 'new_file';
      data: FinerraData;
      fileName: string;
      nowIso: string;
      handle?: FileHandleLike;
      rawText?: string;
    };

export interface FinerraStoreDeps {
  kv?: KeyValueStore;
  legacyKv?: KeyValueStore;
  host?: FilePickerHost;
  tabStorage?: SessionStorageLike | null;
  today?: () => ISODate;
  nowIso?: () => string;
  nowMs?: () => number;
  jitterToleranceMs?: number;
  downloadTrigger?: BlobDownloadTrigger;
}

export interface FinerraStoreState {
  // Persisted domain data
  data: FinerraData;
  isDocumentOpen: boolean;
  isSwitchingDocument: boolean;
  recentFile: RecentFileSummary | null;

  // Storage adapter state
  storageMode: StorageMode;
  fileConnectionStatus: FileConnectionStatus;
  fileHandle: FileHandleLike | null;
  fileName: string;
  lastSyncedMeta: MetaSnapshot | null;
  lastSyncedRaw: string | null;
  workingCopyVersion: number | null;
  workingCopyRaw: string | null;
  diskWriteError: string | null;
  isDirty: boolean;
  hasUnpersistedEdits: boolean;
  isSaving: boolean;
  isHydrated: boolean;

  // Conflict, replacement & recovery flags
  conflict: ConflictState | null;
  newerDiskFile: NewerDiskBannerState | null;
  bootNotice: string | null;
  preservedIncompatibleData: PreservedIncompatibleCopy | null;
  legacyRecoverableCopy: LegacyWorkingCopySummary | null;
  pendingReplacement: CandidateDocumentPreview | null;

  // UI session state (never bumps meta.revision or marks isDirty)
  activeTab: FinerraTab;
  insightsRange: InsightsRange;
  privacyBlur: boolean;
  toasts: ToastItem[];

  // UI actions
  setActiveTab: (tab: FinerraTab) => void;
  setInsightsRange: (range: InsightsRange) => void;
  togglePrivacyBlur: () => void;
  setPrivacyBlur: (blur: boolean) => void;
  pushToast: (message: string, kind?: ToastKind, durationMs?: number) => ToastItem;
  dismissToast: (toastId: string) => void;
  clearToasts: () => void;
  dismissBootNotice: () => void;
  exportPreservedIncompatibleData: () => {
    blob: Blob;
    filename: string;
    content: string;
  } | null;
  discardPreservedIncompatibleData: () => Promise<void>;
  importLegacyWorkingCopy: () => Promise<boolean>;
  exportLegacyWorkingCopy: () => {
    blob: Blob;
    filename: string;
    content: string;
  } | null;
  confirmPendingReplacement: () => Promise<boolean>;
  cancelPendingReplacement: () => void;

  // Storage & conflict actions
  hydrateStorage: () => Promise<void>;
  continueWithRecentFile: () => Promise<boolean>;
  openLocalFile: (options?: OpenDocumentOptions) => Promise<boolean>;
  openDroppedFile: (
    input: DroppedJsonInput,
    options?: OpenDocumentOptions,
  ) => Promise<boolean>;
  createNewFile: (
    suggestedName?: string,
    currency?: CurrencyCode,
    options?: OpenDocumentOptions,
  ) => Promise<boolean>;
  saveAsNewLocalFile: (
    suggestedName?: string,
    options?: { allowOverwriteExisting?: boolean },
  ) => Promise<boolean>;
  setCurrency: (currency: CurrencyCode) => Promise<void>;
  regrantFilePermission: () => Promise<boolean>;
  resumeCurrentDocument: () => void;
  retryDiskSave: () => Promise<boolean>;
  closeActiveDocument: () => void;
  disconnectLocalFile: () => Promise<void>;
  importFallbackJson: (
    input:
      | string
      | (Pick<File, 'text' | 'name'> & {
          size?: number;
          arrayBuffer?: () => Promise<ArrayBuffer>;
        }),
    options?: OpenDocumentOptions,
  ) => Promise<boolean>;
  exportFallbackJson: (filename?: string) => Promise<{ blob: Blob; filename: string }>;
  quickSave: () => Promise<boolean>;
  checkDiskOnWindowFocus: () => Promise<FocusRefreshCheckResult>;
  dismissNewerDiskBanner: () => void;
  reloadFromDisk: () => Promise<void>;
  overwriteDiskWithLocal: () => Promise<void>;
  downloadConflictLocalBackup: (filename?: string) => {
    blob: Blob;
    filename: string;
    content: string;
  };
  exportJsonBackup: (filename?: string) => { blob: Blob; filename: string; content: string };
  exportSnapshotsCsv: (filename?: string) => { blob: Blob; filename: string; content: string };
  exportSelfDebtCsv: (filename?: string) => { blob: Blob; filename: string; content: string };

  // Pure domain CRUD actions
  createAccount: (input: CreateAccountInput) => Promise<Account>;
  updateAccount: (accountId: string, patch: UpdateAccountInput) => Promise<Account>;
  deleteAccount: (accountId: string) => Promise<void>;
  bulkUpdateBalances: (
    entries: readonly BulkBalanceUpdateEntry[],
    date?: ISODate,
  ) => Promise<Snapshot[]>;
  updateSnapshot: (snapshotId: string, patch: UpdateSnapshotInput) => Promise<Snapshot>;
  deleteSnapshot: (snapshotId: string) => Promise<void>;
  createSelfDebtItem: (input: CreateSelfDebtInput) => Promise<SelfDebtItem>;
  updateSelfDebtItem: (
    itemId: string,
    patch: UpdateSelfDebtInput,
  ) => Promise<SelfDebtItem>;
  closeSelfDebtItemEarly: (
    itemId: string,
    closedEarlyDate?: ISODate,
    resalePrice?: number,
  ) => Promise<SelfDebtItem>;
  reopenSelfDebt: (itemId: string) => Promise<SelfDebtItem>;
  deleteSelfDebtItem: (itemId: string) => Promise<void>;
}

function generateId(prefix: string, nowMs: number): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${nowMs.toString(36)}-${random}`;
}

function toMetaSnapshot(data: FinerraData): MetaSnapshot {
  return {
    revision: data.meta.revision,
    updatedAt: data.meta.updatedAt,
  };
}

function applyOptionalStringPatch(
  target: Record<string, unknown>,
  key: string,
  value: string | null | undefined,
): void {
  if (value === undefined) return;
  if (value === null || value === '') {
    delete target[key];
  } else {
    target[key] = value;
  }
}

/**
 * Determines whether an automatic deployment reload (`vite:preloadError`) is safe
 * without losing unpersisted edits or interrupting an active write/conflict state.
 */
export function canSafelyReloadForDeployment(
  state: Pick<
    FinerraStoreState,
    'isSaving' | 'isDirty' | 'hasUnpersistedEdits' | 'conflict' | 'diskWriteError'
  >,
  persistentKv: boolean = isPersistentKvAvailable(),
): boolean {
  if (
    state.isSaving ||
    state.hasUnpersistedEdits ||
    state.conflict !== null ||
    state.diskWriteError !== null
  ) {
    return false;
  }
  if (state.isDirty && !persistentKv) {
    return false;
  }
  return true;
}

export function createFinerraStore(
  deps: FinerraStoreDeps = {},
): UseBoundStore<StoreApi<FinerraStoreState>> {
  const resolveKv = () => deps.kv ?? getDefaultKvStore();
  const resolveToday = () => (deps.today ?? todayISODate)();
  const resolveNowIso = () => (deps.nowIso ?? (() => new Date().toISOString()))();
  const resolveNowMs = () => (deps.nowMs ?? (() => Date.now()))();
  const jitterToleranceMs = deps.jitterToleranceMs ?? DEFAULT_TIMESTAMP_JITTER_MS;
  const resolveStorageMode = (): StorageMode =>
    isFileSystemAccessSupported(deps.host) ? 'file_system' : 'fallback';

  let toastSeq = 0;
  let persistChain: Promise<void> = Promise.resolve();
  let sessionEpoch = 0;
  let latestMutationSeq = 0;
  let stagedReplacement: StagedReplacement | null = null;

  function enqueuePersist<T>(task: () => Promise<T>): Promise<T> {
    const run = persistChain.then(task, task);
    persistChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  function needsReplaceConfirmation(state: FinerraStoreState): boolean {
    const hasActiveContext = state.isDocumentOpen || state.isSwitchingDocument;
    if (!hasActiveContext) return false;
    return state.isDirty || state.diskWriteError !== null || state.conflict !== null;
  }

  function buildCandidatePreview(
    staged: StagedReplacement,
    state: FinerraStoreState,
  ): CandidateDocumentPreview {
    return {
      kind: staged.kind,
      fileName: staged.fileName,
      currency: staged.data.meta.currency ?? DEFAULT_CURRENCY,
      accountCount: staged.data.accounts.length,
      snapshotCount: staged.data.snapshots.length,
      selfDebtCount: staged.data.selfDebtItems.length,
      revision: staged.data.meta.revision,
      updatedAt: staged.data.meta.updatedAt,
      currentFileName: state.fileName,
      currentIsDirty: state.isDirty,
      currentHasError: state.diskWriteError !== null || state.conflict !== null,
    };
  }

  const initialData = createEmptyFinanceData(resolveNowIso());

  return create<FinerraStoreState>((set, get) => {
    async function preserveCurrentCopyBeforeReplace(state: FinerraStoreState): Promise<void> {
      if (!state.isDirty && state.diskWriteError === null && state.conflict === null) {
        return;
      }
      await markFallbackDirty(state.data, {
        fileName: state.fileName,
        lastExportedMeta: state.lastSyncedMeta,
        nowIso: resolveNowIso(),
        force: true,
        allowRevisionReset: true,
        previousReason: 'replace_backup',
        kv: resolveKv(),
      }).catch(() => {});
    }

    async function applyStagedReplacement(staged: StagedReplacement): Promise<boolean> {
      const kv = resolveKv();
      const prevState = get();
      await preserveCurrentCopyBeforeReplace(prevState);
      sessionEpoch += 1;
      latestMutationSeq = 0;

      if (staged.kind === 'file_handle') {
        await savePersistedFileHandle(staged.handle, kv);
        await savePersistedFileHandleMeta(
          { fileName: staged.fileName, lastOpenedAt: staged.nowIso },
          kv,
        );
        await clearFallbackWorkingCopy(kv).catch(() => {});
        writeStoredActiveTab('overview', deps.tabStorage);
        set({
          storageMode: 'file_system',
          fileConnectionStatus: 'connected',
          fileHandle: staged.handle,
          fileName: staged.fileName,
          data: staged.data,
          lastSyncedMeta: toMetaSnapshot(staged.data),
          lastSyncedRaw: staged.rawText,
          workingCopyVersion: null,
          workingCopyRaw: null,
          diskWriteError: null,
          isDirty: false,
          hasUnpersistedEdits: false,
          conflict: null,
          newerDiskFile: null,
          bootNotice: null,
          legacyRecoverableCopy: null,
          pendingReplacement: null,
          recentFile: {
            source: 'file_handle',
            fileName: staged.fileName,
            lastOpenedAt: staged.nowIso,
            isDirty: false,
          },
          isDocumentOpen: true,
          isSwitchingDocument: false,
          activeTab: 'overview',
        });
        get().pushToast(toastText().connectedFile(staged.fileName), 'success');
        return true;
      }

      if (staged.kind === 'new_file' && staged.handle && staged.rawText !== undefined) {
        await savePersistedFileHandle(staged.handle, kv);
        await savePersistedFileHandleMeta(
          { fileName: staged.fileName, lastOpenedAt: staged.nowIso },
          kv,
        );
        await clearFallbackWorkingCopy(kv).catch(() => {});
        writeStoredActiveTab('overview', deps.tabStorage);
        set({
          storageMode: 'file_system',
          fileConnectionStatus: 'connected',
          fileHandle: staged.handle,
          fileName: staged.fileName,
          data: staged.data,
          lastSyncedMeta: toMetaSnapshot(staged.data),
          lastSyncedRaw: staged.rawText,
          workingCopyVersion: null,
          workingCopyRaw: null,
          diskWriteError: null,
          isDirty: false,
          hasUnpersistedEdits: false,
          conflict: null,
          newerDiskFile: null,
          bootNotice: null,
          legacyRecoverableCopy: null,
          pendingReplacement: null,
          recentFile: {
            source: 'file_handle',
            fileName: staged.fileName,
            lastOpenedAt: staged.nowIso,
            isDirty: false,
          },
          isDocumentOpen: true,
          isSwitchingDocument: false,
          activeTab: 'overview',
        });
        get().pushToast(toastText().createdFile(staged.fileName), 'success');
        return true;
      }

      await clearPersistedFileHandle(kv).catch(() => {});
      const isNew = staged.kind === 'new_file';
      const workingCopy = isNew
        ? await markFallbackDirty(staged.data, {
            fileName: staged.fileName,
            lastExportedMeta: null,
            nowIso: staged.nowIso,
            force: true,
            allowRevisionReset: true,
            previousReason: 'create_new_replace',
            kv,
          })
        : await markFallbackExported(staged.data, {
            fileName: staged.fileName,
            nowIso: staged.nowIso,
            force: true,
            allowRevisionReset: true,
            previousReason: 'import_replace',
            kv,
          });

      writeStoredActiveTab('overview', deps.tabStorage);
      set({
        fileConnectionStatus: 'disconnected',
        fileHandle: null,
        data: workingCopy.data,
        fileName: workingCopy.fileName,
        lastSyncedMeta: isNew ? null : workingCopy.lastExportedMeta,
        lastSyncedRaw: null,
        workingCopyVersion: workingCopy.copyVersion ?? null,
        workingCopyRaw: workingCopy.rawText ?? null,
        diskWriteError: null,
        isDirty: isNew,
        hasUnpersistedEdits: isNew ? !(deps.kv ? true : isPersistentKvAvailable()) : false,
        conflict: null,
        newerDiskFile: null,
        bootNotice: null,
        legacyRecoverableCopy: null,
        pendingReplacement: null,
        recentFile: {
          source: 'fallback_copy',
          fileName: workingCopy.fileName,
          lastOpenedAt: workingCopy.lastSavedAt,
          isDirty: isNew,
        },
        isDocumentOpen: true,
        isSwitchingDocument: false,
        activeTab: 'overview',
      });
      get().pushToast(
        isNew
          ? toastText().createdFallbackFile(workingCopy.fileName)
          : toastText().importedFile(workingCopy.fileName),
        isNew ? 'info' : 'success',
      );
      return true;
    }

    async function commitMutation<T>(
      buildNext: (current: FinerraData) => { nextData: FinerraData; result: T },
    ): Promise<T> {
      const capturedEpoch = sessionEpoch;
      const seq = (latestMutationSeq += 1);
      return enqueuePersist(async () => {
        const state = get();
        if (capturedEpoch !== sessionEpoch) {
          throw new StaleWorkingCopyError({
            message: 'Document changed before save completed; stale write aborted.',
            expectedVersion: state.workingCopyVersion,
            actualVersion: state.workingCopyVersion,
            expectedRaw: state.workingCopyRaw,
            actualRaw: state.workingCopyRaw,
            currentRecord: null,
          });
        }

        const { nextData: rawNext, result } = buildNext(state.data);

        const stampedData = parseFinerraData({
          ...rawNext,
          meta: nextMeta(rawNext.meta, resolveNowIso()),
        });

        const shouldWriteToFile =
          state.storageMode === 'file_system' &&
          state.fileConnectionStatus === 'connected' &&
          state.fileHandle !== null;

        if (shouldWriteToFile && state.fileHandle) {
          set({ isSaving: true });
          try {
            const writeResult = await writeFinerraDataWithConflictGuard({
              handle: state.fileHandle,
              data: stampedData,
              expectedMeta: state.lastSyncedMeta,
              expectedRaw: state.lastSyncedRaw,
              requestPermission: false,
              jitterToleranceMs,
            });
            if (capturedEpoch !== sessionEpoch || seq < latestMutationSeq) {
              return result;
            }
            set({
              data: writeResult.data,
              lastSyncedMeta: toMetaSnapshot(writeResult.data),
              lastSyncedRaw: writeResult.rawText,
              workingCopyVersion: null,
              workingCopyRaw: null,
              diskWriteError: null,
              isDirty: false,
              hasUnpersistedEdits: false,
              isSaving: false,
              conflict: null,
              newerDiskFile: null,
            });
            await clearFallbackWorkingCopy(resolveKv()).catch(() => {});
            return result;
          } catch (err) {
            if (capturedEpoch !== sessionEpoch) {
              throw err;
            }
            set({ isSaving: false });
            let persisted = false;
            let savedCopyVersion: number | null = state.workingCopyVersion;
            let savedCopyRaw: string | null = state.workingCopyRaw;
            try {
              const saved = await markFallbackDirty(stampedData, {
                fileName: state.fileName,
                lastExportedMeta: state.lastSyncedMeta,
                nowIso: resolveNowIso(),
                force: true,
                previousReason: 'disk_failure_backup',
                kv: resolveKv(),
              });
              savedCopyVersion = saved.copyVersion ?? null;
              savedCopyRaw = saved.rawText ?? null;
              persisted = deps.kv ? true : isPersistentKvAvailable();
            } catch {
              persisted = false;
            }

            if (err instanceof SyncConflictError) {
              set({
                data: stampedData,
                workingCopyVersion: savedCopyVersion,
                workingCopyRaw: savedCopyRaw,
                isDirty: true,
                hasUnpersistedEdits: !persisted,
                diskWriteError: null,
                conflict: {
                  reason: err.reason,
                  expectedMeta: err.expectedMeta,
                  diskMeta: err.diskMeta,
                  diskData: err.diskData,
                  detectedAt: resolveNowIso(),
                },
                newerDiskFile: null,
              });
              get().pushToast(toastText().conflictDetected, 'warning');
              throw err;
            }

            const errMessage =
              err instanceof DiskWriteVerificationError ||
              err instanceof FilePermissionError ||
              err instanceof Error
                ? err.message
                : 'Could not save to disk.';

            if (err instanceof FilePermissionError) {
              set({
                data: stampedData,
                workingCopyVersion: savedCopyVersion,
                workingCopyRaw: savedCopyRaw,
                fileConnectionStatus: 'needs_permission',
                isDirty: true,
                hasUnpersistedEdits: !persisted,
                diskWriteError: errMessage,
              });
              get().pushToast(toastText().permissionDenied, 'warning');
              throw err;
            }

            set({
              data: stampedData,
              workingCopyVersion: savedCopyVersion,
              workingCopyRaw: savedCopyRaw,
              isDirty: true,
              hasUnpersistedEdits: !persisted,
              diskWriteError: errMessage,
            });
            get().pushToast(errMessage, 'error');
            throw err;
          }
        }

        // Fallback mode or disconnected local mode: atomic working-copy commit with stale-tab check
        const savedAt = resolveNowIso();
        set({ isSaving: true });
        try {
          const workingCopy = await markFallbackDirty(stampedData, {
            fileName: state.fileName,
            lastExportedMeta: state.lastSyncedMeta,
            nowIso: savedAt,
            expectedVersion: state.workingCopyVersion,
            expectedRaw: state.workingCopyRaw,
            previousReason: 'edit',
            kv: resolveKv(),
          });
          if (capturedEpoch !== sessionEpoch || seq < latestMutationSeq) {
            return result;
          }
          set({
            data: workingCopy.data,
            workingCopyVersion: workingCopy.copyVersion ?? null,
            workingCopyRaw: workingCopy.rawText ?? null,
            isDirty: true,
            hasUnpersistedEdits: !(deps.kv ? true : isPersistentKvAvailable()),
            isSaving: false,
            conflict: null,
            recentFile: {
              source: 'fallback_copy',
              fileName: state.fileName,
              lastOpenedAt: savedAt,
              isDirty: true,
            },
          });
          return result;
        } catch (err) {
          if (capturedEpoch !== sessionEpoch) {
            throw err;
          }
          if (err instanceof StaleWorkingCopyError) {
            const diskMeta: MetaSnapshot = err.currentRecord
              ? toMetaSnapshot(err.currentRecord.data)
              : { revision: -1, updatedAt: '' };
            set({
              data: stampedData,
              isDirty: true,
              hasUnpersistedEdits: true,
              isSaving: false,
              conflict: {
                reason: 'stale_tab',
                expectedMeta: state.data.meta,
                diskMeta,
                diskData: err.currentRecord?.data,
                detectedAt: resolveNowIso(),
              },
            });
            get().pushToast(toastText().conflictDetected, 'warning');
            throw err;
          }
          set({
            isDirty: true,
            hasUnpersistedEdits: true,
            isSaving: false,
          });
          throw err;
        }
      });
    }

    return {
      data: initialData,
      isDocumentOpen: false,
      isSwitchingDocument: false,
      recentFile: null,

      storageMode: resolveStorageMode(),
      fileConnectionStatus: 'disconnected',
      fileHandle: null,
      fileName: DEFAULT_FINERRA_FILENAME,
      lastSyncedMeta: null,
      lastSyncedRaw: null,
      workingCopyVersion: null,
      workingCopyRaw: null,
      diskWriteError: null,
      isDirty: false,
      hasUnpersistedEdits: false,
      isSaving: false,
      isHydrated: false,

      conflict: null,
      newerDiskFile: null,
      bootNotice: null,
      preservedIncompatibleData: null,
      legacyRecoverableCopy: null,
      pendingReplacement: null,

      activeTab: 'overview',
      insightsRange: '6M',
      privacyBlur: false,
      toasts: [],

      // --- UI Actions ---
      setActiveTab: (activeTab) => {
        writeStoredActiveTab(activeTab, deps.tabStorage);
        set({ activeTab });
      },
      setInsightsRange: (insightsRange) => set({ insightsRange }),
      togglePrivacyBlur: () => set((s) => ({ privacyBlur: !s.privacyBlur })),
      setPrivacyBlur: (privacyBlur) => set({ privacyBlur }),

      pushToast: (message, kind = 'info', durationMs = 2_500) => {
        toastSeq += 1;
        const item: ToastItem = {
          id: `toast-${resolveNowMs()}-${toastSeq}`,
          message,
          kind,
          durationMs,
          createdAt: resolveNowMs(),
        };
        set((s) => ({ toasts: [...s.toasts, item] }));
        return item;
      },

      dismissToast: (toastId) =>
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== toastId) })),

      clearToasts: () => set({ toasts: [] }),
      dismissBootNotice: () => set({ bootNotice: null }),

      exportPreservedIncompatibleData: () => {
        const preserved = get().preservedIncompatibleData;
        if (!preserved) {
          return null;
        }
        const exported = exportPreservedIncompatibleCopy(preserved, {
          downloadTrigger: deps.downloadTrigger,
        });
        get().pushToast(toastText().exportedPreservedData, 'success');
        return exported;
      },

      discardPreservedIncompatibleData: async () => {
        await clearPreservedIncompatibleCopy(resolveKv()).catch(() => {});
        set({ preservedIncompatibleData: null });
      },

      importLegacyWorkingCopy: async () => {
        const legacy = get().legacyRecoverableCopy;
        if (!legacy) {
          return false;
        }
        const kv = resolveKv();
        const committed = await migrateLegacyWorkingCopyVerified({
          legacy,
          targetKv: kv,
          nowIso: resolveNowIso(),
        });
        sessionEpoch += 1;
        latestMutationSeq = 0;
        const restoredTab = readStoredActiveTab(deps.tabStorage);
        set({
          fileConnectionStatus: 'disconnected',
          fileHandle: null,
          fileName: committed.fileName,
          data: committed.data,
          lastSyncedMeta: null,
          lastSyncedRaw: null,
          workingCopyVersion: committed.copyVersion ?? null,
          workingCopyRaw: committed.rawText ?? null,
          diskWriteError: null,
          isDirty: true,
          hasUnpersistedEdits: !(deps.kv ? true : isPersistentKvAvailable()),
          conflict: null,
          newerDiskFile: null,
          bootNotice: null,
          legacyRecoverableCopy: null,
          pendingReplacement: null,
          recentFile: {
            source: 'fallback_copy',
            fileName: committed.fileName,
            lastOpenedAt: committed.lastSavedAt,
            isDirty: true,
          },
          isDocumentOpen: true,
          isSwitchingDocument: false,
          activeTab: restoredTab,
        });
        get().pushToast(toastText().importedFile(committed.fileName), 'success');
        return true;
      },

      exportLegacyWorkingCopy: () => {
        const legacy = get().legacyRecoverableCopy;
        if (!legacy) {
          return null;
        }
        const dateStamp = resolveToday();
        const result = downloadFinerraJsonBackup(legacy.data, {
          filename: `legacy-${legacy.fileName || DEFAULT_FINERRA_FILENAME}`,
          asOfDate: dateStamp,
          downloadTrigger: deps.downloadTrigger,
        });
        get().pushToast(toastText().exportedFile(result.filename), 'success');
        return result;
      },

      confirmPendingReplacement: async () => {
        const staged = stagedReplacement;
        if (!staged) {
          set({ pendingReplacement: null });
          return false;
        }
        stagedReplacement = null;
        return applyStagedReplacement(staged);
      },

      cancelPendingReplacement: () => {
        stagedReplacement = null;
        set({ pendingReplacement: null });
      },

      // --- Storage & Conflict Actions ---
      hydrateStorage: async () => {
        const kv = resolveKv();
        const mode = resolveStorageMode();
        const restoredTab = readStoredActiveTab(deps.tabStorage);
        let hadCorruptedCache = false;
        const onCorrupted = () => {
          hadCorruptedCache = true;
        };
        const getCorruptedNotice = () =>
          getTranslations(useLanguageStore.getState().lang).gate.corruptedCacheNotice;

        try {
          const fallback = await loadFallbackWorkingCopy(kv, { onCorrupted });
          const preservedIncompatibleData = await loadPreservedIncompatibleCopy(kv);
          const hasRecoveryIssue =
            hadCorruptedCache || preservedIncompatibleData !== null;
          const bootNotice = hasRecoveryIssue ? getCorruptedNotice() : null;

          if (mode === 'file_system') {
            const inspection = await inspectPersistedHandleState(kv, { onCorrupted });
            const nextHasRecoveryIssue =
              hadCorruptedCache || preservedIncompatibleData !== null;
            const nextBootNotice = nextHasRecoveryIssue ? getCorruptedNotice() : null;

            if (inspection.status === 'ready' || inspection.status === 'needs_permission') {
              const handleMeta = await loadPersistedFileHandleMeta(kv).catch(() => null);
              const resolvedName =
                inspection.handle.name || handleMeta?.fileName || DEFAULT_FINERRA_FILENAME;
              const hasDirtyFallback = fallback?.isDirty === true;

              // Never mask pending dirty browser edits behind a persisted file handle.
              if (hasDirtyFallback && fallback) {
                set({
                  storageMode: 'file_system',
                  fileConnectionStatus:
                    inspection.status === 'ready' ? 'connected' : 'needs_permission',
                  fileHandle: inspection.handle,
                  fileName: fallback.fileName,
                  data: fallback.data,
                  lastSyncedMeta: fallback.lastExportedMeta,
                  lastSyncedRaw: null,
                  workingCopyVersion: fallback.copyVersion ?? null,
                  workingCopyRaw: fallback.rawText ?? null,
                  diskWriteError: null,
                  isDirty: true,
                  hasUnpersistedEdits: false,
                  conflict: null,
                  newerDiskFile: null,
                  bootNotice: nextBootNotice,
                  preservedIncompatibleData,
                  legacyRecoverableCopy: null,
                  recentFile: {
                    source: 'fallback_copy',
                    fileName: fallback.fileName,
                    lastOpenedAt: fallback.lastSavedAt,
                    isDirty: true,
                  },
                  isDocumentOpen: false,
                  isSwitchingDocument: false,
                  activeTab: restoredTab,
                  isHydrated: true,
                });
                return;
              }

              // If recovery/corruption exists, stay on ConnectionGate to let user review.
              if (nextHasRecoveryIssue) {
                set({
                  storageMode: 'file_system',
                  fileConnectionStatus:
                    inspection.status === 'ready' ? 'connected' : 'needs_permission',
                  fileHandle: inspection.handle,
                  fileName: resolvedName,
                  data: createEmptyFinanceData(resolveNowIso()),
                  lastSyncedMeta: null,
                  lastSyncedRaw: null,
                  diskWriteError: null,
                  isDirty: false,
                  hasUnpersistedEdits: false,
                  conflict: null,
                  newerDiskFile: null,
                  bootNotice: nextBootNotice,
                  preservedIncompatibleData,
                  recentFile: {
                    source: 'file_handle',
                    fileName: resolvedName,
                    lastOpenedAt: handleMeta?.lastOpenedAt ?? null,
                    isDirty: false,
                  },
                  isDocumentOpen: false,
                  isSwitchingDocument: false,
                  activeTab: restoredTab,
                  isHydrated: true,
                });
                return;
              }

              // Safe auto-resume when read/write permission is already granted (zero writes).
              if (inspection.status === 'ready') {
                try {
                  const readResult = await readFinerraDataFromHandle(inspection.handle);
                  set({
                    storageMode: 'file_system',
                    fileConnectionStatus: 'connected',
                    fileHandle: inspection.handle,
                    fileName: readResult.fileName,
                    data: readResult.data,
                    lastSyncedMeta: toMetaSnapshot(readResult.data),
                    lastSyncedRaw: readResult.rawText,
                    diskWriteError: null,
                    isDirty: false,
                    hasUnpersistedEdits: false,
                    conflict: null,
                    newerDiskFile: null,
                    bootNotice: null,
                    preservedIncompatibleData: null,
                    recentFile: {
                      source: 'file_handle',
                      fileName: readResult.fileName,
                      lastOpenedAt: handleMeta?.lastOpenedAt ?? null,
                      isDirty: false,
                    },
                    isDocumentOpen: true,
                    isSwitchingDocument: false,
                    activeTab: restoredTab,
                    isHydrated: true,
                  });
                  return;
                } catch (err) {
                  set({
                    storageMode: 'file_system',
                    fileConnectionStatus: 'needs_permission',
                    fileHandle: inspection.handle,
                    fileName: resolvedName,
                    data: createEmptyFinanceData(resolveNowIso()),
                    lastSyncedMeta: null,
                    lastSyncedRaw: null,
                    diskWriteError: null,
                    isDirty: false,
                    hasUnpersistedEdits: false,
                    conflict: null,
                    newerDiskFile: null,
                    bootNotice:
                      err instanceof Error && err.message
                        ? err.message
                        : getCorruptedNotice(),
                    preservedIncompatibleData: null,
                    recentFile: {
                      source: 'file_handle',
                      fileName: resolvedName,
                      lastOpenedAt: handleMeta?.lastOpenedAt ?? null,
                      isDirty: false,
                    },
                    isDocumentOpen: false,
                    isSwitchingDocument: false,
                    activeTab: restoredTab,
                    isHydrated: true,
                  });
                  return;
                }
              }

              // Permission prompt/denied requires an explicit user gesture on ConnectionGate.
              set({
                storageMode: 'file_system',
                fileConnectionStatus: 'needs_permission',
                fileHandle: inspection.handle,
                fileName: resolvedName,
                data: createEmptyFinanceData(resolveNowIso()),
                lastSyncedMeta: null,
                lastSyncedRaw: null,
                diskWriteError: null,
                isDirty: false,
                hasUnpersistedEdits: false,
                conflict: null,
                newerDiskFile: null,
                bootNotice: nextBootNotice,
                preservedIncompatibleData,
                recentFile: {
                  source: 'file_handle',
                  fileName: resolvedName,
                  lastOpenedAt: handleMeta?.lastOpenedAt ?? null,
                  isDirty: false,
                },
                isDocumentOpen: false,
                isSwitchingDocument: false,
                activeTab: restoredTab,
                isHydrated: true,
              });
              return;
            }
          }

          if (fallback) {
            set({
              storageMode: mode,
              fileConnectionStatus: 'disconnected',
              fileHandle: null,
              fileName: fallback.fileName,
              data: fallback.data,
              lastSyncedMeta: fallback.lastExportedMeta,
              lastSyncedRaw: null,
              workingCopyVersion: fallback.copyVersion ?? null,
              workingCopyRaw: fallback.rawText ?? null,
              diskWriteError: null,
              isDirty: fallback.isDirty,
              hasUnpersistedEdits: false,
              conflict: null,
              newerDiskFile: null,
              bootNotice,
              preservedIncompatibleData,
              legacyRecoverableCopy: null,
              recentFile: {
                source: 'fallback_copy',
                fileName: fallback.fileName,
                lastOpenedAt: fallback.lastSavedAt,
                isDirty: fallback.isDirty,
              },
              isDocumentOpen: !hasRecoveryIssue,
              isSwitchingDocument: false,
              activeTab: restoredTab,
              isHydrated: true,
            });
            return;
          }

          const legacyRecoverableCopy = await inspectLegacyWorkingCopy({
            legacyKv: deps.legacyKv,
          }).catch(() => null);

          set({
            storageMode: mode,
            fileConnectionStatus: 'disconnected',
            fileHandle: null,
            fileName: DEFAULT_FINERRA_FILENAME,
            data: createEmptyFinanceData(resolveNowIso()),
            lastSyncedMeta: null,
            lastSyncedRaw: null,
            workingCopyVersion: null,
            workingCopyRaw: null,
            diskWriteError: null,
            isDirty: false,
            hasUnpersistedEdits: false,
            conflict: null,
            newerDiskFile: null,
            bootNotice:
              hadCorruptedCache || preservedIncompatibleData !== null
                ? getCorruptedNotice()
                : null,
            preservedIncompatibleData,
            legacyRecoverableCopy,
            recentFile: null,
            isDocumentOpen: false,
            isSwitchingDocument: false,
            activeTab: restoredTab,
            isHydrated: true,
          });
        } catch {
          const preservedIncompatibleData = await loadPreservedIncompatibleCopy(kv).catch(
            () => null,
          );
          set({
            storageMode: mode,
            fileConnectionStatus: 'disconnected',
            fileHandle: null,
            fileName: DEFAULT_FINERRA_FILENAME,
            data: createEmptyFinanceData(resolveNowIso()),
            lastSyncedMeta: null,
            lastSyncedRaw: null,
            diskWriteError: null,
            isDirty: false,
            hasUnpersistedEdits: false,
            conflict: null,
            newerDiskFile: null,
            bootNotice: getCorruptedNotice(),
            preservedIncompatibleData,
            recentFile: null,
            isDocumentOpen: false,
            isSwitchingDocument: false,
            activeTab: restoredTab,
            isHydrated: true,
          });
        }
      },

      continueWithRecentFile: async () => {
        const recent = get().recentFile;
        if (!recent) {
          return false;
        }

        if (recent.source === 'file_handle') {
          return get().regrantFilePermission();
        }

        const fallback = await loadFallbackWorkingCopy(resolveKv());
        if (!fallback) {
          set({ recentFile: null });
          throw new Error('Saved browser working copy was not found.');
        }

        const restoredTab = readStoredActiveTab(deps.tabStorage);
        set({
          fileConnectionStatus: 'disconnected',
          fileHandle: null,
          fileName: fallback.fileName,
          data: fallback.data,
          lastSyncedMeta: fallback.lastExportedMeta,
          lastSyncedRaw: null,
          workingCopyVersion: fallback.copyVersion ?? null,
          workingCopyRaw: fallback.rawText ?? null,
          diskWriteError: null,
          isDirty: fallback.isDirty,
          hasUnpersistedEdits: false,
          conflict: null,
          newerDiskFile: null,
          bootNotice: null,
          recentFile: {
            source: 'fallback_copy',
            fileName: fallback.fileName,
            lastOpenedAt: fallback.lastSavedAt,
            isDirty: fallback.isDirty,
          },
          isDocumentOpen: true,
          isSwitchingDocument: false,
          activeTab: restoredTab,
        });
        get().pushToast(toastText().openedFile(fallback.fileName), 'success');
        return true;
      },

      openLocalFile: async (options) => {
        const kv = resolveKv();
        const picked = await pickExistingFinerraFile({
          host: deps.host,
          kv,
          persistHandle: false,
        });
        if (!picked) {
          return false;
        }

        const staged: StagedReplacement = {
          kind: 'file_handle',
          handle: picked.handle,
          data: picked.data,
          rawText: picked.rawText,
          fileName: picked.fileName,
          nowIso: resolveNowIso(),
        };

        if (needsReplaceConfirmation(get()) && !options?.confirmReplace) {
          stagedReplacement = staged;
          set({ pendingReplacement: buildCandidatePreview(staged, get()) });
          return false;
        }

        return applyStagedReplacement(staged);
      },

      openDroppedFile: async (input, options) => {
        const kv = resolveKv();
        const nowIso = resolveNowIso();

        if (input.kind === 'handle') {
          const result = await openDroppedFileHandle(input.handle, {
            kv,
            nowIso,
            persistHandle: false,
          });
          if (result.mode === 'file_system') {
            const staged: StagedReplacement = {
              kind: 'file_handle',
              handle: result.handle,
              data: result.data,
              rawText: result.rawText,
              fileName: result.fileName,
              nowIso,
            };
            if (needsReplaceConfirmation(get()) && !options?.confirmReplace) {
              stagedReplacement = staged;
              set({ pendingReplacement: buildCandidatePreview(staged, get()) });
              return false;
            }
            return applyStagedReplacement(staged);
          }

          return get().importFallbackJson(result.file, options);
        }

        return get().importFallbackJson(input.file, options);
      },

      createNewFile: async (
        suggestedName = DEFAULT_FINERRA_FILENAME,
        currency: CurrencyCode = DEFAULT_CURRENCY,
        options,
      ) => {
        const kv = resolveKv();
        const nowIso = resolveNowIso();
        const emptyData = createEmptyFinanceData(nowIso, currency);

        if (get().storageMode === 'file_system') {
          const picked = await pickSaveFinerraFile(emptyData, {
            host: deps.host,
            kv,
            suggestedName,
            requireEmpty: true,
            allowOverwriteExisting: options?.allowOverwriteExisting,
            persistHandle: false,
          });
          if (!picked) {
            return false;
          }

          const staged: StagedReplacement = {
            kind: 'new_file',
            handle: picked.handle,
            data: picked.data,
            rawText: picked.rawText,
            fileName: picked.fileName,
            nowIso,
          };
          if (needsReplaceConfirmation(get()) && !options?.confirmReplace) {
            stagedReplacement = staged;
            set({ pendingReplacement: buildCandidatePreview(staged, get()) });
            return false;
          }
          return applyStagedReplacement(staged);
        }

        const staged: StagedReplacement = {
          kind: 'new_file',
          data: emptyData,
          fileName: suggestedName,
          nowIso,
        };
        if (needsReplaceConfirmation(get()) && !options?.confirmReplace) {
          stagedReplacement = staged;
          set({ pendingReplacement: buildCandidatePreview(staged, get()) });
          return false;
        }
        return applyStagedReplacement(staged);
      },

      saveAsNewLocalFile: async (
        suggestedName = DEFAULT_FINERRA_FILENAME,
        options,
      ) => {
        const kv = resolveKv();
        const currentData = parseFinerraData(get().data);
        const picked = await pickSaveFinerraFile(currentData, {
          host: deps.host,
          kv,
          suggestedName,
          requireEmpty: true,
          allowOverwriteExisting: options?.allowOverwriteExisting,
          persistHandle: false,
        });
        if (!picked) {
          return false;
        }

        const nowIso = resolveNowIso();
        sessionEpoch += 1;
        latestMutationSeq = 0;
        await savePersistedFileHandle(picked.handle, kv);
        await savePersistedFileHandleMeta(
          { fileName: picked.fileName, lastOpenedAt: nowIso },
          kv,
        );
        await clearFallbackWorkingCopy(kv).catch(() => {});
        set({
          storageMode: 'file_system',
          fileConnectionStatus: 'connected',
          fileHandle: picked.handle,
          fileName: picked.fileName,
          data: picked.data,
          lastSyncedMeta: toMetaSnapshot(picked.data),
          lastSyncedRaw: picked.rawText,
          workingCopyVersion: null,
          workingCopyRaw: null,
          diskWriteError: null,
          isDirty: false,
          hasUnpersistedEdits: false,
          conflict: null,
          newerDiskFile: null,
          recentFile: {
            source: 'file_handle',
            fileName: picked.fileName,
            lastOpenedAt: nowIso,
            isDirty: false,
          },
          isDocumentOpen: true,
          isSwitchingDocument: false,
        });
        get().pushToast(toastText().savedToFile(picked.fileName), 'success');
        return true;
      },

      regrantFilePermission: async () => {
        const kv = resolveKv();
        const handle = get().fileHandle;
        if (!handle) {
          return false;
        }

        const permission = await requestFileHandlePermission(handle, 'readwrite');
        if (permission !== 'granted') {
          get().pushToast(toastText().permissionDenied, 'warning');
          return false;
        }

        const readResult = await readFinerraDataFromHandle(handle);
        const nowIso = resolveNowIso();
        const restoredTab = readStoredActiveTab(deps.tabStorage);
        await savePersistedFileHandleMeta(
          { fileName: readResult.fileName, lastOpenedAt: nowIso },
          kv,
        );
        await clearFallbackWorkingCopy(kv).catch(() => {});
        set({
          storageMode: 'file_system',
          fileConnectionStatus: 'connected',
          fileName: readResult.fileName,
          data: readResult.data,
          lastSyncedMeta: toMetaSnapshot(readResult.data),
          lastSyncedRaw: readResult.rawText,
          diskWriteError: null,
          isDirty: false,
          hasUnpersistedEdits: false,
          conflict: null,
          newerDiskFile: null,
          bootNotice: null,
          recentFile: {
            source: 'file_handle',
            fileName: readResult.fileName,
            lastOpenedAt: nowIso,
            isDirty: false,
          },
          isDocumentOpen: true,
          isSwitchingDocument: false,
          activeTab: restoredTab,
        });
        get().pushToast(toastText().reconnectedFile(readResult.fileName), 'success');
        return true;
      },

      resumeCurrentDocument: () => {
        set({
          isDocumentOpen: true,
          isSwitchingDocument: false,
        });
      },

      retryDiskSave: async () => {
        return enqueuePersist(async () => {
          const state = get();
          if (!state.fileHandle) {
            return false;
          }
          const dataToWrite = parseFinerraData(state.data);
          set({ isSaving: true });
          try {
            const writeResult = await writeFinerraDataWithConflictGuard({
              handle: state.fileHandle,
              data: dataToWrite,
              expectedMeta: state.lastSyncedMeta,
              expectedRaw: state.lastSyncedRaw,
              requestPermission: true,
              jitterToleranceMs,
            });
            await clearFallbackWorkingCopy(resolveKv()).catch(() => {});
            set({
              storageMode: 'file_system',
              fileConnectionStatus: 'connected',
              data: writeResult.data,
              lastSyncedMeta: toMetaSnapshot(writeResult.data),
              lastSyncedRaw: writeResult.rawText,
              workingCopyVersion: null,
              workingCopyRaw: null,
              diskWriteError: null,
              isDirty: false,
              hasUnpersistedEdits: false,
              isSaving: false,
              conflict: null,
              newerDiskFile: null,
            });
            get().pushToast(toastText().savedToFile(state.fileName), 'success');
            return true;
          } catch (err) {
            set({ isSaving: false });
            if (err instanceof SyncConflictError) {
              set({
                isDirty: true,
                diskWriteError: null,
                conflict: {
                  reason: err.reason,
                  expectedMeta: err.expectedMeta,
                  diskMeta: err.diskMeta,
                  diskData: err.diskData,
                  detectedAt: resolveNowIso(),
                },
              });
              get().pushToast(toastText().conflictDetected, 'warning');
              throw err;
            }
            const errMessage =
              err instanceof Error ? err.message : 'Could not save to disk.';
            if (err instanceof FilePermissionError) {
              set({
                fileConnectionStatus: 'needs_permission',
                isDirty: true,
                diskWriteError: errMessage,
              });
              get().pushToast(toastText().permissionDenied, 'warning');
              throw err;
            }
            set({
              isDirty: true,
              diskWriteError: errMessage,
            });
            get().pushToast(errMessage, 'error');
            throw err;
          }
        });
      },

      closeActiveDocument: () => {
        const state = get();
        const nextRecent: RecentFileSummary =
          state.isDirty || !state.fileHandle
            ? {
                source: 'fallback_copy',
                fileName: state.fileName,
                lastOpenedAt: state.recentFile?.lastOpenedAt ?? state.data.meta.updatedAt,
                isDirty: state.isDirty,
              }
            : {
                source: 'file_handle',
                fileName: state.fileName,
                lastOpenedAt: state.recentFile?.lastOpenedAt ?? null,
                isDirty: false,
              };

        set({
          isDocumentOpen: false,
          isSwitchingDocument: true,
          recentFile: nextRecent,
        });
      },

      disconnectLocalFile: async () => {
        const kv = resolveKv();
        await clearPersistedFileHandle(kv);
        const fallback = await loadFallbackWorkingCopy(kv).catch(() => null);
        set({
          fileConnectionStatus: 'disconnected',
          fileHandle: null,
          lastSyncedRaw: null,
          workingCopyVersion: fallback ? (fallback.copyVersion ?? null) : null,
          workingCopyRaw: fallback ? (fallback.rawText ?? null) : null,
          diskWriteError: null,
          conflict: null,
          newerDiskFile: null,
          isDocumentOpen: false,
          isSwitchingDocument: false,
          recentFile: fallback
            ? {
                source: 'fallback_copy',
                fileName: fallback.fileName,
                lastOpenedAt: fallback.lastSavedAt,
                isDirty: fallback.isDirty,
              }
            : null,
          isDirty: fallback ? fallback.isDirty : false,
        });
        get().pushToast(toastText().disconnectedFile, 'info');
      },

      importFallbackJson: async (input, options) => {
        // Strictly validate the candidate file BEFORE modifying any active copy or handle.
        const currentFileName = get().fileName || DEFAULT_FINERRA_FILENAME;
        const parsed = (() => {
          if (typeof input === 'string') {
            const data = parseUntrustedFinerraJson(input, currentFileName);
            return {
              data,
              fileName: currentFileName,
              rawText: serializeFinerraData(data),
            };
          }
          return null;
        })() ?? (await readFinerraJsonFile(input as Exclude<typeof input, string>));

        const staged: StagedReplacement = {
          kind: 'fallback_import',
          data: parsed.data,
          rawText: parsed.rawText,
          fileName: parsed.fileName,
          nowIso: resolveNowIso(),
        };

        if (needsReplaceConfirmation(get()) && !options?.confirmReplace) {
          stagedReplacement = staged;
          set({ pendingReplacement: buildCandidatePreview(staged, get()) });
          return false;
        }

        return applyStagedReplacement(staged);
      },

      exportFallbackJson: async (filename) => {
        const state = get();
        const targetName = filename ?? (state.fileName || DEFAULT_FINERRA_FILENAME);
        const exported = await exportFinerraJsonFallback(state.data, {
          fileName: targetName,
          nowIso: resolveNowIso(),
          kv: resolveKv(),
          expectedVersion: state.workingCopyVersion,
          expectedRaw: state.workingCopyRaw,
          force: state.conflict?.reason === 'stale_tab' ? false : undefined,
          downloadTrigger: deps.downloadTrigger,
        });
        set({
          fileName: exported.fileName,
          lastSyncedMeta: exported.workingCopy.lastExportedMeta,
          workingCopyVersion: exported.workingCopy.copyVersion ?? null,
          workingCopyRaw: exported.workingCopy.rawText ?? null,
          isDirty: false,
          hasUnpersistedEdits: false,
          conflict: null,
          diskWriteError: null,
          recentFile: {
            source: 'fallback_copy',
            fileName: exported.fileName,
            lastOpenedAt: exported.workingCopy.lastSavedAt,
            isDirty: false,
          },
        });
        get().pushToast(toastText().exportedFile(exported.fileName), 'success');
        return { blob: exported.blob, filename: exported.fileName };
      },

      quickSave: async () => {
        const state = get();
        if (!state.isDocumentOpen) {
          return false;
        }
        if (state.fileConnectionStatus === 'connected' && state.fileHandle) {
          if (state.conflict) {
            get().pushToast(toastText().conflictDetected, 'warning');
            return false;
          }
          if (state.isDirty || state.diskWriteError !== null) {
            return get().retryDiskSave();
          }
          get().pushToast(toastText().savedToFile(state.fileName), 'success');
          return true;
        }
        if (state.conflict) {
          get().pushToast(toastText().conflictDetected, 'warning');
          return false;
        }
        const targetName = state.fileName || DEFAULT_FINERRA_FILENAME;
        const exported = await exportFinerraJsonFallback(state.data, {
          fileName: targetName,
          nowIso: resolveNowIso(),
          kv: resolveKv(),
          expectedVersion: state.workingCopyVersion,
          expectedRaw: state.workingCopyRaw,
          downloadTrigger: deps.downloadTrigger,
        });
        set({
          fileName: exported.fileName,
          lastSyncedMeta: exported.workingCopy.lastExportedMeta,
          workingCopyVersion: exported.workingCopy.copyVersion ?? null,
          workingCopyRaw: exported.workingCopy.rawText ?? null,
          isDirty: false,
          hasUnpersistedEdits: false,
          conflict: null,
          diskWriteError: null,
          recentFile: {
            source: 'fallback_copy',
            fileName: exported.fileName,
            lastOpenedAt: exported.workingCopy.lastSavedAt,
            isDirty: false,
          },
        });
        get().pushToast(toastText().savedToFile(exported.fileName), 'success');
        return true;
      },

      checkDiskOnWindowFocus: async () => {
        const state = get();
        if (
          !state.isDocumentOpen ||
          state.storageMode !== 'file_system' ||
          state.fileConnectionStatus !== 'connected' ||
          !state.fileHandle ||
          !state.lastSyncedMeta ||
          state.isSaving
        ) {
          return { status: 'unavailable' };
        }

        const handle = state.fileHandle;
        let lastRawText: string | null = null;
        const result = await inspectDiskForExternalUpdate({
          readDiskData: async () => {
            const readResult = await readFinerraDataIfPermitted(handle);
            if (!readResult) return null;
            lastRawText = readResult.rawText;
            return readResult.data;
          },
          expectedMeta: state.lastSyncedMeta,
          jitterToleranceMs,
        });

        if (result.status === 'external_change') {
          set({
            newerDiskFile: {
              isNewerOnDisk: result.isNewerOnDisk,
              reason: result.reason,
              diskMeta: result.diskMeta,
              detectedAt: resolveNowIso(),
            },
          });
          return result;
        }

        if (
          result.status === 'unchanged' &&
          state.lastSyncedRaw !== null &&
          lastRawText !== null &&
          lastRawText !== state.lastSyncedRaw
        ) {
          set({
            newerDiskFile: {
              isNewerOnDisk: true,
              reason: 'content_changed',
              diskMeta: state.lastSyncedMeta,
              detectedAt: resolveNowIso(),
            },
          });
          return {
            status: 'external_change',
            isNewerOnDisk: true,
            reason: 'content_changed',
            diskMeta: state.lastSyncedMeta,
            diskData: state.data,
          };
        }

        if (result.status === 'unchanged' && state.newerDiskFile !== null) {
          set({ newerDiskFile: null });
        }

        return result;
      },

      dismissNewerDiskBanner: () => set({ newerDiskFile: null }),

      reloadFromDisk: async () => {
        const state = get();
        if (state.conflict?.reason === 'stale_tab' && !state.fileHandle) {
          const latest = await loadFallbackWorkingCopy(resolveKv());
          if (!latest) {
            throw new Error('No browser working copy is available to reload.');
          }
          set({
            data: latest.data,
            fileName: latest.fileName,
            lastSyncedMeta: latest.lastExportedMeta,
            workingCopyVersion: latest.copyVersion ?? null,
            workingCopyRaw: latest.rawText ?? null,
            diskWriteError: null,
            isDirty: latest.isDirty,
            hasUnpersistedEdits: false,
            conflict: null,
            newerDiskFile: null,
            recentFile: {
              source: 'fallback_copy',
              fileName: latest.fileName,
              lastOpenedAt: latest.lastSavedAt,
              isDirty: latest.isDirty,
            },
          });
          get().pushToast(toastText().reloadedFile(latest.fileName), 'success');
          return;
        }
        const handle = state.fileHandle;
        if (!handle) {
          throw new Error('No local file handle is currently connected.');
        }
        const readResult = await readFinerraDataFromHandle(handle);
        await clearFallbackWorkingCopy(resolveKv()).catch(() => {});
        set({
          data: readResult.data,
          fileName: readResult.fileName,
          lastSyncedMeta: toMetaSnapshot(readResult.data),
          lastSyncedRaw: readResult.rawText,
          workingCopyVersion: null,
          workingCopyRaw: null,
          diskWriteError: null,
          isDirty: false,
          hasUnpersistedEdits: false,
          conflict: null,
          newerDiskFile: null,
          fileConnectionStatus: 'connected',
        });
        get().pushToast(toastText().reloadedFile(readResult.fileName), 'success');
      },

      setCurrency: async (currency) => {
        const currentCurrency = get().data.meta.currency ?? DEFAULT_CURRENCY;
        if (currentCurrency === currency) {
          return;
        }
        await commitMutation((current) => ({
          nextData: {
            ...current,
            meta: {
              ...current.meta,
              currency,
            },
          },
          result: undefined,
        }));
        get().pushToast(toastText().currencyUpdated(currency), 'info');
      },

      overwriteDiskWithLocal: async () => {
        return enqueuePersist(async () => {
          const state = get();
          if (state.conflict?.reason === 'stale_tab' && !state.fileHandle) {
            const diskBaseRevision = state.conflict.diskMeta.revision ?? state.data.meta.revision;
            const nextRevision = Math.max(state.data.meta.revision, diskBaseRevision) + 1;
            const forcedData = parseFinerraData({
              ...state.data,
              meta: {
                ...state.data.meta,
                revision: nextRevision,
                updatedAt: resolveNowIso(),
                currency: state.data.meta.currency ?? DEFAULT_CURRENCY,
              },
            });
            const saved = await markFallbackDirty(forcedData, {
              fileName: state.fileName,
              lastExportedMeta: state.lastSyncedMeta,
              nowIso: resolveNowIso(),
              force: true,
              previousReason: 'stale_tab_overwrite',
              kv: resolveKv(),
            });
            set({
              data: saved.data,
              workingCopyVersion: saved.copyVersion ?? null,
              workingCopyRaw: saved.rawText ?? null,
              isDirty: true,
              hasUnpersistedEdits: !(deps.kv ? true : isPersistentKvAvailable()),
              isSaving: false,
              conflict: null,
              newerDiskFile: null,
            });
            get().pushToast(toastText().savedLocalCopyTo(state.fileName), 'success');
            return;
          }
          if (!state.fileHandle) {
            throw new Error('No local file handle is currently connected.');
          }
          const diskBaseRevision = state.conflict?.diskMeta.revision ?? state.data.meta.revision;
          const nextRevision = Math.max(state.data.meta.revision, diskBaseRevision) + 1;
          const forcedData = parseFinerraData({
            ...state.data,
            meta: {
              ...state.data.meta,
              revision: nextRevision,
              updatedAt: resolveNowIso(),
              currency: state.data.meta.currency ?? DEFAULT_CURRENCY,
            },
          });

          set({ isSaving: true });
          try {
            const writeResult = await writeFinerraDataWithConflictGuard({
              handle: state.fileHandle,
              data: forcedData,
              expectedMeta: state.lastSyncedMeta,
              forceOverwrite: true,
              jitterToleranceMs,
            });
            await clearFallbackWorkingCopy(resolveKv()).catch(() => {});
            set({
              data: writeResult.data,
              lastSyncedMeta: toMetaSnapshot(writeResult.data),
              lastSyncedRaw: writeResult.rawText,
              workingCopyVersion: null,
              workingCopyRaw: null,
              diskWriteError: null,
              isDirty: false,
              hasUnpersistedEdits: false,
              isSaving: false,
              conflict: null,
              newerDiskFile: null,
            });
            get().pushToast(toastText().savedLocalCopyTo(state.fileName), 'success');
          } catch (err) {
            set({ isSaving: false });
            throw err;
          }
        });
      },

      downloadConflictLocalBackup: (filename) => {
        const state = get();
        const dateStamp = resolveToday();
        const targetName = filename ?? `finance-data-local-backup-${dateStamp}.json`;
        const result = downloadFinerraJsonBackup(state.data, {
          filename: targetName,
          asOfDate: dateStamp,
          downloadTrigger: deps.downloadTrigger,
        });
        get().pushToast(toastText().downloadedFile(result.filename), 'info');
        return result;
      },

      exportJsonBackup: (filename) => {
        const dateStamp = resolveToday();
        const result = downloadFinerraJsonBackup(get().data, {
          filename,
          asOfDate: dateStamp,
          downloadTrigger: deps.downloadTrigger,
        });
        get().pushToast(toastText().exportedFile(result.filename), 'success');
        return result;
      },

      exportSnapshotsCsv: (filename) => {
        const dateStamp = resolveToday();
        const result = downloadSnapshotsCsv(get().data, {
          filename,
          asOfDate: dateStamp,
          downloadTrigger: deps.downloadTrigger,
        });
        get().pushToast(toastText().exportedFile(result.filename), 'success');
        return result;
      },

      exportSelfDebtCsv: (filename) => {
        const dateStamp = resolveToday();
        const result = downloadSelfDebtCsv(get().data, {
          filename,
          asOfDate: dateStamp,
          downloadTrigger: deps.downloadTrigger,
        });
        get().pushToast(toastText().exportedFile(result.filename), 'success');
        return result;
      },

      // --- Pure Domain CRUD Actions ---
      createAccount: async (input) => {
        const today = resolveToday();
        const account = await commitMutation((current) => {
          const newAccount: Account = {
            id: input.id ?? generateId('acc', resolveNowMs()),
            name: input.name.trim(),
            tier: input.tier,
            createdAt: today,
            ...(input.category ? { category: input.category } : {}),
            ...(input.maturityDate ? { maturityDate: input.maturityDate } : {}),
          };

          const snapshots =
            input.initialBalance !== undefined
              ? upsertSnapshotsBulk(current.snapshots, [
                  {
                    accountId: newAccount.id,
                    date: input.initialSnapshotDate ?? today,
                    balance: input.initialBalance,
                  },
                ])
              : current.snapshots;

          return {
            nextData: {
              ...current,
              accounts: [...current.accounts, newAccount],
              snapshots,
            },
            result: newAccount,
          };
        });
        return account;
      },

      updateAccount: async (accountId, patch) => {
        return commitMutation((current) => {
          const idx = current.accounts.findIndex((a) => a.id === accountId);
          if (idx < 0) {
            throw new Error(`Account "${accountId}" not found.`);
          }

          const existing = current.accounts[idx]!;
          const updated: Account = {
            ...existing,
            ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
            ...(patch.tier !== undefined ? { tier: patch.tier } : {}),
          };

          applyOptionalStringPatch(updated, 'category', patch.category);
          applyOptionalStringPatch(updated, 'maturityDate', patch.maturityDate);

          const accounts = current.accounts.slice();
          accounts[idx] = updated;

          return {
            nextData: { ...current, accounts },
            result: updated,
          };
        });
      },

      deleteAccount: async (accountId) => {
        await commitMutation((current) => {
          const exists = current.accounts.some((a) => a.id === accountId);
          if (!exists) {
            throw new Error(`Account "${accountId}" not found.`);
          }
          return {
            nextData: {
              ...current,
              accounts: current.accounts.filter((a) => a.id !== accountId),
              snapshots: current.snapshots.filter((s) => s.accountId !== accountId),
            },
            result: undefined,
          };
        });
      },

      bulkUpdateBalances: async (entries, date) => {
        if (entries.length === 0) {
          return [];
        }
        const targetDate = date ?? resolveToday();
        return commitMutation((current) => {
          const nextSnapshots = upsertSnapshotsBulk(
            current.snapshots,
            entries.map((entry) => ({
              accountId: entry.accountId,
              date: targetDate,
              balance: entry.balance,
              ...(entry.note !== undefined ? { note: entry.note } : {}),
            })),
          );

          const updatedIds = new Set(entries.map((e) => e.accountId));
          const touched = nextSnapshots.filter(
            (s) => s.date === targetDate && updatedIds.has(s.accountId),
          );

          return {
            nextData: {
              ...current,
              snapshots: nextSnapshots,
            },
            result: touched,
          };
        });
      },

      updateSnapshot: async (snapshotId, patch) => {
        return commitMutation((current) => {
          const idx = current.snapshots.findIndex((s) => s.id === snapshotId);
          if (idx < 0) {
            throw new Error(`Snapshot "${snapshotId}" not found.`);
          }

          const existing = current.snapshots[idx]!;
          const updated: Snapshot = {
            ...existing,
            ...(patch.date !== undefined ? { date: patch.date } : {}),
            ...(patch.balance !== undefined ? { balance: patch.balance } : {}),
          };
          if (patch.note !== undefined) {
            const normalizedNote = normalizeSnapshotNote(patch.note);
            if (normalizedNote !== undefined) {
              updated.note = normalizedNote;
            } else {
              delete updated.note;
            }
            delete updated.notes;
          }

          // Deduplicate if changing date collides with an existing (accountId, date) snapshot
          const nextSnapshots = current.snapshots.filter(
            (s, i) =>
              i === idx ||
              !(s.accountId === updated.accountId && s.date === updated.date),
          );
          const updatedIdx = nextSnapshots.findIndex((s) => s.id === snapshotId);
          if (updatedIdx >= 0) {
            nextSnapshots[updatedIdx] = updated;
          }

          return {
            nextData: {
              ...current,
              snapshots: nextSnapshots,
            },
            result: updated,
          };
        });
      },

      deleteSnapshot: async (snapshotId) => {
        await commitMutation((current) => {
          const exists = current.snapshots.some((s) => s.id === snapshotId);
          if (!exists) {
            throw new Error(`Snapshot "${snapshotId}" not found.`);
          }
          return {
            nextData: {
              ...current,
              snapshots: current.snapshots.filter((s) => s.id !== snapshotId),
            },
            result: undefined,
          };
        });
      },

      createSelfDebtItem: async (input) => {
        return commitMutation((current) => {
          const newItem: SelfDebtItem = {
            id: input.id ?? generateId('sd', resolveNowMs()),
            name: input.name.trim(),
            purchasePrice: input.purchasePrice,
            boughtDate: input.boughtDate,
            refreshDate: input.refreshDate,
            ...(input.category ? { category: input.category } : {}),
            ...(input.note ? { note: input.note } : {}),
          };

          return {
            nextData: {
              ...current,
              selfDebtItems: [...current.selfDebtItems, newItem],
            },
            result: newItem,
          };
        });
      },

      updateSelfDebtItem: async (itemId, patch) => {
        return commitMutation((current) => {
          const idx = current.selfDebtItems.findIndex((item) => item.id === itemId);
          if (idx < 0) {
            throw new Error(`Self-debt item "${itemId}" not found.`);
          }

          const existing = current.selfDebtItems[idx]!;
          const updated: SelfDebtItem = {
            ...existing,
            ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
            ...(patch.purchasePrice !== undefined
              ? { purchasePrice: patch.purchasePrice }
              : {}),
            ...(patch.boughtDate !== undefined ? { boughtDate: patch.boughtDate } : {}),
            ...(patch.refreshDate !== undefined
              ? { refreshDate: patch.refreshDate }
              : {}),
          };
          applyOptionalStringPatch(updated, 'category', patch.category);
          applyOptionalStringPatch(updated, 'note', patch.note);

          const selfDebtItems = current.selfDebtItems.slice();
          selfDebtItems[idx] = updated;

          return {
            nextData: {
              ...current,
              selfDebtItems,
            },
            result: updated,
          };
        });
      },

      closeSelfDebtItemEarly: async (itemId, closedEarlyDate, resalePrice) => {
        const closeDate = closedEarlyDate ?? resolveToday();
        return commitMutation((current) => {
          const idx = current.selfDebtItems.findIndex((item) => item.id === itemId);
          if (idx < 0) {
            throw new Error(`Self-debt item "${itemId}" not found.`);
          }

          const updated = closeSelfDebtEarly(
            current.selfDebtItems[idx]!,
            closeDate,
            resalePrice,
          );
          const selfDebtItems = current.selfDebtItems.slice();
          selfDebtItems[idx] = updated;

          return {
            nextData: {
              ...current,
              selfDebtItems,
            },
            result: updated,
          };
        });
      },

      reopenSelfDebt: async (itemId) => {
        return commitMutation((current) => {
          const idx = current.selfDebtItems.findIndex((item) => item.id === itemId);
          if (idx < 0) {
            throw new Error(`Self-debt item "${itemId}" not found.`);
          }

          const updated = reopenSelfDebtItem(current.selfDebtItems[idx]!);
          const selfDebtItems = current.selfDebtItems.slice();
          selfDebtItems[idx] = updated;

          return {
            nextData: {
              ...current,
              selfDebtItems,
            },
            result: updated,
          };
        });
      },

      deleteSelfDebtItem: async (itemId) => {
        await commitMutation((current) => {
          const exists = current.selfDebtItems.some((item) => item.id === itemId);
          if (!exists) {
            throw new Error(`Self-debt item "${itemId}" not found.`);
          }
          return {
            nextData: {
              ...current,
              selfDebtItems: current.selfDebtItems.filter((item) => item.id !== itemId),
            },
            result: undefined,
          };
        });
      },
    };
  });
}

export const useFinerraStore = createFinerraStore();

// Re-export fallback helper for convenience in Phase 3 AppShell wiring
export { markFallbackExported };
