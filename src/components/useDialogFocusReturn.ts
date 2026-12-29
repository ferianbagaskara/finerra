import { useRef } from 'react';

/** Controlled Radix dialogs have no Dialog.Trigger. Retain the real opener. */
export function useDialogFocusReturn() {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      const active = document.activeElement;
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
    },
    onCloseAutoFocus: (event: Event) => {
      const target = opener.current;
      opener.current = null;
      if (target?.isConnected && !target.matches(':disabled') && target.getClientRects().length) {
        event.preventDefault();
        target.focus({ preventScroll: true });
      }
    },
  };
}
