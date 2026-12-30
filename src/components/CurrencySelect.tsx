import type { ComponentProps } from 'react';
import { CURRENCY_LIST } from '../engine/currency';
import { NativeSelect } from './NativeSelect';

/** One native list and currency labels for Welcome, Settings and Data exports. */
export function CurrencySelect(props: Omit<ComponentProps<typeof NativeSelect>, 'children'>) {
  return (
    <NativeSelect {...props}>
      {CURRENCY_LIST.map(({ code, symbol }) => <option key={code} value={code}>{code} ({symbol})</option>)}
    </NativeSelect>
  );
}
