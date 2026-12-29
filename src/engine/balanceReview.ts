import {
  LIQUIDITY_TIERS,
  type Account,
  type ISODate,
  type Snapshot,
  type WealthSummary,
} from './types';
import {
  computeWealthSummary,
  getSnapshotNote,
  upsertSnapshotsBulk,
} from './wealth';
import { MAX_FINERRA_AMOUNT, MAX_SNAPSHOT_NOTE_LENGTH } from './schema';

export function balanceRecency(summary: WealthSummary) {
  const dates = LIQUIDITY_TIERS.flatMap((tier) =>
    summary.byTier[tier].accounts.map((view) => view.updatedAt),
  );
  const recorded = dates.filter((date): date is ISODate => date !== null);
  return {
    latest: recorded.length ? recorded.reduce((a, b) => (a > b ? a : b)) : null,
    recordedThisMonth: recorded.filter(
      (date) => date.slice(0, 7) === summary.asOfDate.slice(0, 7),
    ).length,
    total: dates.length,
  };
}
export function needsBalanceReview(
  updatedAt: ISODate | null,
  today: ISODate,
): boolean {
  return updatedAt === null || updatedAt.slice(0, 7) < today.slice(0, 7);
}
export function planBalanceUpdates(
  accounts: readonly Account[],
  snapshots: readonly Snapshot[],
  date: ISODate,
  today: ISODate,
  drafts: Record<string, number | null>,
  notes: Record<string, string>,
) {
  const baseline = computeWealthSummary(accounts, snapshots, date);
  const entries: { accountId: string; balance: number; note?: string | null }[] = [];
  const invalidBalanceIds: string[] = [];
  const noteNeedsBalanceIds: string[] = [];
  const balanceChangedIds: string[] = [];
  const noteOnlyIds: string[] = [];
  for (const tier of LIQUIDITY_TIERS)
    for (const view of baseline.byTier[tier].accounts) {
      const id = view.account.id;
      const value = drafts[id];
      if (value === null || value === undefined || !Number.isFinite(value) || value < 0 || value > MAX_FINERRA_AMOUNT) {
        invalidBalanceIds.push(id);
        continue;
      }
      const existing = snapshots.find(
        (s) => s.accountId === id && s.date === date,
      );
      const existingNote = existing ? (getSnapshotNote(existing) ?? '') : '';
      const note = (notes[id] ?? existingNote).trim().slice(0, MAX_SNAPSHOT_NOTE_LENGTH);
      const balanceChanged = value !== view.balance;
      const noteChanged = note !== existingNote;
      if (!balanceChanged && noteChanged && !existing) {
        // A note must never invent a new balance observation or bump recency.
        noteNeedsBalanceIds.push(id);
        continue;
      }
      if (!balanceChanged && !noteChanged) continue;
      if (balanceChanged) balanceChangedIds.push(id);
      else noteOnlyIds.push(id);
      entries.push({ accountId: id, balance: value, ...(noteChanged ? { note: note || null } : {}) });
    }
  const projected = computeWealthSummary(
    accounts,
    upsertSnapshotsBulk(snapshots, entries.map((entry) => ({ ...entry, date }))),
    today,
  );
  return {
    entries, projected, invalidBalanceIds, noteNeedsBalanceIds, balanceChangedIds, noteOnlyIds,
    invalid: invalidBalanceIds.length > 0 || noteNeedsBalanceIds.length > 0,
  };
}
