import { createStore } from 'zustand/vanilla';
import { createExampleFinanceData } from '../engine/exampleData';
import type { FinerraViewState } from './useFinerraView';

export function isDemoCopyUnsafe(
  isDirty: boolean,
  hasUnpersistedEdits: boolean,
  persistentBrowser: boolean,
): boolean {
  return hasUnpersistedEdits || (isDirty && !persistentBrowser);
}

export const DEMO_SESSION_KEY = 'finerra-demo-preview';
export function isDemoSession(): boolean {
  try {
    return sessionStorage.getItem(DEMO_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}
export function setDemoSession(active: boolean): boolean {
  try {
    if (active) sessionStorage.setItem(DEMO_SESSION_KEY, '1');
    else sessionStorage.removeItem(DEMO_SESSION_KEY);
    return true;
  } catch {
    return false;
  }
}
export function createDemoView() {
  return createStore<FinerraViewState>((set) => ({
    data: createExampleFinanceData(),
    activeTab: 'overview',
    insightsRange: '6M',
    privacyBlur: false,
    setActiveTab: (activeTab) => set({ activeTab }),
    setInsightsRange: (insightsRange) => set({ insightsRange }),
    togglePrivacyBlur: () =>
      set((state) => ({ privacyBlur: !state.privacyBlur })),
  }));
}
