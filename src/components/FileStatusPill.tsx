import React, { useEffect, useRef, useState } from 'react';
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

  const exportJsonBackup = useFinerraStore((s) => s.exportJsonBackup);
  const quickSave = useFinerraStore((s) => s.quickSave);
  const retryDiskSave = useFinerraStore((s) => s.retryDiskSave);
  const regrantFilePermission = useFinerraStore((s) => s.regrantFilePermission);
  const closeActiveDocument = useFinerraStore((s) => s.closeActiveDocument);
  const pushToast = useFinerraStore((s) => s.pushToast);

  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (next: boolean) => {
    if (onOpenChange) onOpenChange(next);
    else setInternalOpen(next);
  };

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const isVolatile = hasUnpersistedEdits || !isPersistentKvAvailable();
  const isConnected = fileConnectionStatus === 'connected';
  const needsPermission = fileConnectionStatus === 'needs_permission';
  const hasError = diskWriteError !== null || conflict !== null;
  const hasUnsavedFallback =
    !isConnected && isDirty && !hasError && !needsPermission;

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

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
  const statusLabel = {
    saving: t.filePill.saving,
    error: t.filePill.saveError,
    reconnect: t.filePill.reconnect,
    disk: t.filePill.savedToDisk,
    temporary: t.comfort.temporaryCopy,
    browser: t.comfort.browserSaved,
  }[status];

  const statusSubtitle = (() => {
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
    setOpen(false);
    if (!isConnected) {
      void quickSave().catch(() => {
        pushToast(t.dataExports.exportJsonFailed, 'error');
      });
      return;
    }
    try {
      exportJsonBackup();
    } catch {
      pushToast(t.dataExports.exportJsonFailed, 'error');
    }
  };

  const handleExportCsv = () => {
    setOpen(false);
    onOpenDataExports();
  };

  const handleRetryDiskSave = () => {
    setOpen(false);
    void retryDiskSave().catch(() => {
      pushToast(t.banners.overwriteFailed, 'error');
    });
  };

  const handleReconnect = () => {
    setOpen(false);
    void regrantFilePermission().catch(() => {
      pushToast(t.dataExports.reconnectFailed, 'error');
    });
  };

  const handleCloseSwitch = () => {
    setOpen(false);
    closeActiveDocument();
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-label={t.filePill.menuAria(statusLabel)}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-full border border-border-hairline bg-elevated px-2.5 text-[12px] font-medium text-ink-primary transition-colors hover:bg-subtle max-[380px]:max-w-[104px] max-[380px]:px-2 max-[380px]:text-[11px] min-[960px]:h-10 min-[960px]:px-3 min-[960px]:text-[13px] min-[960px]:whitespace-nowrap"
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

      {open && (
        <div
          role="menu"
          aria-label={t.filePill.menuAria(fileName)}
          className="fixed right-4 top-[4.75rem] z-50 w-[min(18rem,calc(100vw-2rem))] rounded-2xl border border-border-hairline bg-elevated p-2 min-[960px]:absolute min-[960px]:top-full min-[960px]:right-0 min-[960px]:mt-2"
        >
          <div className="border-b border-border-hairline px-3 py-2">
            <p className="truncate text-[13px] font-semibold text-ink-primary">
              {fileName}
            </p>
            <p className="mt-1 flex items-center gap-2 text-[12px] text-ink-muted">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`}
                aria-hidden="true"
              />
              <span className="min-w-0 leading-snug">{statusSubtitle}</span>
            </p>
          </div>

          <div className="mt-1 flex flex-col gap-0.5">
            {needsPermission && (
              <button
                type="button"
                role="menuitem"
                onClick={handleReconnect}
                className="flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-ink-primary transition-colors hover:bg-subtle min-[960px]:min-h-[40px]"
              >
                <FolderOpen
                  className="h-4 w-4 shrink-0 text-ink-muted"
                  aria-hidden="true"
                />
                <span className="truncate">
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
                  role="menuitem"
                  onClick={handleRetryDiskSave}
                  className="flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-ink-primary transition-colors hover:bg-subtle min-[960px]:min-h-[40px]"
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
              role="menuitem"
              onClick={handleDownloadBackup}
              className="flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-ink-primary transition-colors hover:bg-subtle min-[960px]:min-h-[40px]"
            >
              <Download
                className="h-4 w-4 shrink-0 text-ink-muted"
                aria-hidden="true"
              />
              <span>{t.filePill.downloadBackupJson}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={handleExportCsv}
              className="flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-ink-primary transition-colors hover:bg-subtle min-[960px]:min-h-[40px]"
            >
              <FileSpreadsheet
                className="h-4 w-4 shrink-0 text-ink-muted"
                aria-hidden="true"
              />
              <span>{t.filePill.dataAndCsvExports}</span>
            </button>

            <div className="my-1 h-px bg-border-hairline" aria-hidden="true" />

            <button
              type="button"
              role="menuitem"
              onClick={handleCloseSwitch}
              className="flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-ink-muted transition-colors hover:bg-subtle hover:text-ink-primary min-[960px]:min-h-[40px]"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.filePill.closeSwitchFile}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
