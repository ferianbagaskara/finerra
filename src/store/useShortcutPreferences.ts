import { create } from 'zustand';

const KEY = 'finerra-single-key-shortcuts';
function readPreference(): boolean {
  try { return localStorage.getItem(KEY) !== 'off'; }
  catch { return true; }
}

export const useShortcutPreferences = create<{
  singleKey: boolean;
  setSingleKey: (enabled: boolean) => void;
}>((set) => ({
  singleKey: readPreference(),
  setSingleKey: (singleKey) => {
    try { localStorage.setItem(KEY, singleKey ? 'on' : 'off'); } catch { /* session-only preference */ }
    set({ singleKey });
  },
}));
