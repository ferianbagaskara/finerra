import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useDialogFocusReturn } from './useDialogFocusReturn';
import { ChevronDown, Plus, X } from 'lucide-react';
import { DEFAULT_CURRENCY, getCurrencySymbol } from '../engine/currency';
import { isValidISODate, todayISODate } from '../engine/dates';
import { MAX_SNAPSHOT_NOTE_LENGTH } from '../engine/schema';
import type { Language } from '../i18n';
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
import { formatExactAmount, parseExactAmount } from '../lib/amountDraft';
import { canEditFile, useFinerraStore } from '../store/useFinerraStore';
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
  const editable = useFinerraStore((s) => canEditFile(s) && !s.isSaving);

  const [pendingDate, setPendingDate] = useState<string | null>(null);
  const [snapshotDate, setSnapshotDate] = useState<string>(() =>
    todayISODate(),
  );
  const [drafts, setDrafts] = useState<Record<string, { raw: string; lang: Language }>>({});
  const [draftDate, setDraftDate] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const submitLock = useRef(false);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const saveButtonRef = useRef<HTMLButtonElement | null>(null);
  const prevLangRef = useRef(lang);

  // A short visual viewport needs room to edit, not a variable-height
  // sticky projection grid. The review disclosure moves within the same
  // scroll body, keeping the footer and all editor controls unobstructed.
  const [shortViewport, setShortViewport] = useState(() =>
    window.matchMedia('(max-height: 560px)').matches,
  );
  const [reviewOpen, setReviewOpen] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const reviewRef = useRef<HTMLElement | null>(null);
  const reviewButtonRef = useRef<HTMLButtonElement | null>(null);
  const priorEditScroll = useRef<number | null>(null);
  const lastEditFocus = useRef<HTMLElement | null>(null);
  const restoreOnWide = useRef(false);
  const reviewId = useId();
  useEffect(() => {
    const media = window.matchMedia('(max-height: 560px)');
    const update = () => {
      if (!media.matches) {
        const active = document.activeElement;
        restoreOnWide.current = active === reviewButtonRef.current || Boolean(reviewRef.current?.contains(active));
        setReviewOpen(false);
      }
      setShortViewport(media.matches);
    };
    media.addEventListener('change', update);
    update();
    return () => media.removeEventListener('change', update);
  }, []);
  useLayoutEffect(() => {
    if (shortViewport && reviewOpen) {
      reviewRef.current?.focus({ preventScroll: true });
      reviewRef.current?.scrollIntoView({ block: 'nearest' });
    } else {
      const priorScroll = priorEditScroll.current;
      if (priorScroll !== null) {
        if (bodyRef.current) bodyRef.current.scrollTop = priorScroll;
        priorEditScroll.current = null;
        if (shortViewport) reviewButtonRef.current?.focus({ preventScroll: true });
      }
      if (!shortViewport && restoreOnWide.current) {
        restoreOnWide.current = false;
        // The focused review region/button disappeared at this breakpoint.
        // Restore a relevant edited field, not the first (possibly far above
        // the restored scroll position) account. Do not steal newer focus.
        const active = document.activeElement;
        if (active && active !== document.body && active.isConnected &&
          !active.matches('[role="dialog"], [data-radix-focus-guard]')) return;
        const body = bodyRef.current;
        if (!body) return;
        const usable = (el: HTMLElement | null): el is HTMLElement =>
          Boolean(el?.isConnected && !el.matches(':disabled') && el.getClientRects().length);
        const visible = (el: HTMLElement) => {
          const rect = el.getBoundingClientRect(), bounds = body.getBoundingClientRect();
          return rect.top >= bounds.top && rect.bottom <= bounds.bottom;
        };
        const previous = lastEditFocus.current;
        const target = usable(previous) ? previous :
          inputRefs.current.find(el => usable(el) && visible(el)) ?? inputRefs.current.find(usable);
        if (target) {
          target.focus({ preventScroll: true });
          if (!visible(target)) target.scrollIntoView({ block: 'nearest' });
        }
      }
    }
  }, [shortViewport, reviewOpen]);

  const toggleReview = () => {
    if (reviewOpen) setReviewOpen(false);
    else {
      priorEditScroll.current = bodyRef.current?.scrollTop ?? 0;
      setReviewOpen(true);
    }
  };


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
  const dateViews = useMemo(
    () => LIQUIDITY_TIERS.flatMap((tier) => dateSummary.byTier[tier].accounts),
    [dateSummary],
  );

  // A date change deliberately reloads that date's values. It never combines a
  // historical note with today's balance, nor silently rebases an open form.
  useEffect(() => {
    if (!open || stale) return;
    const nextDrafts: Record<string, { raw: string; lang: Language }> = {};
    const nextNotes: Record<string, string> = {};
    for (const view of dateViews) {
      nextDrafts[view.account.id] = { raw: formatExactAmount(view.balance, lang), lang };
      const existing = snapshots.find(
        (s) => s.accountId === view.account.id && s.date === snapshotDate,
      );
      nextNotes[view.account.id] = existing
        ? (getSnapshotNote(existing) ?? '')
        : '';
    }
    setDrafts(nextDrafts);
    setNoteDrafts(nextNotes);
    setDraftDate(snapshotDate);
  }, [open, snapshotDate]);

  // Reformat existing draft strings if user switches language while drawer is open
  useEffect(() => {
    if (!open) {
      prevLangRef.current = lang;
      return;
    }
    if (prevLangRef.current === lang) return;
    prevLangRef.current = lang;
    setDrafts((prev) => {
      const next: typeof prev = {};
      for (const view of dateViews) {
        const draft = prev[view.account.id];
        if (!draft) continue;
        const parsed = parseExactAmount(draft.raw, draft.lang, view.balance);
        // Do not reinterpret or erase invalid drafts on a locale change.
        next[view.account.id] = parsed === null ? draft : { raw: formatExactAmount(parsed, lang), lang };
      }
      return next;
    });
  }, [open, lang]);

  const parsedDrafts = useMemo(() => Object.fromEntries(dateViews.map((view) => {
    const draft = drafts[view.account.id];
    return [view.account.id, draft ? parseExactAmount(draft.raw, draft.lang, view.balance) : null];
  })), [dateViews, drafts]);
  const {
    entries: changedEntries,
    invalid,
    invalidBalanceIds,
    noteNeedsBalanceIds,
    balanceChangedIds,
    noteOnlyIds,
    projected,
  } = useMemo(
    () => planBalanceUpdates(accounts, snapshots, dateValid ? snapshotDate : today, today, parsedDrafts, noteDrafts),
    [accounts, snapshots, dateValid, snapshotDate, today, parsedDrafts, noteDrafts],
  );
  const projectedTotal = projected.total;
  const projectedDelta = projected.total - summary.total;
  const ready = draftDate === snapshotDate;
  const canSave = ready && editable && !isSaving && pendingDate === null && !stale && !invalid && dateValid && changedEntries.length > 0;

  const handleSave = async () => {
    if (submitLock.current || !canSave || useFinerraStore.getState().data !== baselineData.current) return;
    submitLock.current = true;
    setIsSaving(true);
    try {
      await bulkUpdateBalances(changedEntries, snapshotDate, baselineData.current);
      pushToast(t.bulkDrawer.updatedToast(balanceChangedIds.length, noteOnlyIds.length), 'success');
      onOpenChange(false);
    } catch {
      pushToast(t.bulkDrawer.saveFailedToast, 'error');
    } finally {
      submitLock.current = false;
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
        if (!saveButtonRef.current?.disabled) saveButtonRef.current?.focus();
      }
    }
  };

  const deltaColor =
    projectedDelta > 0
      ? 'text-delta-up'
      : projectedDelta < 0
        ? 'text-delta-down'
        : 'text-ink-muted';
  const changeCount = t.bulkDrawer.changedCount(balanceChangedIds.length, noteOnlyIds.length);
  const validationMessage = invalidBalanceIds.length > 0
    ? t.bulkDrawer.invalidBalance
    : noteNeedsBalanceIds.length > 0
      ? t.bulkDrawer.noteNeedsBalance
      : '';
  const projectionGrid = (
    <div className="grid grid-cols-2 items-baseline gap-3">
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-ink-muted">
          {t.bulkDrawer.projectedTotal}
        </p>
        <p className="mt-0.5 text-[18px] sm:text-[20px] font-bold tracking-[-0.02em] [overflow-wrap:anywhere] text-ink-primary tabular-nums">
          {formatCurrency(projectedTotal, currency, lang)}
        </p>
      </div>
      <div className="min-w-0 text-right">
        <p className="text-[11px] font-medium text-ink-muted">
          {t.bulkDrawer.change}
        </p>
        <p
          className={`mt-0.5 text-[13px] sm:text-[14px] font-semibold [overflow-wrap:anywhere] tabular-nums ${deltaColor}`}
        >
          {balanceChangedIds.length === 0
            ? t.bulkDrawer.noChanges
            : formatSignedCurrency(projectedDelta, currency, lang)}
        </p>
      </div>
    </div>
  );

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!submitLock.current) onOpenChange(next); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/25 dark:bg-black/50" />
        <Dialog.Content
          {...dialogFocus}
          onKeyDown={handleDrawerKeyDown}
          aria-busy={isSaving}
          data-bulk-compact={shortViewport ? "true" : undefined}
          className="erra-bulk-dialog fixed left-1/2 z-50 my-auto flex h-fit w-[calc(100%-2rem)] max-w-erra-dialog -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-border-hairline bg-surface outline-none min-[960px]:rounded-3xl"
        >
          {/* Header */}
          <div className="bulk-header flex shrink-0 items-start justify-between gap-3 border-b border-border-hairline px-4 py-2 min-[960px]:px-5 min-[960px]:py-4">
            <div className="min-w-0">
              <Dialog.Title className="text-[16px] font-semibold text-ink-primary">
                {t.bulkDrawer.title}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[14px] text-ink-muted">
                {shortViewport ? t.bulkDrawer.shortDescription : t.bulkDrawer.description}
              </Dialog.Description>
            </div>
            <Dialog.Close
              aria-label={t.bulkDrawer.closeAria}
              disabled={isSaving}
              className="bulk-close inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-transparent text-ink-muted transition-colors hover:bg-subtle hover:text-ink-primary min-[960px]:h-10 min-[960px]:w-10"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          {/* Snapshot Date Row */}
          <div className="bulk-date-row grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-border-hairline bg-canvas/50 px-4 py-2 min-[960px]:px-5 min-[960px]:py-3">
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
              disabled={stale || isSaving || !editable}
              onChange={(e) => {
                if (ready && (invalid || changedEntries.length > 0)) setPendingDate(e.target.value);
                else setSnapshotDate(e.target.value);
              }}
              className="min-h-erra-control-touch min-w-0 max-w-full rounded-xl border border-border-hairline bg-elevated px-2 py-1.5 text-[13px] font-medium text-ink-primary tabular-nums focus-visible:outline-2 focus-visible:outline-ink-slate min-[960px]:min-h-erra-control-desktop"
            />
          </div>

          {/* Reminders and all account fields scroll inside the centered dialog. */}
          <div ref={bodyRef} onFocusCapture={(event) => {
            if (event.target instanceof HTMLElement && !reviewRef.current?.contains(event.target)) lastEditFocus.current = event.target;
          }} className="bulk-scroll min-h-0 flex-1 overflow-y-auto px-4 py-3 min-[960px]:px-5 min-[960px]:py-4">
            {pendingDate !== null && (
              <div
                role="alert"
                className="mb-3 rounded-xl border border-border-hairline p-3"
              >
                <p className="text-[14px]">{t.comfort.confirmDateChange}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSnapshotDate(pendingDate);
                      setPendingDate(null);
                    }}
                    className="min-h-erra-control-touch cursor-pointer rounded-full border border-control-border px-3 text-[12px]"
                  >
                    {t.comfort.loadDate}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDate(null)}
                    className="min-h-erra-control-touch cursor-pointer rounded-full border border-control-border px-3 text-[12px]"
                  >
                    {t.comfort.keepEditing}
                  </button>
                </div>
              </div>
            )}
            {stale && (
              <p role="alert" className="mb-3 text-[14px] text-delta-down">
                {t.comfort.staleDrawer}
              </p>
            )}
            {orderedAccountIds.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-hairline px-6 py-10 text-center">
                <p className="text-[13px] text-ink-muted">
                  {t.bulkDrawer.emptyPrompt}
                </p>
                <button
                  type="button"
                  onClick={onOpenAddAccount}
                  disabled={stale || isSaving || !editable}
                  className="mt-4 inline-flex min-h-erra-control-touch cursor-pointer items-center gap-1.5 rounded-full bg-cta-marigold px-4 py-2 text-[13px] font-semibold text-ink-on-bright hover:bg-cta-marigold-hover min-[960px]:min-h-erra-control-desktop"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {t.bulkDrawer.addAccount}
                </button>
              </div>
            ) : (
              <div className="bulk-groups flex flex-col gap-5">
                {orderedGroups.map((group) => {
                  if (group.views.length === 0) return null;
                  return (
                    <section key={group.tier} aria-label={group.meta.label}>
                      <div className="bulk-tier-heading mb-2 flex items-center justify-between gap-2">
                        <h3 className="inline-flex items-center gap-2 text-[12px] font-semibold text-ink-primary">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: group.meta.fill }}
                            aria-hidden="true"
                          />
                          {group.meta.label}
                        </h3>
                        <span className="min-w-0 text-right text-[12px] font-medium text-ink-muted tabular-nums [overflow-wrap:anywhere]">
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
                          const draft = drafts[view.account.id];
                          const draftValue = draft?.raw ?? '';
                          const parsed = parsedDrafts[view.account.id];
                          const base = dateViews.find(
                            (entry) => entry.account.id === view.account.id,
                          );
                          const rowDelta = parsed !== null && parsed !== undefined && base ? parsed - base.balance : 0;
                          const invalidBalance = invalidBalanceIds.includes(view.account.id);
                          const noteNeedsBalance = noteNeedsBalanceIds.includes(view.account.id);
                          const noteOnly = noteOnlyIds.includes(view.account.id);

                          return (
                            <div
                              key={view.account.id}
                              className="bulk-account-row flex flex-col gap-2 bg-surface px-3.5 py-3"
                            >
                              <div className="bulk-account-fields grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_215px] sm:items-center sm:gap-y-0">
                                <p className="row-start-1 min-w-0 text-[13px] font-medium [overflow-wrap:anywhere] sm:col-start-1">
                                  {view.account.name}
                                </p>

                                <div className={`bulk-amount-stack flex min-w-0 flex-col items-end gap-1 ${shortViewport ? 'row-start-2' : 'row-start-3'} sm:col-start-2 sm:row-start-1 sm:row-span-2`}>
                                  <label htmlFor={`bulk-input-${view.account.id}`} className="bulk-amount flex min-h-erra-control-touch w-full cursor-text items-center rounded-xl border border-border-hairline bg-elevated px-3 py-1.5 focus-within:border-ink-slate sm:w-[215px] min-[960px]:min-h-erra-control-desktop">
                                    <span className="sr-only">{t.bulkDrawer.balanceAria(view.account.name, currency)}</span>
                                    <span aria-hidden="true" className="mr-1.5 whitespace-nowrap text-[12px] font-medium text-ink-muted select-none">
                                      {currencySymbol}
                                    </span>
                                    <input
                                      ref={(el) => {
                                        inputRefs.current[idx] = el;
                                      }}
                                      disabled={!ready || stale || isSaving || !editable}
                                      aria-invalid={invalidBalance}
                                      aria-describedby={invalidBalance ? `bulk-error-${view.account.id}` : `bulk-context-${view.account.id}`}
                                      id={`bulk-input-${view.account.id}`}
                                      type="text"
                                      inputMode="decimal"
                                      value={draftValue}
                                      onFocus={(e) => e.currentTarget.select()}
                                      onChange={(e) => {
                                        const raw = e.currentTarget.value;
                                        setDrafts((prev) => ({ ...prev, [view.account.id]: { raw, lang } }));
                                      }}
                                      onBlur={() => {
                                        if (parsed === null || parsed === undefined) return;
                                        setDrafts((prev) => ({ ...prev, [view.account.id]: { raw: formatExactAmount(parsed, lang), lang } }));
                                      }}
                                      onKeyDown={(e) =>
                                        handleInputKeyDown(e, idx)
                                      }
                                      placeholder="0"
                                      className="w-full bg-transparent text-right text-[16px] min-[960px]:text-[14px] font-medium text-ink-primary tabular-nums outline-none disabled:opacity-50"
                                    />
                                  </label>
                                  {invalidBalance && <p id={`bulk-error-${view.account.id}`} className="text-left text-[14px] text-delta-down">{t.bulkDrawer.invalidBalance}</p>}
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
                                <div id={`bulk-context-${view.account.id}`} className={`min-w-0 ${shortViewport ? 'row-start-3' : 'row-start-2'} sm:col-start-1 sm:row-start-2`}>
                                  {needsBalanceReview(view.updatedAt, today) && (
                                    <p className="text-[14px] font-medium text-ink-muted">{t.comfort.needsReview}</p>
                                  )}
                                  <p className="mt-0.5 text-[14px] text-ink-muted tabular-nums [overflow-wrap:anywhere]">
                                    {t.bulkDrawer.prevMeta(
                                      formatCurrency(base?.balance ?? 0, currency, lang),
                                      formatShortDate(base?.updatedAt ?? null, lang),
                                    )}
                                  </p>
                                </div>
                              </div>

                              <input
                                disabled={!ready || stale || isSaving || !editable}
                                aria-invalid={noteNeedsBalance}
                                aria-describedby={noteNeedsBalance ? `bulk-note-error-${view.account.id}` : undefined}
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
                                className="bulk-note w-full rounded-lg border border-border-hairline bg-canvas/50 px-2.5 py-1.5 text-[16px] min-[960px]:text-[12px] text-ink-primary disabled:opacity-50 placeholder:text-ink-muted/70 outline-none focus:border-ink-slate dark:bg-elevated/60"
                              />
                              {noteNeedsBalance && <p id={`bulk-note-error-${view.account.id}`} className="text-[14px] text-delta-down">{t.bulkDrawer.noteNeedsBalance}</p>}
                              {noteOnly && <p className="text-[14px] text-ink-muted">{t.bulkDrawer.noteOnly}</p>}
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
            {orderedAccountIds.length > 0 && (
              <div className="mt-3 space-y-1 text-[14px] text-ink-muted">
                <p>{t.comfort.unchangedHint}</p>
                <p>{t.comfort.dateChangeHint}</p>
                <p>{t.comfort.reviewRule}</p>
              </div>
            )}
            {orderedAccountIds.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border-hairline pt-3">
                <span className="text-[12px] text-ink-muted">
                  {t.bulkDrawer.openedNewAccount}
                </span>
                <button
                  type="button"
                  onClick={onOpenAddAccount}
                    disabled={stale || isSaving || !editable}
                  className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-full border border-control-border bg-surface px-3 py-1 text-[12px] font-medium text-ink-primary transition-colors hover:bg-canvas"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.bulkDrawer.addNewAccount}</span>
                </button>
              </div>
            )}
            {shortViewport && (
              <section id={reviewId} ref={reviewRef} tabIndex={-1} hidden={!reviewOpen}
                aria-label={t.bulkDrawer.reviewTotals}
                className="bulk-review-panel mt-4 rounded-xl border border-border-hairline p-3 scroll-mt-3">
                <h3 className="mb-3 text-[14px] font-semibold text-ink-primary">{t.bulkDrawer.reviewTotals}</h3>
                {projectionGrid}
              </section>
            )}
          </div>

          {/* Persistent review / Save footer */}
          <div className="bulk-footer shrink-0 border-t border-border-hairline bg-surface px-4 py-2 min-[960px]:px-5 min-[960px]:py-3">
            {shortViewport ? (
              <div className="bulk-review-row flex items-center gap-2">
                <p className="min-w-0 flex-1 text-[14px] text-ink-muted tabular-nums [overflow-wrap:anywhere]" aria-live="polite">{changeCount}</p>
                <button ref={reviewButtonRef} type="button" aria-controls={reviewId} aria-expanded={reviewOpen}
                  onClick={toggleReview} className="bulk-review-button inline-flex min-h-erra-control-touch shrink-0 cursor-pointer items-center gap-1 rounded-full border border-control-border bg-surface px-3 text-[14px] font-medium hover:bg-subtle">
                  {reviewOpen ? t.bulkDrawer.backToBalances : t.bulkDrawer.reviewTotals}
                  <ChevronDown className={`h-3.5 w-3.5 shrink-0 ${reviewOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <p className="mb-1 text-[14px] text-ink-muted tabular-nums" aria-live="polite">{changeCount}</p>
            )}
            <p aria-live="polite" aria-atomic="true" className={validationMessage && !shortViewport ? 'mb-2 text-[14px] text-ink-muted' : 'sr-only'}>{validationMessage}</p>
            {shortViewport && validationMessage && <p className="text-[14px] text-ink-muted">{t.bulkDrawer.checkFields}</p>}
            {!shortViewport && projectionGrid}

            <div className="bulk-footer-actions mt-2 flex items-center justify-between gap-3 min-[960px]:mt-4">
              <span className="hidden text-[11px] text-ink-muted md:inline">
                {t.bulkDrawer.shortcutHint}
              </span>
              <div className="bulk-action-group ml-auto flex items-center gap-2">
                <Dialog.Close disabled={isSaving} className="min-h-erra-control-touch cursor-pointer rounded-full border border-control-border bg-surface px-4 py-2 text-[13px] font-medium text-ink-primary transition-colors hover:bg-subtle min-[960px]:min-h-erra-control-desktop">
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
