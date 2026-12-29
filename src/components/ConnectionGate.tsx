import React, { useEffect, useRef, useState } from 'react';
import { Download, FilePlus, FolderOpen, Lock } from 'lucide-react';
import {
  CURRENCY_LIST,
  DEFAULT_CURRENCY,
  type CurrencyCode,
} from '../engine/currency';
import { createExampleFinanceData } from '../engine/exampleData';
import { downloadFinerraJsonBackup } from '../storage/csvExport';
import { formatFinerraFileError } from '../storage/fileSystem';
import { isPersistentKvAvailable } from '../storage/kv';
import { isDemoCopyUnsafe } from '../store/demo';
import { canEditFile, useFinerraStore } from '../store/useFinerraStore';
import { useI18n } from '../store/useLanguageStore';
import { FinerraLogo, LogoMark } from './Logo';
import { SettingsPopover } from './SettingsPopover';

const button =
  'inline-flex min-h-erra-control-touch w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-control-border bg-elevated px-4 py-2 text-[14px] font-medium text-ink-primary hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-50';
export const ConnectionGate: React.FC<{ onTryDemo: () => boolean }> = ({
  onTryDemo,
}) => {
  const { lang, t } = useI18n();
  const state = useFinerraStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currency, setCurrency] = useState<CurrencyCode>(DEFAULT_CURRENCY);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (state.isSwitchingDocument) headingRef.current?.focus();
  }, [state.isSwitchingDocument]);
  const supported = state.storageMode === 'file_system';
  const blocked = busy || state.isSaving || state.pendingReplacement !== null;
  const recovery =
    state.workingCopyVersion !== null ||
    state.isDirty ||
    state.hasUnpersistedEdits ||
    state.diskWriteError !== null ||
    state.conflict !== null;
  const unsafeDemo = isDemoCopyUnsafe(
    state.isDirty,
    state.hasUnpersistedEdits,
    isPersistentKvAvailable(),
  );
  const act = async (work: () => unknown) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(formatFinerraFileError(err, lang));
    } finally {
      setBusy(false);
    }
  };
  const download = () => {
    state.downloadRecoveryCopy();
    state.pushToast(t.fileOnly.downloadStarted, 'info');
  };
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink-primary">
      <header className="w-full">
        <div className="mx-auto flex min-h-erra-header-mobile max-w-erra-frame items-center justify-between gap-3 px-erra-gutter-mobile py-4 min-[960px]:min-h-erra-header-desktop min-[960px]:px-erra-gutter-desktop">
          <FinerraLogo markSize={24} />
          <SettingsPopover showCurrency={false} />
        </div>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-6 min-[960px]:py-12">
        <section
          aria-labelledby="connection-gate-title"
          className="w-full max-w-erra-dialog rounded-2xl border border-border-hairline bg-surface p-5 min-[960px]:rounded-3xl min-[960px]:p-8"
        >
          <div className="text-center">
            <LogoMark size={36} className="mx-auto" />
            <h1
              ref={headingRef}
              tabIndex={-1}
              id="connection-gate-title"
              className="mt-4 text-[20px] font-semibold tracking-[-0.02em] min-[960px]:text-[22px]"
            >
              {state.isSwitchingDocument ? t.gate.switchTitle : t.gate.title}
            </h1>
            <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">
              {t.fileOnly.fileHelp}
            </p>
          </div>
          {!supported && (
            <p
              role="status"
              className="mt-5 rounded-xl border border-border-hairline bg-subtle p-3 text-[13px] leading-relaxed"
            >
              {t.fileOnly.unsupported}
            </p>
          )}
          {(error || state.bootNotice) && (
            <p
              role="alert"
              className="mt-5 rounded-xl border border-delta-down/30 p-3 text-[13px]"
            >
              {error ?? state.bootNotice}
            </p>
          )}
          {recovery && (
            <section
              aria-label={t.fileOnly.recoveryTitle}
              className="mt-5 rounded-2xl border border-border-hairline bg-subtle p-4"
            >
              <h2 className="text-[14px] font-semibold">
                {t.fileOnly.recoveryTitle}
              </h2>
              <p className="mt-1 break-words text-[13px]">{state.fileName}</p>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">
                {t.fileOnly.recoveryHelp}
              </p>
              <div className="mt-3 flex flex-col gap-2">
                <button
                  className={button}
                  disabled={blocked}
                  onClick={() => void act(download)}
                >
                  <Download size={16} />
                  {t.fileOnly.downloadRecovery}
                </button>
                {supported && (
                  <button
                    className={button}
                    disabled={blocked}
                    onClick={() =>
                      void act(() =>
                        state.saveAsNewLocalFile(`recovered-${state.fileName}`),
                      )
                    }
                  >
                    {t.fileOnly.saveRecovery}
                  </button>
                )}
                {supported &&
                  state.fileHandle &&
                  state.lastSyncedRaw &&
                  !state.hasUnpersistedEdits &&
                  !state.conflict &&
                  !state.newerDiskFile && (
                    <button
                      className={button}
                      disabled={blocked}
                      onClick={() => void act(state.retryDiskSave)}
                    >
                      {t.filePill.retryDiskSave}
                    </button>
                  )}
              </div>
            </section>
          )}
          {!recovery && state.fileHandle && (
            <div className="mt-5 rounded-2xl border border-border-hairline p-4">
              <p className="mb-3 break-words text-[13px]">{state.fileName}</p>
              <button
                className={button}
                disabled={blocked || !supported}
                onClick={() =>
                  void act(() =>
                    canEditFile({ ...state, isDocumentOpen: true })
                      ? state.resumeCurrentDocument()
                      : state.regrantFilePermission(),
                  )
                }
              >
                {state.newerDiskFile
                  ? t.fileOnly.reload
                  : state.fileConnectionStatus === 'needs_permission'
                    ? t.fileOnly.reconnect
                    : t.gate.continueWithFile}
              </button>
            </div>
          )}
          {state.preservedIncompatibleData && (
            <div className="mt-5">
              <button
                className={button}
                disabled={blocked}
                onClick={() => void act(state.exportPreservedIncompatibleData)}
              >
                {t.gate.exportPreservedData}
              </button>
            </div>
          )}
          {state.legacyRecoverableCopy && (
            <div className="mt-5">
              <p className="mb-2 text-[13px]">{t.gate.legacyRecoveryTitle}</p>
              <button
                className={button}
                disabled={blocked}
                onClick={() => void act(state.exportLegacyWorkingCopy)}
              >
                {t.fileOnly.downloadRecovery}
              </button>
            </div>
          )}
          {state.recoveryArchives.length > 0 && (
            <details className="mt-5 text-[13px]">
              <summary className="cursor-pointer py-3">
                {t.fileOnly.olderCopies}
              </summary>
              <div className="flex flex-col gap-2">
                {state.recoveryArchives.map((copy, index) => (
                  <button
                    className={button}
                    key={index}
                    disabled={blocked}
                    onClick={() =>
                      void act(() => state.downloadRecoveryCopy(copy))
                    }
                  >
                    <span className="min-w-0 break-words">
                      {t.fileOnly.downloadRecovery} · {index + 1} ·{' '}
                      {copy.fileName}
                    </span>
                  </button>
                ))}
              </div>
            </details>
          )}
          <div className="mt-5 flex flex-col gap-2.5">
            <button
              className={
                recovery
                  ? button
                  : button
                      .replace('border-control-border', 'border-transparent')
                      .replace('bg-elevated', 'bg-cta-marigold')
                      .replace('text-ink-primary', 'text-ink-on-bright')
                      .replace(
                        'hover:bg-subtle',
                        'hover:bg-cta-marigold-hover',
                      ) + ' font-semibold'
              }
              disabled={blocked || !supported}
              onClick={() => void act(state.openLocalFile)}
            >
              <FolderOpen size={16} />
              {t.gate.openExisting}
            </button>
            <button
              className={button}
              disabled={blocked || !supported}
              onClick={() =>
                void act(() =>
                  state.createNewFile('finance-data.json', currency),
                )
              }
            >
              <FilePlus size={16} />
              {t.gate.createNew}
            </button>
            <label className="flex items-center justify-between gap-3 text-[12px] text-ink-muted">
              {t.gate.currencyLabel}
              <select
                aria-label={t.gate.currencyLabel}
                className="min-h-erra-control-touch max-w-[65%] rounded-xl border border-border-hairline bg-elevated px-3 text-[13px] text-ink-primary"
                value={currency}
                disabled={blocked || !supported}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              >
                {CURRENCY_LIST.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} ({c.symbol})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-6 flex flex-col items-center gap-3 border-t border-border-hairline pt-4 text-center text-[12px] leading-relaxed text-ink-muted">
            <p>{t.fileOnly.syncHelp}</p>
            <p className="flex items-center gap-2">
              <Lock size={14} />
              {t.gate.privacyGuarantee}
            </p>
            <button
              className={button}
              disabled={blocked || unsafeDemo}
              onClick={() => {
                if (!onTryDemo()) setError(t.comfort.demoUnavailable);
              }}
            >
              {t.comfort.tryDemo}
            </button>
            {unsafeDemo && <p>{t.comfort.demoNeedsBackup}</p>}
            <button
              className="min-h-erra-control-touch cursor-pointer rounded-full px-3 underline underline-offset-4"
              disabled={blocked}
              onClick={() =>
                void act(() =>
                  downloadFinerraJsonBackup(createExampleFinanceData(), {
                    filename: 'example-finance-data.json',
                  }),
                )
              }
            >
              {t.gate.downloadExample}
            </button>
          </div>
        </section>
        <footer className="mt-6 text-center text-[12px] text-ink-muted">
          {t.gate.footer}
        </footer>
      </main>
    </div>
  );
};
