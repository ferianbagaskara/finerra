import React from 'react';
import { useHeaderDisclosure } from './useHeaderDisclosure';
import { fileSaveStatusLabel } from './FileSaveAnnouncement';
import {
  ChevronDown,
  Download,
  FileSpreadsheet,
  FolderOpen,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import { useFinerraStore } from '../store/useFinerraStore';
import { deriveFileSaveStatus } from '../lib/fileStatus';
import { isPersistentKvAvailable } from '../storage/kv';
import { useI18n } from '../store/useLanguageStore';

interface FileStatusPillProps {
  onOpenDataExports: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export const FileStatusPill: React.FC<FileStatusPillProps> = ({
  onOpenDataExports,
  open: controlledOpen,
  onOpenChange,
}) => {
  const { t } = useI18n();
  const fileConnectionStatus = useFinerraStore((s) => s.fileConnectionStatus);
  const fileHandle = useFinerraStore((s) => s.fileHandle);
  const fileName = useFinerraStore((s) => s.fileName);
  const isDirty = useFinerraStore((s) => s.isDirty);
  const hasUnpersistedEdits = useFinerraStore((s) => s.hasUnpersistedEdits);
  const isSaving = useFinerraStore((s) => s.isSaving);
  const diskWriteError = useFinerraStore((s) => s.diskWriteError);
  const conflict = useFinerraStore((s) => s.conflict);

  const recoveryArchives = useFinerraStore((s) => s.recoveryArchives);
  const downloadRecoveryCopy = useFinerraStore((s) => s.downloadRecoveryCopy);
  const exportJsonBackup = useFinerraStore((s) => s.exportJsonBackup);
  const retryDiskSave = useFinerraStore((s) => s.retryDiskSave);
  const regrantFilePermission = useFinerraStore((s) => s.regrantFilePermission);
  const closeActiveDocument = useFinerraStore((s) => s.closeActiveDocument);
  const pushToast = useFinerraStore((s) => s.pushToast);

  const { open, setOpen, closeAndRestore, panelId, containerRef, triggerRef } = useHeaderDisclosure(controlledOpen, onOpenChange);

  const isVolatile = hasUnpersistedEdits || !isPersistentKvAvailable();
  const isConnected = fileConnectionStatus === 'connected';
  const needsPermission = fileConnectionStatus === 'needs_permission';
  const hasError = diskWriteError !== null || conflict !== null;
  const hasUnsavedFallback =
    !isConnected && isDirty && !hasError && !needsPermission;

  const status = deriveFileSaveStatus(
    {
      isSaving,
      diskWriteError,
      conflict,
      fileConnectionStatus,
      isDirty,
      hasUnpersistedEdits,
    },
    isPersistentKvAvailable(),
  );
  const statusLabel = fileSaveStatusLabel(t, status);

  const statusSubtitle = (() => {
    if (isSaving) return t.filePill.saving;
    if (diskWriteError)
      return isVolatile
        ? t.comfort.temporaryCopyHelp
        : t.filePill.saveErrorSubtitle;
    if (conflict) return t.banners.conflictTitle(fileName);
    if (needsPermission) return t.filePill.permissionNeededSubtitle;
    if (isConnected && !isDirty && !hasUnpersistedEdits)
      return t.filePill.savedToDiskSubtitle;
    if (isVolatile) return t.comfort.temporaryCopyHelp;
    if (hasUnsavedFallback) return t.comfort.browserSavedHelp;
    if (isConnected && isDirty) return t.comfort.linkedFilePending;
    return t.comfort.browserSavedHelp;
  })();

  const dotClass = (() => {
    if (hasError) return 'bg-delta-down';
    if (isSaving || needsPermission || isDirty || status === 'temporary')
      return 'bg-[#F59E0B]';
    if (isConnected) return 'bg-delta-up';
    return 'bg-tier-full-line';
  })();

  const handleDownloadBackup = () => {
    closeAndRestore();
    try {
      exportJsonBackup();
    } catch {
      pushToast(t.dataExports.exportJsonFailed, 'error');
    }
  };

  const handleExportCsv = () => {
    triggerRef.current?.focus();
    setOpen(false);
    onOpenDataExports();
  };

  const handleRetryDiskSave = () => {
    closeAndRestore();
    void retryDiskSave().catch(() => {
      pushToast(t.banners.overwriteFailed, 'error');
    });
  };

  const handleReconnect = () => {
    closeAndRestore();
    void regrantFilePermission().catch(() => {
      pushToast(t.dataExports.reconnectFailed, 'error');
    });
  };

  const handleCloseSwitch = () => {
    setOpen(false);
    closeActiveDocument();
  };

  return (
    <div ref={containerRef} data-workspace-disclosure className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-label={t.filePill.menuAria(statusLabel)}
        aria-controls={panelId}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="inline-flex h-erra-control-touch cursor-pointer items-center gap-1.5 rounded-erra-pill border border-control-border bg-elevated px-2.5 text-[12px] font-medium text-ink-primary transition-colors hover:bg-subtle max-[380px]:max-w-[160px] max-[380px]:px-2 min-[60rem]:h-erra-control-desktop min-[60rem]:px-3 min-[60rem]:text-[13px] min-[60rem]:whitespace-nowrap"
      >
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`}
          aria-hidden="true"
        />
        <span className="truncate">{statusLabel}</span>
        <ChevronDown
          className="h-3.5 w-3.5 shrink-0 text-ink-muted"
          aria-hidden="true"
        />
      </button>

      <div
          id={panelId}
          hidden={!open}
          role="group"
          aria-label={t.filePill.actionsTitle}
          className="erra-header-disclosure-panel z-50 rounded-2xl border border-border-hairline bg-elevated p-[8px]"
        >
          {open && <>
          <div className="border-b border-border-hairline px-3 py-2">
            <p className="text-[14px] font-semibold text-ink-primary [overflow-wrap:anywhere]">
              {fileName}
            </p>
            <p className="mt-1 flex items-center gap-2 text-[14px] text-ink-muted">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`}
                aria-hidden="true"
              />
              <span className="min-w-0 leading-snug">{statusSubtitle}</span>
            </p>
            {isConnected && !isDirty && !hasUnpersistedEdits && !isSaving && !hasError &&
              <p className="mt-2 text-[14px] leading-snug text-ink-muted">{t.filePill.transferHint}</p>}
          </div>

          <div className="mt-1 flex flex-col gap-0.5">
            {needsPermission && (
              <button
                type="button"
                onClick={handleReconnect}
                className="flex min-h-erra-control-touch w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-ink-primary transition-colors hover:bg-subtle min-[60rem]:min-h-erra-control-desktop"
              >
                <FolderOpen
                  className="h-4 w-4 shrink-0 text-ink-muted"
                  aria-hidden="true"
                />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {t.dataExports.reconnectFile(fileName)}
                </span>
              </button>
            )}

            {(diskWriteError || (isConnected && isDirty)) &&
              fileHandle &&
              !needsPermission &&
              !conflict &&
              !isSaving && (
                <button
                  type="button"
                  onClick={handleRetryDiskSave}
                  className="flex min-h-erra-control-touch w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-ink-primary transition-colors hover:bg-subtle min-[60rem]:min-h-erra-control-desktop"
                >
                  <RefreshCw
                    className="h-4 w-4 shrink-0 text-ink-muted"
                    aria-hidden="true"
                  />
                  <span>
                    {diskWriteError
                      ? t.filePill.retryDiskSave
                      : t.comfort.saveToFile}
                  </span>
                </button>
              )}

            <button
              type="button"
              onClick={handleDownloadBackup}
              className="flex min-h-erra-control-touch w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-ink-primary transition-colors hover:bg-subtle min-[60rem]:min-h-erra-control-desktop"
            >
              <Download
                className="h-4 w-4 shrink-0 text-ink-muted"
                aria-hidden="true"
              />
              <span>{t.filePill.downloadBackupJson}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="flex min-h-erra-control-touch w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-ink-primary transition-colors hover:bg-subtle min-[60rem]:min-h-erra-control-desktop"
            >
              <FileSpreadsheet
                className="h-4 w-4 shrink-0 text-ink-muted"
                aria-hidden="true"
              />
              <span>{t.filePill.dataAndCsvExports}</span>
            </button>

            {recoveryArchives.length > 0 && (
              <details className="px-3 py-2 text-[14px]">
                <summary className="cursor-pointer min-h-11 flex items-center">{t.fileOnly.olderCopies}</summary>
                <div className="flex flex-col gap-1">
                  {recoveryArchives.map((copy, index) => (
                    <button type="button" key={index} className="min-h-11 rounded-xl px-2 py-2 text-left hover:bg-subtle [overflow-wrap:anywhere]" onClick={() => { downloadRecoveryCopy(copy); pushToast(t.fileOnly.downloadStarted); }}>
                      {t.fileOnly.downloadRecovery} · {index + 1} · {copy.fileName}
                    </button>
                  ))}
                </div>
              </details>
            )}

            <div className="my-1 h-px bg-border-hairline" aria-hidden="true" />

            <button
              type="button"
              onClick={handleCloseSwitch}
              className="flex min-h-erra-control-touch w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-ink-muted transition-colors hover:bg-subtle hover:text-ink-primary min-[60rem]:min-h-erra-control-desktop"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.filePill.closeSwitchFile}</span>
            </button>
          </div>
          </>}
        </div>
    </div>
  );
};
