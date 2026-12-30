import React, { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useDialogFocusReturn } from './useDialogFocusReturn';
import { AlertTriangle, Check, Download, FileText, X } from 'lucide-react';
import { useFinerraStore } from '../store/useFinerraStore';
import { useI18n } from '../store/useLanguageStore';
import { formatFinerraFileError } from '../storage/fileSystem';

export const ReplaceDocumentDialog: React.FC = () => {
  const dialogFocus = useDialogFocusReturn();
  const { lang, t } = useI18n();
  const pending = useFinerraStore((s) => s.pendingReplacement);
  const confirmPendingReplacement = useFinerraStore((s) => s.confirmPendingReplacement);
  const cancelPendingReplacement = useFinerraStore((s) => s.cancelPendingReplacement);
  const exportJsonBackup = useFinerraStore((s) => s.exportJsonBackup);
  const pushToast = useFinerraStore((s) => s.pushToast);

  const [busy, setBusy] = useState(false);
  const [backupDownloaded, setBackupDownloaded] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!pending) return null;

  const handleOpenChange = (open: boolean) => {
    if (!open && !busy) {
      setBackupDownloaded(false);
      setErrorMessage(null);
      cancelPendingReplacement();
    }
  };

  const handleDownloadBackup = () => {
    setErrorMessage(null);
    try {
      exportJsonBackup();
      setBackupDownloaded(true);
    } catch (err) {
      setErrorMessage(formatFinerraFileError(err, lang));
    }
  };

  const handleConfirm = async () => {
    setErrorMessage(null);
    setBusy(true);
    try {
      await confirmPendingReplacement();
      setBackupDownloaded(false);
    } catch (err) {
      const msg = formatFinerraFileError(err, lang);
      setErrorMessage(msg);
      pushToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={true} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/25 dark:bg-black/50" />
        <Dialog.Content {...dialogFocus} className="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[calc(100%-2rem)] max-w-erra-dialog -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-border-hairline bg-surface outline-none min-[960px]:rounded-3xl">
          <div className="flex items-start justify-between gap-3 border-b border-border-hairline px-5 py-4">
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309] dark:text-[#FBBF24]"
                aria-hidden="true"
              />
              <div>
                <Dialog.Title className="text-[16px] font-semibold text-ink-primary">
                  {t.replaceDialog.title}
                </Dialog.Title>
                <Dialog.Description className="mt-1 text-[13px] leading-relaxed text-ink-muted">
                  {t.replaceDialog.description}
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close
              aria-label={t.replaceDialog.closeAria}
              disabled={busy}
              className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-transparent text-ink-muted hover:bg-subtle hover:text-ink-primary disabled:opacity-60 min-[960px]:h-10 min-[960px]:w-10"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="flex flex-col gap-4 overflow-y-auto px-5 py-4">
            {errorMessage && (
              <div
                role="alert"
                className="rounded-xl border border-delta-down/30 bg-surface px-3.5 py-2.5 text-[13px] text-ink-primary"
              >
                {errorMessage}
              </div>
            )}

            <div className="rounded-xl border border-border-hairline bg-subtle/60 p-3.5">
              <p className="text-[12px] font-medium text-ink-muted">
                {t.replaceDialog.currentHeading}
              </p>
              <p className="mt-1 truncate text-[14px] font-semibold text-ink-primary">
                {pending.currentFileName}
              </p>
            </div>

            <div className="rounded-xl border border-border-hairline bg-elevated p-3.5">
              <p className="text-[12px] font-medium text-ink-muted">
                {t.replaceDialog.candidateHeading}
              </p>
              <div className="mt-1.5 flex items-center gap-2.5">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border-hairline bg-subtle text-ink-primary">
                  <FileText className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-semibold text-ink-primary">
                    {pending.fileName}
                  </p>
                  <p className="text-[12px] text-ink-muted tabular-nums lining-nums">
                    {t.replaceDialog.currencyLabel(pending.currency)} ·{' '}
                    {t.replaceDialog.statsLine(
                      pending.accountCount,
                      pending.snapshotCount,
                      pending.selfDebtCount,
                      pending.revision,
                      pending.selfPlanCount,
                    )}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleDownloadBackup}
                className="inline-flex min-h-erra-control-touch w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-control-border bg-elevated px-4 py-2 text-[13px] font-semibold text-ink-primary transition-colors hover:bg-subtle disabled:opacity-60 min-[960px]:min-h-erra-control-desktop"
              >
                {backupDownloaded ? (
                  <Check className="h-4 w-4 text-delta-up" aria-hidden="true" />
                ) : (
                  <Download className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                )}
                <span>{t.replaceDialog.downloadBackupFirst}</span>
              </button>
              {backupDownloaded && (
                <p className="text-center text-[12px] text-delta-up">
                  {t.replaceDialog.backupDownloadedNote}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-hairline px-5 py-4">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleOpenChange(false)}
              className="inline-flex min-h-erra-control-touch cursor-pointer items-center justify-center rounded-full border border-control-border bg-elevated px-4 py-2 text-[14px] font-medium text-ink-primary transition-colors hover:bg-subtle disabled:opacity-60 min-[960px]:min-h-erra-control-desktop"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleConfirm()}
              className="inline-flex min-h-erra-control-touch cursor-pointer items-center justify-center rounded-full bg-cta-marigold px-5 py-2 text-[14px] font-semibold text-ink-on-bright transition-colors hover:bg-cta-marigold-hover disabled:opacity-60 min-[960px]:min-h-erra-control-desktop"
            >
              {busy ? t.replaceDialog.replacing : t.replaceDialog.confirmReplace}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
