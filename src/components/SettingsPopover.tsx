import React, { useEffect, useRef, useState } from 'react';
import { NativeSelect } from './NativeSelect';
import { Moon, Settings, Sun } from 'lucide-react';
import {
  CURRENCY_LIST,
  DEFAULT_CURRENCY,
  type CurrencyCode,
} from '../engine/currency';
import { useFinerraStore } from '../store/useFinerraStore';
import { useI18n } from '../store/useLanguageStore';
import { useThemeStore } from '../store/useThemeStore';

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

  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (next: boolean) => {
    if (onOpenChange) onOpenChange(next);
    else setInternalOpen(next);
  };
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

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

  const heightClass = welcome ? 'erra-welcome-settings-control' : 'min-h-erra-control-touch min-[960px]:min-h-erra-control-desktop';
  return (
    <div ref={containerRef} className={`relative shrink-0 ${welcome ? 'erra-welcome-settings' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(!open)}
        aria-label={t.settings.openAria}
        title={t.settings.title}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-erra-pill border border-control-border bg-elevated text-ink-muted transition-colors hover:bg-subtle hover:text-ink-primary ${welcome ? 'erra-welcome-settings-trigger' : 'h-erra-control-touch w-erra-control-touch min-[960px]:h-erra-control-desktop min-[960px]:w-erra-control-desktop'} ${className}`}
      >
        <Settings className="size-erra-icon" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t.settings.title}
          className={`z-50 rounded-2xl border border-border-hairline bg-elevated p-4 ${welcome ? 'erra-welcome-settings-panel' : 'fixed right-4 top-[4.75rem] w-[min(18rem,calc(100vw-2rem))] min-[960px]:absolute min-[960px]:top-full min-[960px]:right-0 min-[960px]:mt-2'}`}
        >
          <h2 className="text-[14px] font-semibold text-ink-primary">
            {t.settings.title}
          </h2>

          <div className="mt-4 flex flex-col gap-4">
            {/* Section 1: Appearance */}
            <div>
              <p className="mb-1.5 text-[12px] font-medium text-ink-muted">
                {t.settings.appearance}
              </p>
              <div
                role="group"
                aria-label={t.settings.appearance}
                className="grid grid-cols-2 gap-1 rounded-erra-pill border border-border-hairline bg-subtle p-1"
              >
                <button
                  type="button"
                  aria-pressed={theme === 'light'}
                  onClick={() => setTheme('light')}
                  className={`inline-flex ${heightClass} cursor-pointer items-center justify-center gap-1.5 rounded-erra-pill px-2.5 text-[12px] font-semibold transition-colors ${
                    theme === 'light'
                      ? 'bg-pill-active text-pill-active-ink'
                      : 'text-ink-muted-subtle hover:bg-elevated hover:text-ink-primary'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.settings.light}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={theme === 'dark'}
                  onClick={() => setTheme('dark')}
                  className={`inline-flex ${heightClass} cursor-pointer items-center justify-center gap-1.5 rounded-erra-pill px-2.5 text-[12px] font-semibold transition-colors ${
                    theme === 'dark'
                      ? 'bg-pill-active text-pill-active-ink'
                      : 'text-ink-muted-subtle hover:bg-elevated hover:text-ink-primary'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.settings.dark}</span>
                </button>
              </div>
            </div>

            {/* Section 2: Language */}
            <div>
              <p className="mb-1.5 text-[12px] font-medium text-ink-muted">
                {t.settings.language}
              </p>
              <div
                role="group"
                aria-label={t.settings.language}
                className="grid grid-cols-2 gap-1 rounded-erra-pill border border-border-hairline bg-subtle p-1"
              >
                <button
                  type="button"
                  aria-pressed={lang === 'en'}
                  onClick={() => setLanguage('en')}
                  className={`${heightClass} cursor-pointer rounded-erra-pill px-2.5 text-[12px] font-semibold transition-colors ${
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
                  className={`${heightClass} cursor-pointer rounded-erra-pill px-2.5 text-[12px] font-semibold transition-colors ${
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
            {showCurrency && <CurrencySettings />}
          </div>
        </div>
      )}
    </div>
  );
};

function CurrencySettings() {
  const { t } = useI18n();
  const currency = useFinerraStore(
    (s) => s.data.meta.currency ?? DEFAULT_CURRENCY,
  );
  const setCurrency = useFinerraStore((s) => s.setCurrency);
  const pushToast = useFinerraStore((s) => s.pushToast);

  return (
    <div className="border-t border-border-hairline pt-3">
      <label
        htmlFor="settings-currency-select"
        className="mb-1.5 block text-[12px] font-medium text-ink-muted"
      >
        {t.settings.currency}
      </label>
      <NativeSelect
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
        className="min-h-erra-control-touch w-full cursor-pointer rounded-xl border border-control-border bg-surface px-3 py-2 text-[13px] font-medium text-ink-primary outline-none focus-visible:outline-2 focus-visible:outline-pill-active min-[960px]:min-h-erra-control-desktop"
      >
        {CURRENCY_LIST.map((c) => (
          <option key={c.code} value={c.code}>
            {c.code} ({c.symbol})
          </option>
        ))}
      </NativeSelect>
      <p className="mt-1.5 text-[11px] leading-snug text-ink-muted">
        {t.settings.currencyCaption}
      </p>
    </div>
  );
}
