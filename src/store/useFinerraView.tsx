import { createContext, useContext } from 'react';
import { useStore, type StoreApi } from 'zustand';
import { useFinerraStore, type FinerraStoreState } from './useFinerraStore';

// Pages only need data and ephemeral viewing controls. The demo cannot receive
// a file handle, persistence action, or domain mutation through this interface.
export type FinerraViewState = Pick<
  FinerraStoreState,
  | 'data'
  | 'activeTab'
  | 'insightsRange'
  | 'privacyBlur'
  | 'setActiveTab'
  | 'setInsightsRange'
  | 'togglePrivacyBlur'
>;
export const FinerraViewContext =
  createContext<StoreApi<FinerraViewState> | null>(null);
export function useFinerraView<T>(selector: (state: FinerraViewState) => T): T {
  const preview = useContext(FinerraViewContext);
  return useStore(preview ?? useFinerraStore, selector);
}
