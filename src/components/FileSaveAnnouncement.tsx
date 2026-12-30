import { deriveFileSaveStatus } from '../lib/fileStatus';
import { isPersistentKvAvailable } from '../storage/kv';
import { useFinerraStore } from '../store/useFinerraStore';
import { useI18n } from '../store/useLanguageStore';

type Status = ReturnType<typeof deriveFileSaveStatus>;
type Translations = ReturnType<typeof useI18n>['t'];
export function fileSaveStatusLabel(t: Translations, status: Status) {
  return {
    saving: t.filePill.saving,
    error: t.filePill.saveError,
    reconnect: t.filePill.reconnect,
    disk: t.fileOnly.savedFile,
    temporary: t.comfort.temporaryCopy,
    browser: t.fileOnly.recoveryTitle,
  }[status];
}

/** Stable live node across welcome, linked-file writes and recovery. No file amounts or names. */
export function FileSaveAnnouncement() {
  const { t } = useI18n();
  const status = useFinerraStore((state) => {
    if (!state.isHydrated || !(state.fileHandle || state.workingCopyVersion !== null || state.isDirty || state.hasUnpersistedEdits || state.diskWriteError || state.conflict || state.isSaving)) return null;
    return deriveFileSaveStatus(state, isPersistentKvAvailable());
  });
  return <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-file-save-status>{status ? fileSaveStatusLabel(t, status) : ''}</div>;
}
