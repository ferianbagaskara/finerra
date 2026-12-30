import React, { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useI18n } from '../store/useLanguageStore';

/** Radix handles Escape at document capture; let the armed confirmation cancel first. */
export function preventDialogEscapeWhileConfirming(event: KeyboardEvent) {
  if (document.activeElement?.closest('[data-delete-confirmation]')) event.preventDefault();
}

interface ConfirmDeleteButtonProps {
  label: string;
  confirmLabel?: string;
  warning?: string;
  disabled?: boolean;
  onConfirm: () => void | Promise<void>;
  resetMs?: number;
  compact?: boolean;
}

export const ConfirmDeleteButton: React.FC<ConfirmDeleteButtonProps> = ({
  label,
  confirmLabel,
  warning,
  disabled = false,
  onConfirm,
  resetMs = 5_000,
  compact = false,
}) => {
  const { t } = useI18n();
  const resolvedConfirmLabel = confirmLabel ?? t.common.confirmDelete;

  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const timerRef = useRef<number | null>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmationRef = useRef<HTMLDivElement>(null);
  const wasArmed = useRef(false);
  const restoreOpener = useRef(false);
  const busyLock = useRef(false);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearTimer();
  }, []);

  // The confirmation is never time-limited while its controls have focus.
  // Leaving it restarts the existing cancellation timer without stealing focus.
  const scheduleReset = () => {
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      if (!confirmationRef.current?.contains(document.activeElement) && !busyLock.current) setArmed(false);
    }, resetMs);
  };
  const handleArm = () => {
    clearTimer();
    setArmed(true);
  };
  const handleCancel = () => {
    clearTimer();
    restoreOpener.current = true;
    setArmed(false);
  };
  const handleConfirm = async () => {
    if (busyLock.current) return;
    clearTimer();
    busyLock.current = true;
    setBusy(true);
    try {
      await onConfirm();
      restoreOpener.current = true;
      setArmed(false);
    } finally {
      busyLock.current = false;
      setBusy(false);
    }
  };
  useEffect(() => {
    if (armed && !wasArmed.current) {
      wasArmed.current = true;
      // No destructive action on the first Enter: focus Cancel, not Confirm.
      cancelRef.current?.focus();
    } else if (!armed && wasArmed.current) {
      wasArmed.current = false;
      if (restoreOpener.current) openerRef.current?.focus();
      restoreOpener.current = false;
    }
  }, [armed]);

  const confirmationEvents = {
    ref: confirmationRef,
    onFocus: clearTimer,
    onBlur: (event: React.FocusEvent<HTMLDivElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null) && !busyLock.current) scheduleReset();
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape' && !busyLock.current) {
        event.preventDefault();
        event.stopPropagation();
        handleCancel();
      }
    },
  };

  if (!armed) {
    if (compact) {
      return (
        <button
          ref={openerRef}
          type="button"
          disabled={disabled || busy}
          onClick={handleArm}
          aria-label={label}
          className="inline-flex min-h-erra-control-touch min-[960px]:min-h-erra-control-desktop cursor-pointer items-center gap-1 rounded-full border border-control-border bg-surface px-2 py-1 text-[11px] font-medium text-delta-down transition-colors hover:border-delta-down/40 hover:bg-badge-down-bg/50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Trash2 className="h-3 w-3" aria-hidden="true" />
          <span>{t.common.delete}</span>
        </button>
      );
    }

    return (
      <button
        ref={openerRef}
        type="button"
        disabled={disabled || busy}
        onClick={handleArm}
        className="inline-flex min-h-erra-control-touch cursor-pointer items-center gap-1.5 rounded-full border border-control-border bg-surface px-3.5 py-2 text-[13px] font-medium text-delta-down transition-colors hover:border-delta-down/40 hover:bg-badge-down-bg/50 disabled:cursor-not-allowed disabled:opacity-50 min-[960px]:min-h-erra-control-desktop"
      >
        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{label}</span>
      </button>
    );
  }

  if (compact) {
    return (
      <div {...confirmationEvents} data-delete-confirmation className="inline-flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={disabled || busy}
          onClick={handleConfirm}
          className="min-h-erra-control-touch min-[960px]:min-h-erra-control-desktop cursor-pointer rounded-full bg-badge-down-bg px-2.5 py-1 text-[11px] font-semibold text-badge-down-ink transition-colors hover:bg-badge-down-bg/80 disabled:opacity-50"
        >
          {busy ? t.common.deleting : resolvedConfirmLabel}
        </button>
        <button
          ref={cancelRef}
          type="button"
          disabled={busy}
          onClick={handleCancel}
          className="min-h-erra-control-touch min-[960px]:min-h-erra-control-desktop cursor-pointer rounded-full border border-control-border bg-surface px-2 py-1 text-[11px] font-medium text-ink-muted hover:text-ink-primary"
        >
          {t.common.cancel}
        </button>
      </div>
    );
  }

  return (
    <div {...confirmationEvents} data-delete-confirmation className="flex flex-col gap-2.5 rounded-xl border border-delta-down/30 bg-badge-down-bg/45 p-3">
      {warning && <p className="text-[12px] leading-snug text-badge-down-ink">{warning}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled || busy}
          onClick={handleConfirm}
          className="min-h-erra-control-touch min-[960px]:min-h-erra-control-desktop cursor-pointer rounded-full bg-badge-down-bg px-3.5 py-1.5 text-[12px] font-semibold text-badge-down-ink transition-colors hover:bg-badge-down-bg/80 disabled:opacity-50"
        >
          {busy ? t.common.deleting : resolvedConfirmLabel}
        </button>
        <button
          ref={cancelRef}
          type="button"
          disabled={busy}
          onClick={handleCancel}
          className="min-h-erra-control-touch min-[960px]:min-h-erra-control-desktop cursor-pointer rounded-full border border-control-border bg-surface px-3 py-1.5 text-[12px] font-medium text-ink-muted hover:text-ink-primary"
        >
          {t.common.cancel}
        </button>
        <span className="text-[11px] text-ink-muted">
          {t.common.resetsIn(Math.round(resetMs / 1000))}
        </span>
      </div>
    </div>
  );
};
