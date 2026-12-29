import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useDialogFocusReturn } from './useDialogFocusReturn';
import { Plus, X } from 'lucide-react';
import { DEFAULT_CURRENCY, getCurrencySymbol } from '../engine/currency';
import { isValidISODate, todayISODate } from '../engine/dates';
import { MAX_SNAPSHOT_NOTE_LENGTH } from '../engine/schema';
import { LIQUIDITY_TIERS } from '../engine/types';
import {
  needsBalanceReview,
  planBalanceUpdates,
} from '../engine/balanceReview';
import { computeWealthSummary, getSnapshotNote } from '../engine/wealth';
import {
  formatCurrency,
  formatShortDate,
  formatSignedCurrency,
  getTierMeta,
} from '../lib/format';
import {
  formatAmountInput,
  formatLiveAmountString,
  parseAmountInput,
} from '../lib/idrInput';
import { useFinerraStore } from '../store/useFinerraStore';
import { useI18n } from '../store/useLanguageStore';

interface BulkUpdateDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenAddAccount: () => void;
}

export const BulkUpdateDrawer: React.FC<BulkUpdateDrawerProps> = ({
  open,
  onOpenChange,
  onOpenAddAccount,
}) => {
  const dialogFocus = useDialogFocusReturn();
  const { lang, t } = useI18n();
  const data = useFinerraStore((s) => s.data);
  const baselineData = useRef(data);
  const accounts = data.accounts;
  const snapshots = useFinerraStore((s) => s.data.snapshots);
  const currency = useFinerraStore(
    (s) => s.data.meta.currency ?? DEFAULT_CURRENCY,
  );
  const currencySymbol = getCurrencySymbol(currency);
  const bulkUpdateBalances = useFinerraStore((s) => s.bulkUpdateBalances);
  const pushToast = useFinerraStore((s) => s.pushToast);

  const [pendingDate, setPendingDate] = useState<string | null>(null);
  const [snapshotDate, setSnapshotDate] = useState<string>(() =>
    todayISODate(),
  );
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(accounts.map((a) => a.id)),
  );

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const saveButtonRef = useRef<HTMLButtonElement | null>(null);
  const prevLangRef = useRef(lang);

  const today = todayISODate();

  const summary = useMemo(
    () => computeWealthSummary(accounts, snapshots, today),
    [accounts, snapshots, today],
  );

  // Ordered accounts grouped by liquidity tier (matching visual order)
  const orderedGroups = useMemo(() => {
    return LIQUIDITY_TIERS.map((tier) => ({
      tier,
      meta: getTierMeta(tier, lang),
      views: summary.byTier[tier].accounts,
    }));
  }, [summary, lang]);

  const orderedAccountIds = useMemo(() => {
    const ids: string[] = [];
    for (const group of orderedGroups) {
      for (const view of group.views) {
        ids.push(view.account.id);
      }
    }
    return ids;
  }, [orderedGroups]);

  const dateValid = isValidISODate(snapshotDate);
  const stale = baselineData.current !== data;
  const dateSummary = useMemo(
    () =>
      computeWealthSummary(
        accounts,
        snapshots,
        dateValid ? snapshotDate : today,
      ),
    [accounts, snapshots, dateValid, snapshotDate, today],
  );
  const dateViews = LIQUIDITY_TIERS.flatMap(
    (tier) => dateSummary.byTier[tier].accounts,
  );

  // A date change deliberately reloads that date's values. It never combines a
  // historical note with today's balance, nor silently rebases an open form.
  useEffect(() => {
    if (!open || stale) return;
    const nextDrafts: Record<string, string> = {};
    const nextNotes: Record<string, string> = {};
    for (const view of dateViews) {
      nextDrafts[view.account.id] = formatAmountInput(view.balance, lang);
      const existing = snapshots.find(
        (s) => s.accountId === view.account.id && s.date === snapshotDate,
      );
      nextNotes[view.account.id] = existing
        ? (getSnapshotNote(existing) ?? '')
        : '';
    }
    setDrafts(nextDrafts);
    setNoteDrafts(nextNotes);
  }, [open, snapshotDate]);

  // Reformat existing draft strings if user switches language while drawer is open
  useEffect(() => {
    if (!open) {
      prevLangRef.current = lang;
      return;
    }
    if (prevLangRef.current === lang) return;
    const oldLang = prevLangRef.current;
    prevLangRef.current = lang;
    setDrafts((prev) => {
      const next: Record<string, string> = {};
      for (const [key, raw] of Object.entries(prev)) {
        const parsed = parseAmountInput(raw, oldLang);
        next[key] = parsed === null ? '' : formatAmountInput(parsed, lang);
      }
      return next;
    });
  }, [open, lang]);

  const {
    entries: changedEntries,
    invalid,
    projected,
  } = useMemo(
    () =>
      planBalanceUpdates(
        accounts,
        snapshots,
        dateValid ? snapshotDate : today,
        today,
        selected,
        Object.fromEntries(
          Object.entries(drafts).map(([id, raw]) => [
            id,
            parseAmountInput(raw, lang),
          ]),
        ),
        noteDrafts,
      ),
    [
      accounts,
      snapshots,
      dateValid,
      snapshotDate,
      today,
      selected,
      drafts,
      noteDrafts,
      lang,
    ],
  );
  const projectedTotal = projected.total;
  const projectedDelta = projected.total - summary.total;
  const canSave =
    !isSaving &&
    pendingDate === null &&
    !stale &&
    !invalid &&
    dateValid &&
    changedEntries.length > 0;

  const handleSave = async () => {
    if (!canSave || useFinerraStore.getState().data !== baselineData.current)
      return;
    setIsSaving(true);
    try {
      await bulkUpdateBalances(changedEntries, snapshotDate);
      pushToast(t.bulkDrawer.updatedToast(changedEntries.length), 'success');
      onOpenChange(false);
    } catch {
      pushToast(t.bulkDrawer.saveFailedToast, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDrawerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleSave();
    }
  };

  const handleInputKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    index: number,
  ) => {
    if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      const next = inputRefs.current
        .slice(index + 1)
        .find((input) => input && !input.disabled);
      if (next) {
        next.focus();
        next.select();
      } else {
        saveButtonRef.current?.focus();
      }
    }
  };

  const deltaColor =
    projectedDelta > 0
      ? 'text-delta-up'
      : projectedDelta < 0
        ? 'text-delta-down'
        : 'text-ink-muted';

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/25 dark:bg-black/50" />
        <Dialog.Content
          {...dialogFocus}
          onKeyDown={handleDrawerKeyDown}
          className="fixed inset-y-0 right-0 z-50 flex w-full max-w-erra-dialog flex-col border-l border-border-hairline bg-surface outline-none"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-border-hairline px-5 py-4">
            <div className="min-w-0">
              <Dialog.Title className="text-[16px] font-semibold text-ink-primary">
                {t.bulkDrawer.title}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[12px] text-ink-muted">
                {t.bulkDrawer.description}
              </Dialog.Description>
            </div>
            <Dialog.Close
              aria-label={t.bulkDrawer.closeAria}
              className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border-hairline text-ink-muted transition-colors hover:bg-subtle hover:text-ink-primary min-[960px]:h-10 min-[960px]:w-10"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          {/* Snapshot Date Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-hairline bg-canvas/50 px-5 py-3">
            <label
              htmlFor="bulk-snapshot-date"
              className="text-[12px] font-medium text-ink-muted"
            >
              {t.bulkDrawer.snapshotDate}
            </label>
            <input
              id="bulk-snapshot-date"
              type="date"
              value={snapshotDate}
              onChange={(e) => {
                const dirty = dateViews.some((view) => {
                  const snap = snapshots.find(
                    (entry) =>
                      entry.accountId === view.account.id &&
                      entry.date === snapshotDate,
                  );
                  return (
                    parseAmountInput(drafts[view.account.id] ?? '', lang) !==
                      view.balance ||
                    (noteDrafts[view.account.id] ?? '').trim() !==
                      (snap ? (getSnapshotNote(snap) ?? '') : '')
                  );
                });
                if (dirty) setPendingDate(e.target.value);
                else setSnapshotDate(e.target.value);
              }}
              className="min-h-erra-control-touch rounded-xl border border-border-hairline bg-elevated px-3 py-1.5 text-[13px] font-medium text-ink-primary tabular-nums focus-visible:outline-2 focus-visible:outline-ink-slate min-[960px]:min-h-erra-control-desktop"
            />
          </div>

          {/* Selection and reminders stay inside the scrollable body on small screens. */}
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            <p className="mb-2 text-[12px] text-ink-muted">
              {t.comfort.dateChangeHint}
            </p>
            {pendingDate !== null && (
              <div
                role="alert"
                className="mb-3 rounded-xl border border-border-hairline p-3"
              >
                <p className="text-[13px]">{t.comfort.confirmDateChange}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSnapshotDate(pendingDate);
                      setPendingDate(null);
                    }}
                    className="min-h-erra-control-touch cursor-pointer rounded-full border border-border-hairline px-3 text-[12px]"
                  >
                    {t.comfort.loadDate}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDate(null)}
                    className="min-h-erra-control-touch cursor-pointer rounded-full border border-border-hairline px-3 text-[12px]"
                  >
                    {t.comfort.keepEditing}
                  </button>
                </div>
              </div>
            )}
            {stale && (
              <p role="alert" className="mb-3 text-[13px] text-delta-down">
                {t.comfort.staleDrawer}
              </p>
            )}
            {orderedAccountIds.length > 0 && (
              <div className="mb-4">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelected(new Set(orderedAccountIds))}
                    className="min-h-erra-control-touch cursor-pointer rounded-full border border-border-hairline px-3 text-[12px]"
                  >
                    {t.comfort.selectAll}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelected(new Set())}
                    className="min-h-erra-control-touch cursor-pointer rounded-full border border-border-hairline px-3 text-[12px]"
                  >
                    {t.comfort.selectNone}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelected(
                        new Set(
                          orderedGroups.flatMap((group) =>
                            group.views
                              .filter((view) =>
                                needsBalanceReview(view.updatedAt, today),
                              )
                              .map((view) => view.account.id),
                          ),
                        ),
                      )
                    }
                    className="min-h-erra-control-touch cursor-pointer rounded-full border border-border-hairline px-3 text-[12px]"
                  >
                    {t.comfort.selectReview}
                  </button>
                </div>
                <p className="mt-2 text-[12px] text-ink-muted">
                  {t.comfort.reviewRule}
                </p>
              </div>
            )}
            {orderedAccountIds.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-hairline px-6 py-10 text-center">
                <p className="text-[13px] text-ink-muted">
                  {t.bulkDrawer.emptyPrompt}
                </p>
                <button
                  type="button"
                  onClick={onOpenAddAccount}
                  className="mt-4 inline-flex min-h-erra-control-touch cursor-pointer items-center gap-1.5 rounded-full bg-cta-marigold px-4 py-2 text-[13px] font-semibold text-ink-on-bright hover:bg-cta-marigold-hover min-[960px]:min-h-erra-control-desktop"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {t.bulkDrawer.addAccount}
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-5">
                {orderedGroups.map((group) => {
                  if (group.views.length === 0) return null;
                  return (
                    <section key={group.tier} aria-label={group.meta.label}>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <h3 className="inline-flex items-center gap-2 text-[12px] font-semibold text-ink-primary">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: group.meta.fill }}
                            aria-hidden="true"
                          />
                          {group.meta.label}
                        </h3>
                        <span className="text-[12px] font-medium whitespace-nowrap text-ink-muted tabular-nums">
                          {formatCurrency(
                            projected.byTier[group.tier].total,
                            currency,
                            lang,
                          )}
                        </span>
                      </div>

                      <div className="divide-y divide-border-hairline overflow-hidden rounded-xl border border-border-hairline">
                        {group.views.map((view) => {
                          const idx = orderedAccountIds.indexOf(
                            view.account.id,
                          );
                          const draftValue = drafts[view.account.id] ?? '';
                          const parsed = parseAmountInput(draftValue, lang);
                          const base = dateViews.find(
                            (entry) => entry.account.id === view.account.id,
                          );
                          const rowDelta =
                            selected.has(view.account.id) &&
                            parsed !== null &&
                            base
                              ? parsed - base.balance
                              : 0;

                          return (
                            <div
                              key={view.account.id}
                              className="flex flex-col gap-2 bg-surface px-3.5 py-3"
                            >
                              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                <div className="min-w-0">
                                  <label className="flex min-h-erra-control-touch cursor-pointer items-center gap-2 text-[13px] font-medium">
                                    <input
                                      type="checkbox"
                                      checked={selected.has(view.account.id)}
                                      aria-label={t.comfort.selectAccount(
                                        view.account.name,
                                      )}
                                      onChange={(event) =>
                                        setSelected((previous) => {
                                          const next = new Set(previous);
                                          if (event.target.checked)
                                            next.add(view.account.id);
                                          else next.delete(view.account.id);
                                          return next;
                                        })
                                      }
                                      className="h-4 w-4"
                                    />
                                    {view.account.name}
                                  </label>
                                  <label
                                    htmlFor={`bulk-input-${view.account.id}`}
                                    className="sr-only"
                                  >
                                    {view.account.name}
                                  </label>
                                  {needsBalanceReview(
                                    view.updatedAt,
                                    today,
                                  ) && (
                                    <p className="text-[12px] font-medium text-ink-muted">
                                      {t.comfort.needsReview}
                                    </p>
                                  )}
                                  <p className="mt-0.5 text-[12px] text-ink-muted tabular-nums">
                                    {t.bulkDrawer.prevMeta(
                                      formatCurrency(
                                        base?.balance ?? 0,
                                        currency,
                                        lang,
                                      ),
                                      formatShortDate(
                                        base?.updatedAt ?? null,
                                        lang,
                                      ),
                                    )}
                                  </p>
                                </div>

                                <div className="flex flex-col items-end gap-1 sm:shrink-0">
                                  <div className="flex min-h-erra-control-touch w-full items-center rounded-xl border border-border-hairline bg-elevated px-3 py-1.5 focus-within:border-ink-slate sm:w-[215px] min-[960px]:min-h-erra-control-desktop">
                                    <span className="mr-1.5 whitespace-nowrap text-[12px] font-medium text-ink-muted select-none">
                                      {currencySymbol}
                                    </span>
                                    <input
                                      ref={(el) => {
                                        inputRefs.current[idx] = el;
                                      }}
                                      disabled={
                                        !selected.has(view.account.id) ||
                                        stale ||
                                        isSaving
                                      }
                                      id={`bulk-input-${view.account.id}`}
                                      type="text"
                                      inputMode="decimal"
                                      value={draftValue}
                                      onFocus={(e) => e.currentTarget.select()}
                                      onChange={(e) => {
                                        const formatted =
                                          formatLiveAmountString(
                                            e.target.value,
                                            lang,
                                          );
                                        setDrafts((prev) => ({
                                          ...prev,
                                          [view.account.id]: formatted,
                                        }));
                                      }}
                                      onKeyDown={(e) =>
                                        handleInputKeyDown(e, idx)
                                      }
                                      placeholder="0"
                                      className="w-full bg-transparent text-right text-[16px] min-[960px]:text-[14px] font-medium text-ink-primary tabular-nums outline-none disabled:opacity-50"
                                    />
                                  </div>
                                  {rowDelta !== 0 && (
                                    <span
                                      className={`text-[11px] font-medium whitespace-nowrap tabular-nums ${
                                        rowDelta > 0
                                          ? 'text-delta-up'
                                          : 'text-delta-down'
                                      }`}
                                    >
                                      {formatSignedCurrency(
                                        rowDelta,
                                        currency,
                                        lang,
                                      )}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <input
                                disabled={
                                  !selected.has(view.account.id) ||
                                  stale ||
                                  isSaving
                                }
                                id={`bulk-note-${view.account.id}`}
                                type="text"
                                maxLength={MAX_SNAPSHOT_NOTE_LENGTH}
                                aria-label={t.bulkDrawer.noteAria(
                                  view.account.name,
                                )}
                                value={noteDrafts[view.account.id] ?? ''}
                                onChange={(e) =>
                                  setNoteDrafts((prev) => ({
                                    ...prev,
                                    [view.account.id]: e.target.value,
                                  }))
                                }
                                placeholder={t.bulkDrawer.notePlaceholder}
                                className="w-full rounded-lg border border-border-hairline bg-canvas/50 px-2.5 py-1.5 text-[16px] min-[960px]:text-[12px] text-ink-primary disabled:opacity-50 placeholder:text-ink-muted/70 outline-none focus:border-ink-slate dark:bg-elevated/60"
                              />
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
          </div>

          {orderedAccountIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-hairline bg-canvas/40 px-5 py-2.5">
              <span className="text-[12px] text-ink-muted">
                {t.bulkDrawer.openedNewAccount}
              </span>
              <button
                type="button"
                onClick={onOpenAddAccount}
                className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-full border border-border-hairline bg-surface px-3 py-1 text-[12px] font-medium text-ink-primary transition-colors hover:bg-canvas"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t.bulkDrawer.addNewAccount}</span>
              </button>
            </div>
          )}

          {/* Sticky Footer */}
          <div className="border-t border-border-hairline bg-surface px-5 py-3">
            <p
              className="mb-1 text-[12px] text-ink-muted tabular-nums"
              aria-live="polite"
            >
              {t.comfort.selectionCount(selected.size, changedEntries.length)}
            </p>
            <p className="mb-2 text-[12px] text-ink-muted">
              {invalid
                ? t.accountModal.invalidSnapBalanceToast
                : t.comfort.unchangedHint}
            </p>
            <div className="flex items-baseline justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium text-ink-muted">
                  {t.bulkDrawer.projectedTotal}
                </p>
                <p className="mt-0.5 text-[18px] sm:text-[20px] font-bold tracking-[-0.02em] whitespace-nowrap text-ink-primary tabular-nums">
                  {formatCurrency(projectedTotal, currency, lang)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-medium text-ink-muted">
                  {t.bulkDrawer.change}
                </p>
                <p
                  className={`mt-0.5 text-[13px] sm:text-[14px] font-semibold whitespace-nowrap tabular-nums ${deltaColor}`}
                >
                  {changedEntries.length === 0
                    ? t.bulkDrawer.noChanges
                    : formatSignedCurrency(projectedDelta, currency, lang)}
                </p>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-3">
              <span className="hidden text-[11px] text-ink-muted md:inline">
                {t.bulkDrawer.shortcutHint}
              </span>
              <div className="ml-auto flex items-center gap-2">
                <Dialog.Close className="min-h-erra-control-touch cursor-pointer rounded-full border border-border-hairline bg-surface px-4 py-2 text-[13px] font-medium text-ink-primary transition-colors hover:bg-subtle min-[960px]:min-h-erra-control-desktop">
                  {t.common.cancel}
                </Dialog.Close>
                <button
                  ref={saveButtonRef}
                  type="button"
                  disabled={!canSave}
                  onClick={() => void handleSave()}
                  className="min-h-erra-control-touch cursor-pointer rounded-full bg-cta-marigold px-5 py-2 text-[13px] font-semibold text-ink-on-bright transition-colors hover:bg-cta-marigold-hover disabled:cursor-not-allowed disabled:opacity-50 min-[960px]:min-h-erra-control-desktop"
                >
                  {isSaving ? t.common.saving : t.bulkDrawer.saveBalances}
                </button>
              </div>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
