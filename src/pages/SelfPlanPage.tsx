import { useMemo } from 'react';
import { WorkspacePrimaryAction } from '../components/WorkspacePrimaryAction';
import { DEFAULT_CURRENCY } from '../engine/currency';
import { todayISODate } from '../engine/dates';
import { computeSelfPlanTotals, evaluateSelfPlanItem, getSelfPlanItems } from '../engine/selfPlan';
import type { SelfPlanItem } from '../engine/types';
import { formatCurrency, formatShortDate } from '../lib/format';
import { useFinerraView } from '../store/useFinerraView';
import { useI18n } from '../store/useLanguageStore';
import { PrivacyValue } from '../components/PrivacyValue';

interface SelfPlanPageProps {
  onAddPlan?: () => void;
  onEditPlan?: (item: SelfPlanItem) => void;
  onPurchasePlan?: (item: SelfPlanItem) => void;
}

export function SelfPlanPage({ onAddPlan, onEditPlan, onPurchasePlan }: SelfPlanPageProps) {
  const { t, lang } = useI18n();
  const p = t.selfPlan;
  const plans = useFinerraView((s) => getSelfPlanItems(s.data));
  const currency = useFinerraView((s) => s.data.meta.currency ?? DEFAULT_CURRENCY);
  const today = todayISODate();
  const views = useMemo(() => plans.map((item) => evaluateSelfPlanItem(item, today)), [plans, today]);
  const totals = useMemo(() => computeSelfPlanTotals(plans, today), [plans, today]);
  const editable = Boolean(onEditPlan && onPurchasePlan);
  const money = (amount: number) => <PrivacyValue>{formatCurrency(amount, currency, lang)}</PrivacyValue>;
  const actions = (item: SelfPlanItem) => editable && (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 min-[60rem]:justify-start">
      <button type="button" onClick={() => onEditPlan?.(item)} aria-label={p.editItem(item.name)}
        className="inline-flex min-h-erra-control-touch cursor-pointer items-center rounded-xl border border-control-border bg-elevated px-3 text-[13px] font-semibold hover:bg-subtle min-[60rem]:min-h-erra-control-desktop">
        {t.common.edit}
      </button>
      <button type="button" onClick={() => onPurchasePlan?.(item)} aria-label={p.purchaseItem(item.name)}
        className="min-h-erra-control-touch cursor-pointer text-left text-[13px] font-semibold text-ink-muted hover:text-ink-primary min-[60rem]:min-h-erra-control-desktop">
        {p.markPurchased}
      </button>
    </div>
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 min-[60rem]:flex min-[60rem]:w-full min-[60rem]:flex-wrap min-[60rem]:items-baseline min-[60rem]:justify-between min-[60rem]:gap-3">
            <h1 tabIndex={-1} data-self-plan-heading className="text-erra-heading leading-[var(--erra-typography-heading-line)] font-semibold tracking-[-0.02em] text-ink-primary">{p.title}</h1>
            <p className="mt-1 text-[14px] text-ink-muted min-[60rem]:mt-0">{p.description}</p>
          </div>
          {onAddPlan && views.length > 0 && <WorkspacePrimaryAction placement="mobile" label={p.addPlan} onClick={onAddPlan} />}
        </div>
        {views.length === 0 && (
          <section className="flex flex-col items-start gap-3 rounded-2xl border border-border-hairline bg-surface p-erra-card-mobile sm:flex-row sm:items-center sm:justify-between min-[60rem]:rounded-3xl min-[60rem]:p-erra-card-desktop">
            <div className="min-w-0">
              <h2 className="text-[16px] font-semibold">{p.emptyTitle}</h2>
              <p className="mt-1 text-[14px] text-ink-muted">{editable ? p.emptyDescription : p.emptyDemo}</p>
            </div>
            {onAddPlan && <WorkspacePrimaryAction label={p.addPlan} onClick={onAddPlan} className="w-full sm:w-auto sm:shrink-0" />}
          </section>
        )}
        <section aria-label={p.totalsAria} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {[
            { label: p.plannedSpending, amount: totals.plannedSpending, hint: p.count(plans.length) },
            { label: p.estimatedMonthlyCost, amount: totals.estimatedMonthlyCost, hint: p.estimateHint },
          ].map((metric) => (
            <div key={metric.label} className="min-w-0 rounded-2xl border border-border-hairline bg-surface p-erra-card-mobile min-[60rem]:min-h-erra-kpi min-[60rem]:rounded-3xl min-[60rem]:p-erra-card-desktop">
              <h2 className="text-[12px] font-medium text-ink-muted">{metric.label}</h2>
              <p className="mt-2.5 min-w-0 [overflow-wrap:anywhere] text-erra-kpi-mobile font-bold leading-[1.2] tracking-[-0.02em] tabular-nums min-[60rem]:text-[30px]">{money(metric.amount)}</p>
              <p className="mt-2 text-[14px] text-ink-muted tabular-nums">{metric.hint}</p>
            </div>
          ))}
        </section>
      </div>
      {views.length > 0 && <>
        <section aria-label={p.tableAria} className="hidden min-w-0 rounded-3xl border border-border-hairline bg-surface p-erra-card-desktop min-[60rem]:block">
          <table className="w-full table-fixed border-collapse text-left text-[13px] tabular-nums">
            <thead className="bg-subtle text-[12px] font-semibold text-ink-muted">
              <tr>
                <th scope="col" className="w-[19%] rounded-l-xl px-3 py-3">{p.item}</th>
                <th scope="col" className="w-[17%] px-3 py-3 text-right">{p.price}</th>
                <th scope="col" className="w-[12%] px-3 py-3 text-right">{p.usefulLife}</th>
                <th scope="col" className="w-[17%] px-3 py-3 text-right">{p.estimatedMonthlyCost}</th>
                <th scope="col" className="w-[13%] px-3 py-3 text-right">{p.targetDate}</th>
                {editable && <th scope="col" className="w-[22%] rounded-r-xl px-3 py-3">{p.actions}</th>}
              </tr>
            </thead>
            <tbody>
              {views.map(({ item, estimatedMonthlyCost }) => <tr key={item.id} className="border-b border-border-hairline last:border-b-0">
                <th scope="row" className="px-3 py-3 font-semibold [overflow-wrap:anywhere]">
                  <span className="block">{item.name}</span>{item.category && <span className="mt-0.5 block text-[12px] font-normal text-ink-muted">{item.category}</span>}
                </th>
                <td className="px-3 py-3 text-right [overflow-wrap:anywhere]">{money(item.estimatedPrice)}</td>
                <td className="px-3 py-3 text-right">{p.duration(item.usefulLifeMonths)}</td>
                <td className="px-3 py-3 text-right [overflow-wrap:anywhere]">{money(estimatedMonthlyCost)}</td>
                <td className="px-3 py-3 text-right">{item.targetDate ? formatShortDate(item.targetDate, lang) : p.noTarget}</td>
                {editable && <td className="px-3 py-2">{actions(item)}</td>}
              </tr>)}
            </tbody>
          </table>
        </section>
        <ul aria-label={p.tableAria} className="grid gap-3 min-[60rem]:hidden">
          {views.map(({ item, estimatedMonthlyCost }) => <li key={item.id} className="min-w-0 rounded-2xl border border-border-hairline bg-surface p-erra-card-mobile">
            <h2 className="text-[15px] font-semibold [overflow-wrap:anywhere]">{item.name}</h2>
            {item.category && <p className="text-[14px] text-ink-muted [overflow-wrap:anywhere]">{item.category}</p>}
            <dl className="mt-3 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13px]">
              {[
                [p.price, money(item.estimatedPrice)],
                [p.usefulLife, p.duration(item.usefulLifeMonths)],
                [p.estimatedMonthlyCost, money(estimatedMonthlyCost)],
                [p.targetDate, item.targetDate ? formatShortDate(item.targetDate, lang) : p.noTarget],
              ].map(([label, value]) => <div key={label as string} className="col-span-2 grid grid-cols-subgrid">
                <dt className="text-ink-muted">{label}</dt>
                <dd className="min-w-0 text-right font-medium tabular-nums [overflow-wrap:anywhere]">{value}</dd>
              </div>)}
            </dl>
            {editable && <div className="mt-3 border-t border-border-hairline pt-2">{actions(item)}</div>}
          </li>)}
        </ul>
      </>}
      <div className="text-[14px] leading-relaxed text-ink-muted">
        <p>{p.separation}</p>
        <p className="mt-1">{p.estimateBasis}</p>
      </div>
    </div>
  );
}
