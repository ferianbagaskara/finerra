import type { FinerraStoreState } from '../store/useFinerraStore';

type StatusState = Pick<
  FinerraStoreState,
  | 'isSaving'
  | 'diskWriteError'
  | 'conflict'
  | 'fileConnectionStatus'
  | 'isDirty'
  | 'hasUnpersistedEdits'
>;
/** Only a clean, verified connected copy may claim to be saved to disk. */
export function deriveFileSaveStatus(
  state: StatusState,
  persistentBrowser: boolean,
) {
  if (state.isSaving) return 'saving';
  if (state.diskWriteError !== null || state.conflict !== null) return 'error';
  if (state.fileConnectionStatus === 'needs_permission') return 'reconnect';
  if (
    state.fileConnectionStatus === 'connected' &&
    !state.isDirty &&
    !state.hasUnpersistedEdits
  )
    return 'disk';
  if (state.hasUnpersistedEdits || !persistentBrowser) return 'temporary';
  return 'browser';
}
