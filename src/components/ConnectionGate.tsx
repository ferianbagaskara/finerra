import React, { useEffect, useRef, useState } from 'react';
import { NativeSelect } from './NativeSelect';
import { Download, FilePlus, FolderOpen, HardDrive, Play } from 'lucide-react';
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
import { FinerraLogo } from './Logo';
import { SettingsPopover } from './SettingsPopover';

const button = 'erra-welcome-control';

function WelcomeFrame({ children, loading = false }: { children: React.ReactNode; loading?: boolean }) {
  return (
    <div className="erra-welcome-shell">
      <header className="erra-welcome-header">
        <div className="erra-welcome-header-inner">
          <FinerraLogo markSize={24} />
          <SettingsPopover showCurrency={false} welcome />
        </div>
      </header>
      <main className="erra-welcome-main" aria-busy={loading || undefined}>
        {children}
      </main>
    </div>
  );
}

export function WelcomeLoading() {
  const { t } = useI18n();
  return (
    <WelcomeFrame loading>
      <section className="erra-welcome-card" role="status" aria-live="polite" aria-labelledby="welcome-loading-title">
        <div className="erra-welcome-intro">
          <h1 id="welcome-loading-title">{t.gate.loadingTitle}</h1>
          <p>{t.gate.loadingHelp}</p>
        </div>
      </section>
    </WelcomeFrame>
  );
}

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
    <WelcomeFrame>
      <section aria-labelledby="connection-gate-title" className="erra-welcome-card">
        <div className="erra-welcome-intro">
          <h1 ref={headingRef} tabIndex={-1} id="connection-gate-title">
            {state.isSwitchingDocument ? t.gate.switchTitle : t.gate.title}
          </h1>
          <p>{t.fileOnly.fileHelp}</p>
        </div>
        {!supported && (
          <p
            role="status"
            className="erra-welcome-notice border-border-hairline bg-subtle"
          >
            {t.fileOnly.unsupported}
          </p>
        )}
        {(error || state.bootNotice) && (
          <p
            role="alert"
            className="erra-welcome-notice border-delta-down/30"
          >
            {error ?? state.bootNotice}
          </p>
        )}
        {recovery && (
          <section
            aria-label={t.fileOnly.recoveryTitle}
            className="erra-welcome-state bg-subtle"
          >
            <h2>
              {t.fileOnly.recoveryTitle}
            </h2>
            <p className="mt-1 break-words">{state.fileName}</p>
            <p className="mt-2 text-ink-muted">
              {t.fileOnly.recoveryHelp}
            </p>
            <div className="erra-welcome-state-actions">
              <button
                className={button}
                disabled={blocked}
                onClick={() => void act(download)}
              >
                <Download size={16} aria-hidden="true" className="shrink-0" />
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
          <div className="erra-welcome-state">
            <p className="mb-3 break-words">{state.fileName}</p>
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
          <div className="erra-welcome-extra">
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
          <div className="erra-welcome-extra">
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
          <details className="erra-welcome-older-copies">
            <summary className="erra-welcome-summary">
              {t.fileOnly.olderCopies}
            </summary>
            <div className="erra-welcome-state-actions">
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
        <div className="erra-welcome-actions">
          <button
            type="button"
            className={recovery ? button : `${button} erra-welcome-primary`}
            disabled={blocked || !supported}
            onClick={() => void act(state.openLocalFile)}
          >
            <FolderOpen size={16} aria-hidden="true" className="shrink-0" />
            {t.gate.openExisting}
          </button>
          <label className="erra-welcome-currency" htmlFor="welcome-currency">
            <span>{t.gate.newFileCurrency}</span>
            <NativeSelect
              id="welcome-currency"
              className="erra-welcome-currency-select"
              value={currency}
              disabled={blocked || !supported}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
            >
              {CURRENCY_LIST.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.symbol})
                </option>
              ))}
            </NativeSelect>
          </label>
          <button
            type="button"
            className={button}
            disabled={blocked || !supported}
            onClick={() =>
              void act(() =>
                state.createNewFile('finance-data.json', currency),
              )
            }
          >
            <FilePlus size={16} aria-hidden="true" className="shrink-0" />
            {t.gate.createNew}
          </button>
        </div>
        <div className="erra-welcome-divider" data-welcome-section="demo">
          <button
            type="button"
            className={button}
            disabled={blocked || unsafeDemo}
            onClick={() => {
              if (!onTryDemo()) setError(t.comfort.demoUnavailable);
            }}
          >
            <Play size={16} aria-hidden="true" className="shrink-0" />
            {t.comfort.tryDemo}
          </button>
          <p className="erra-welcome-help">{t.gate.welcomeDemoHelp}</p>
          {unsafeDemo && <p className="erra-welcome-help">{t.comfort.demoNeedsBackup}</p>}
          <button
            type="button"
            className="erra-welcome-link"
            disabled={blocked}
            onClick={() =>
              void act(() =>
                downloadFinerraJsonBackup(createExampleFinanceData(), {
                  filename: 'example-finance-data.json',
                }),
              )
            }
          >
            <Download size={16} aria-hidden="true" className="shrink-0" />
            <span>{t.gate.downloadExample}</span>
          </button>
        </div>
        <div className="erra-welcome-divider erra-welcome-privacy" data-welcome-section="privacy">
          <HardDrive size={16} aria-hidden="true" className="shrink-0" />
          <div>
            <p>{t.gate.welcomeDataPrivacy}</p>
            <p className="erra-welcome-help">{t.gate.welcomeTransferHelp}</p>
          </div>
        </div>
      </section>
    </WelcomeFrame>
  );
};
