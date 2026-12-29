import { describe, it, expect } from 'vitest';
import {
  balanceRecency,
  needsBalanceReview,
  planBalanceUpdates,
} from './balanceReview';
import { computeWealthSummary } from './wealth';
import type { Account, Snapshot } from './types';
const accounts: Account[] = [
  { id: 'a', name: 'Cash', tier: 'full_liquid', createdAt: '2026-01-01' },
  { id: 'b', name: 'Deposit', tier: 'non_liquid', createdAt: '2026-01-01' },
];
const snapshots: Snapshot[] = [
  { id: 'a-old', accountId: 'a', balance: 10, date: '2026-01-31', note: 'old' },
  { id: 'a-new', accountId: 'a', balance: 20, date: '2026-02-02' },
  { id: 'b-old', accountId: 'b', balance: 30, date: '2026-01-31' },
  { id: 'a-future', accountId: 'a', balance: 999, date: '2027-01-01' },
];
const today = '2026-02-10';
describe('balance review', () => {
  it('shows actual as-of dates and coverage, excluding future records', () => {
    expect(
      balanceRecency(computeWealthSummary(accounts, snapshots, today)),
    ).toEqual({ latest: '2026-02-02', recordedThisMonth: 1, total: 2 });
  });
  it('does not invent recency when there are no records', () => {
    expect(balanceRecency(computeWealthSummary(accounts, [], today))).toEqual({
      latest: null,
      recordedThisMonth: 0,
      total: 2,
    });
  });
  it('suggests review only for missing or previous-month records', () => {
    expect(needsBalanceReview(null, today)).toBe(true);
    expect(needsBalanceReview('2026-01-31', today)).toBe(true);
    expect(needsBalanceReview('2026-02-01', today)).toBe(false);
  });
  it('excludes unchecked changes from entries and projected totals', () => {
    const plan = planBalanceUpdates(
      accounts,
      snapshots,
      today,
      today,
      new Set(['b']),
      { a: 900, b: 40 },
      {},
    );
    expect(plan.entries).toEqual([{ accountId: 'b', balance: 40, note: null }]);
    expect(plan.projected.total).toBe(60);
  });
  it('does not write checked but unchanged balances', () => {
    const plan = planBalanceUpdates(
      accounts,
      snapshots,
      today,
      today,
      new Set(['a', 'b']),
      { a: 20, b: 30 },
      {},
    );
    expect(plan.entries).toEqual([]);
    expect(plan.projected.total).toBe(50);
  });
  it('preserves historical balance for note-only edits and live projection', () => {
    const plan = planBalanceUpdates(
      accounts,
      snapshots,
      '2026-01-31',
      today,
      new Set(['a']),
      { a: 10 },
      { a: 'corrected note' },
    );
    expect(plan.entries).toEqual([
      { accountId: 'a', balance: 10, note: 'corrected note' },
    ]);
    expect(plan.projected.total).toBe(50);
    expect(snapshots[0]!.note).toBe('old');
  });
  it('can clear an existing note without changing its balance', () => {
    expect(
      planBalanceUpdates(
        accounts,
        snapshots,
        '2026-01-31',
        today,
        new Set(['a']),
        { a: 10 },
        { a: '' },
      ).entries,
    ).toEqual([{ accountId: 'a', balance: 10, note: null }]);
  });
  it('does not let unchecked invalid inputs block selected valid edits', () => {
    expect(
      planBalanceUpdates(
        accounts,
        snapshots,
        today,
        today,
        new Set(['b']),
        { a: null, b: 40 },
        {},
      ).invalid,
    ).toBe(false);
  });
  it('rejects invalid selected inputs without inventing a balance', () => {
    const plan = planBalanceUpdates(
      accounts,
      snapshots,
      today,
      today,
      new Set(['a']),
      { a: null },
      { a: 'note' },
    );
    expect(plan.invalid).toBe(true);
    expect(plan.entries).toEqual([]);
  });
  it('projects a changed historical balance only if it remains the current record', () => {
    const plan = planBalanceUpdates(
      accounts,
      snapshots,
      '2026-01-31',
      today,
      new Set(['b']),
      { b: 35 },
      {},
    );
    expect(plan.projected.total).toBe(55);
  });
});
