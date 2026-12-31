import React from 'react';
import { useHeaderDisclosure } from './useHeaderDisclosure';
import { CurrencySelect } from './CurrencySelect';
import { Moon, Settings, Sun } from 'lucide-react';
import {
  DEFAULT_CURRENCY,
  type CurrencyCode,
} from '../engine/currency';
import { useFinerraStore } from '../store/useFinerraStore';
import { useI18n } from '../store/useLanguageStore';
import { useThemeStore } from '../store/useThemeStore';
import { useShortcutPreferences } from '../store/useShortcutPreferences';

interface SettingsPopoverProps {
  showCurrency?: boolean;
  welcome?: boolean;
  className?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export const SettingsPopover: React.FC<SettingsPopoverProps> = ({
  showCurrency = false,
  welcome = false,
  className = '',
  open: controlledOpen,
  onOpenChange,
}) => {
  const { lang, setLanguage, t } = useI18n();
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);

  const { open, setOpen, panelId, containerRef, triggerRef } = useHeaderDisclosure(controlledOpen, onOpenChange);

  const heightClass = welcome ? 'erra-welcome-settings-control' : 'min-h-erra-control-touch min-[60rem]:min-h-erra-control-desktop';
  return (
    <div ref={containerRef} data-workspace-disclosure className={`relative shrink-0 ${welcome ? 'erra-welcome-settings' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(!open)}
        aria-label={t.settings.openAria}
        title={t.settings.title}
        aria-controls={panelId}
        aria-expanded={open}
        className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-erra-pill border border-control-border bg-elevated text-ink-muted transition-colors hover:bg-subtle hover:text-ink-primary ${welcome ? 'erra-welcome-settings-trigger' : 'h-erra-control-touch w-erra-control-touch min-[60rem]:h-erra-control-desktop min-[60rem]:w-erra-control-desktop'} ${className}`}
      >
        <Settings className="size-erra-icon" aria-hidden="true" />
      </button>

      <div
          id={panelId}
          hidden={!open}
          role="group"
          aria-label={t.settings.title}
          className={`z-50 rounded-2xl border border-border-hairline bg-elevated p-[16px] ${welcome ? 'erra-welcome-settings-panel' : 'erra-header-disclosure-panel'}`}
        >
          {open && <>
          <h2 className="text-[14px] font-semibold text-ink-primary">
            {t.settings.title}
          </h2>

          <div className="mt-[16px] flex flex-col gap-[16px]">
            {/* Section 1: Appearance */}
            <div>
              <p className="mb-[6px] text-[14px] font-medium text-ink-muted">
                {t.settings.appearance}
              </p>
              <div
                role="group"
                aria-label={t.settings.appearance}
                className="grid grid-cols-2 gap-[4px] rounded-erra-pill border border-border-hairline bg-subtle p-[4px]"
              >
                <button
                  type="button"
                  aria-pressed={theme === 'light'}
                  onClick={() => setTheme('light')}
                  className={`inline-flex ${heightClass} cursor-pointer items-center justify-center gap-[6px] rounded-erra-pill px-[10px] text-[12px] font-semibold transition-colors ${
                    theme === 'light'
                      ? 'bg-pill-active text-pill-active-ink'
                      : 'text-ink-muted-subtle hover:bg-elevated hover:text-ink-primary'
                  }`}
                >
                  <Sun className="h-[14px] w-[14px] shrink-0" aria-hidden="true" />
                  <span>{t.settings.light}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={theme === 'dark'}
                  onClick={() => setTheme('dark')}
                  className={`inline-flex ${heightClass} cursor-pointer items-center justify-center gap-[6px] rounded-erra-pill px-[10px] text-[12px] font-semibold transition-colors ${
                    theme === 'dark'
                      ? 'bg-pill-active text-pill-active-ink'
                      : 'text-ink-muted-subtle hover:bg-elevated hover:text-ink-primary'
                  }`}
                >
                  <Moon className="h-[14px] w-[14px] shrink-0" aria-hidden="true" />
                  <span>{t.settings.dark}</span>
                </button>
              </div>
            </div>

            {/* Section 2: Language */}
            <div>
              <p className="mb-[6px] text-[14px] font-medium text-ink-muted">
                {t.settings.language}
              </p>
              <div
                role="group"
                aria-label={t.settings.language}
                className="grid grid-cols-2 gap-[4px] rounded-erra-pill border border-border-hairline bg-subtle p-[4px]"
              >
                <button
                  type="button"
                  aria-pressed={lang === 'en'}
                  onClick={() => setLanguage('en')}
                  className={`${heightClass} cursor-pointer rounded-erra-pill px-[10px] text-[12px] font-semibold transition-colors ${
                    lang === 'en'
                      ? 'bg-pill-active text-pill-active-ink'
                      : 'text-ink-muted-subtle hover:bg-elevated hover:text-ink-primary'
                  }`}
                >
                  {t.settings.english}
                </button>
                <button
                  type="button"
                  aria-pressed={lang === 'id'}
                  onClick={() => setLanguage('id')}
                  className={`${heightClass} cursor-pointer rounded-erra-pill px-[10px] text-[12px] font-semibold transition-colors ${
                    lang === 'id'
                      ? 'bg-pill-active text-pill-active-ink'
                      : 'text-ink-muted-subtle hover:bg-elevated hover:text-ink-primary'
                  }`}
                >
                  {t.settings.indonesia}
                </button>
              </div>
            </div>

            {/* Section 3: Currency (in-app only) */}
            {showCurrency && <><ShortcutSettings /><CurrencySettings /></>}
          </div>
          </>}
        </div>
    </div>
  );
};

