import { describe, expect, it } from 'vitest';
import { createEmptyFinanceData, parseFinerraData, parseUntrustedFinerraJson } from './schema';
import { computeSelfPlanTotals, evaluateSelfPlanItem, getSelfPlanItems, withSelfPlanItems } from './selfPlan';
import type { SelfPlanItem } from './types';

const plan: SelfPlanItem = {
  id: 'plan-camera', name: 'Camera', estimatedPrice: 2800, usefulLifeMonths: 1, targetDate: '2026-01-31',
};

describe('Self-Plan standalone planning contract', () => {
  it('leaves existing v1 data and precise extension values intact, upgrades only when a plan is saved', () => {
    const raw = JSON.stringify({ ...createEmptyFinanceData(), extension: { retained: true }, accounts: [{ id: 'a', name: 'Bank', tier: 'full_liquid' }], snapshots: [{ id: 's', accountId: 'a', date: '2026-01-31', balance: 12.3456789 }] });
    const old = parseUntrustedFinerraJson(raw);
    expect(old.schemaVersion).toBe(1);
    expect(getSelfPlanItems(old)).toEqual([]);
    const next = parseFinerraData(withSelfPlanItems(old, [plan]));
    expect(next).toEqual({ ...old, schemaVersion: 2, selfPlanItems: [plan] });
    expect(old.schemaVersion).toBe(1);
    expect(parseFinerraData(next)).toEqual(next);
    expect(() => withSelfPlanItems({ ...old, schemaVersion: 1, selfPlanItems: { legacy: true } }, [plan])).toThrow();
  });
  it('validates complete v2 datasets and rejects duplicate or colliding plan IDs, invalid price, duration and dates', () => {
    const doc = withSelfPlanItems(createEmptyFinanceData(), [plan]);
    expect(() => parseFinerraData({ ...doc, selfPlanItems: undefined })).toThrow();
    expect(() => parseFinerraData({ ...doc, selfPlanItems: [plan, plan] })).toThrow();
    expect(() => parseFinerraData({ ...doc, selfDebtItems: [{ id: plan.id, name: 'Already purchased', purchasePrice: 1, boughtDate: '2026-01-01', refreshDate: '2026-02-01' }] })).toThrow();
    for (const patch of [{ estimatedPrice: 0 }, { estimatedPrice: Infinity }, { usefulLifeMonths: 1.5 }, { usefulLifeMonths: 0 }, { usefulLifeMonths: 1201 }, { targetDate: '2026-02-30' }, { targetDate: '9999-12-31' }, { name: '   ' }]) {
      expect(() => parseFinerraData({ ...doc, selfPlanItems: [{ ...plan, ...patch }] })).toThrow();
    }
    const exact = { ...plan, estimatedPrice: 100.123456, extension: { retained: true } };
    expect(getSelfPlanItems(parseFinerraData({ ...doc, selfPlanItems: [exact] }))).toEqual([exact]);
  });
  it('estimates 30-day cost using exact calendar life and rounds only aggregate raw monthly costs', () => {
    const v = evaluateSelfPlanItem(plan, '2026-02-10');
    expect(v.estimatedMonthlyCost).toBe(3000); // Jan 31 to Feb 28 = 28 days
    expect(evaluateSelfPlanItem({ ...plan, targetDate: undefined }, '2028-01-31').estimatedMonthlyCost).toBe(2896.55);
    const tiny = { ...plan, estimatedPrice: 0.01, targetDate: '2026-01-01', usefulLifeMonths: 3 };
    expect(computeSelfPlanTotals([tiny, { ...tiny, id: 'p2' }], '2026-01-01')).toEqual({ plannedSpending: 0.02, estimatedMonthlyCost: 0.01 });
    expect(computeSelfPlanTotals([], '2026-01-01')).toEqual({ plannedSpending: 0, estimatedMonthlyCost: 0 });
  });
});
