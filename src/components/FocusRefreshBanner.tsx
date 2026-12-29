import React, { useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useFinerraStore } from '../store/useFinerraStore';
import { useI18n } from '../store/useLanguageStore';

export const FocusRefreshBanner: React.FC = () => {
  const { t } = useI18n();
  const newerDiskFile = useFinerraStore((s) => s.newerDiskFile);
  const conflict = useFinerraStore((s) => s.conflict);
  const fileName = useFinerraStore((s) => s.fileName);
  const reloadFromDisk = useFinerraStore((s) => s.reloadFromDisk);
  const dismissNewerDiskBanner = useFinerraStore((s) => s.dismissNewerDiskBanner);
  const pushToast = useFinerraStore((s) => s.pushToast);

  const [reloading, setReloading] = useState(false);

  if (!newerDiskFile || conflict) return null;

  const handleReload = async () => {
    setReloading(true);
    try {
      await reloadFromDisk();
    } catch {
      pushToast(t.banners.reloadFailed, 'error');
    } finally {
      setReloading(false);
    }
  };

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-hairline bg-surface px-4 py-2.5 text-[13px]"
    >
      <div className="flex items-center gap-2 text-ink-primary">
        <span
          className="h-2 w-2 rounded-full bg-tier-full-line"
          aria-hidden="true"
        />
        <span className="font-medium">{t.banners.newerFileDetected}</span>
        <span className="text-ink-muted tabular-nums">
          {t.banners.newerFileMeta(fileName, newerDiskFile.diskMeta.revision)}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={reloading}
          onClick={handleReload}
          className="inline-flex min-h-erra-control-touch cursor-pointer items-center gap-1.5 rounded-full bg-pill-active px-3.5 py-2 text-[12px] font-semibold text-pill-active-ink transition-opacity hover:opacity-90 disabled:opacity-60 min-[960px]:min-h-erra-control-desktop"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {t.banners.reload}
        </button>
        <button
          type="button"
          onClick={dismissNewerDiskBanner}
          aria-label={t.banners.dismissNewerFileAria}
          className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-ink-muted hover:bg-subtle hover:text-ink-primary min-[960px]:h-10 min-[960px]:w-10"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