function ShortcutSettings() {
  const { t } = useI18n();
  const singleKey = useShortcutPreferences((s) => s.singleKey);
  const setSingleKey = useShortcutPreferences((s) => s.setSingleKey);
  return (
    <details className="border-t border-border-hairline pt-2">
      <summary className="min-h-erra-control-touch cursor-pointer py-3 text-[14px] font-semibold text-ink-primary min-[60rem]:min-h-erra-control-desktop">{t.settings.keyboardShortcuts}</summary>
      <label className="flex min-h-erra-control-touch cursor-pointer items-center gap-3 text-[14px] font-medium">
        <input type="checkbox" checked={singleKey} onChange={(e) => setSingleKey(e.target.checked)} className="size-4 shrink-0 cursor-pointer accent-ink-primary" />
        {t.settings.singleKeyShortcuts}
      </label>
      <p className="mb-3 text-[14px] text-ink-muted">{t.settings.shortcutHint}</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13px]">
        {[
          ['1 / 2 / 3', `${t.nav.overview} / ${t.nav.wealth} / ${t.nav.selfDebt}`],
          ['4 / 5', `${t.nav.insights} / ${t.selfPlan.title}`],
          ['U', t.settings.updateShortcut],
          ['N', t.settings.addShortcut],
          ['Shift + H', t.settings.privacyShortcut],
          ['Ctrl / Cmd + S', t.settings.saveShortcut],
        ].map(([key, description]) => <React.Fragment key={key}><dt className="font-semibold">{key}</dt><dd className="text-ink-muted">{description}</dd></React.Fragment>)}
      </dl>
    </details>
  );
}

function CurrencySettings() {
  const { t } = useI18n();
  const currency = useFinerraStore(
    (s) => s.data.meta.currency ?? DEFAULT_CURRENCY,
  );
  const setCurrency = useFinerraStore((s) => s.setCurrency);
  const pushToast = useFinerraStore((s) => s.pushToast);

  return (
    <div className="border-t border-border-hairline pt-[12px]">
      <label
        htmlFor="settings-currency-select"
        className="mb-[6px] block text-[12px] font-medium text-ink-muted"
      >
        {t.settings.currency}
      </label>
      <CurrencySelect
        id="settings-currency-select"
        wrapperClassName="w-full"
        aria-label={t.settings.currencySelectAria}
        value={currency}
        onChange={(e) => {
          const next = e.target.value as CurrencyCode;
          void setCurrency(next).catch(() =>
            pushToast(t.dataExports.saveNewFailed, 'error'),
          );
        }}
        className="min-h-erra-control-touch w-full cursor-pointer rounded-xl border border-control-border bg-surface px-3 py-2 text-[13px] font-medium text-ink-primary outline-none focus-visible:outline-2 focus-visible:outline-pill-active min-[60rem]:min-h-erra-control-desktop"
       />
      <p className="mt-[6px] text-[14px] leading-snug text-ink-muted">
        {t.settings.currencyCaption}
      </p>
    </div>
  );
}
