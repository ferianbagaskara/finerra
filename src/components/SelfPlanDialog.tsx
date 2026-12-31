import { useEffect, useRef, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { DEFAULT_CURRENCY, getCurrencySymbol } from '../engine/currency';
import { addMonths, todayISODate } from '../engine/dates';
import { evaluateSelfPlanItem, getSelfPlanItems, isValidPlanLife, MAX_USEFUL_LIFE_MONTHS } from '../engine/selfPlan';
import type { SelfPlanItem } from '../engine/types';
import { formatExactAmount, parseExactAmount, reformatAmountDraft, type AmountDraft } from '../lib/amountDraft';
import { formatCurrency, formatShortDate } from '../lib/format';
import { canEditFile, PlanFileSizeError, useFinerraStore, type UpdateSelfPlanInput } from '../store/useFinerraStore';
import { useI18n } from '../store/useLanguageStore';
import { ConfirmDeleteButton, preventDialogEscapeWhileConfirming } from './ConfirmDeleteButton';
import { useDialogFocusReturn } from './useDialogFocusReturn';
import { PrivacyValue } from './PrivacyValue';

interface Props {
  item: SelfPlanItem | null;
  mode: 'edit' | 'purchase';
  onOpenChange: (open: boolean) => void;
}

const inputClass = 'min-h-erra-control-touch min-w-0 w-full rounded-xl border border-control-border bg-elevated px-3.5 py-2 text-[16px] text-ink-primary outline-none min-[60rem]:min-h-erra-control-desktop min-[60rem]:text-[14px]';
const labelClass = 'mb-1.5 block text-[12px] font-medium text-ink-primary';
const errorClass = 'mt-1 text-[14px] text-delta-down';

export function SelfPlanDialog({ item, mode, onOpenChange }: Props) {
  const focusReturn = useDialogFocusReturn();
  const { lang, t } = useI18n();
  const p = t.selfPlan;
  const purchasing = mode === 'purchase';
  const today = todayISODate();
  // This component is mounted for exactly one editor session. Capture the
  // identity opened by that session, not whatever data arrives before save.
  const [baseline] = useState(() => {
    const current = useFinerraStore.getState().data;
    return !item || getSelfPlanItems(current).find((plan) => plan.id === item.id) === item ? current : null;
  });
  const currency = baseline?.meta.currency ?? DEFAULT_CURRENCY;
  const reservedField = baseline?.schemaVersion === 1 && Object.hasOwn(baseline, 'selfPlanItems');
  const [name, setName] = useState(item?.name ?? '');
  const [amount, setAmount] = useState<AmountDraft>(() => ({ raw: item ? formatExactAmount(item.estimatedPrice, lang) : '', lang }));
  const [life, setLife] = useState(String(item?.usefulLifeMonths ?? 12));
  const [date, setDate] = useState(purchasing ? today : (item?.targetDate ?? ''));
  const [badDateInput, setBadDateInput] = useState(false);
  const [category, setCategory] = useState(item?.category ?? '');
  const [note, setNote] = useState(item?.note ?? '');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const dateRef = useRef<HTMLInputElement>(null);
  const priorLang = useRef(lang);

  useEffect(() => {
    if (priorLang.current === lang) return;
    priorLang.current = lang;
    setAmount((draft) => reformatAmountDraft(draft, lang, item?.estimatedPrice));
  }, [lang, item]);

  const price = parseExactAmount(amount.raw, amount.lang, item?.estimatedPrice);
  const months = /^\d+$/.test(life) ? Number(life) : NaN;
  const validPrice = price !== null && price > 0;
  const validName = name.trim().length > 0;
  const validLife = Number.isInteger(months) && months > 0 && months <= MAX_USEFUL_LIFE_MONTHS;
  const start = date || today;
  const validDate = !badDateInput && (purchasing ? Boolean(date) && date <= today : true) &&
    // Report invalid duration at its own input rather than a second date error.
    isValidPlanLife(start, validLife ? months : 1) &&
    (!validLife || isValidPlanLife(start, months));
  const preview = validPrice && validLife && validDate
    ? evaluateSelfPlanItem({ id: 'preview', name: name.trim(), estimatedPrice: price, usefulLifeMonths: months, targetDate: start }, today)
    : null;
  const valid = validName && validPrice && validLife && validDate && !reservedField && Boolean(baseline) && (!purchasing || Boolean(item));
  const optionalPatch = (value: string, original?: string) => value === (original ?? '') ? undefined : value.trim() || null;

  const run = async (operation: (expected: NonNullable<typeof baseline>) => Promise<unknown>, success: string, failure: string) => {
    if (lock.current) return;
    const store = useFinerraStore.getState();
    if (!baseline || store.data !== baseline || !canEditFile(store)) {
      setFormError(t.comfort.staleDrawer);
      return;
    }
    lock.current = true;
    setBusy(true);
    setFormError(null);
    try {
      await operation(baseline);
      // Only the verified file-write result can announce success. A failure
      // goes through existing file recovery and never prompts another write.
      useFinerraStore.getState().pushToast(success, 'success');
      onOpenChange(false);
    } catch (error) {
      if (error instanceof PlanFileSizeError) { setFormError(p.fileTooLarge); return; }
      const current = useFinerraStore.getState();
      if (canEditFile(current)) setFormError(current.data !== baseline ? t.comfort.staleDrawer : failure);
      else current.pushToast(failure, 'error');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (lock.current || !valid || price === null || dateRef.current?.validity.badInput) return;
    const categoryPatch = optionalPatch(category, item?.category);
    const notePatch = optionalPatch(note, item?.note);
    const store = useFinerraStore.getState();
    if (purchasing && item) {
      void run((expected) => store.purchaseSelfPlan(item.id, {
        purchasePrice: price,
        boughtDate: date,
        usefulLifeMonths: months,
        ...(categoryPatch !== undefined ? { category: categoryPatch } : {}),
        ...(notePatch !== undefined ? { note: notePatch } : {}),
      }, expected), p.movedToast, p.purchaseFailed);
    } else if (item) {
      const patch: UpdateSelfPlanInput = {};
      if (name !== item.name && name.trim() !== item.name) patch.name = name.trim();
      if (price !== item.estimatedPrice) patch.estimatedPrice = price;
      if (months !== item.usefulLifeMonths) patch.usefulLifeMonths = months;
      if (date !== (item.targetDate ?? '')) patch.targetDate = date || null;
      if (categoryPatch !== undefined) patch.category = categoryPatch;
      if (notePatch !== undefined) patch.note = notePatch;
      if (!Object.keys(patch).length) { onOpenChange(false); return; }
      void run((expected) => store.updateSelfPlan(item.id, patch, expected), p.savedToast, p.saveFailed);
    } else {
      void run((expected) => store.createSelfPlan({
        name: name.trim(), estimatedPrice: price, usefulLifeMonths: months,
        ...(date ? { targetDate: date } : {}),
        ...(category.trim() ? { category: category.trim() } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      }, expected), p.savedToast, p.saveFailed);
    }
  };
  const handleDelete = () => item
    ? run((expected) => useFinerraStore.getState().deleteSelfPlan(item.id, expected), p.deletedToast, p.saveFailed)
    : Promise.resolve();

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!lock.current) onOpenChange(open); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/25 dark:bg-black/50" />
        <Dialog.Content
          onOpenAutoFocus={focusReturn.onOpenAutoFocus}
          onCloseAutoFocus={(event) => {
            focusReturn.onCloseAutoFocus(event);
            if (!event.defaultPrevented) {
              const heading = document.querySelector<HTMLElement>('[data-self-plan-heading]');
              if (heading) { event.preventDefault(); heading.focus(); }
            }
          }}
          onEscapeKeyDown={(event) => { if (lock.current) event.preventDefault(); else preventDialogEscapeWhileConfirming(event); }}
          onInteractOutside={(event) => { if (lock.current) event.preventDefault(); }}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[min(90dvh,calc(100dvh-2rem))] w-[calc(100%-2rem)] max-w-erra-dialog -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-border-hairline bg-surface outline-none min-[60rem]:rounded-3xl">
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border-hairline px-5 py-4">
            <div className="min-w-0">
              <Dialog.Title className="text-[16px] font-semibold text-ink-primary">{purchasing ? p.markPurchased : item ? p.editPlan : p.addPlan}</Dialog.Title>
              <Dialog.Description className="mt-1 text-[14px] text-ink-muted">{purchasing ? p.purchaseDescription : p.formDescription}</Dialog.Description>
            </div>
            <Dialog.Close disabled={busy} aria-label={p.closeAria} className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-transparent text-ink-muted hover:bg-subtle hover:text-ink-primary disabled:opacity-50 min-[60rem]:h-10 min-[60rem]:w-10"><X className="h-4 w-4" aria-hidden="true" /></Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            <form id="self-plan-form" noValidate onSubmit={handleSubmit}>
              <fieldset disabled={busy} className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                {purchasing ? <div className="sm:col-span-2"><p className={labelClass}>{p.item}</p><p className="text-[15px] font-semibold [overflow-wrap:anywhere]">{name}</p></div> :
                  <div className="min-w-0 sm:col-span-2">
                    <label htmlFor="sp-name" className={labelClass}>{p.item}</label>
                    <input id="sp-name" required value={name} onChange={(e) => setName(e.target.value)}
                      aria-invalid={name !== '' && !validName} aria-describedby={name !== '' && !validName ? 'sp-name-error' : undefined} className={inputClass} />
                    {name !== '' && !validName && <p id="sp-name-error" className={errorClass}>{p.nameError}</p>}
                  </div>}
                <div className="min-w-0">
                  <label htmlFor="sp-price" className={labelClass}>{purchasing ? p.actualPrice : p.price}</label>
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 text-[12px] text-ink-muted">{getCurrencySymbol(currency)}</span>
                    <input id="sp-price" type="text" inputMode="decimal" required value={amount.raw}
                      aria-invalid={amount.raw !== '' && !validPrice} aria-describedby={amount.raw !== '' && !validPrice ? 'sp-price-error' : undefined}
                      onChange={(e) => setAmount({ raw: e.target.value, lang })}
                      onFocus={(e) => e.currentTarget.select()}
                      onBlur={() => setAmount((draft) => reformatAmountDraft(draft, lang, item?.estimatedPrice))}
                      className={`${inputClass} text-right tabular-nums`} />
                  </div>
                  {amount.raw !== '' && !validPrice && <p id="sp-price-error" aria-live="polite" className={errorClass}>{p.priceError}</p>}
                </div>
                <div className="min-w-0">
                  <label htmlFor="sp-life" className={labelClass}>{p.usefulLifeInput}</label>
                  <input id="sp-life" type="text" inputMode="numeric" required value={life}
                    aria-invalid={!validLife} aria-describedby={!validLife ? 'sp-life-error' : undefined}
                    onChange={(e) => setLife(e.target.value)} className={`${inputClass} tabular-nums`} />
                  {!validLife && <p id="sp-life-error" aria-live="polite" className={errorClass}>{p.lifeError}</p>}
                </div>
                <div className="min-w-0">
                  <label htmlFor="sp-date" className={labelClass}>{purchasing ? t.selfDebtModal.boughtDateLabel : <>{p.targetDate} <span className="text-ink-muted">{t.common.optional}</span></>}</label>
                  <input id="sp-date" ref={dateRef} type="date" required={purchasing} min="0100-01-01" max={purchasing ? today : '9999-12-31'} value={date}
                    onChange={(e) => { setDate(e.target.value); setBadDateInput(e.target.validity.badInput); }}
                    onInput={(e) => setBadDateInput(e.currentTarget.validity.badInput)}
                    aria-invalid={!validDate} aria-describedby={!validDate ? 'sp-date-error' : undefined}
                    className={`${inputClass} tabular-nums`} />
                  {!validDate && <p id="sp-date-error" aria-live="polite" className={errorClass}>{purchasing ? p.actualDateError : p.dateError}</p>}
                </div>
                <div className="min-w-0">
                  <label htmlFor="sp-category" className={labelClass}>{t.selfDebtModal.categoryLabel} <span className="text-ink-muted">{t.common.optional}</span></label>
                  <input id="sp-category" value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass} />
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <label htmlFor="sp-note" className={labelClass}>{t.selfDebtModal.noteLabel} <span className="text-ink-muted">{t.common.optional}</span></label>
                  <textarea id="sp-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={`${inputClass} resize-y`} />
                </div>
              </fieldset>
              {preview && <div className="mt-4 rounded-xl border border-border-hairline bg-subtle p-3">
                <p className="text-[14px] text-ink-muted">{p.estimatedMonthlyCost}</p>
                <p className="mt-1 text-[18px] font-semibold tabular-nums [overflow-wrap:anywhere]"><PrivacyValue>{formatCurrency(preview.estimatedMonthlyCost, currency, lang)}</PrivacyValue></p>
                <p className="mt-1 text-[14px] text-ink-muted">{t.common.thirtyDayEquivalent}{purchasing ? ` · ${t.selfDebtModal.refreshDateLabel}: ${formatShortDate(addMonths(date, months), lang)}` : ''}</p>
              </div>}
              {purchasing && <p className="mt-4 text-[14px] text-ink-muted">{p.purchaseExplanation}</p>}
              {!item && baseline?.schemaVersion === 1 && <p className="mt-4 rounded-xl border border-border-hairline p-3 text-[14px] text-ink-muted">{reservedField ? p.reservedField : p.upgradeHint}</p>}
              {formError && <p role="alert" className="mt-3 text-[14px] text-delta-down">{formError}</p>}
              {!purchasing && item && <div className="mt-4"><ConfirmDeleteButton label={p.deletePlan} warning={p.deleteWarning} disabled={busy} onConfirm={handleDelete} /></div>}
            </form>
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border-hairline px-5 py-3">
            <button type="button" disabled={busy} onClick={() => { if (!lock.current) onOpenChange(false); }} className="min-h-erra-control-touch cursor-pointer rounded-erra-pill border border-control-border px-4 text-[13px] font-semibold disabled:opacity-50 min-[60rem]:min-h-erra-control-desktop">{t.common.cancel}</button>
            <button type="submit" form="self-plan-form" disabled={busy || !valid} className="min-h-erra-control-touch cursor-pointer rounded-erra-pill bg-cta-marigold px-4 text-[13px] font-semibold text-ink-on-bright hover:bg-cta-marigold-hover disabled:cursor-not-allowed disabled:opacity-50 min-[60rem]:min-h-erra-control-desktop">
              {busy ? t.common.saving : purchasing ? p.confirmPurchase : t.common.save}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
