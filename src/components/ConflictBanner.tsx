import React, { useState } from 'react';
import { AlertTriangle, Download, RefreshCw, Save } from 'lucide-react';
import { useFinerraStore } from '../store/useFinerraStore';
import { useI18n } from '../store/useLanguageStore';

export const ConflictBanner: React.FC = () => {
  const { t } = useI18n();
  const conflict = useFinerraStore((s) => s.conflict);
  const fileName = useFinerraStore((s) => s.fileName);
  const downloadConflictLocalBackup = useFinerraStore((s) => s.downloadConflictLocalBackup);
  const reloadFromDisk = useFinerraStore((s) => s.reloadFromDisk);
  const overwriteDiskWithLocal = useFinerraStore((s) => s.overwriteDiskWithLocal);
  const pushToast = useFinerraStore((s) => s.pushToast);

  const [busy, setBusy] = useState<'reload' | 'overwrite' | null>(null);

  if (!conflict) return null;

  const handleReload = async () => {
    setBusy('reload');
    try {
      await reloadFromDisk();
    } catch {
      pushToast(t.banners.reloadFailed, 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleOverwrite = async () => {
    setBusy('overwrite');
    try {
      await overwriteDiskWithLocal();
    } catch {
      pushToast(t.banners.overwriteFailed, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      role="alert"
      className="rounded-2xl border border-delta-down/30 bg-surface px-4 py-3.5 min-[960px]:rounded-3xl"
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-2.5">
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-delta-down"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-ink-primary">
              {conflict.reason === 'stale_tab'
                ? t.banners.staleTabTitle(fileName)
                : t.banners.conflictTitle(fileName)}
            </p>
            <p className="mt-0.5 text-[12px] text-ink-muted tabular-nums">
              {conflict.reason === 'stale_tab'
                ? t.banners.staleTabDetail(
                    conflict.expectedMeta.revision,
                    conflict.diskMeta.revision,
                  )
                : t.banners.conflictDetail(
                    conflict.expectedMeta.revision,
                    conflict.diskMeta.revision,
                  )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadConflictLocalBackup()}
            className="inline-flex min-h-erra-control-touch cursor-pointer items-center gap-1.5 rounded-full border border-border-hairline bg-elevated px-3.5 py-2 text-[12px] font-semibold text-ink-primary transition-colors hover:bg-subtle min-[960px]:min-h-erra-control-desktop"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t.banners.downloadLocalCopy}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleReload}
            className="inline-flex min-h-erra-control-touch cursor-pointer items-center gap-1.5 rounded-full bg-pill-active px-3.5 py-2 text-[12px] font-semibold text-pill-active-ink transition-opacity hover:opacity-90 disabled:opacity-60 min-[960px]:min-h-erra-control-desktop"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            {t.banners.reloadLatest}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleOverwrite}
            className="inline-flex min-h-erra-control-touch cursor-pointer items-center gap-1.5 rounded-full border border-delta-down/40 bg-elevated px-3.5 py-2 text-[12px] font-semibold text-delta-down transition-colors hover:bg-subtle disabled:opacity-60 min-[960px]:min-h-erra-control-desktop"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            {t.banners.overwriteFile}
          </button>
        </div>
      </div>
    </div>
  );
};
