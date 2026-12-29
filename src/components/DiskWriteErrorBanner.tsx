import React, { useState } from 'react';
import { AlertCircle, Download, FolderOpen, RefreshCw } from 'lucide-react';
import { useFinerraStore } from '../store/useFinerraStore';
import { useI18n } from '../store/useLanguageStore';

export const DiskWriteErrorBanner: React.FC = () => {
  const { t } = useI18n();
  const diskWriteError = useFinerraStore((s) => s.diskWriteError);
  const conflict = useFinerraStore((s) => s.conflict);
  const fileName = useFinerraStore((s) => s.fileName);
  const fileConnectionStatus = useFinerraStore((s) => s.fileConnectionStatus);
  const retryDiskSave = useFinerraStore((s) => s.retryDiskSave);
  const regrantFilePermission = useFinerraStore((s) => s.regrantFilePermission);
  const exportJsonBackup = useFinerraStore((s) => s.exportJsonBackup);
  const pushToast = useFinerraStore((s) => s.pushToast);

  const [busy, setBusy] = useState(false);

  if (!diskWriteError || conflict) return null;

  const needsPermission = fileConnectionStatus === 'needs_permission';

  const handlePrimary = async () => {
    setBusy(true);
    try {
      if (needsPermission) {
        await regrantFilePermission();
      } else {
        await retryDiskSave();
      }
    } catch {
      pushToast(
        needsPermission ? t.dataExports.reconnectFailed : t.banners.overwriteFailed,
        'error',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="alert"
      className="rounded-2xl border border-delta-down/30 bg-surface px-4 py-3.5 min-[960px]:rounded-3xl"
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-2.5">
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-delta-down"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-ink-primary">
              {t.banners.diskWriteErrorTitle(fileName)}
            </p>
            <p className="mt-0.5 text-[12px] leading-relaxed text-ink-muted">
              {diskWriteError} {t.banners.diskWriteErrorFallbackNote}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportJsonBackup()}
            className="inline-flex min-h-erra-control-touch cursor-pointer items-center gap-1.5 rounded-full border border-border-hairline bg-elevated px-3.5 py-2 text-[12px] font-semibold text-ink-primary transition-colors hover:bg-subtle min-[960px]:min-h-erra-control-desktop"
          >
            <Download className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
            <span>{t.filePill.downloadBackupJson}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePrimary()}
            className="inline-flex min-h-erra-control-touch cursor-pointer items-center gap-1.5 rounded-full bg-pill-active px-3.5 py-2 text-[12px] font-semibold text-pill-active-ink transition-opacity hover:opacity-90 disabled:opacity-60 min-[960px]:min-h-erra-control-desktop"
          >
            {needsPermission ? (
              <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{needsPermission ? t.banners.reconnectFile : t.banners.retryDiskSave}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
