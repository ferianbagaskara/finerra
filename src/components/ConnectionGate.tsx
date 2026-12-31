import React, { useEffect, useRef, useState } from 'react';
import { CurrencySelect } from './CurrencySelect';
import { Download, FilePlus, FolderOpen, HardDrive, Play } from 'lucide-react';
import {
  DEFAULT_CURRENCY,
  type CurrencyCode,
} from '../engine/currency';
import { formatFinerraFileError } from '../storage/fileSystem';
import { isPersistentKvAvailable } from '../storage/kv';
import { isDemoCopyUnsafe } from '../store/demo';
import { useFinerraStore } from '../store/useFinerraStore';
import { useI18n } from '../store/useLanguageStore';
import { FinerraLogo } from './Logo';
import { SettingsPopover } from './SettingsPopover';
import { MAIN_CONTENT_ID, SkipToMain } from './SkipToMain';

const button = 'erra-welcome-control';

function WelcomeFrame({ children, loading = false }: { children: React.ReactNode; loading?: boolean }) {
  return (
    <div className="erra-welcome-shell">
      <SkipToMain />
      <header className="erra-welcome-header">
        <div className="erra-welcome-header-inner">
          <FinerraLogo markSize={24} />
          <SettingsPopover showCurrency={false} welcome />
        </div>
      </header>
      <main id={MAIN_CONTENT_ID} tabIndex={-1} className="erra-welcome-main" aria-busy={loading || undefined}>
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
  const [acknowledged, setAcknowledged] = useState(false);
  const [understood, setUnderstood] = useState(false);
  useEffect(() => {
    setAcknowledged(false);
    setUnderstood(false);
  }, [state.workingCopyRaw, state.workingCopyVersion, state.preservedIncompatibleData, state.legacyRecoverableCopy]);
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
  const archiveOnly = !recovery && !state.preservedIncompatibleData && !state.legacyRecoverableCopy && !supported && state.recoveryArchives.length > 0;
  const rescue = !acknowledged && (recovery || state.preservedIncompatibleData !== null || state.legacyRecoverableCopy !== null || archiveOnly);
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
            {rescue ? (archiveOnly ? t.fileOnly.rescueArchiveTitle : t.fileOnly.rescueTitle) : state.isSwitchingDocument ? t.gate.switchTitle : t.gate.title}
          </h1>
          <p>{rescue ? (archiveOnly ? t.fileOnly.rescueArchiveHelp : t.fileOnly.rescueHelp) : t.fileOnly.fileHelp}</p>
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
        {rescue && <>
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
        <div className="erra-welcome-extra">
          {unsafeDemo && <p role="status" className="mb-3 text-[14px] leading-[21px]">{t.comfort.temporaryCopyHelp}</p>}
          <label className="flex min-h-11 items-start gap-3 text-[14px] leading-[21px]">
            <input type="checkbox" className="mt-1 shrink-0" checked={understood} onChange={e => setUnderstood(e.target.checked)} />
            <span>{archiveOnly ? t.fileOnly.rescueArchiveAcknowledge : t.fileOnly.rescueAcknowledge}</span>
          </label>
          <button type="button" className={button} disabled={blocked || !understood || unsafeDemo} onClick={() => { setAcknowledged(true); requestAnimationFrame(() => headingRef.current?.focus()); }}>
            {t.fileOnly.backToWelcome}
          </button>
        </div>
        </>}
        {!rescue && <>
        <div className="erra-welcome-actions">
          <button
            type="button"
            className={`${button} erra-welcome-primary`}
            disabled={blocked || !supported}
            onClick={() => void act(state.openLocalFile)}
          >
            <FolderOpen size={16} aria-hidden="true" className="shrink-0" />
            {t.gate.openExisting}
          </button>
          <label className="erra-welcome-currency" htmlFor="welcome-currency">
            <span>{t.gate.newFileCurrency}</span>
            <CurrencySelect
              id="welcome-currency"
              className="erra-welcome-currency-select"
              value={currency}
              disabled={blocked || !supported}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
             />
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
        </div>
        <div data-welcome-section="demo">
          <p className="erra-welcome-help">{t.gate.welcomeDemoHelp}</p>
          {unsafeDemo && <p className="erra-welcome-help">{t.comfort.demoNeedsBackup}</p>}

        </div>
        <div className="erra-welcome-divider erra-welcome-privacy" data-welcome-section="privacy">
          <HardDrive size={16} aria-hidden="true" className="shrink-0" />
          <div>
            <p>{t.gate.welcomeDataPrivacy}</p>
            <p className="erra-welcome-help">{t.gate.welcomeTransferHelp}</p>
          </div>
        </div>
        </>}
      </section>
    </WelcomeFrame>
  );
};
