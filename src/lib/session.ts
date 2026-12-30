import type { FinerraTab } from '../store/useFinerraStore';

export const ACTIVE_TAB_STORAGE_KEY = 'finerra-active-tab';

export const VALID_TABS: readonly FinerraTab[] = [
  'overview',
  'wealth',
  'self_debt',
  'self_plan',
  'insights',
] as const;

export interface SessionStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

function getDefaultLocalStorage(): SessionStorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isValidFinerraTab(value: unknown): value is FinerraTab {
  return typeof value === 'string' && (VALID_TABS as readonly string[]).includes(value);
}

/**
 * Reads the last selected workspace tab from app-scoped localStorage.
 * Returns 'overview' if missing, invalid, or storage is blocked.
 * Removes only an invalid `finerra-active-tab` key; never touches sibling keys.
 */
export function readStoredActiveTab(
  storage: SessionStorageLike | null | undefined = getDefaultLocalStorage(),
): FinerraTab {
  if (!storage) return 'overview';
  let raw: string | null = null;
  try {
    raw = storage.getItem(ACTIVE_TAB_STORAGE_KEY);
  } catch {
    return 'overview';
  }
  if (raw === null) return 'overview';
  if (isValidFinerraTab(raw)) return raw;
  try {
    storage.removeItem(ACTIVE_TAB_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors.
  }
  return 'overview';
}

/**
 * Persists the selected workspace tab in app-scoped localStorage.
 * Fails silently when storage is blocked or unavailable.
 */
export function writeStoredActiveTab(
  tab: FinerraTab,
  storage: SessionStorageLike | null | undefined = getDefaultLocalStorage(),
): void {
  if (!storage || !isValidFinerraTab(tab)) return;
  try {
    storage.setItem(ACTIVE_TAB_STORAGE_KEY, tab);
  } catch {
    // Ignore storage write errors.
  }
}
