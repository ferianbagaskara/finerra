import { useRef } from 'react';

function hasUsableFocus(element: Element | null): element is Element {
  return Boolean(
    element && element !== document.body && element !== document.documentElement &&
    element.isConnected && element.getClientRects().length &&
    !element.matches(':disabled, [data-radix-focus-guard]'),
  );
}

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
      // Radix restores focus in a deferred unmount callback. The user may
      // already have moved to another real control (or opened another
      // disclosure/dialog) after the old modal disappeared. Never take
      // that newer focus away. Body and Radix guards are not usable focus
      // destinations, so ordinary Escape still returns to the opener.
      if (hasUsableFocus(document.activeElement)) {
        event.preventDefault();
        return;
      }
      if (target && hasUsableFocus(target)) {
        event.preventDefault();
        target.focus({ preventScroll: true });
      }
    },
  };
}
