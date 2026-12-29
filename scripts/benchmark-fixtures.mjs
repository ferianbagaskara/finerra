// Deterministic synthetic finance history shared by diagnostic benchmarks.
export const profiles = [
  { name: 'moderate', accounts: 30, months: 60, purchases: 60 },
  { name: 'large', accounts: 100, months: 120, purchases: 300 },
];
export function fixture({accounts, months, purchases}) {
  const tiers = ['full_liquid', 'semi_liquid', 'non_liquid'];
  const start = new Date(Date.UTC(2026, 12 - months, 1)).toISOString().slice(0,10);
  return {
    schemaVersion: 1,
    meta: { revision: 17, updatedAt: '2026-12-29T00:00:00.000Z', currency: 'IDR' },
    accounts: Array.from({length:accounts}, (_, i) => ({id:`account-${i}`,name:`Synthetic account ${i}`,tier:tiers[i%3],createdAt:start})),
    snapshots: Array.from({length:accounts}, (_, i) =>
      Array.from({length:months}, (_, m) => ({id:`snapshot-${i}-${m}`,accountId:`account-${i}`,date:new Date(Date.UTC(2026,12-months+m,1)).toISOString().slice(0,10),balance:10000 + i * 101 + m * 17}))).flat(),
    selfDebtItems: Array.from({length:purchases}, (_, i) => ({id:`purchase-${i}`,name:`Synthetic purchase ${i}`,purchasePrice:100000+i*53,boughtDate:new Date(Date.UTC(2025,i%12,1)).toISOString().slice(0,10),refreshDate:new Date(Date.UTC(2028,i%12,1)).toISOString().slice(0,10)})),
  };
}
