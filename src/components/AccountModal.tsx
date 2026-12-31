import { PrivacyValue } from './PrivacyValue';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useDialogFocusReturn } from './useDialogFocusReturn';
import { Pencil, Plus, X } from 'lucide-react';
import { DEFAULT_CURRENCY, getCurrencySymbol } from '../engine/currency';
import { isValidISODate, todayISODate } from '../engine/dates';
import {
  LIQUIDITY_TIERS,
  type Account,
  type FinerraData,
  type LiquidityTier,
  type Snapshot,
} from '../engine/types';
import { formatCurrency, formatShortDate, getTierMeta } from '../lib/format';
import { formatExactAmount, parseExactAmount, parseOptionalAmount, reformatAmountDraft, type AmountDraft } from '../lib/amountDraft';
import { useFinerraStore, type UpdateAccountInput } from '../store/useFinerraStore';
import { useI18n } from '../store/useLanguageStore';
import { ConfirmDeleteButton, preventDialogEscapeWhileConfirming } from './ConfirmDeleteButton';

interface AccountModalProps {
  open: boolean;
  account: Account | null;
  defaultTier?: LiquidityTier;
  onOpenChange: (open: boolean) => void;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  account,
  defaultTier,
  onOpenChange,
}) => {
  const dialogFocus = useDialogFocusReturn();
  const { lang, t } = useI18n();
  const snapshots = useFinerraStore((s) => s.data.snapshots);
  const currency = useFinerraStore(
    (s) => s.data.meta.currency ?? DEFAULT_CURRENCY,
  );
  const currencySymbol = getCurrencySymbol(currency);
  const createAccount = useFinerraStore((s) => s.createAccount);
  const updateAccount = useFinerraStore((s) => s.updateAccount);
  const deleteAccount = useFinerraStore((s) => s.deleteAccount);
  const bulkUpdateBalances = useFinerraStore((s) => s.bulkUpdateBalances);
  const updateSnapshot = useFinerraStore((s) => s.updateSnapshot);
  const deleteSnapshot = useFinerraStore((s) => s.deleteSnapshot);
  const pushToast = useFinerraStore((s) => s.pushToast);

  const isEdit = account !== null;

  const [name, setName] = useState('');
  const [tier, setTier] = useState<LiquidityTier>('full_liquid');
  const [category, setCategory] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [maturityDate, setMaturityDate] = useState('');
  const [initialBalance, setInitialBalance] = useState<AmountDraft>({ raw: '', lang });
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Add snapshot inline state (edit mode)
  const [showAddSnapshot, setShowAddSnapshot] = useState(false);
  const [newSnapDate, setNewSnapDate] = useState(() => todayISODate());
  const [newSnapBalance, setNewSnapBalance] = useState<AmountDraft>({ raw: '', lang });
  const newSnapshotBaseline = useRef<FinerraData | undefined>(undefined);

  // Edit snapshot inline state (edit mode)
  const [editingSnapId, setEditingSnapId] = useState<string | null>(null);
  const [editSnapDate, setEditSnapDate] = useState('');
  const [editSnapBalance, setEditSnapBalance] = useState<AmountDraft>({ raw: '', lang });
  const editSnapshotBaseline = useRef<FinerraData | undefined>(undefined);
  const editDateRef = useRef<HTMLInputElement>(null);
  const historyAddRef = useRef<HTMLButtonElement>(null);
  const historyEditRefs = useRef(new Map<string, HTMLButtonElement>());
  const historyReturnId = useRef<string | null>(null);
  const historyDeletedRef = useRef(false);
  const saveLock = useRef(false);
  const formBaseline = useRef<FinerraData | undefined>(undefined);

  const prevLangRef = useRef(lang);

  useEffect(() => {
    if (!open) return;
    const current = useFinerraStore.getState().data;
    formBaseline.current = !account || current.accounts.find((entry) => entry.id === account.id) === account ? current : undefined;
    historyReturnId.current = null;
    historyDeletedRef.current = false;
    setFormError(null);
    setDetailsOpen(Boolean(account?.category || account?.maturityDate));
    setIsSaving(false);
    setShowAddSnapshot(false);
    setEditingSnapId(null);
    setNewSnapDate(todayISODate());
    setNewSnapBalance({ raw: '', lang });
    newSnapshotBaseline.current = undefined;
    editSnapshotBaseline.current = undefined;
    prevLangRef.current = lang;

    if (account) {
      setName(account.name);
      setTier(account.tier);
      setCategory(account.category ?? '');
      setMaturityDate(account.maturityDate ?? '');
      setInitialBalance({ raw: '', lang });
    } else {
      setName('');
      setTier(defaultTier ?? 'full_liquid');
      setCategory('');
      setMaturityDate('');
      setInitialBalance({ raw: '', lang });
    }
  }, [open, account, defaultTier]);

  useEffect(() => {
    if (prevLangRef.current === lang) return;
    prevLangRef.current = lang;
    setInitialBalance((v) => reformatAmountDraft(v, lang));
    setNewSnapBalance((v) => reformatAmountDraft(v, lang, newSnapshotBaseline.current?.snapshots.find(
      (snap) => snap.accountId === account?.id && snap.date === newSnapDate,
    )?.balance ?? 0));
    setEditSnapBalance((v) => reformatAmountDraft(v, lang, editSnapshotBaseline.current?.snapshots.find(
      (snap) => snap.id === editingSnapId,
    )?.balance ?? 0));
  }, [lang]);

  useEffect(() => {
    if (!open || isSaving) return;
    if (editingSnapId !== null && historyReturnId.current !== editingSnapId) {
      historyReturnId.current = editingSnapId;
      editDateRef.current?.focus();
    } else if (editingSnapId === null && historyReturnId.current !== null) {
      const target = historyEditRefs.current.get(historyReturnId.current) ?? historyAddRef.current;
      historyReturnId.current = null;
      target?.focus();
    }
    if (historyDeletedRef.current) {
      historyDeletedRef.current = false;
      historyAddRef.current?.focus();
    }
  }, [open, editingSnapId, isSaving]);

  const accountSnapshots = useMemo<Snapshot[]>(() => {
    if (!account) return [];
    return snapshots
      .filter((s) => s.accountId === account.id)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [account, snapshots]);

  const currentSnapshot = accountSnapshots.find(
    (snapshot) => snapshot.date <= todayISODate(),
  );

  const existingNewSnapshot = newSnapshotBaseline.current?.snapshots.find(
    (snap) => snap.accountId === account?.id && snap.date === newSnapDate,
  );
  const existingEditedSnapshot = editSnapshotBaseline.current?.snapshots.find(
    (snap) => snap.id === editingSnapId,
  );
  const newSnapshotAmount = parseExactAmount(newSnapBalance.raw, newSnapBalance.lang, existingNewSnapshot?.balance ?? 0);
  const editedSnapshotAmount = parseExactAmount(editSnapBalance.raw, editSnapBalance.lang, existingEditedSnapshot?.balance ?? 0);
  const editDateOccupied = Boolean(existingEditedSnapshot && editSnapDate !== existingEditedSnapshot.date &&
    editSnapshotBaseline.current?.snapshots.some((snap) => snap.id !== editingSnapId &&
      snap.accountId === existingEditedSnapshot.accountId && snap.date === editSnapDate));

  const initialAmount = parseOptionalAmount(initialBalance);

  // Only our own single verified history transaction may advance the main
  // account form's baseline; never silently rebase across another write.
  const advanceHistoryBaseline = (expected: FinerraData) => {
    const verified = useFinerraStore.getState().data;
    if (formBaseline.current === expected && verified.meta.revision === expected.meta.revision + 1)
      formBaseline.current = verified;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saveLock.current || isSaving) return;
    const expectedData = formBaseline.current;
    if (!expectedData || useFinerraStore.getState().data !== expectedData) {
      setFormError(t.comfort.staleDrawer);
      return;
    }
    const trimmedName = name.trim();
    if (!trimmedName && (!account || name !== account.name)) {
      setFormError(t.accountModal.errNameRequired);
      return;
    }

    if (tier === 'non_liquid' && maturityDate && !isValidISODate(maturityDate)) {
      setDetailsOpen(true);
      setFormError(t.accountModal.errMaturityInvalid);
      return;
    }
    if (!isEdit && initialAmount.kind === 'invalid') {
      setFormError(t.accountModal.errInitialBalanceInvalid);
      return;
    }

    // Preserve imported optional fields and raw text unless the user changes
    // them. A no-op Save cannot stamp a new revision or touch balance history.
    const patch: UpdateAccountInput = {};
    if (account) {
      if (name !== account.name && trimmedName !== account.name) patch.name = trimmedName;
      if (tier !== account.tier) patch.tier = tier;
      if (category !== (account.category ?? '') && (category.trim() || null) !== (account.category ?? null))
        patch.category = category.trim() || null;
      if (tier !== account.tier && tier !== 'non_liquid' && account.maturityDate !== undefined)
        patch.maturityDate = null;
      else if (tier === 'non_liquid' && maturityDate !== (account.maturityDate ?? ''))
        patch.maturityDate = maturityDate || null;
      if (Object.keys(patch).length === 0) {
        onOpenChange(false);
        return;
      }
    }

    setFormError(null);
    saveLock.current = true;
    setIsSaving(true);
    try {
      if (isEdit && account) {
        await updateAccount(account.id, patch, expectedData);
        pushToast(t.accountModal.updatedToast(trimmedName), 'success');
      } else {
        await createAccount({
          name: trimmedName,
          tier,
          ...(category.trim() ? { category: category.trim() } : {}),
          ...(tier === 'non_liquid' && maturityDate ? { maturityDate } : {}),
          ...(initialAmount.kind === 'value' ? { initialBalance: initialAmount.value } : {}),
        }, expectedData);
        pushToast(t.accountModal.addedToast(trimmedName), 'success');
      }
      onOpenChange(false);
    } catch {
      setFormError(t.accountModal.errSaveFailed);
    } finally {
      saveLock.current = false;
      setIsSaving(false);
    }
  };

  const beginAddSnapshot = () => {
    if (saveLock.current) return;
    if (showAddSnapshot) {
      setShowAddSnapshot(false);
      newSnapshotBaseline.current = undefined;
      return;
    }
    newSnapshotBaseline.current = useFinerraStore.getState().data;
    setNewSnapBalance({ raw: '', lang });
    setShowAddSnapshot(true);
  };

  const handleAddSnapshot = async () => {
    if (!account || saveLock.current || isSaving) return;
    if (!isValidISODate(newSnapDate)) {
      pushToast(t.accountModal.invalidSnapDateToast, 'error');
      return;
    }
    if (newSnapshotAmount === null) {
      pushToast(t.accountModal.invalidSnapBalanceToast, 'error');
      return;
    }
    const expectedData = newSnapshotBaseline.current;
    if (!expectedData || useFinerraStore.getState().data !== expectedData) {
      pushToast(t.comfort.staleDrawer, 'error');
      return;
    }
    if (existingNewSnapshot && newSnapshotAmount === existingNewSnapshot.balance) {
      // An identical same-date upsert must not create a new revision.
      setShowAddSnapshot(false);
      setNewSnapBalance({ raw: '', lang });
      return;
    }
    saveLock.current = true;
    setIsSaving(true);
    try {
      await bulkUpdateBalances(
        [{ accountId: account.id, balance: newSnapshotAmount }],
        newSnapDate,
        expectedData,
      );
      advanceHistoryBaseline(expectedData);
      pushToast(t.accountModal.savedSnapToast, 'success');
      setShowAddSnapshot(false);
      setNewSnapBalance({ raw: '', lang });
    } catch {
      pushToast(t.accountModal.saveSnapFailedToast, 'error');
    } finally {
      saveLock.current = false;
      setIsSaving(false);
    }
  };

  const startEditSnapshot = (snap: Snapshot) => {
    if (saveLock.current) return;
    const expectedData = useFinerraStore.getState().data;
    if (expectedData.snapshots.find((entry) => entry.id === snap.id) !== snap) {
      pushToast(t.comfort.staleDrawer, 'error');
      return;
    }
    editSnapshotBaseline.current = expectedData;
    setEditingSnapId(snap.id);
    setEditSnapDate(snap.date);
    setEditSnapBalance({ raw: formatExactAmount(snap.balance, lang), lang });
  };

  const handleSaveSnapshotEdit = async (snapId: string) => {
    if (saveLock.current || isSaving) return;
    if (!isValidISODate(editSnapDate)) {
      pushToast(t.accountModal.invalidSnapDateToast, 'error');
      return;
    }
    if (editedSnapshotAmount === null) {
      pushToast(t.accountModal.invalidSnapBalanceToast, 'error');
      return;
    }
    if (editDateOccupied) {
      pushToast(t.accountModal.snapshotDateOccupied, 'error');
      return;
    }
    const expectedData = editSnapshotBaseline.current;
    if (!expectedData || !existingEditedSnapshot || useFinerraStore.getState().data !== expectedData) {
      pushToast(t.comfort.staleDrawer, 'error');
      return;
    }
    if (editSnapDate === existingEditedSnapshot.date && editedSnapshotAmount === existingEditedSnapshot.balance) {
      setEditingSnapId(null);
      return;
    }
    saveLock.current = true;
    setIsSaving(true);
    try {
      await updateSnapshot(snapId, {
        ...(editSnapDate !== existingEditedSnapshot.date ? { date: editSnapDate } : {}),
        ...(editedSnapshotAmount !== existingEditedSnapshot.balance ? { balance: editedSnapshotAmount } : {}),
      }, expectedData);
      advanceHistoryBaseline(expectedData);
      pushToast(t.accountModal.updatedSnapToast, 'success');
      setEditingSnapId(null);
    } catch {
      pushToast(t.accountModal.updateSnapFailedToast, 'error');
    } finally {
      saveLock.current = false;
      setIsSaving(false);
    }
  };

  const handleDeleteSnapshot = async (snapId: string) => {
    if (saveLock.current || isSaving) return;
    const expectedData = formBaseline.current;
    if (!expectedData || useFinerraStore.getState().data !== expectedData) {
      pushToast(t.comfort.staleDrawer, 'error');
      return;
    }
    saveLock.current = true;
    setIsSaving(true);
    try {
      await deleteSnapshot(snapId, expectedData);
      advanceHistoryBaseline(expectedData);
      pushToast(t.accountModal.deletedSnapToast, 'success');
      historyDeletedRef.current = true;
      if (editingSnapId === snapId) setEditingSnapId(null);
    } catch {
      pushToast(t.accountModal.deleteSnapFailedToast, 'error');
    } finally {
      saveLock.current = false;
      setIsSaving(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!account || saveLock.current || isSaving) return;
    const expectedData = formBaseline.current;
    if (!expectedData || useFinerraStore.getState().data !== expectedData) {
      pushToast(t.comfort.staleDrawer, 'error');
      return;
    }
    saveLock.current = true;
    setIsSaving(true);
    try {
      await deleteAccount(account.id, expectedData);
      pushToast(t.accountModal.deletedToast(account.name), 'success');
      onOpenChange(false);
    } catch {
      pushToast(t.accountModal.deleteFailedToast, 'error');
    } finally {
      saveLock.current = false;
      setIsSaving(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!saveLock.current) onOpenChange(next); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/25 dark:bg-black/50" />
        <Dialog.Content {...dialogFocus} onCloseAutoFocus={(event) => {
          dialogFocus.onCloseAutoFocus(event);
          if (!event.defaultPrevented) {
            const main = document.querySelector<HTMLElement>('main');
            if (main) { event.preventDefault(); main.focus({ preventScroll: true }); }
          }
        }} onEscapeKeyDown={preventDialogEscapeWhileConfirming} className="fixed top-1/2 left-1/2 z-[60] flex max-h-[90vh] w-[calc(100%-2rem)] max-w-erra-dialog -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-border-hairline bg-surface outline-none min-[960px]:rounded-3xl">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-border-hairline px-5 py-4">
            <div>
              <Dialog.Title className="text-[16px] font-semibold text-ink-primary">
                {isEdit ? t.accountModal.editTitle : t.accountModal.addTitle}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[14px] text-ink-muted">
                {isEdit ? t.accountModal.editDesc : t.accountModal.addDesc}
              </Dialog.Description>
            </div>
            <Dialog.Close
              disabled={isSaving}
              aria-label={t.accountModal.closeAria}
              className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-transparent text-ink-muted hover:bg-subtle hover:text-ink-primary min-[960px]:h-10 min-[960px]:w-10"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          {/* Scrollable Content */}
          <div className="flex-1 overflow-y-auto px-5 py-4">
            <form
              id="account-form"
              onSubmit={handleSubmit}
              className="flex flex-col gap-4"
            >
              <div>
                <label
                  htmlFor="account-name"
                  className="mb-1.5 block text-[12px] font-medium text-ink-primary"
                >
                  {t.accountModal.nameLabel}
                </label>
                <input
                  id="account-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t.accountModal.namePlaceholder}
                  className="min-h-erra-control-touch w-full rounded-xl border border-border-hairline bg-elevated px-3.5 py-2 text-[16px] min-[960px]:text-[14px] text-ink-primary outline-none focus:border-ink-slate min-[960px]:min-h-erra-control-desktop"
                />
              </div>

              <div>
                <span className="mb-1.5 block text-[12px] font-medium text-ink-primary">
                  {t.accountModal.tierLabel}
                </span>
                <div
                  className="grid grid-cols-1 gap-2 sm:grid-cols-3"
                  role="group"
                  aria-describedby="account-tier-help"
                >
                  {LIQUIDITY_TIERS.map((tierKey) => {
                    const meta = getTierMeta(tierKey, lang);
                    const selected = tier === tierKey;
                    return (
                      <button
                        key={tierKey}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setTier(tierKey);
                          if (tierKey === 'non_liquid') setDetailsOpen(true);
                        }}
                        className={`flex min-h-erra-control-touch cursor-pointer items-center gap-2 rounded-full border px-3 py-2 text-[12px] font-medium transition-colors ${
                          selected
                            ? 'border-transparent bg-pill-active text-pill-active-ink'
                            : 'border-control-border bg-surface text-ink-primary hover:bg-canvas'
                        }`}
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: meta.fill }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{meta.label}</span>
                      </button>
                    );
                  })}
                </div>
                <p
                  id="account-tier-help"
                  className="mt-2 text-[14px] text-ink-muted"
                >
                  {t.comfort.tierHelp[tier]}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {!isEdit && (
                  <div>
                    <label
                      htmlFor="account-initial-balance"
                      className="mb-1.5 block text-[12px] font-medium text-ink-primary"
                    >
                      {t.accountModal.initialBalanceLabel}{' '}
                      <span className="font-normal text-ink-muted">
                        {t.common.optional}
                      </span>
                    </label>
                    <div className="flex min-h-erra-control-touch items-center rounded-xl border border-border-hairline bg-elevated px-3.5 py-2 focus-within:border-ink-slate min-[960px]:min-h-erra-control-desktop">
                      <span className="mr-1.5 whitespace-nowrap text-[12px] font-medium text-ink-muted select-none">
                        {currencySymbol}
                      </span>
                      <input
                        id="account-initial-balance"
                        type="text"
                        inputMode="decimal"
                        value={initialBalance.raw}
                        aria-invalid={initialAmount.kind === 'invalid'}
                        aria-describedby={initialAmount.kind === 'invalid' ? 'initial-amount-error' : undefined}
                        disabled={isSaving}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => setInitialBalance({ raw: e.target.value, lang })}
                        onBlur={() => setInitialBalance((draft) => reformatAmountDraft(draft, lang))}
                        placeholder="0"
                        className="w-full bg-transparent text-right text-[16px] min-[960px]:text-[14px] text-ink-primary tabular-nums outline-none"
                      />
                    </div>
                    <p id="initial-amount-error" aria-live="polite" className={initialAmount.kind === 'invalid' ? 'mt-1 text-[14px] text-delta-down' : 'sr-only'}>{initialAmount.kind === 'invalid' ? t.accountModal.errInitialBalanceInvalid : ''}</p>
                  </div>
                )}
              </div>

              <details
                open={detailsOpen}
                onToggle={(event) => setDetailsOpen(event.currentTarget.open)}
                className="rounded-xl border border-border-hairline p-3"
              >
                <summary className="min-h-erra-control-touch cursor-pointer content-center text-[13px] font-medium">
                  {t.comfort.optionalDetails}
                  {maturityDate && tier === 'non_liquid'
                    ? ` · ${formatShortDate(maturityDate, lang)}`
                    : ''}
                </summary>
                <div>
                  <label
                    htmlFor="account-category"
                    className="mb-1.5 block text-[12px] font-medium text-ink-primary"
                  >
                    {t.accountModal.categoryLabel}{' '}
                    <span className="font-normal text-ink-muted">
                      {t.common.optional}
                    </span>
                  </label>
                  <input
                    id="account-category"
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder={t.accountModal.categoryPlaceholder}
                    className="min-h-erra-control-touch w-full rounded-xl border border-border-hairline bg-elevated px-3.5 py-2 text-[16px] min-[960px]:text-[14px] text-ink-primary outline-none focus:border-ink-slate min-[960px]:min-h-erra-control-desktop"
                  />
                </div>
                {tier === 'non_liquid' && (
                  <div>
                    <label
                      htmlFor="account-maturity"
                      className="mb-1.5 block text-[12px] font-medium text-ink-primary"
                    >
                      {t.accountModal.maturityLabel}{' '}
                      <span className="font-normal text-ink-muted">
                        {t.common.optional}
                      </span>
                    </label>
                    <input
                      id="account-maturity"
                      type="date"
                      value={maturityDate}
                      onChange={(e) => setMaturityDate(e.target.value)}
                      className="min-h-erra-control-touch w-full rounded-xl border border-border-hairline bg-elevated px-3.5 py-2 text-[16px] min-[960px]:text-[14px] text-ink-primary tabular-nums outline-none focus:border-ink-slate min-[960px]:min-h-erra-control-desktop"
                    />
                  </div>
                )}
              </details>

              {formError && (
                <p
                  role="alert"
                  className="text-[14px] font-medium text-delta-down"
                >
                  {formError}
                </p>
              )}
            </form>

            {/* Edit-only: Inline Snapshot History */}
            {isEdit && account && (
              <section className="mt-6 border-t border-border-hairline pt-5">
                {currentSnapshot && (
                  <p className="mb-3 text-[13px] text-ink-muted tabular-nums">
                    {t.comfort.latestBalance(
                      formatShortDate(currentSnapshot.date, lang),
                    )}
                    :{' '}
                    <PrivacyValue>
                      {formatCurrency(currentSnapshot.balance, currency, lang)}
                    </PrivacyValue>
                  </p>
                )}
                <details>
                  <summary className="min-h-erra-control-touch cursor-pointer content-center text-[13px] font-semibold">
                    {t.comfort.balanceHistory}{' '}
                    <span className="tabular-nums">
                      ({accountSnapshots.length})
                    </span>
                  </summary>
                  <div className="flex items-center justify-between gap-2 pb-3">
                    <h3 className="text-[13px] font-semibold text-ink-primary">
                      {t.accountModal.snapshotHistory}{' '}
                      <span className="font-normal text-ink-muted tabular-nums">
                        ({accountSnapshots.length})
                      </span>
                    </h3>
                    <button
                      type="button"
                      ref={historyAddRef}
                      onClick={beginAddSnapshot}
                      disabled={isSaving}
                      className="inline-flex min-h-erra-control-touch min-[960px]:min-h-erra-control-desktop cursor-pointer items-center gap-1 rounded-full border border-control-border bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-primary hover:bg-canvas"
                    >
                      <Plus className="h-3 w-3" aria-hidden="true" />
                      {t.accountModal.addSnapshot}
                    </button>
                  </div>

                  {showAddSnapshot && (
                    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-border-hairline bg-canvas/50 p-2.5">
                      <input
                        type="date"
                        aria-label={t.accountModal.newSnapDateAria}
                        value={newSnapDate}
                        disabled={isSaving}
                        onChange={(e) => setNewSnapDate(e.target.value)}
                        className="min-h-erra-control-touch min-[960px]:min-h-erra-control-desktop rounded-lg border border-border-hairline bg-elevated px-2.5 py-1.5 text-[12px] text-ink-primary tabular-nums outline-none focus:border-ink-slate"
                      />
                      <div className="flex min-h-erra-control-touch min-[960px]:min-h-erra-control-desktop flex-1 min-w-[140px] items-center rounded-lg border border-border-hairline bg-elevated px-2.5 py-1.5 focus-within:border-ink-slate">
                        <span className="mr-1 whitespace-nowrap text-[11px] text-ink-muted">
                          {currencySymbol}
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={t.accountModal.newSnapBalanceAria}
                          value={newSnapBalance.raw}
                          aria-invalid={newSnapshotAmount === null}
                          aria-describedby={newSnapshotAmount === null ? 'new-snapshot-balance-error' : undefined}
                          disabled={isSaving}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => setNewSnapBalance({ raw: e.target.value, lang })}
                          onBlur={() => {
                            if (newSnapshotAmount !== null) setNewSnapBalance({ raw: formatExactAmount(newSnapshotAmount, lang), lang });
                          }}
                          placeholder="0"
                          className="w-full bg-transparent text-right text-[12px] font-medium text-ink-primary tabular-nums outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleAddSnapshot()}
                        disabled={isSaving || newSnapshotAmount === null}
                        className="min-h-erra-control-touch min-[960px]:min-h-erra-control-desktop cursor-pointer rounded-full bg-pill-active px-3 py-1.5 text-[11px] font-semibold text-pill-active-ink hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {t.common.save}
                      </button>
                      <p id="new-snapshot-balance-error" aria-live="polite" className={newSnapshotAmount === null ? 'w-full text-[14px] text-delta-down' : 'sr-only'}>{newSnapshotAmount === null ? t.bulkDrawer.invalidBalance : ''}</p>
                    </div>
                  )}

                  {accountSnapshots.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-border-hairline p-4 text-center text-[14px] text-ink-muted">
                      {t.accountModal.noSnapshotsYet}
                    </p>
                  ) : (
                    <ul className="max-h-[210px] divide-y divide-border-hairline overflow-y-auto rounded-xl border border-border-hairline">
                      {accountSnapshots.map((snap) => {
                        const isEditingSnap = editingSnapId === snap.id;
                        if (isEditingSnap) {
                          return (
                            <li
                              key={snap.id}
                              className="flex flex-wrap items-center gap-2 bg-canvas/40 px-3 py-2"
                            >
                              <input
                                ref={editDateRef}
                                type="date"
                                aria-label={t.accountModal.editSnapDateAria}
                                value={editSnapDate}
                                aria-invalid={editDateOccupied}
                                aria-describedby={editDateOccupied ? 'edit-snapshot-date-error' : undefined}
                                disabled={isSaving}
                                onChange={(e) =>
                                  setEditSnapDate(e.target.value)
                                }
                                className="rounded-lg border border-border-hairline bg-elevated px-2 py-1 text-[12px] text-ink-primary tabular-nums outline-none focus:border-ink-slate"
                              />
                              <div className="flex flex-1 min-w-[130px] items-center rounded-lg border border-border-hairline bg-elevated px-2 py-1 focus-within:border-ink-slate">
                                <span className="mr-1 whitespace-nowrap text-[11px] text-ink-muted">
                                  {currencySymbol}
                                </span>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  aria-label={
                                    t.accountModal.editSnapBalanceAria
                                  }
                                  value={editSnapBalance.raw}
                                  aria-invalid={editedSnapshotAmount === null}
                                  aria-describedby={editedSnapshotAmount === null ? 'edit-snapshot-balance-error' : undefined}
                                  disabled={isSaving}
                                  onFocus={(e) => e.currentTarget.select()}
                                  onChange={(e) => setEditSnapBalance({ raw: e.target.value, lang })}
                                  onBlur={() => {
                                    if (editedSnapshotAmount !== null) setEditSnapBalance({ raw: formatExactAmount(editedSnapshotAmount, lang), lang });
                                  }}
                                  className="w-full bg-transparent text-right text-[12px] font-medium text-ink-primary tabular-nums outline-none"
                                />
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleSaveSnapshotEdit(snap.id)
                                  }
                                  disabled={isSaving || editedSnapshotAmount === null || editDateOccupied}
                                  className="min-h-erra-control-touch min-[960px]:min-h-erra-control-desktop cursor-pointer rounded-full bg-pill-active px-2.5 py-1 text-[11px] font-semibold text-pill-active-ink hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {t.common.save}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingSnapId(null)}
                                  disabled={isSaving}
                                  className="min-h-erra-control-touch min-[960px]:min-h-erra-control-desktop cursor-pointer rounded-full border border-control-border bg-surface px-2 py-1 text-[11px] text-ink-muted hover:text-ink-primary disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {t.common.cancel}
                                </button>
                              </div>
                              <p id="edit-snapshot-date-error" aria-live="polite" className={editDateOccupied ? 'w-full text-[14px] text-delta-down' : 'sr-only'}>{editDateOccupied ? t.accountModal.snapshotDateOccupied : ''}</p>
                              <p id="edit-snapshot-balance-error" aria-live="polite" className={editedSnapshotAmount === null ? 'w-full text-[14px] text-delta-down' : 'sr-only'}>{editedSnapshotAmount === null ? t.bulkDrawer.invalidBalance : ''}</p>
                            </li>
                          );
                        }

                        return (
                          <li
                            key={snap.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[12px]"
                          >
                            <div className="flex items-center gap-3">
                              <span className="text-ink-muted tabular-nums">
                                {formatShortDate(snap.date, lang)}
                              </span>
                              <span className="font-semibold whitespace-nowrap text-ink-primary tabular-nums">
                                {formatCurrency(snap.balance, currency, lang)}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                ref={(element) => { if (element) historyEditRefs.current.set(snap.id, element); else historyEditRefs.current.delete(snap.id); }}
                                onClick={() => startEditSnapshot(snap)}
                                aria-label={t.accountModal.editSnapshotAria(
                                  formatShortDate(snap.date, lang),
                                )}
                                className="inline-flex min-h-erra-control-touch min-[960px]:min-h-erra-control-desktop cursor-pointer items-center gap-1 rounded-xl border border-control-border bg-surface px-2 py-1 text-[11px] font-medium text-ink-primary hover:bg-canvas"
                              >
                                <Pencil
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                {t.common.edit}
                              </button>
                              <ConfirmDeleteButton
                                disabled={isSaving}
                                compact
                                label={t.accountModal.deleteSnapshotAria(
                                  formatShortDate(snap.date, lang),
                                )}
                                confirmLabel={t.common.confirm}
                                onConfirm={() => handleDeleteSnapshot(snap.id)}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </details>
                {/* Danger Zone */}
                <div className="mt-5 border-t border-border-hairline pt-4">
                  <ConfirmDeleteButton
                    disabled={isSaving}
                    label={t.accountModal.deleteAccount}
                    confirmLabel={t.common.confirmDelete}
                    warning={t.accountModal.deleteWarning(
                      accountSnapshots.length,
                    )}
                    onConfirm={handleDeleteAccount}
                  />
                </div>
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
              form="account-form"
              disabled={isSaving || (!isEdit && initialAmount.kind === 'invalid')}
              className="min-h-erra-control-touch cursor-pointer rounded-full bg-cta-marigold px-5 py-2 text-[13px] font-semibold text-ink-on-bright transition-colors hover:bg-cta-marigold-hover disabled:opacity-50 min-[960px]:min-h-erra-control-desktop"
            >
              {isSaving
                ? t.common.saving
                : isEdit
                  ? t.accountModal.saveChanges
                  : t.accountModal.addAccountBtn}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
