import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Download,
  FilePlus,
  FileText,
  FileUp,
  Lock,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  CURRENCY_LIST,
  DEFAULT_CURRENCY,
  type CurrencyCode,
} from '../engine/currency';
import { createExampleFinanceData } from '../engine/exampleData';
import { formatLastOpened } from '../lib/format';
import { downloadFinerraJsonBackup } from '../storage/csvExport';
import {
  extractDroppedJsonInput,
  formatFinerraFileError,
} from '../storage/fileSystem';
import { isDemoCopyUnsafe } from '../store/demo';
import { isPersistentKvAvailable } from '../storage/kv';
import { useFinerraStore } from '../store/useFinerraStore';
import { useI18n } from '../store/useLanguageStore';
import { FinerraLogo, LogoMark } from './Logo';
import { SettingsPopover } from './SettingsPopover';

export const ConnectionGate: React.FC<{ onTryDemo: () => boolean }> = ({
  onTryDemo,
}) => {
  const { lang, t } = useI18n();
  const isSaving = useFinerraStore((s) => s.isSaving);
  const pendingReplacement = useFinerraStore((s) => s.pendingReplacement);
  const storageMode = useFinerraStore((s) => s.storageMode);
  const isSwitchingDocument = useFinerraStore((s) => s.isSwitchingDocument);
  const recentFile = useFinerraStore((s) => s.recentFile);
  const fileName = useFinerraStore((s) => s.fileName);
  const fileHandle = useFinerraStore((s) => s.fileHandle);
  const fileConnectionStatus = useFinerraStore((s) => s.fileConnectionStatus);
  const isDirty = useFinerraStore((s) => s.isDirty);
  const hasUnpersistedEdits = useFinerraStore((s) => s.hasUnpersistedEdits);
  const isVolatile = hasUnpersistedEdits || !isPersistentKvAvailable();
  const unsafeDemoCopy = isDemoCopyUnsafe(
    isDirty,
    hasUnpersistedEdits,
    isPersistentKvAvailable(),
  );
  const diskWriteError = useFinerraStore((s) => s.diskWriteError);
  const bootNotice = useFinerraStore((s) => s.bootNotice);
  const dismissBootNotice = useFinerraStore((s) => s.dismissBootNotice);
  const preservedIncompatibleData = useFinerraStore(
    (s) => s.preservedIncompatibleData,
  );
  const legacyRecoverableCopy = useFinerraStore((s) => s.legacyRecoverableCopy);
  const importLegacyWorkingCopy = useFinerraStore(
    (s) => s.importLegacyWorkingCopy,
  );
  const exportLegacyWorkingCopy = useFinerraStore(
    (s) => s.exportLegacyWorkingCopy,
  );
  const exportPreservedIncompatibleData = useFinerraStore(
    (s) => s.exportPreservedIncompatibleData,
  );
  const discardPreservedIncompatibleData = useFinerraStore(
    (s) => s.discardPreservedIncompatibleData,
  );

  const continueWithRecentFile = useFinerraStore(
    (s) => s.continueWithRecentFile,
  );
  const resumeCurrentDocument = useFinerraStore((s) => s.resumeCurrentDocument);
  const retryDiskSave = useFinerraStore((s) => s.retryDiskSave);
  const exportJsonBackup = useFinerraStore((s) => s.exportJsonBackup);
  const openLocalFile = useFinerraStore((s) => s.openLocalFile);
  const openDroppedFile = useFinerraStore((s) => s.openDroppedFile);
  const createNewFile = useFinerraStore((s) => s.createNewFile);
  const pushToast = useFinerraStore((s) => s.pushToast);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const dragDepthRef = useRef(0);

  const [isDragOver, setIsDragOver] = useState(false);
  const [busyAction, setBusyAction] = useState<
    'recent' | 'open' | 'create' | 'retry' | null
  >(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [newFileCurrency, setNewFileCurrency] =
    useState<CurrencyCode>(DEFAULT_CURRENCY);

  useEffect(() => {
    if (isSwitchingDocument) {
      headingRef.current?.focus();
    }
  }, [isSwitchingDocument]);

  const hasRecent = !isSwitchingDocument && recentFile !== null;
  const formattedLastOpened = recentFile
    ? formatLastOpened(recentFile.lastOpenedAt, lang)
    : null;
  const storageLabel =
    recentFile?.source === 'file_handle'
      ? fileConnectionStatus === 'needs_permission'
        ? `${t.gate.localFile} · ${t.gate.permissionNeeded}`
        : t.gate.localFile
      : recentFile?.isDirty
        ? `${t.gate.browserWorkingCopy} · ${t.gate.unsavedChanges}`
        : t.gate.browserWorkingCopy;
  const recentMetaLine = formattedLastOpened
    ? t.gate.lastOpened(formattedLastOpened, storageLabel)
    : storageLabel;

  const currentFileStatusLine = (() => {
    if (diskWriteError) return isVolatile ? t.comfort.temporaryCopyHelp : t.filePill.saveErrorSubtitle;
    if (fileConnectionStatus === 'connected' && !isDirty && !hasUnpersistedEdits)
      return t.filePill.savedToDiskSubtitle;
    if (fileConnectionStatus === 'needs_permission')
      return t.filePill.permissionNeededSubtitle;
    if (isVolatile) return t.comfort.temporaryCopyHelp;
    if (fileConnectionStatus === 'connected' && isDirty) return t.comfort.linkedFilePending;
    return t.comfort.browserSavedHelp;
  })();

  const handleContinueRecent = async () => {
    setErrorMessage(null);
    setBusyAction('recent');
    try {
      await continueWithRecentFile();
    } catch (err) {
      setErrorMessage(formatFinerraFileError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRetryDiskSave = async () => {
    setErrorMessage(null);
    setBusyAction('retry');
    try {
      await retryDiskSave();
    } catch (err) {
      setErrorMessage(formatFinerraFileError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenExisting = async () => {
    setErrorMessage(null);
    if (storageMode === 'file_system') {
      setBusyAction('open');
      try {
        await openLocalFile();
      } catch (err) {
        setErrorMessage(formatFinerraFileError(err, lang));
      } finally {
        setBusyAction(null);
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleImportBrowserCopy = () => {
    setErrorMessage(null);
    fileInputRef.current?.click();
  };

  const handleFileInputChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    setBusyAction('open');
    try {
      await openDroppedFile({ kind: 'file', file });
    } catch (err) {
      setErrorMessage(formatFinerraFileError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateNew = async () => {
    setErrorMessage(null);
    setBusyAction('create');
    try {
      await createNewFile(undefined, newFileCurrency);
    } catch (err) {
      setErrorMessage(formatFinerraFileError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadBackup = () => {
    setErrorMessage(null);
    try {
      exportJsonBackup();
    } catch (err) {
      setErrorMessage(formatFinerraFileError(err, lang));
    }
  };

  const handleDownloadExampleData = () => {
    setErrorMessage(null);
    try {
      downloadFinerraJsonBackup(createExampleFinanceData(), {
        filename: 'example-finance-data.json',
      });
      pushToast(t.gate.downloadedExampleToast, 'info');
    } catch (err) {
      setErrorMessage(formatFinerraFileError(err, lang));
    }
  };

  const handleDragEnter = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragOver(false);
    setErrorMessage(null);
    setBusyAction('open');

    try {
      const dropped = await extractDroppedJsonInput(
        e.dataTransfer,
        storageMode === 'file_system',
      );
      if (!dropped) {
        setErrorMessage(t.gate.invalidDrop);
        return;
      }
      await openDroppedFile(dropped);
    } catch (err) {
      setErrorMessage(formatFinerraFileError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const isBusy = busyAction !== null;
  const openIsPrimary = !isSwitchingDocument && !hasRecent;

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink-primary">
      {/* Minimal Top Header */}
      <header className="w-full">
        <div className="mx-auto flex min-h-[76px] max-w-[1200px] items-center justify-between gap-3 px-4 py-4 min-[960px]:min-h-[82px] min-[960px]:px-6">
          <FinerraLogo markSize={24} />
          <div className="flex items-center">
            <SettingsPopover showCurrency={false} />
          </div>
        </div>
      </header>

      {/* Centered 560px Welcome / Switch Card */}
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-6 min-[960px]:py-12">
        <section
          aria-labelledby="connection-gate-title"
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={(e) => void handleDrop(e)}
          className={`w-full max-w-[560px] rounded-2xl border bg-surface p-5 transition-colors min-[960px]:rounded-3xl min-[960px]:p-8 ${
            isDragOver
              ? 'border-dashed border-ink-slate bg-elevated'
              : 'border-border-hairline'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => void handleFileInputChange(e)}
          />

          {/* Card Header */}
          <div className="text-center">
            <LogoMark size={36} className="mx-auto" />
            <h1
              ref={headingRef}
              id="connection-gate-title"
              tabIndex={-1}
              className="mt-4 text-[20px] leading-[26px] font-semibold tracking-[-0.02em] text-ink-primary outline-none min-[960px]:text-[22px]"
            >
              {isSwitchingDocument ? t.gate.switchTitle : t.gate.title}
            </h1>
            <p className="mx-auto mt-2 max-w-[440px] text-[14px] leading-relaxed text-ink-muted">
              {isSwitchingDocument ? (
                t.gate.switchSubtitle
              ) : (
                <>
                  {t.gate.subtitleBefore}
                  <span className="font-medium text-ink-primary">
                    finance-data.json
                  </span>
                  {t.gate.subtitleAfter}
                </>
              )}
            </p>
          </div>

          {/* Non-fatal Corrupted / Preserved Data Notice */}
          {(bootNotice || preservedIncompatibleData) && (
            <div
              role="status"
              className="mt-5 flex items-start gap-2.5 rounded-xl border border-border-hairline bg-subtle/60 px-3.5 py-3 text-[13px] text-ink-primary"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309] dark:text-[#FBBF24]"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p>{bootNotice ?? t.gate.corruptedCacheNotice}</p>
                {preservedIncompatibleData && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          exportPreservedIncompatibleData();
                        } catch (err) {
                          setErrorMessage(formatFinerraFileError(err, lang));
                        }
                      }}
                      className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-full border border-border-hairline bg-surface px-4 py-2 text-[12px] font-semibold text-ink-primary transition-colors hover:bg-subtle min-[960px]:min-h-[40px]"
                    >
                      {t.gate.exportPreservedData}
                    </button>
                    <button
                      type="button"
                      onClick={() => void discardPreservedIncompatibleData()}
                      className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-full px-3 py-2 text-[12px] font-medium text-ink-muted transition-colors hover:bg-surface hover:text-ink-primary min-[960px]:min-h-[40px]"
                    >
                      {t.gate.discardPreservedData}
                    </button>
                  </div>
                )}
              </div>
              {!preservedIncompatibleData && (
                <button
                  type="button"
                  onClick={dismissBootNotice}
                  aria-label={t.common.dismissNotice}
                  className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-muted hover:bg-surface hover:text-ink-primary"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {/* Non-destructive Legacy FINANS Copy Recovery */}
          {legacyRecoverableCopy && (
            <div
              role="status"
              className="mt-5 flex items-start gap-2.5 rounded-xl border border-border-hairline bg-subtle/60 px-3.5 py-3 text-[13px] text-ink-primary"
            >
              <FileText
                className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink-primary">
                  {t.gate.legacyRecoveryTitle}
                </p>
                <p className="mt-0.5 text-[12px] leading-relaxed text-ink-muted">
                  {t.gate.legacyRecoveryDescription(
                    legacyRecoverableCopy.fileName,
                    legacyRecoverableCopy.data.accounts.length,
                  )}
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setErrorMessage(null);
                      setBusyAction('recent');
                      void importLegacyWorkingCopy()
                        .catch((err) =>
                          setErrorMessage(formatFinerraFileError(err, lang)),
                        )
                        .finally(() => setBusyAction(null));
                    }}
                    className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-full border border-border-hairline bg-surface px-4 py-2 text-[12px] font-semibold text-ink-primary transition-colors hover:bg-elevated disabled:opacity-60 min-[960px]:min-h-[40px]"
                  >
                    {t.gate.importLegacyCopy}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      try {
                        exportLegacyWorkingCopy();
                      } catch (err) {
                        setErrorMessage(formatFinerraFileError(err, lang));
                      }
                    }}
                    className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-full px-3 py-2 text-[12px] font-medium text-ink-muted transition-colors hover:bg-surface hover:text-ink-primary disabled:opacity-60 min-[960px]:min-h-[40px]"
                  >
                    {t.gate.exportLegacyBackup}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Inline Validation / File Error */}
          {errorMessage && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-xl border border-delta-down/30 bg-surface px-3.5 py-3 text-[13px] text-ink-primary"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-delta-down"
                aria-hidden="true"
              />
              <p className="min-w-0 flex-1">{errorMessage}</p>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                aria-label={t.common.dismissError}
                className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-muted hover:bg-subtle hover:text-ink-primary"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Switch Mode: Current File Panel */}
          {isSwitchingDocument && (
            <div className="mt-5">
              <p className="mb-2 text-[12px] font-medium text-ink-muted">
                {t.gate.currentFile}
              </p>
              <div className="rounded-2xl border border-border-hairline bg-subtle/60 p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-hairline bg-elevated text-ink-primary">
                    <FileText className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-semibold text-ink-primary">
                      {fileName}
                    </p>
                    <p className="mt-0.5 text-[12px] text-ink-muted">
                      {currentFileStatusLine}
                    </p>
                  </div>
                </div>
                <div className="mt-3.5 flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={resumeCurrentDocument}
                    className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-cta-marigold px-4 py-2 text-[14px] font-semibold text-ink-on-bright transition-colors hover:bg-cta-marigold-hover disabled:opacity-60 min-[960px]:min-h-[40px]"
                  >
                    <span>{t.gate.resumeCurrentFile}</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleDownloadBackup}
                    className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-border-hairline bg-elevated px-4 py-2 text-[14px] font-medium text-ink-primary transition-colors hover:bg-subtle disabled:opacity-60 min-[960px]:min-h-[40px]"
                  >
                    <Download
                      className="h-4 w-4 text-ink-muted"
                      aria-hidden="true"
                    />
                    <span>{t.filePill.downloadBackupJson}</span>
                  </button>
                  {diskWriteError && fileHandle && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRetryDiskSave()}
                      className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-border-hairline bg-elevated px-4 py-2 text-[14px] font-medium text-ink-primary transition-colors hover:bg-subtle disabled:opacity-60 min-[960px]:min-h-[40px]"
                    >
                      <RefreshCw
                        className="h-4 w-4 text-ink-muted"
                        aria-hidden="true"
                      />
                      <span>{t.filePill.retryDiskSave}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Welcome Mode: Recent / Reconnect Panel */}
          {hasRecent && recentFile && (
            <div className="mt-5">
              <p className="mb-2 text-[12px] font-medium text-ink-muted">
                {t.gate.recent}
              </p>
              <div className="rounded-2xl border border-border-hairline bg-subtle/60 p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-hairline bg-elevated text-ink-primary">
                    <FileText className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-semibold text-ink-primary">
                      {recentFile.fileName}
                    </p>
                    <p className="mt-0.5 text-[12px] text-ink-muted tabular-nums">
                      {recentMetaLine}
                    </p>
                  </div>
                </div>
                <div className="mt-3.5 flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleContinueRecent()}
                    className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-cta-marigold px-4 py-2 text-[14px] font-semibold text-ink-on-bright transition-colors hover:bg-cta-marigold-hover disabled:opacity-60 min-[960px]:min-h-[40px]"
                  >
                    <span>
                      {busyAction === 'recent'
                        ? t.gate.opening
                        : t.gate.continueWithFile}
                    </span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                  {recentFile.isDirty && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={handleDownloadBackup}
                      className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-border-hairline bg-elevated px-4 py-2 text-[14px] font-medium text-ink-primary transition-colors hover:bg-subtle disabled:opacity-60 min-[960px]:min-h-[40px]"
                    >
                      <Download
                        className="h-4 w-4 text-ink-muted"
                        aria-hidden="true"
                      />
                      <span>{t.filePill.downloadBackupJson}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Centered Action Stack */}
          <div className="mt-5 flex flex-col gap-2.5">
            {(isSwitchingDocument || hasRecent) && (
              <div className="mb-1 flex items-center gap-3" aria-hidden="true">
                <div className="h-px flex-1 bg-border-hairline" />
                <span className="text-[12px] text-ink-muted">
                  {t.common.or}
                </span>
                <div className="h-px flex-1 bg-border-hairline" />
              </div>
            )}

            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleOpenExisting()}
              className={`inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-full px-4 py-2 text-[14px] font-semibold transition-colors disabled:opacity-60 min-[960px]:min-h-[40px] ${
                openIsPrimary
                  ? 'bg-cta-marigold text-ink-on-bright hover:bg-cta-marigold-hover'
                  : 'border border-border-hairline bg-elevated text-ink-primary hover:bg-subtle'
              }`}
            >
              <FileUp
                className={`h-4 w-4 shrink-0 ${openIsPrimary ? '' : 'text-ink-muted'}`}
                aria-hidden="true"
              />
              <span>
                {busyAction === 'open' ? t.gate.opening : t.gate.openExisting}
              </span>
            </button>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleCreateNew()}
                className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-full border border-border-hairline bg-elevated px-4 py-2 text-[14px] font-semibold text-ink-primary transition-colors hover:bg-subtle disabled:opacity-60 min-[960px]:min-h-[40px]"
              >
                <FilePlus
                  className="h-4 w-4 shrink-0 text-ink-muted"
                  aria-hidden="true"
                />
                <span>
                  {busyAction === 'create' ? t.gate.creating : t.gate.createNew}
                </span>
              </button>
              <div className="flex items-center justify-between gap-2 sm:justify-start">
                <label
                  htmlFor="gate-currency"
                  className="text-[12px] font-medium text-ink-muted sm:sr-only"
                >
                  {t.gate.currencyLabel}
                </label>
                <select
                  id="gate-currency"
                  aria-label={t.gate.currencyLabel}
                  value={newFileCurrency}
                  onChange={(e) =>
                    setNewFileCurrency(e.target.value as CurrencyCode)
                  }
                  disabled={isBusy}
                  className="min-h-[44px] cursor-pointer rounded-xl border border-border-hairline bg-elevated px-3 py-2 text-[13px] font-medium text-ink-primary outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pill-active disabled:opacity-60 min-[960px]:min-h-[40px]"
                >
                  {CURRENCY_LIST.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} ({c.symbol})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {storageMode === 'file_system' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={handleImportBrowserCopy}
                className="mt-0.5 inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-full px-3 text-[12px] font-medium text-ink-muted underline underline-offset-4 transition-colors hover:text-ink-primary disabled:opacity-60 min-[960px]:min-h-[36px]"
              >
                {t.gate.importAsBrowserCopy}
              </button>
            )}
          </div>

          {/* Card Footer */}
          <div className="mt-6 flex flex-col items-center gap-2 border-t border-border-hairline pt-4 text-center text-[12px] text-ink-muted">
            <p>{t.gate.dropHint}</p>
            <div className="flex items-center justify-center gap-2">
              <Lock
                className="h-3.5 w-3.5 shrink-0 text-ink-muted"
                aria-hidden="true"
              />
              <span>{t.gate.privacyGuarantee}</span>
            </div>
            <button
              type="button"
              disabled={
                unsafeDemoCopy ||
                busyAction !== null ||
                isSaving ||
                pendingReplacement !== null
              }
              aria-describedby={unsafeDemoCopy ? 'demo-backup-hint' : undefined}
              onClick={() => {
                if (!onTryDemo())
                  setErrorMessage(
                    unsafeDemoCopy
                      ? t.comfort.demoNeedsBackup
                      : t.comfort.demoUnavailable,
                  );
              }}
              className="min-h-[44px] cursor-pointer rounded-full border border-border-hairline px-4 text-[13px] font-semibold text-ink-primary disabled:opacity-50"
            >
              {t.comfort.tryDemo}
            </button>
            {unsafeDemoCopy && (
              <p id="demo-backup-hint">{t.comfort.demoNeedsBackup}</p>
            )}
            <p>
              {t.gate.newToFinerra}{' '}
              <button
                type="button"
                onClick={handleDownloadExampleData}
                className="cursor-pointer rounded-sm text-ink-muted underline underline-offset-4 transition-colors hover:text-ink-primary"
              >
                {t.gate.downloadExample}
              </button>
            </p>
          </div>
        </section>

        {/* Page Footer */}
        <footer className="mt-6 text-center text-[12px] text-ink-muted">
          {t.gate.footer}
        </footer>
      </main>
    </div>
  );
};
