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
  it('includes only meaningfully changed balances without selection', () => {
    const plan = planBalanceUpdates(accounts, snapshots, today, today, { a: 20, b: 40 }, {});
    expect(plan.entries).toEqual([{ accountId: 'b', balance: 40 }]);
    expect(plan.balanceChangedIds).toEqual(['b']);
    expect(plan.projected.total).toBe(60);
  });
  it('does not write any unchanged amounts, including missing-record zero', () => {
    const plan = planBalanceUpdates([...accounts, {id:'c',name:'Unrecorded',tier:'full_liquid'}], snapshots, today, today, { a: 20, b: 30, c: 0 }, {});
    expect(plan.entries).toEqual([]);
    expect(plan.projected.total).toBe(50);
    expect(plan.invalid).toBe(false);
  });
  it('preserves historical balances for exact-date note-only edits and live projection', () => {
    const plan = planBalanceUpdates(accounts, snapshots, '2026-01-31', today, { a: 10, b: 30 }, { a:'corrected note' });
    expect(plan.entries).toEqual([{ accountId:'a',balance:10,note:'corrected note' }]);
    expect(plan.balanceChangedIds).toEqual([]);
    expect(plan.noteOnlyIds).toEqual(['a']);
    expect(plan.projected.total).toBe(50);
    expect(snapshots[0]!.note).toBe('old');
  });
  it('can clear an existing note without changing its balance', () => {
    expect(planBalanceUpdates(accounts,snapshots,'2026-01-31',today,{a:10,b:30},{a:''}).entries).toEqual([{accountId:'a',balance:10,note:null}]);
  });
  it('cannot invent a new snapshot for note-only edits on a date without a record', () => {
    const plan=planBalanceUpdates(accounts,snapshots,today,today,{a:20,b:30},{b:'new note'});
    expect(plan.invalid).toBe(true);expect(plan.noteNeedsBalanceIds).toEqual(['b']);expect(plan.entries).toEqual([]);
  });
  it('supports a note accompanying actual balance change including explicit zero',()=>{
    const plan=planBalanceUpdates(accounts,snapshots,today,today,{a:20,b:0},{b:'closed'});
    expect(plan.invalid).toBe(false);expect(plan.entries).toEqual([{accountId:'b',balance:0,note:'closed'}]);
  });
  it('does not rewrite an existing legacy note when only the amount changes',()=>{
    const raw=[{id:'legacy',accountId:'a',date:today,balance:20.12345,notes:{a:'legacy text'}}];
    const plan=planBalanceUpdates(accounts,raw,today,today,{a:21,b:0},{a:'legacy text'});
    expect(plan.entries).toEqual([{accountId:'a',balance:21}]);
  });
  it('rejects invalid drafts even beside valid changes, never coercing them to zero',()=>{
    for(const invalid of [null,NaN,Infinity,-1,1e16]){
      const plan=planBalanceUpdates(accounts,snapshots,today,today,{a:invalid,b:40},{});
      expect(plan.invalid).toBe(true);expect(plan.invalidBalanceIds).toEqual(['a']);expect(plan.entries).toEqual([{accountId:'b',balance:40}]);
    }
  });
  it('projects a changed historical balance only if still current',()=>{
    const plan=planBalanceUpdates(accounts,snapshots,'2026-01-31',today,{a:10,b:35},{});
    expect(plan.projected.total).toBe(55);
  });
});
