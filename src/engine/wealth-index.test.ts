import { expect, it } from 'vitest';
import { addMonthsToYearMonth, endOfMonth, listYearMonths, monthEvalDate, toYearMonth } from './dates';
import { LIQUIDITY_TIERS, type Account, type AccountBalanceView, type InsightsRange, type MonthlyWealthPoint, type Snapshot, type TierSummary } from './types';
import { computeMonthlyWealthSeries, computeTierSummaries, computeWealthSummary, evaluateMaturity, getSnapshotNote } from './wealth';

// Deliberately retain the former brute-force selection for equivalence tests.
// The reference does not call the optimized selection or tier aggregation.
function reference(accounts: readonly Account[], snapshots: readonly Snapshot[], date: string, topLimit = 3) {
  const views = accounts.map(account => {
    let newest: Snapshot | undefined;
    for (const snap of snapshots) {
      if (snap.accountId === account.id && snap.date <= date && (!newest || snap.date >= newest.date)) newest = snap;
    }
    return {
      account, balance: newest?.balance ?? 0, updatedAt: newest?.date ?? null,
      note: newest ? getSnapshotNote(newest) : null, ...evaluateMaturity(account,date),
    } satisfies AccountBalanceView;
  });
  const byTier = {} as Record<Account['tier'], TierSummary>;
  let total = 0;
  for (const tier of LIQUIDITY_TIERS) {
    const accountViews = views.filter(v=>v.account.tier === tier).sort((a,b)=> b.balance!==a.balance ? b.balance-a.balance : a.account.name.localeCompare(b.account.name));
    const sum = accountViews.reduce((n,v)=>n+v.balance,0);
    total += sum;
    byTier[tier] = {tier,total:sum,sharePercent:0,accounts:accountViews,topAccounts:accountViews.slice(0,topLimit),hiddenCount:Math.max(0,accountViews.length-topLimit)};
  }
  for (const tier of LIQUIDITY_TIERS) byTier[tier].sharePercent = total>0 ? (byTier[tier].total/total)*100 : 0;
  return {total,byTier};
}
function referenceSeries(accounts: Account[], snapshots: Snapshot[], today: string, range: InsightsRange) {
  const todayYm=toYearMonth(today);
  const earliest=snapshots.filter(s=>s.date<=today&&accounts.some(a=>a.id===s.accountId)).map(s=>toYearMonth(s.date)).sort()[0];
  if(!earliest && accounts.length===0)return [];
  const points:MonthlyWealthPoint[]=[];
  for(const month of listYearMonths(earliest??todayYm,todayYm)) {
    const asOfDate=monthEvalDate(month,today);
    const {total,byTier}=reference(accounts,snapshots,asOfDate);
    const prior=points.at(-1);
    points.push({month,asOfDate,isCurrentMonth:month===todayYm,total,
      full_liquid:byTier.full_liquid.total,semi_liquid:byTier.semi_liquid.total,non_liquid:byTier.non_liquid.total,
      momDelta:prior?total-prior.total:null,momPercent:prior&&prior.total!==0?((total-prior.total)/prior.total)*100:null});
  }
  return range==='6M'?points.slice(-6):range==='1Y'?points.slice(-12):points;
}
it('matches brute-force selection, exact totals, tier ordering, dates and full monthly history for deterministic randomized fixtures', () => {
  let seed = 0x51a9c;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/0x100000000;};
  const today='2026-12-20';
  const dates=['2025-11-30','2025-12-30','2026-01-01','2026-02-28','2026-04-30','2026-10-31','2026-11-30','2026-12-20','2026-12-21','2027-01-01'];
  for(let trial=0;trial<32;trial++) {
    const accounts:Account[]=Array.from({length:trial===0?0:12},(_,i)=>({id:`a${i}`,name:i%3===0?'Same name':`Account ${i}`,tier:LIQUIDITY_TIERS[i%3]!,...(i%3===2?{maturityDate:dates[i%dates.length]!}:{})}));
    const snapshots:Snapshot[]=Array.from({length:trial===1?0:200},(_,i)=>{
      // Random original order and same-day observations, future/orphan entries,
      // missing accounts, equal balances, explicit zero, imported precision and large finite numbers.
      const accountId='a'+Math.floor(random()*12);
      const balance=[0,100,123.456789,999999999999999.75,Math.floor(random()*10000)/13][Math.floor(random()*5)]!;
      return {id:`s${i}`,accountId:accountId==='a11'?'orphan':accountId,date:dates[Math.floor(random()*dates.length)]!,balance,
        ...(i%3===0?{note:' direct note '} :i%3===1?{notes:{[accountId]:' legacy note '}}:{})};
    });
    const original=JSON.stringify({accounts,snapshots});
    for(const date of dates) for(const topLimit of [0,3,10]) {
      expect(computeTierSummaries(accounts,snapshots,date,topLimit)).toEqual(reference(accounts,snapshots,date,topLimit));
    }
    for(const range of ['6M','1Y','ALL'] as const) {
      expect(computeMonthlyWealthSeries(accounts,snapshots,today,range)).toEqual(referenceSeries(accounts,snapshots,today,range));
    }
    const current=reference(accounts,snapshots,today);
    const priorDate=endOfMonth(addMonthsToYearMonth(toYearMonth(today),-1));
    const prior=reference(accounts,snapshots,priorDate).total;
    const hasPrior=snapshots.some(s=>accounts.some(a=>a.id===s.accountId)&&s.date<=priorDate);
    expect(computeWealthSummary(accounts,snapshots,today)).toEqual({
      asOfDate:today,...current,momDelta:hasPrior?current.total-prior:null,momPercent:hasPrior&&prior!==0?((current.total-prior)/prior)*100:null,
    });
    expect(JSON.stringify({accounts,snapshots})).toBe(original);
  }
});
