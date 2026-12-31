import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useDialogFocusReturn } from './useDialogFocusReturn';
import { RotateCcw, X } from 'lucide-react';
import { DEFAULT_CURRENCY, getCurrencySymbol } from '../engine/currency';
import { addMonths, isValidISODate, todayISODate } from '../engine/dates';
import { closeSelfDebtEarly, evaluateSelfDebtItem } from '../engine/selfDebt';
import type { FinerraData, SelfDebtItem } from '../engine/types';
import { formatCurrency, formatDurationMonths, formatShortDate } from '../lib/format';
import { formatExactAmount, parseExactAmount, parseOptionalAmount, reformatAmountDraft, type AmountDraft } from '../lib/amountDraft';
import { useFinerraStore, type UpdateSelfDebtInput } from '../store/useFinerraStore';
import { useI18n } from '../store/useLanguageStore';
import { ConfirmDeleteButton, preventDialogEscapeWhileConfirming } from './ConfirmDeleteButton';

interface SelfDebtModalProps {
  open: boolean;
  item: SelfDebtItem | null;
  onOpenChange: (open: boolean) => void;
}

const DURATION_PRESETS = [6, 12, 24, 36] as const;

export const SelfDebtModal: React.FC<SelfDebtModalProps> = ({
  open,
  item,
  onOpenChange,
}) => {
  const dialogFocus = useDialogFocusReturn();
  const { lang, t } = useI18n();
  const currency = useFinerraStore((s) => s.data.meta.currency ?? DEFAULT_CURRENCY);
  const currencySymbol = getCurrencySymbol(currency);
  const createSelfDebtItem = useFinerraStore((s) => s.createSelfDebtItem);
  const updateSelfDebtItem = useFinerraStore((s) => s.updateSelfDebtItem);
  const closeSelfDebtItemEarly = useFinerraStore((s) => s.closeSelfDebtItemEarly);
  const reopenSelfDebt = useFinerraStore((s) => s.reopenSelfDebt);
  const deleteSelfDebtItem = useFinerraStore((s) => s.deleteSelfDebtItem);
  const pushToast = useFinerraStore((s) => s.pushToast);

  const isEdit = item !== null;
  const today = todayISODate();

  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [priceInput, setPriceInput] = useState<AmountDraft>({ raw: '', lang });
  const [boughtDate, setBoughtDate] = useState(today);
  const [refreshDate, setRefreshDate] = useState(() => addMonths(today, 12));
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Close early panel state
  const [showCloseEarly, setShowCloseEarly] = useState(false);
  const [closedEarlyDate, setClosedEarlyDate] = useState(today);
  const [resaleInput, setResaleInput] = useState<AmountDraft>({ raw: '', lang });
  const saveLock = useRef(false);
  const formBaseline = useRef<FinerraData | undefined>(undefined);

  const prevLangRef = useRef(lang);

  useEffect(() => {
    if (!open) return;
    const nowDate = todayISODate();
    const current = useFinerraStore.getState().data;
    formBaseline.current = !item || current.selfDebtItems.find((entry) => entry.id === item.id) === item ? current : undefined;
    setFormError(null);
    setIsSaving(false);
    setShowCloseEarly(false);
    setClosedEarlyDate(nowDate);
    setResaleInput({ raw: '', lang });
    prevLangRef.current = lang;

    if (item) {
      setName(item.name);
      setCategory(item.category ?? '');
      setPriceInput({ raw: formatExactAmount(item.purchasePrice, lang), lang });
      setBoughtDate(item.boughtDate);
      setRefreshDate(item.refreshDate);
      setNote(item.note ?? '');
    } else {
      setName('');
      setCategory('');
      setPriceInput({ raw: '', lang });
      setBoughtDate(nowDate);
      setRefreshDate(addMonths(nowDate, 12));
      setNote('');
    }
  }, [open, item]);

  useEffect(() => {
    if (prevLangRef.current === lang) return;
    prevLangRef.current = lang;
    setPriceInput((draft) => reformatAmountDraft(draft, lang, item?.purchasePrice));
    setResaleInput((draft) => reformatAmountDraft(draft, lang, item?.resalePrice));
  }, [lang]);

  const parsedPrice = useMemo(() => parseExactAmount(priceInput.raw, priceInput.lang, item?.purchasePrice), [priceInput, item?.purchasePrice]);
  const invalidPrice = parsedPrice === null || parsedPrice <= 0;
  const resale = useMemo(() => parseOptionalAmount(resaleInput, item?.resalePrice), [resaleInput, item?.resalePrice]);
  const validCloseDate = isValidISODate(closedEarlyDate) && (!item || closedEarlyDate >= item.boughtDate);

  const previewView = useMemo(() => {
    if (
      parsedPrice === null ||
      parsedPrice <= 0 ||
      !isValidISODate(boughtDate) ||
      !isValidISODate(refreshDate) ||
      refreshDate <= boughtDate
    ) {
      return null;
    }
    const candidate: SelfDebtItem = {
      id: 'preview',
      name: name.trim() || 'Preview',
      purchasePrice: parsedPrice,
      boughtDate,
      refreshDate,
    };
    return evaluateSelfDebtItem(candidate, today);
  }, [parsedPrice, boughtDate, refreshDate, name, today]);

  const existingView = useMemo(
    () => (item ? evaluateSelfDebtItem(item, today) : null),
    [item, today],
  );

  const closeEarlyPreview = useMemo(() => {
    if (!item || !validCloseDate || resale.kind === 'invalid') return null;
    const simulated = closeSelfDebtEarly(item, closedEarlyDate, resale.kind === 'value' ? resale.value : undefined);
    return evaluateSelfDebtItem(simulated, today);
  }, [item, closedEarlyDate, validCloseDate, resale, today]);

  const applyPresetMonths = (months: number) => {
    if (!isValidISODate(boughtDate)) return;
    setRefreshDate(addMonths(boughtDate, months));
  };

  const expectedDocument = (): FinerraData | undefined => {
    const expected = formBaseline.current;
    return expected && useFinerraStore.getState().data === expected ? expected : undefined;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saveLock.current || isSaving) return;
    const expectedData = expectedDocument();
    if (!expectedData) {
      setFormError(t.comfort.staleDrawer);
      return;
    }
    const trimmedName = name.trim();
    if (!trimmedName && (!item || name !== item.name)) {
      setFormError(t.selfDebtModal.errNameRequired);
      return;
    }
    if (parsedPrice === null || parsedPrice <= 0) {
      setFormError(t.selfDebtModal.errPricePositive);
      return;
    }
    if (!isValidISODate(boughtDate) || !isValidISODate(refreshDate)) {
      setFormError(t.selfDebtModal.errDatesInvalid);
      return;
    }
    if (refreshDate <= boughtDate) {
      setFormError(t.selfDebtModal.errRefreshAfterBought);
      return;
    }

    // Changing an ordinary note/category/date must not normalize untouched
    // imported price, optional strings, IDs, or other extension fields.
    const patch: UpdateSelfDebtInput = {};
    if (item) {
      if (name !== item.name && trimmedName !== item.name) patch.name = trimmedName;
      if (parsedPrice !== item.purchasePrice) patch.purchasePrice = parsedPrice;
      if (boughtDate !== item.boughtDate) patch.boughtDate = boughtDate;
      if (refreshDate !== item.refreshDate) patch.refreshDate = refreshDate;
      if (category !== (item.category ?? '') && (category.trim() || null) !== (item.category ?? null))
        patch.category = category.trim() || null;
      if (note !== (item.note ?? '') && (note.trim() || null) !== (item.note ?? null))
        patch.note = note.trim() || null;
      if (Object.keys(patch).length === 0) {
        onOpenChange(false);
        return;
      }
    }

    setFormError(null);
    saveLock.current = true;
    setIsSaving(true);
    try {
      if (isEdit && item) {
        await updateSelfDebtItem(item.id, patch, expectedData);
        pushToast(t.selfDebtModal.updatedToast(trimmedName), 'success');
      } else {
        await createSelfDebtItem({
          name: trimmedName,
          purchasePrice: parsedPrice,
          boughtDate,
          refreshDate,
          ...(category.trim() ? { category: category.trim() } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        }, expectedData);
        pushToast(t.selfDebtModal.addedToast(trimmedName), 'success');
      }
      onOpenChange(false);
    } catch {
      setFormError(t.selfDebtModal.errSaveFailed);
    } finally {
      saveLock.current = false;
      setIsSaving(false);
    }
  };

  // One explicit lifecycle action at a time, against the exact opened document.
  const runLifecycle = async (
    work: (expected: FinerraData) => Promise<unknown>, success: string, failure: string,
  ) => {
    if (saveLock.current || isSaving) return;
    const expected = expectedDocument();
    if (!expected) {
      pushToast(t.comfort.staleDrawer, 'error');
      return;
    }
    saveLock.current = true;
    setIsSaving(true);
    try {
      await work(expected);
      pushToast(success, 'success');
      onOpenChange(false);
    } catch {
      pushToast(failure, 'error');
    } finally {
      saveLock.current = false;
      setIsSaving(false);
    }
  };

  const handleMarkClosedEarly = async () => {
    if (!item || saveLock.current) return;
    if (!validCloseDate) {
      pushToast(t.selfDebtModal.invalidCloseDateToast, 'error');
      return;
    }
    if (resale.kind === 'invalid') {
      pushToast(t.selfDebtModal.errResaleInvalid, 'error');
      return;
    }
    await runLifecycle(
      (expected) => closeSelfDebtItemEarly(item.id, closedEarlyDate, resale.kind === 'value' ? resale.value : undefined, expected),
      t.selfDebtModal.closedEarlyToast(item.name), t.selfDebtModal.closeEarlyFailedToast,
    );
  };

  const handleReopen = async () => {
    if (!item) return;
    await runLifecycle((expected) => reopenSelfDebt(item.id, expected),
      t.selfDebtModal.reopenedToast(item.name), t.selfDebtModal.reopenFailedToast);
  };

  const handleDelete = async () => {
    if (!item) return;
    await runLifecycle((expected) => deleteSelfDebtItem(item.id, expected),
      t.selfDebtModal.deletedToast(item.name), t.selfDebtModal.deleteFailedToast);
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!saveLock.current) onOpenChange(next); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/25 dark:bg-black/50" />
        <Dialog.Content {...dialogFocus} onEscapeKeyDown={preventDialogEscapeWhileConfirming} className="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[calc(100%-2rem)] max-w-erra-dialog -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-border-hairline bg-surface outline-none min-[960px]:rounded-3xl">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-border-hairline px-5 py-4">
            <div>
              <Dialog.Title className="text-[16px] font-semibold text-ink-primary">
                {isEdit ? t.selfDebtModal.editTitle : t.selfDebtModal.addTitle}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[14px] text-ink-muted">
                {t.selfDebtModal.description}
               {' '} {t.comfort.debtExplanation}
              </Dialog.Description>
            </div>
            <Dialog.Close
              disabled={isSaving}
              aria-label={t.selfDebtModal.closeAria}
              className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-transparent text-ink-muted hover:bg-subtle hover:text-ink-primary min-[960px]:h-10 min-[960px]:w-10"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-5 py-4">
            <form id="self-debt-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="sd-name"
                    className="mb-1.5 block text-[12px] font-medium text-ink-primary"
                  >
                    {t.selfDebtModal.itemLabel}
                  </label>
                  <input
                    id="sd-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t.selfDebtModal.itemPlaceholder}
                    className="min-h-erra-control-touch w-full rounded-xl border border-border-hairline bg-elevated px-3.5 py-2 text-[14px] text-ink-primary outline-none focus:border-ink-slate min-[960px]:min-h-erra-control-desktop"
                  />
                </div>

                <div>
                  <label
                    htmlFor="sd-price"
                    className="mb-1.5 block text-[12px] font-medium text-ink-primary"
                  >
                    {t.selfDebtModal.priceLabel}
                  </label>
                  <div className="flex min-h-erra-control-touch items-center rounded-xl border border-border-hairline bg-elevated px-3.5 py-2 focus-within:border-ink-slate min-[960px]:min-h-erra-control-desktop">
                    <span className="mr-1.5 whitespace-nowrap text-[12px] font-medium text-ink-muted select-none">
                      {currencySymbol}
                    </span>
                    <input
                      id="sd-price"
                      type="text"
                      inputMode="decimal"
                      required
                      value={priceInput.raw}
                      aria-invalid={priceInput.raw.trim() !== '' && invalidPrice}
                      aria-describedby={priceInput.raw.trim() !== '' && invalidPrice ? 'purchase-amount-error' : undefined}
                      disabled={isSaving}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => setPriceInput({ raw: e.target.value, lang })}
                      onBlur={() => setPriceInput((draft) => reformatAmountDraft(draft, lang, item?.purchasePrice))}
                      placeholder="0"
                      className="w-full bg-transparent text-right text-[14px] font-medium text-ink-primary tabular-nums outline-none"
                    />
                  </div>
                  <p id="purchase-amount-error" aria-live="polite" className={priceInput.raw.trim() !== '' && invalidPrice ? 'mt-1 text-[14px] text-delta-down' : 'sr-only'}>{priceInput.raw.trim() !== '' && invalidPrice ? t.selfDebtModal.errPricePositive : ''}</p>
                </div>

                <div>
                  <label
                    htmlFor="sd-category"
                    className="mb-1.5 block text-[12px] font-medium text-ink-primary"
                  >
                    {t.selfDebtModal.categoryLabel}{' '}
                    <span className="font-normal text-ink-muted">{t.common.optional}</span>
                  </label>
                  <input
                    id="sd-category"
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder={t.selfDebtModal.categoryPlaceholder}
                    className="min-h-erra-control-touch w-full rounded-xl border border-border-hairline bg-elevated px-3.5 py-2 text-[14px] text-ink-primary outline-none focus:border-ink-slate min-[960px]:min-h-erra-control-desktop"
                  />
                </div>

                <div>
                  <label
                    htmlFor="sd-bought"
                    className="mb-1.5 block text-[12px] font-medium text-ink-primary"
                  >
                    {t.selfDebtModal.boughtDateLabel}
                  </label>
                  <input
                    id="sd-bought"
                    type="date"
                    required
                    value={boughtDate}
                    onChange={(e) => setBoughtDate(e.target.value)}
                    className="min-h-erra-control-touch w-full rounded-xl border border-border-hairline bg-elevated px-3.5 py-2 text-[14px] text-ink-primary tabular-nums outline-none focus:border-ink-slate min-[960px]:min-h-erra-control-desktop"
                  />
                </div>

                <div>
                  <label
                    htmlFor="sd-refresh"
                    className="mb-1.5 block text-[12px] font-medium text-ink-primary"
                  >
                    {t.selfDebtModal.refreshDateLabel}
                  </label>
                  <input
                    id="sd-refresh"
                    type="date"
                    required
                    value={refreshDate}
                    onChange={(e) => setRefreshDate(e.target.value)}
                    className="min-h-erra-control-touch w-full rounded-xl border border-border-hairline bg-elevated px-3.5 py-2 text-[14px] text-ink-primary tabular-nums outline-none focus:border-ink-slate min-[960px]:min-h-erra-control-desktop"
                  />
                </div>
              </div>

              {/* Quick Duration Presets */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[11px] font-medium text-ink-muted">
                  {t.selfDebtModal.quickHorizon}
                </span>
                {DURATION_PRESETS.map((months) => (
                  <button
                    key={months}
                    type="button"
                    onClick={() => applyPresetMonths(months)}
                    className="min-h-[34px] cursor-pointer rounded-full border border-control-border bg-subtle px-3 py-1 text-[12px] font-medium text-ink-primary tabular-nums transition-colors hover:bg-border-hairline/70"
                  >
                    {t.selfDebtModal.presetMonths(months)}
                  </button>
                ))}
              </div>

              {/* Live Payoff Summary Bar */}
              {previewView && (
                <div className="grid grid-cols-3 gap-2 rounded-xl border border-border-hairline bg-subtle/60 p-3 text-[12px]">
                  <div>
                    <p className="text-[11px] text-ink-muted">{t.selfDebtModal.dailyBurn}</p>
                    <p className="mt-0.5 font-semibold whitespace-nowrap text-ink-primary tabular-nums">
                      {formatCurrency(previewView.dailyBurn, currency, lang)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-ink-muted">{t.selfDebtModal.monthlyBurn}</p>
                    <p className="mt-0.5 font-semibold whitespace-nowrap text-debt-walnut tabular-nums">
                      {formatCurrency(previewView.monthlyBurn, currency, lang)}
                    </p>
                    <p className="text-[10px] text-ink-muted">
                      {t.common.thirtyDayEquivalent}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-ink-muted">{t.selfDebtModal.duration}</p>
                    <p className="mt-0.5 font-semibold text-ink-primary tabular-nums">
                      {formatDurationMonths(previewView.totalDays, lang)}
                    </p>
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="sd-note"
                  className="mb-1.5 block text-[12px] font-medium text-ink-primary"
                >
                  {t.selfDebtModal.noteLabel}{' '}
                  <span className="font-normal text-ink-muted">{t.common.optional}</span>
                </label>
                <textarea
                  id="sd-note"
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t.selfDebtModal.notePlaceholder}
                  className="w-full resize-none rounded-xl border border-border-hairline bg-elevated px-3.5 py-2 text-[13px] text-ink-primary outline-none focus:border-ink-slate"
                />
              </div>

              {formError && (
                <p role="alert" className="text-[14px] font-medium text-delta-down">
                  {formError}
                </p>
              )}
            </form>

            {/* Edit-only Lifecycle Actions */}
            {isEdit && item && existingView && (
              <section className="mt-5 flex flex-col gap-4 border-t border-border-hairline pt-4">
                {existingView.status === 'closed_early' ? (
                  <div className="flex flex-col gap-3 rounded-xl border border-border-hairline bg-canvas/50 p-3.5">
                    <div className="text-[12px] text-ink-muted tabular-nums">
                      <p className="font-semibold text-ink-primary">
                        {t.selfDebtModal.closedEarlyOn(
                          formatShortDate(item.closedEarlyDate ?? null, lang),
                        )}
                      </p>
                      {item.resalePrice !== undefined && (
                        <p className="mt-0.5">
                          {t.selfDebtModal.resalePriceValue(
                            formatCurrency(item.resalePrice, currency, lang),
                          )}
                        </p>
                      )}
                      {existingView.realizedDailyCostRounded !== null && (
                        <p className="mt-0.5">
                          {t.selfDebtModal.realizedDailyCost}{' '}
                          <span className="font-semibold whitespace-nowrap text-ink-primary">
                            {formatCurrency(existingView.realizedDailyCostRounded, currency, lang)}
                            {t.common.perDay}
                          </span>
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleReopen()}
                      disabled={isSaving}
                      className="inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-full border border-control-border bg-surface px-3.5 py-1.5 text-[12px] font-semibold text-ink-primary hover:bg-canvas"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      {t.selfDebtModal.reopenAsActive}
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    <button
                      type="button"
                      onClick={() => setShowCloseEarly((v) => !v)}
                      disabled={isSaving}
                      className="w-fit cursor-pointer rounded-full border border-control-border bg-surface px-3.5 py-1.5 text-[12px] font-medium text-ink-primary hover:bg-canvas"
                    >
                      {showCloseEarly
                        ? t.selfDebtModal.hideCloseEarly
                        : t.selfDebtModal.closeEarlyTrigger}
                    </button>

                    {showCloseEarly && (
                      <div className="flex flex-col gap-3 rounded-xl border border-border-hairline bg-canvas/50 p-3.5">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label
                              htmlFor="sd-close-date"
                              className="mb-1 block text-[11px] font-medium text-ink-muted"
                            >
                              {t.selfDebtModal.closedDateLabel}
                            </label>
                            <input
                              id="sd-close-date"
                              type="date"
                              value={closedEarlyDate}
                              aria-invalid={!validCloseDate}
                              aria-describedby={!validCloseDate ? 'close-date-error' : undefined}
                              disabled={isSaving}
                              onChange={(e) => setClosedEarlyDate(e.target.value)}
                              className="w-full rounded-lg border border-border-hairline bg-elevated px-2.5 py-1.5 text-[12px] text-ink-primary tabular-nums outline-none focus:border-ink-slate"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="sd-resale"
                              className="mb-1 block text-[11px] font-medium text-ink-muted"
                            >
                              {t.selfDebtModal.resaleOptionalLabel}
                            </label>
                            <div className="flex items-center rounded-lg border border-border-hairline bg-elevated px-2.5 py-1.5 focus-within:border-ink-slate">
                              <span className="mr-1 whitespace-nowrap text-[11px] text-ink-muted">
                                {currencySymbol}
                              </span>
                              <input
                                id="sd-resale"
                                type="text"
                                inputMode="decimal"
                                value={resaleInput.raw}
                                aria-invalid={resale.kind === 'invalid'}
                                aria-describedby={resale.kind === 'invalid' ? 'resale-amount-error' : undefined}
                                disabled={isSaving}
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) => setResaleInput({ raw: e.target.value, lang })}
                                onBlur={() => setResaleInput((draft) => reformatAmountDraft(draft, lang, item?.resalePrice))}
                                placeholder="0"
                                className="w-full bg-transparent text-right text-[12px] font-medium text-ink-primary tabular-nums outline-none"
                              />
                            </div>
                          </div>
                        </div>

                        <p id="resale-amount-error" aria-live="polite" className={resale.kind === 'invalid' ? 'text-[14px] text-delta-down' : 'sr-only'}>{resale.kind === 'invalid' ? t.selfDebtModal.errResaleInvalid : ''}</p>
                        <p id="close-date-error" aria-live="polite" className={!validCloseDate ? 'text-[14px] text-delta-down' : 'sr-only'}>{!validCloseDate ? t.selfDebtModal.invalidCloseDateToast : ''}</p>
                        {closeEarlyPreview?.realizedDailyCostRounded !== null &&
                          closeEarlyPreview?.realizedDailyCostRounded !== undefined && (
                            <p className="text-[14px] text-ink-muted tabular-nums">
                              {t.selfDebtModal.realizedDailyCost}{' '}
                              <span className="font-semibold whitespace-nowrap text-ink-primary">
                                {formatCurrency(
                                  closeEarlyPreview.realizedDailyCostRounded,
                                  currency,
                                  lang,
                                )}
                                {t.common.perDay}
                              </span>
                            </p>
                          )}

                        <button
                          type="button"
                          onClick={() => void handleMarkClosedEarly()}
                          disabled={isSaving || resale.kind === 'invalid' || !validCloseDate}
                          className="w-fit cursor-pointer rounded-full bg-pill-active px-3.5 py-1.5 text-[12px] font-semibold text-pill-active-ink hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {t.selfDebtModal.markClosedEarly}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <ConfirmDeleteButton
                  disabled={isSaving}
                  label={t.selfDebtModal.deletePurchase}
                  confirmLabel={t.common.confirmDelete}
                  warning={t.selfDebtModal.deleteWarning}
                  onConfirm={handleDelete}
                />
              </section>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2 border-t border-border-hairline px-5 py-4">
            <Dialog.Close disabled={isSaving} className="min-h-erra-control-touch cursor-pointer rounded-full border border-control-border bg-surface px-4 py-2 text-[13px] font-medium text-ink-primary hover:bg-subtle min-[960px]:min-h-erra-control-desktop">
              {t.common.cancel}
            </Dialog.Close>
            <button
              type="submit"
              form="self-debt-form"
              disabled={isSaving || invalidPrice}
              className="min-h-erra-control-touch cursor-pointer rounded-full bg-cta-marigold px-5 py-2 text-[13px] font-semibold text-ink-on-bright transition-colors hover:bg-cta-marigold-hover disabled:opacity-50 min-[960px]:min-h-erra-control-desktop"
            >
              {isSaving
                ? t.common.saving
                : isEdit
                  ? t.selfDebtModal.saveChanges
                  : t.selfDebtModal.addPurchaseBtn}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
