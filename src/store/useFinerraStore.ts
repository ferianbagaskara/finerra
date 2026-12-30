import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { DEFAULT_CURRENCY, type CurrencyCode } from '../engine/currency';
import { addMonths, todayISODate } from '../engine/dates';
import {
  createEmptyFinanceData,
  MAX_FINERRA_FILE_BYTES,
  normalizeSnapshotNote,
  parseFinerraData,
  parseUntrustedFinerraJson,
} from '../engine/schema';
import { getSelfPlanItems, isValidPlanLife, withSelfPlanItems } from '../engine/selfPlan';
import { closeSelfDebtEarly, reopenSelfDebtItem } from '../engine/selfDebt';
import type {
  Account,
  FinerraData,
  InsightsRange,
  ISODate,
  LiquidityTier,
  SelfDebtItem,
  SelfPlanItem,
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
  clearPreservedIncompatibleCopy,
  exportPreservedIncompatibleCopy,
  loadFallbackWorkingCopy,
  loadPreservedIncompatibleCopy,
  markFallbackDirty,
  StaleWorkingCopyError,
  type PreservedIncompatibleCopy,
} from '../storage/fallback';
import {
  inspectLegacyWorkingCopy,
  type LegacyWorkingCopySummary,
} from '../storage/legacy';
import {
  DiskWriteVerificationError,
  FilePermissionError,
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
  queryFileHandlePermission,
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
import {
  assertRecoveryCurrent,
  archiveEmergencyCopy,
  loadRecoveryArchives,
  retireRecoveryCopy,
  type RecoveryCopy,
} from '../storage/recovery';
import { triggerBlobDownload } from '../storage/csvExport';
import { useLanguageStore } from './useLanguageStore';

const toastText = () =>
  getTranslations(useLanguageStore.getState().lang).toasts;

export type FinerraTab = 'overview' | 'wealth' | 'self_debt' | 'self_plan' | 'insights';
export type StorageMode = 'file_system' | 'fallback';
export type FileConnectionStatus =
  | 'disconnected'
  | 'needs_permission'
  | 'connected';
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

export function canEditFile(
  state: Pick<
    FinerraStoreState,
    | 'storageMode'
    | 'fileConnectionStatus'
    | 'fileHandle'
    | 'isDocumentOpen'
    | 'lastSyncedRaw'
    | 'isDirty'
    | 'hasUnpersistedEdits'
    | 'diskWriteError'
    | 'conflict'
    | 'newerDiskFile'
  >,
): boolean {
  return (
    state.storageMode === 'file_system' &&
    state.fileConnectionStatus === 'connected' &&
    state.fileHandle !== null &&
    state.isDocumentOpen &&
    state.lastSyncedRaw !== null &&
    !state.isDirty &&
    !state.hasUnpersistedEdits &&
    !state.diskWriteError &&
    !state.conflict &&
    !state.newerDiskFile
  );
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

export class PlanFileSizeError extends Error {
  constructor() { super("The planned change would exceed the 10 MB file limit."); }
}

export interface CreateSelfPlanInput {
  name: string;
  estimatedPrice: number;
  usefulLifeMonths: number;
  targetDate?: ISODate;
  category?: string;
  note?: string;
}

export interface UpdateSelfPlanInput {
  name?: string;
  estimatedPrice?: number;
  usefulLifeMonths?: number;
  targetDate?: ISODate | null;
  category?: string | null;
  note?: string | null;
}

export interface PurchaseSelfPlanInput {
  purchasePrice: number;
  boughtDate: ISODate;
  usefulLifeMonths: number;
  category?: string | null;
  note?: string | null;
}

export interface CandidateDocumentPreview {
  kind: 'file_handle' | 'fallback_import' | 'new_file';
  fileName: string;
  currency: CurrencyCode;
  accountCount: number;
  snapshotCount: number;
  selfDebtCount: number;
  selfPlanCount: number;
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

  recoveryArchives: RecoveryCopy[];
  downloadRecoveryCopy: (copy?: RecoveryCopy) => {
    blob: Blob;
    filename: string;
    content: string;
  };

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
  pushToast: (
    message: string,
    kind?: ToastKind,
    durationMs?: number,
  ) => ToastItem;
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
  exportFallbackJson: (
    filename?: string,
  ) => Promise<{ blob: Blob; filename: string }>;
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
  exportJsonBackup: (filename?: string) => {
    blob: Blob;
    filename: string;
    content: string;
  };
  exportSnapshotsCsv: (filename?: string) => {
    blob: Blob;
    filename: string;
    content: string;
  };
  exportSelfDebtCsv: (filename?: string) => {
    blob: Blob;
    filename: string;
    content: string;
  };

  // Pure domain CRUD actions
  createAccount: (input: CreateAccountInput, expectedData?: FinerraData) => Promise<Account>;
  updateAccount: (
    accountId: string,
    patch: UpdateAccountInput,
    expectedData?: FinerraData,
  ) => Promise<Account>;
  deleteAccount: (accountId: string, expectedData?: FinerraData) => Promise<void>;
  bulkUpdateBalances: (
    entries: readonly BulkBalanceUpdateEntry[],
    date?: ISODate,
    expectedData?: FinerraData,
  ) => Promise<Snapshot[]>;
  updateSnapshot: (
    snapshotId: string,
    patch: UpdateSnapshotInput,
    expectedData?: FinerraData,
  ) => Promise<Snapshot>;
  deleteSnapshot: (snapshotId: string, expectedData?: FinerraData) => Promise<void>;
  createSelfDebtItem: (input: CreateSelfDebtInput, expectedData?: FinerraData) => Promise<SelfDebtItem>;
  updateSelfDebtItem: (
    itemId: string,
    patch: UpdateSelfDebtInput,
    expectedData?: FinerraData,
  ) => Promise<SelfDebtItem>;
  closeSelfDebtItemEarly: (
    itemId: string,
    closedEarlyDate?: ISODate,
    resalePrice?: number,
    expectedData?: FinerraData,
  ) => Promise<SelfDebtItem>;
  reopenSelfDebt: (itemId: string, expectedData?: FinerraData) => Promise<SelfDebtItem>;
  deleteSelfDebtItem: (itemId: string, expectedData?: FinerraData) => Promise<void>;
  createSelfPlan: (input: CreateSelfPlanInput, expectedData: FinerraData) => Promise<SelfPlanItem>;
  updateSelfPlan: (id: string, patch: UpdateSelfPlanInput, expectedData: FinerraData) => Promise<SelfPlanItem>;
  deleteSelfPlan: (id: string, expectedData: FinerraData) => Promise<void>;
  purchaseSelfPlan: (id: string, input: PurchaseSelfPlanInput, expectedData: FinerraData) => Promise<SelfDebtItem>;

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

/** Guard the exact document inside the serialized mutation, not just before enqueue. */
function assertExpectedDocument(current: FinerraData, expectedData?: FinerraData): void {
  if (expectedData !== undefined && current !== expectedData)
    throw new Error('Data changed before the form could be saved. Reopen the form.');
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
    | 'isSaving'
    | 'isDirty'
    | 'hasUnpersistedEdits'
    | 'conflict'
    | 'diskWriteError'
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
  const resolveNowIso = () =>
    (deps.nowIso ?? (() => new Date().toISOString()))();
  const resolveNowMs = () => (deps.nowMs ?? (() => Date.now()))();
  const jitterToleranceMs =
    deps.jitterToleranceMs ?? DEFAULT_TIMESTAMP_JITTER_MS;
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
    return (
      state.workingCopyVersion !== null ||
      state.isDirty ||
      state.diskWriteError !== null ||
      state.conflict !== null
    );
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
      selfPlanCount: getSelfPlanItems(staged.data).length,
      revision: staged.data.meta.revision,
      updatedAt: staged.data.meta.updatedAt,
      currentFileName: state.fileName,
      currentIsDirty: state.isDirty,
      currentHasError: state.diskWriteError !== null || state.conflict !== null,
    };
  }

  const initialData = createEmptyFinanceData(resolveNowIso());

  return create<FinerraStoreState>((set, get) => {
    async function preserveCurrentCopyBeforeReplace(
      state: FinerraStoreState,
      savedSameData = false,
      selection?: { handle: FileHandleLike; fileName: string; nowIso: string },
    ): Promise<void> {
      if (
        ((state.isDirty && state.workingCopyVersion === null) ||
          state.hasUnpersistedEdits) &&
        !savedSameData
      ) {
        if (!deps.kv && !isPersistentKvAvailable())
          throw new Error('Save the recovery to a new file before switching.');
        await archiveEmergencyCopy(resolveKv(), state.data, state.fileName);
      }
      await retireRecoveryCopy(
        resolveKv(),
        state.workingCopyVersion,
        state.workingCopyRaw,
        selection,
      );
      set({
        recoveryArchives: await loadRecoveryArchives(resolveKv()).catch(
          () => get().recoveryArchives,
        ),
      });
    }

    async function applyStagedReplacement(
      staged: StagedReplacement,
      savedSameData = false,
    ): Promise<boolean> {
      if (
        staged.kind === 'fallback_import' ||
        !staged.handle ||
        staged.rawText === undefined
      )
        throw new Error('Editing requires a connected local file.');
      const prevState = get();
      if (prevState.isSaving)
        throw new Error('Wait for the current save to finish.');
      const epoch = sessionEpoch;
      if (
        (await queryFileHandlePermission(staged.handle, 'readwrite')) !==
        'granted'
      )
        throw new Error('Write permission is required. Reconnect the file.');
      const candidate = await readFinerraDataIfPermitted(staged.handle);
      if (
        get().data !== prevState.data ||
        get().isSaving ||
        epoch !== sessionEpoch
      )
        throw new Error('Your document changed. Open the file again.');
      if (!candidate || candidate.rawText !== staged.rawText)
        throw new Error(
          'The selected file changed or lost permission. Open it again; your current copy is unchanged.',
        );
      set({ isSaving: true });
      try {
        await preserveCurrentCopyBeforeReplace(prevState, savedSameData, {
          handle: staged.handle,
          fileName: staged.fileName,
          nowIso: staged.nowIso,
        });
        // The selection transaction can yield to another process or permission
        // revocation. Recheck before publishing an editable/saved session.
        let confirmed = false;
        try {
          confirmed =
            (await queryFileHandlePermission(staged.handle, 'readwrite')) ===
              'granted' &&
            (await readFinerraDataIfPermitted(staged.handle))?.rawText ===
              staged.rawText;
        } catch {
          confirmed = false;
        }
        if (!confirmed) {
          const message =
            'The selected file changed or disconnected while opening. Editing is paused; the selected snapshot is available as recovery.';
          await archiveEmergencyCopy(
            resolveKv(),
            staged.data,
            staged.fileName,
            staged.rawText,
          ).catch(() => {});
          let recoveryRecord = null;
          try {
            recoveryRecord = await markFallbackDirty(staged.data, {
              kv: resolveKv(),
              fileName: staged.fileName,
              expectedVersion: null,
              expectedRaw: null,
              previousReason: 'activation_failed',
            });
          } catch {
            /* Keep the candidate in memory; never replace another tab's recovery. */
          }
          sessionEpoch += 1;
          set({
            data: staged.data,
            fileHandle: staged.handle,
            fileName: staged.fileName,
            fileConnectionStatus: 'needs_permission',
            lastSyncedMeta: null,
            lastSyncedRaw: null,
            workingCopyVersion: recoveryRecord?.copyVersion ?? null,
            workingCopyRaw: recoveryRecord?.rawText ?? staged.rawText,
            isDirty: true,
            hasUnpersistedEdits:
              !recoveryRecord || !(deps.kv ? true : isPersistentKvAvailable()),
            diskWriteError: message,
            isDocumentOpen: false,
            isSwitchingDocument: false,
            pendingReplacement: null,
            conflict: null,
            newerDiskFile: null,
            recentFile: {
              source: 'fallback_copy',
              fileName: staged.fileName,
              isDirty: true,
              lastOpenedAt: staged.nowIso,
            },
            recoveryArchives: await loadRecoveryArchives(resolveKv()).catch(
              () => get().recoveryArchives,
            ),
          });
          throw new Error(message);
        }
      } finally {
        set({ isSaving: false });
      }
      sessionEpoch += 1;
      latestMutationSeq = 0;

      if (staged.kind === 'file_handle') {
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

      if (
        staged.kind === 'new_file' &&
        staged.handle &&
        staged.rawText !== undefined
      ) {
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

      throw new Error('Editing requires a connected local file.');
    }

    async function commitMutation<T>(
      buildNext: (current: FinerraData) => { nextData: FinerraData; result: T },
    ): Promise<T> {
      const capturedEpoch = sessionEpoch;
      latestMutationSeq += 1;
      return enqueuePersist(async () => {
        const state = get();
        if (capturedEpoch !== sessionEpoch) {
          throw new StaleWorkingCopyError({
            message:
              'Document changed before save completed; stale write aborted.',
            expectedVersion: state.workingCopyVersion,
            actualVersion: state.workingCopyVersion,
            expectedRaw: state.workingCopyRaw,
            actualRaw: state.workingCopyRaw,
            currentRecord: null,
          });
        }

        if (state.isSaving || !canEditFile(state))
          throw new Error(
            'Editing is paused. Reconnect your file or save the recovery to a new file.',
          );
        const { nextData: rawNext, result } = buildNext(state.data);
        if (rawNext === state.data) return result; // Explicit no-op: no revision, writer or recovery change.

        const stampedData = parseFinerraData({
          ...rawNext,
          meta: nextMeta(rawNext.meta, resolveNowIso()),
        });

        // Reject a proposal that cannot be reopened under the existing hard
        // file cap before starting the writer or creating an invalid recovery.
        if (stampedData.schemaVersion === 2) {
          const serialized = `${JSON.stringify(stampedData, null, 2)}\n`;
          if (new TextEncoder().encode(serialized).byteLength > MAX_FINERRA_FILE_BYTES) {
            throw new PlanFileSizeError();
          }
          // Same exact raw parser as the file writer, including nested
          // extensions/provenance. Validation failure is not a disk failure.
          parseUntrustedFinerraJson(serialized);
        }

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
            if (capturedEpoch !== sessionEpoch) {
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
            return result;
          } catch (err) {
            if (capturedEpoch !== sessionEpoch) {
              throw err;
            }
            let persisted = false;
            let savedCopyVersion: number | null = state.workingCopyVersion;
            let savedCopyRaw: string | null = state.workingCopyRaw;
            try {
              const saved = await markFallbackDirty(stampedData, {
                fileName: state.fileName,
                lastExportedMeta: state.lastSyncedMeta,
                nowIso: resolveNowIso(),
                expectedVersion: state.workingCopyVersion,
                expectedRaw: state.workingCopyRaw,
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
                isSaving: false,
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
                isSaving: false,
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
              isSaving: false,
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

        throw new Error('Editing requires a connected local file.');
      });
    }

    return {
      data: initialData,
      recoveryArchives: [],
      downloadRecoveryCopy: (copy) => {
        const state = get();
        const content =
          copy?.rawText ??
          (state.hasUnpersistedEdits
            ? serializeFinerraData(state.data)
            : (state.workingCopyRaw ?? serializeFinerraData(state.data)));
        const filename = `recovery-${copy?.fileName ?? state.fileName}`;
        const blob = new Blob([content], {
          type: 'application/json;charset=utf-8',
        });
        (deps.downloadTrigger ?? triggerBlobDownload)(blob, filename);
        return { blob, filename, content };
      },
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
        throw new Error(
          'Download the legacy recovery JSON, then open it as a local file.',
        );
      },

      exportLegacyWorkingCopy: () => {
        const legacy = get().legacyRecoverableCopy;
        if (!legacy) {
          return null;
        }
        const result = get().downloadRecoveryCopy({
          fileName: `legacy-${legacy.fileName}`,
          rawText: legacy.rawText,
          savedAt: legacy.lastSavedAt,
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
          getTranslations(useLanguageStore.getState().lang).gate
            .corruptedCacheNotice;

        try {
          set({
            recoveryArchives: await loadRecoveryArchives(kv).catch(() => []),
          });
          const fallback = await loadFallbackWorkingCopy(kv, { onCorrupted });
          const preservedIncompatibleData =
            await loadPreservedIncompatibleCopy(kv);
          const hasRecoveryIssue =
            hadCorruptedCache || preservedIncompatibleData !== null;
          const bootNotice = hasRecoveryIssue ? getCorruptedNotice() : null;

          if (mode === 'file_system') {
            const inspection = await inspectPersistedHandleState(kv, {
              onCorrupted,
            });
            const nextHasRecoveryIssue =
              hadCorruptedCache || preservedIncompatibleData !== null;
            const nextBootNotice = nextHasRecoveryIssue
              ? getCorruptedNotice()
              : null;

            if (
              inspection.status === 'ready' ||
              inspection.status === 'needs_permission'
            ) {
              const handleMeta = await loadPersistedFileHandleMeta(kv).catch(
                () => null,
              );
              const resolvedName =
                inspection.handle.name ||
                handleMeta?.fileName ||
                DEFAULT_FINERRA_FILENAME;
              const hasDirtyFallback = fallback !== null;

              // Never mask pending dirty browser edits behind a persisted file handle.
              if (hasDirtyFallback && fallback) {
                set({
                  storageMode: 'file_system',
                  fileConnectionStatus:
                    inspection.status === 'ready'
                      ? 'connected'
                      : 'needs_permission',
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
                    inspection.status === 'ready'
                      ? 'connected'
                      : 'needs_permission',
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
                  const readResult = await readFinerraDataFromHandle(
                    inspection.handle,
                  );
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
              isDocumentOpen: false,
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
          const preservedIncompatibleData = await loadPreservedIncompatibleCopy(
            kv,
          ).catch(() => null);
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
        if (get().recentFile?.source === 'file_handle')
          return get().regrantFilePermission();
        throw new Error(
          'This is a recovery copy, not a saved file. Save it to a new file to continue.',
        );
      },

      openLocalFile: async (options) => {
        if (get().isSaving)
          throw new Error('Wait for the file save to finish.');
        const source = get();
        const epoch = sessionEpoch;
        const kv = resolveKv();
        const picked = await pickExistingFinerraFile({
          host: deps.host,
          kv,
          persistHandle: false,
        });
        if (!picked) {
          return false;
        }

        if (
          get().data !== source.data ||
          epoch !== sessionEpoch ||
          get().isSaving
        )
          throw new Error(
            'Your document changed while choosing a file. Open it again.',
          );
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
        if (get().isSaving)
          throw new Error('Wait for the file save to finish.');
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

          throw new Error(
            'File permission is required. Use Open existing file.',
          );
        }

        throw new Error(
          'Open this JSON using Open existing file in a browser that supports direct file editing.',
        );
      },

      createNewFile: async (
        suggestedName = DEFAULT_FINERRA_FILENAME,
        currency: CurrencyCode = DEFAULT_CURRENCY,
        options,
      ) => {
        const kv = resolveKv();
        const nowIso = resolveNowIso();
        if (get().isSaving)
          throw new Error('Wait for the file save to finish.');
        const emptyData = createEmptyFinanceData(nowIso, currency);

        if (get().storageMode === 'file_system') {
          const picked = await pickSaveFinerraFile(emptyData, {
            host: deps.host,
            kv,
            suggestedName,
            requireEmpty: true,
            allowOverwriteExisting: false,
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

        throw new Error(
          'Direct file editing is not supported in this browser. Use a supported desktop browser.',
        );
      },

      saveAsNewLocalFile: async (
        suggestedName = DEFAULT_FINERRA_FILENAME,
        _options,
      ) => {
        if (get().isSaving)
          throw new Error('Wait for the file save to finish.');
        const sourceState = get();
        const sourceEpoch = sessionEpoch;
        const kv = resolveKv();
        const currentData = parseFinerraData(get().data);
        const picked = await pickSaveFinerraFile(currentData, {
          host: deps.host,
          kv,
          suggestedName,
          requireEmpty: true,
          allowOverwriteExisting: false,
          persistHandle: false,
        });
        if (!picked) {
          return false;
        }

        if (
          sourceEpoch !== sessionEpoch ||
          get().data !== sourceState.data ||
          get().isSaving
        )
          throw new Error(
            'The document changed while choosing a file. The new file contains the earlier copy; reopen it explicitly.',
          );
        return applyStagedReplacement(
          { kind: 'file_handle', ...picked, nowIso: resolveNowIso() },
          true,
        );
      },

      regrantFilePermission: async () => {
        const state = get();
        if (state.isSaving) return false;
        if (
          state.isDirty ||
          state.diskWriteError ||
          state.workingCopyVersion !== null
        ) {
          if (
            state.lastSyncedRaw !== null &&
            state.fileHandle &&
            !state.conflict
          )
            return get().retryDiskSave();
          throw new Error(
            'Save the recovery to a new file. The original file baseline is unknown or has changed.',
          );
        }
        const handle = state.fileHandle;
        if (!handle) return false;
        if (
          (await requestFileHandlePermission(handle, 'readwrite')) !== 'granted'
        )
          return false;
        const read = await readFinerraDataFromHandle(handle);
        return applyStagedReplacement({
          kind: 'file_handle',
          handle,
          ...read,
          nowIso: resolveNowIso(),
        });
      },

      resumeCurrentDocument: () => {
        if (get().isSaving) return;
        if (!canEditFile({ ...get(), isDocumentOpen: true })) return;
        set({
          isDocumentOpen: true,
          isSwitchingDocument: false,
        });
      },

      retryDiskSave: async () => {
        if (get().isSaving) return false;
        return enqueuePersist(async () => {
          const state = get();
          if (
            state.hasUnpersistedEdits ||
            !state.fileHandle ||
            state.lastSyncedRaw === null ||
            state.conflict ||
            state.newerDiskFile
          ) {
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
              beforeCommit: () =>
                assertRecoveryCurrent(
                  resolveKv(),
                  state.workingCopyVersion,
                  state.workingCopyRaw,
                ),
            });
            await retireRecoveryCopy(
              resolveKv(),
              state.workingCopyVersion,
              state.workingCopyRaw,
            );
            set({
              recoveryArchives: await loadRecoveryArchives(resolveKv()).catch(
                () => get().recoveryArchives,
              ),
              storageMode: 'file_system',
              fileConnectionStatus: 'connected',
              isDocumentOpen: true,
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
        if (state.isSaving) return;
        const nextRecent: RecentFileSummary =
          state.isDirty || !state.fileHandle
            ? {
                source: 'fallback_copy',
                fileName: state.fileName,
                lastOpenedAt:
                  state.recentFile?.lastOpenedAt ?? state.data.meta.updatedAt,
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
        get().closeActiveDocument();
      },
      importFallbackJson: async () => {
        throw new Error(
          'Browser-copy editing was removed. Use Open existing file in a supported browser.',
        );
      },
      exportFallbackJson: async () => get().downloadRecoveryCopy(),
      quickSave: async () => {
        const state = get();
        if (state.conflict || state.newerDiskFile || !state.fileHandle)
          return false;
        if (state.isDirty || state.diskWriteError) return get().retryDiskSave();
        if (!canEditFile(state)) return false;
        const read = await readFinerraDataIfPermitted(state.fileHandle);
        if (!read || read.rawText !== state.lastSyncedRaw) {
          set({ fileConnectionStatus: 'needs_permission' });
          return false;
        }
        get().pushToast(toastText().savedToFile(state.fileName), 'success');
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
        const epoch = sessionEpoch;
        if (
          (await queryFileHandlePermission(handle, 'readwrite')) !== 'granted'
        ) {
          if (get().fileHandle === handle && epoch === sessionEpoch)
            set({ fileConnectionStatus: 'needs_permission' });
          return { status: 'unavailable' };
        }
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

        if (
          epoch !== sessionEpoch ||
          get().data !== state.data ||
          get().fileHandle !== handle
        )
          return { status: 'unavailable' };
        if (result.status === 'unavailable')
          set({ fileConnectionStatus: 'needs_permission' });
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
        const epoch = sessionEpoch;
        if (state.isSaving || !state.fileHandle)
          throw new Error('Wait for saving to finish and reconnect your file.');
        const read = await readFinerraDataIfPermitted(state.fileHandle);
        if (!read) throw new Error('Reconnect your file first.');
        if (
          get().data !== state.data ||
          epoch !== sessionEpoch ||
          get().isSaving
        )
          throw new Error('Your document changed. Reopen the file again.');
        await applyStagedReplacement({
          kind: 'file_handle',
          handle: state.fileHandle,
          ...read,
          nowIso: resolveNowIso(),
        });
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
        throw new Error(
          'Overwriting a changed file is disabled. Save the recovery to a new file instead.',
        );
      },

      downloadConflictLocalBackup: (filename) => {
        const state = get();
        const dateStamp = resolveToday();
        const targetName =
          filename ?? `finance-data-local-backup-${dateStamp}.json`;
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
      createAccount: async (input, expectedData) => {
        const today = resolveToday();
        const account = await commitMutation((current) => {
          assertExpectedDocument(current, expectedData);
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

      updateAccount: async (accountId, patch, expectedData) => {
        return commitMutation((current) => {
          assertExpectedDocument(current, expectedData);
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
          if (updated.name === existing.name && updated.tier === existing.tier &&
            updated.category === existing.category && updated.maturityDate === existing.maturityDate)
            return { nextData: current, result: existing };

          const accounts = current.accounts.slice();
          accounts[idx] = updated;

          return {
            nextData: { ...current, accounts },
            result: updated,
          };
        });
      },

      deleteAccount: async (accountId, expectedData) => {
        await commitMutation((current) => {
          assertExpectedDocument(current, expectedData);
          const exists = current.accounts.some((a) => a.id === accountId);
          if (!exists) {
            throw new Error(`Account "${accountId}" not found.`);
          }
          return {
            nextData: {
              ...current,
              accounts: current.accounts.filter((a) => a.id !== accountId),
              snapshots: current.snapshots.filter(
                (s) => s.accountId !== accountId,
              ),
            },
            result: undefined,
          };
        });
      },

      bulkUpdateBalances: async (entries, date, expectedData) => {
        if (entries.length === 0) {
          return [];
        }
        const targetDate = date ?? resolveToday();
        return commitMutation((current) => {
          // Check inside the serialized mutation as well as at the form boundary.
          if (expectedData !== undefined && current !== expectedData) {
            throw new Error('Data changed before balance updates could be saved. Reopen the form.');
          }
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

      updateSnapshot: async (snapshotId, patch, expectedData) => {
        return commitMutation((current) => {
          // A historical editor can be stale even when its Save was queued
          // before another same-session mutation finished.
          if (expectedData !== undefined && current !== expectedData) {
            throw new Error('Data changed before the snapshot could be saved. Reopen the form.');
          }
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

          // An inline date move must not silently delete an already-recorded
          // observation. Same-date balance upserts have their separate explicit path.
          if (updated.date !== existing.date && current.snapshots.some(
            (s, i) => i !== idx && s.accountId === updated.accountId && s.date === updated.date,
          )) {
            throw new Error('A balance is already recorded for this account on that date.');
          }
          const nextSnapshots = current.snapshots.slice();
          nextSnapshots[idx] = updated;

          return {
            nextData: {
              ...current,
              snapshots: nextSnapshots,
            },
            result: updated,
          };
        });
      },

      deleteSnapshot: async (snapshotId, expectedData) => {
        await commitMutation((current) => {
          assertExpectedDocument(current, expectedData);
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

      createSelfPlan: async (input, expectedData) => {
        return commitMutation((current) => {
          if (!expectedData) throw new Error("A current document baseline is required.");
          assertExpectedDocument(current, expectedData);
          const plan: SelfPlanItem = {
            id: generateId('plan', resolveNowMs()),
            name: input.name.trim(),
            estimatedPrice: input.estimatedPrice,
            usefulLifeMonths: input.usefulLifeMonths,
            ...(input.targetDate ? { targetDate: input.targetDate } : {}),
            ...(input.category ? { category: input.category } : {}),
            ...(input.note ? { note: input.note } : {}),
          };
          return { nextData: withSelfPlanItems(current, [...getSelfPlanItems(current), plan]), result: plan };
        });
      },

      updateSelfPlan: async (id, patch, expectedData) => {
        return commitMutation((current) => {
          if (!expectedData) throw new Error("A current document baseline is required.");
          assertExpectedDocument(current, expectedData);
          const plans = getSelfPlanItems(current);
          const existing = plans.find((plan) => plan.id === id);
          if (!existing) throw new Error('This plan no longer exists.');
          const updated: SelfPlanItem = {
            ...existing,
            ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
            ...(patch.estimatedPrice !== undefined ? { estimatedPrice: patch.estimatedPrice } : {}),
            ...(patch.usefulLifeMonths !== undefined ? { usefulLifeMonths: patch.usefulLifeMonths } : {}),
          };
          applyOptionalStringPatch(updated, 'targetDate', patch.targetDate);
          applyOptionalStringPatch(updated, 'category', patch.category);
          applyOptionalStringPatch(updated, 'note', patch.note);
          if (updated.name === existing.name && updated.estimatedPrice === existing.estimatedPrice &&
              updated.usefulLifeMonths === existing.usefulLifeMonths && updated.targetDate === existing.targetDate &&
              updated.category === existing.category && updated.note === existing.note)
            return { nextData: current, result: existing };
          return { nextData: withSelfPlanItems(current, plans.map((plan) => plan.id === id ? updated : plan)), result: updated };
        });
      },

      deleteSelfPlan: async (id, expectedData) => {
        await commitMutation((current) => {
          if (!expectedData) throw new Error("A current document baseline is required.");
          assertExpectedDocument(current, expectedData);
          const plans = getSelfPlanItems(current);
          if (!plans.some((plan) => plan.id === id)) throw new Error('This plan no longer exists.');
          return { nextData: withSelfPlanItems(current, plans.filter((plan) => plan.id !== id)), result: undefined };
        });
      },

      purchaseSelfPlan: async (id, input, expectedData) => {
        return commitMutation((current) => {
          if (!expectedData) throw new Error("A current document baseline is required.");
          assertExpectedDocument(current, expectedData);
          const plans = getSelfPlanItems(current);
          const plan = plans.find((item) => item.id === id);
          if (!plan) throw new Error('This plan no longer exists.');
          if (input.boughtDate > resolveToday() || !isValidPlanLife(input.boughtDate, input.usefulLifeMonths))
            throw new Error('Choose a valid purchase date and useful life for an item already bought.');
          // Transfer the stable ID and preserve the original planning metadata as
          // historical provenance only. No plan participates in actual metrics.
          const purchase: SelfDebtItem = {
            id: plan.id,
            name: plan.name,
            purchasePrice: input.purchasePrice,
            boughtDate: input.boughtDate,
            refreshDate: addMonths(input.boughtDate, input.usefulLifeMonths),
            ...(plan.category !== undefined ? { category: plan.category } : {}),
            ...(plan.note !== undefined ? { note: plan.note } : {}),
            convertedFromPlan: plan,
          };
          applyOptionalStringPatch(purchase, 'category', input.category);
          applyOptionalStringPatch(purchase, 'note', input.note);
          return {
            nextData: {
              ...withSelfPlanItems(current, plans.filter((item) => item.id !== id)),
              selfDebtItems: [...current.selfDebtItems, purchase],
            },
            result: purchase,
          };
        });
      },

      createSelfDebtItem: async (input, expectedData) => {
        return commitMutation((current) => {
          assertExpectedDocument(current, expectedData);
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

      updateSelfDebtItem: async (itemId, patch, expectedData) => {
        return commitMutation((current) => {
          assertExpectedDocument(current, expectedData);
          const idx = current.selfDebtItems.findIndex(
            (item) => item.id === itemId,
          );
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
            ...(patch.boughtDate !== undefined
              ? { boughtDate: patch.boughtDate }
              : {}),
            ...(patch.refreshDate !== undefined
              ? { refreshDate: patch.refreshDate }
              : {}),
          };
          applyOptionalStringPatch(updated, 'category', patch.category);
          applyOptionalStringPatch(updated, 'note', patch.note);
          if (updated.name === existing.name && updated.purchasePrice === existing.purchasePrice &&
            updated.boughtDate === existing.boughtDate && updated.refreshDate === existing.refreshDate &&
            updated.category === existing.category && updated.note === existing.note)
            return { nextData: current, result: existing };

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

      closeSelfDebtItemEarly: async (itemId, closedEarlyDate, resalePrice, expectedData) => {
        const closeDate = closedEarlyDate ?? resolveToday();
        return commitMutation((current) => {
          assertExpectedDocument(current, expectedData);
          const idx = current.selfDebtItems.findIndex(
            (item) => item.id === itemId,
          );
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

      reopenSelfDebt: async (itemId, expectedData) => {
        return commitMutation((current) => {
          assertExpectedDocument(current, expectedData);
          const idx = current.selfDebtItems.findIndex(
            (item) => item.id === itemId,
          );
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

      deleteSelfDebtItem: async (itemId, expectedData) => {
        await commitMutation((current) => {
          assertExpectedDocument(current, expectedData);
          const exists = current.selfDebtItems.some(
            (item) => item.id === itemId,
          );
          if (!exists) {
            throw new Error(`Self-debt item "${itemId}" not found.`);
          }
          return {
            nextData: {
              ...current,
              selfDebtItems: current.selfDebtItems.filter(
                (item) => item.id !== itemId,
              ),
            },
            result: undefined,
          };
        });
      },
    };
  });
}

export const useFinerraStore = createFinerraStore();
