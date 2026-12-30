import { roundTo2 } from './currency';
import { addMonths, diffDays, isValidISODate } from './dates';
import type { FinerraData, FinerraDataV2, ISODate, SelfPlanItem } from './types';

export const MAX_USEFUL_LIFE_MONTHS = 1200;
const EMPTY_PLANS: readonly SelfPlanItem[] = Object.freeze([]);

export function getSelfPlanItems(data: FinerraData): readonly SelfPlanItem[] {
  return data.schemaVersion === 2 ? data.selfPlanItems : EMPTY_PLANS;
}

/** No automatic migration on open. Do not consume an unknown v1 extension. */
export function withSelfPlanItems(data: FinerraData, items: SelfPlanItem[]): FinerraDataV2 {
  if (data.schemaVersion === 1 && Object.hasOwn(data, 'selfPlanItems')) {
    throw new Error('This older file already contains a custom selfPlanItems field. It cannot be automatically upgraded without risking its data.');
  }
  return { ...data, schemaVersion: 2, selfPlanItems: items };
}

export function isValidPlanLife(start: ISODate, months: number): boolean {
  if (!isValidISODate(start) || start < '0100-01-01' ||
      !Number.isInteger(months) || months < 1 || months > MAX_USEFUL_LIFE_MONTHS) return false;
  try {
    return addMonths(start, months) > start;
  } catch {
    return false;
  }
}

/** Same exact calendar-day, 30-day equivalent convention as actual Self-Debt,
 * calculated separately; a plan never becomes a purchased item by evaluation. */
export function evaluateSelfPlanItem(item: SelfPlanItem, today: ISODate) {
  const start = item.targetDate ?? today;
  const totalDays = diffDays(start, addMonths(start, item.usefulLifeMonths));
  const rawMonthlyCost = (item.estimatedPrice / totalDays) * 30;
  return { item, totalDays, rawMonthlyCost, estimatedMonthlyCost: roundTo2(rawMonthlyCost) };
}

export function computeSelfPlanTotals(items: readonly SelfPlanItem[], today: ISODate) {
  let spending = 0;
  let monthly = 0;
  for (const item of items) {
    spending += item.estimatedPrice;
    monthly += evaluateSelfPlanItem(item, today).rawMonthlyCost;
  }
  return { plannedSpending: roundTo2(spending), estimatedMonthlyCost: roundTo2(monthly) };
}
