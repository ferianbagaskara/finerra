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
import { MAX_SNAPSHOT_NOTE_LENGTH } from './schema';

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
  selected: ReadonlySet<string>,
  drafts: Record<string, number | null>,
  notes: Record<string, string>,
) {
  const baseline = computeWealthSummary(accounts, snapshots, date);
  const entries: { accountId: string; balance: number; note: string | null }[] =
    [];
  let invalid = false;
  for (const tier of LIQUIDITY_TIERS)
    for (const view of baseline.byTier[tier].accounts) {
      const id = view.account.id;
      if (!selected.has(id)) continue;
      const value = drafts[id];
      if (value === null || value === undefined) {
        invalid = true;
        continue;
      }
      const existing = snapshots.find(
        (s) => s.accountId === id && s.date === date,
      );
      const existingNote = existing ? (getSnapshotNote(existing) ?? '') : '';
      const note = (notes[id] ?? '').trim().slice(0, MAX_SNAPSHOT_NOTE_LENGTH);
      if (value !== view.balance || note !== existingNote)
        entries.push({ accountId: id, balance: value, note: note || null });
    }
  const projected = computeWealthSummary(
    accounts,
    upsertSnapshotsBulk(
      snapshots,
      entries.map((entry) => ({ ...entry, date })),
    ),
    today,
  );
  return { entries, invalid, projected };
}
