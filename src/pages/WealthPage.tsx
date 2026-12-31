import React, { useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Pencil, Plus } from 'lucide-react';
import { DEFAULT_CURRENCY } from '../engine/currency';
import { todayISODate } from '../engine/dates';
import {
  sortWealthAccounts,
  toggleSortState,
  type SortState,
  type WealthSortKey,
} from '../engine/sorting';
import { LIQUIDITY_TIERS, type Account, type LiquidityTier } from '../engine/types';
import { computeWealthSummary } from '../engine/wealth';
import { WorkspacePrimaryAction } from '../components/WorkspacePrimaryAction';
import { balanceRecency } from '../engine/balanceReview';
import { PrivacyValue } from '../components/PrivacyValue';
import { formatCurrency, formatPercent, formatShortDate, getTierMeta } from '../lib/format';
import { useFinerraView } from '../store/useFinerraView';
import { useI18n } from '../store/useLanguageStore';

interface WealthPageProps {
  onOpenBulkUpdate?: () => void;
  onOpenAddAccount?: (defaultTier?: LiquidityTier) => void;
  onEditAccount?: (account: Account) => void;
}

export const WealthPage: React.FC<WealthPageProps> = ({
  onOpenBulkUpdate,
  onOpenAddAccount,
  onEditAccount,
}) => {
  const { lang, t } = useI18n();
  const accounts = useFinerraView((s) => s.data.accounts);
  const snapshots = useFinerraView((s) => s.data.snapshots);
  const currency = useFinerraView((s) => s.data.meta.currency ?? DEFAULT_CURRENCY);
  const privacyBlur = useFinerraView((s) => s.privacyBlur);

  const [tierSorts, setTierSorts] = useState<
    Record<LiquidityTier, SortState<WealthSortKey> | null>
  >({
    full_liquid: null,
    semi_liquid: null,
    non_liquid: null,
  });

  const handleTierSort = (tier: LiquidityTier, key: WealthSortKey) => {
    setTierSorts((prev) => ({
      ...prev,
      [tier]: toggleSortState(prev[tier], key),
    }));
  };

  const renderSortIcon = (
    activeSort: SortState<WealthSortKey> | null,
    key: WealthSortKey,
  ) => {
    if (!activeSort || activeSort.key !== key) {
      return <ArrowUpDown className="h-3 w-3 shrink-0 opacity-60" aria-hidden="true" />;
    }
    return activeSort.direction === 'asc' ? (
      <ArrowUp className="h-3 w-3 shrink-0 text-ink-primary" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3 w-3 shrink-0 text-ink-primary" aria-hidden="true" />
    );
  };

  const getAriaSort = (
    activeSort: SortState<WealthSortKey> | null,
    key: WealthSortKey,
  ): 'none' | 'ascending' | 'descending' => {
    if (!activeSort || activeSort.key !== key) return 'none';
    return activeSort.direction === 'asc' ? 'ascending' : 'descending';
  };

  const sortAction = (activeSort: SortState<WealthSortKey> | null, key: WealthSortKey, label: string) =>
    `${label}: ${activeSort?.key !== key ? t.common.sortAscending : activeSort.direction === 'asc' ? t.common.sortDescending : t.common.sortDefault}`;

  const today = todayISODate();

  const summary = useMemo(
    () => computeWealthSummary(accounts, snapshots, today),
    [accounts, snapshots, today],
  );

  const recency = balanceRecency(summary);
  const accountListRef = useRef<HTMLDivElement>(null);
  const showAccounts = () => {
    accountListRef.current?.focus({ preventScroll: true });
    accountListRef.current?.scrollIntoView({ block: "start" });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        {/* Wealth Header Toolbar */}
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h1 className="text-erra-heading leading-[var(--erra-typography-heading-line)] font-semibold tracking-[-0.02em] text-ink-primary">
            {t.wealth.title}
          </h1>
          <p className="text-[14px] text-ink-muted">{t.wealth.subtitle}</p>
          {(onOpenBulkUpdate || onOpenAddAccount) && <div className="flex w-full flex-wrap items-center gap-2 min-[60rem]:hidden">
            {accounts.length > 0
              ? onOpenBulkUpdate && <WorkspacePrimaryAction placement="mobile" label={t.shell.updateBalances} kind="update" onClick={onOpenBulkUpdate} />
              : onOpenAddAccount && <WorkspacePrimaryAction placement="mobile" label={t.overview.addFirstAccount} onClick={() => onOpenAddAccount()} />}
            {accounts.length > 0 && onOpenAddAccount && <button type="button" onClick={() => onOpenAddAccount()} className="inline-flex min-h-erra-control-touch max-w-full cursor-pointer items-center gap-1.5 rounded-erra-pill border border-control-border bg-elevated px-3 py-2 text-[14px] font-semibold text-ink-primary hover:bg-subtle">
              <Plus className="size-erra-icon shrink-0" aria-hidden="true" />{t.wealth.addAccount}
            </button>}
          </div>}
        </div>

        {/* 4 KPI Cards (Wealth-only) */}
        <section
          aria-label={t.wealth.summaryAria}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 min-[960px]:grid-cols-4"
        >
          <div className="flex flex-col rounded-2xl border border-border-hairline bg-surface p-erra-card-mobile min-[960px]:min-h-erra-kpi min-[960px]:rounded-3xl min-[960px]:p-erra-card-desktop">
            <div className="flex min-h-[20px] items-center">
              <h2 className="text-[12px] font-medium text-ink-muted">{t.wealth.totalWealth}</h2>
            </div>
            <p className="mt-2.5 min-w-0 [overflow-wrap:anywhere] text-erra-kpi-mobile leading-[1.2] font-bold tracking-[-0.02em] text-ink-primary tabular-nums min-[960px]:text-[22px] xl:text-[26px]">
              <PrivacyValue>{formatCurrency(summary.total, currency, lang)}</PrivacyValue>
            </p>
            <p className="mt-2 text-[14px] text-ink-muted tabular-nums">
              {recency.latest ? t.comfort.latestBalance(formatShortDate(recency.latest, lang)) : t.comfort.noBalances}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-1 text-[12px] text-ink-muted tabular-nums">
              <span>{t.wealth.accountCount(accounts.length)}</span>
              {accounts.length > 0 && <button type="button" onClick={showAccounts} className="inline-flex min-h-erra-control-touch cursor-pointer items-center gap-1 rounded-erra-pill px-2 text-[13px] font-medium text-ink-primary hover:bg-subtle min-[60rem]:min-h-erra-control-desktop">
                {t.wealth.viewAccounts}<ArrowDown className="size-3.5 shrink-0" aria-hidden="true" />
              </button>}
            </div>
          </div>

          {LIQUIDITY_TIERS.map((tier) => {
            const tierSummary = summary.byTier[tier];
            const meta = getTierMeta(tier, lang);
            return (
              <div
                key={tier}
                className="flex flex-col rounded-2xl border border-border-hairline bg-surface p-erra-card-mobile min-[960px]:min-h-erra-kpi min-[960px]:rounded-3xl min-[960px]:p-erra-card-desktop"
              >
                <div className="flex min-h-[20px] items-center justify-between gap-2">
                  <h2 className="inline-flex items-center gap-2 text-[12px] font-medium text-ink-muted">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: meta.fill }}
                      aria-hidden="true"
                    />
                    {meta.label}
                  </h2>
                  <span className="text-[12px] font-medium text-ink-muted tabular-nums">
                    {formatPercent(tierSummary.sharePercent, 1, lang)}
                  </span>
                </div>
                <p className="mt-2.5 min-w-0 [overflow-wrap:anywhere] text-erra-kpi-mobile leading-[1.2] font-bold tracking-[-0.02em] text-ink-primary tabular-nums min-[960px]:text-[22px] xl:text-[26px]">
                  <PrivacyValue>{formatCurrency(tierSummary.total, currency, lang)}</PrivacyValue>
                </p>
                <p className="mt-2 text-[12px] text-ink-muted">{meta.description}</p>
              </div>
            );
          })}
        </section>
      </div>

      {/* Liquidity Allocation 100% Segmented Bar */}
      <section className="rounded-2xl border border-border-hairline bg-surface p-erra-card-mobile min-[960px]:rounded-3xl min-[960px]:p-erra-card-desktop">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[16px] leading-[22px] font-semibold text-ink-primary">
            {t.wealth.liquidityAllocation}
          </h2>
          {accounts.length > 0 && onOpenAddAccount && (
            <button
              type="button"
              onClick={() => onOpenAddAccount()}
              className="hidden min-[60rem]:inline-flex min-h-erra-control-desktop cursor-pointer items-center gap-1.5 rounded-full bg-cta-marigold px-4 py-2 text-[13px] font-semibold text-ink-on-bright transition-colors hover:bg-cta-marigold-hover"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.wealth.addAccount}</span>
            </button>
          )}
        </div>

        <div
          role="img"
          aria-label={t.wealth.liquidityAllocationAria}
          className="mt-4 flex h-10 w-full overflow-hidden rounded-full bg-subtle"
        >
          {summary.total > 0 ? (
            LIQUIDITY_TIERS.map((tier) => {
              const tierSummary = summary.byTier[tier];
              const meta = getTierMeta(tier, lang);
              if (tierSummary.sharePercent <= 0) return null;
              const showLabel = tierSummary.sharePercent >= 12;
              return (
                <div
                  key={tier}
                  style={{
                    width: `${tierSummary.sharePercent}%`,
                    backgroundColor: meta.fill,
                  }}
                  title={
                    privacyBlur
                      ? `${meta.label}: ${formatPercent(tierSummary.sharePercent, 1, lang)}`
                      : `${meta.label}: ${formatPercent(tierSummary.sharePercent, 1, lang)} (${formatCurrency(tierSummary.total, currency, lang)})`
                  }
                  className="flex h-full items-center justify-center overflow-hidden px-2 text-[12px] font-semibold text-ink-on-bright tabular-nums"
                >
                  {showLabel && (
                    <span className="truncate">
                      {meta.shortLabel} {formatPercent(tierSummary.sharePercent, 0, lang)}
                    </span>
                  )}
                </div>
              );
            })
          ) : (
            <div className="flex h-full w-full items-center justify-center px-3 text-[12px] text-ink-muted">
              {accounts.length === 0
                ? t.wealth.emptySplitNoAccounts
                : t.wealth.emptySplitNoSnapshots}
            </div>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {LIQUIDITY_TIERS.map((tier) => {
            const tierSummary = summary.byTier[tier];
            const meta = getTierMeta(tier, lang);
            return (
              <div
                key={tier}
                className="flex items-center justify-between gap-2 rounded-xl border border-border-hairline px-3 py-2 text-[12px]"
              >
                <span className="inline-flex items-center gap-2 font-medium text-ink-primary">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: meta.fill }}
                    aria-hidden="true"
                  />
                  {meta.label}
                </span>
                <span className="font-semibold text-ink-primary tabular-nums">
                  {formatPercent(tierSummary.sharePercent, 1, lang)}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3 Tier Account Tables */}
      <div ref={accountListRef} tabIndex={-1} role="region" aria-label={t.wealth.accountListAria} className="flex min-w-0 flex-col gap-4 scroll-mt-3">
        {LIQUIDITY_TIERS.map((tier) => {
          const tierSummary = summary.byTier[tier];
          const meta = getTierMeta(tier, lang);
          const activeSort = tierSorts[tier];
          const sortedAccounts = sortWealthAccounts(tierSummary.accounts, activeSort);

          return (
            <section
              key={tier}
              className="rounded-2xl border border-border-hairline bg-surface p-erra-card-mobile min-[960px]:rounded-3xl min-[960px]:p-erra-card-desktop"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2.5">
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: meta.fill }}
                    aria-hidden="true"
                  />
                  <h2 className="text-[15px] font-semibold text-ink-primary md:text-[16px]">
                    {meta.label}
                  </h2>
                  <span className="text-[12px] text-ink-muted tabular-nums">
                    {t.wealth.accountCount(tierSummary.accounts.length)}
                  </span>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                  <span className="min-w-0 text-[13px] font-semibold text-ink-primary tabular-nums [overflow-wrap:anywhere]">
                    <PrivacyValue>{formatCurrency(tierSummary.total, currency, lang)}</PrivacyValue>
                  </span>
                  {onOpenAddAccount && (
                    <button
                      type="button"
                      onClick={() => onOpenAddAccount(tier)}
                      aria-label={t.wealth.addToTierAria(meta.label)}
                      className="inline-flex min-h-erra-control-touch min-[60rem]:min-h-erra-control-desktop cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-[12px] font-medium text-ink-muted transition-colors hover:bg-subtle hover:text-ink-primary"
                    >
                      <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{t.common.add}</span>
                    </button>
                  )}
                </div>
              </div>

              {tierSummary.accounts.length === 0 ? (
                <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-dashed border-border-hairline p-5 text-[13px] text-ink-muted sm:flex-row sm:items-center">
                  <span>{t.wealth.noAccountsInTier(meta.label)}</span>
                  {onOpenAddAccount && (
                    <button
                      type="button"
                      onClick={() => onOpenAddAccount(tier)}
                      className="inline-flex min-h-erra-control-touch min-[60rem]:min-h-erra-control-desktop cursor-pointer items-center gap-1 rounded-full border border-control-border bg-surface px-3 py-1.5 text-[12px] font-medium text-ink-primary hover:bg-subtle"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      {t.wealth.addAccount}
                    </button>
                  )}
                </div>
              ) : (
                <div tabIndex={0} role="region" aria-label={meta.label} className="overflow-x-auto rounded-xl border border-border-hairline">
                  <table className="w-full table-fixed border-collapse text-left text-[14px] md:table-auto">
                    <thead>
                      <tr className="border-b border-border-hairline bg-subtle text-[12px] font-medium text-ink-muted-subtle">
                        {/* Compact tables keep Account and the complete Balance in view.
                            The date sits with its account; both sort keys remain explicit. */}
                        <th scope="col" aria-sort={getAriaSort(activeSort, activeSort?.key === 'updatedAt' ? 'updatedAt' : 'account')}
                          className="w-[43%] px-2 py-1 text-left align-middle font-medium md:hidden">
                          <div className="flex flex-col">
                            <button type="button" onClick={() => handleTierSort(tier, 'account')}
                              aria-label={sortAction(activeSort, 'account', t.wealth.colAccount)}
                              className="inline-flex min-h-erra-control-touch cursor-pointer items-center gap-1 text-left font-medium text-ink-muted-subtle hover:text-ink-primary">
                              <span className="min-w-0 [overflow-wrap:anywhere]">{t.wealth.colAccount}</span>{renderSortIcon(activeSort, 'account')}
                            </button>
                            <button type="button" onClick={() => handleTierSort(tier, 'updatedAt')}
                              aria-label={sortAction(activeSort, 'updatedAt', t.wealth.colUpdated)}
                              className="inline-flex min-h-erra-control-touch cursor-pointer items-center gap-1 text-left font-medium text-ink-muted-subtle hover:text-ink-primary">
                              <span className="min-w-0 [overflow-wrap:anywhere]">{t.wealth.colUpdated}</span>{renderSortIcon(activeSort, 'updatedAt')}
                            </button>
                          </div>
                        </th>
                        <th
                          scope="col"
                          aria-sort={getAriaSort(activeSort, 'account')}
                          className="hidden px-4 py-3 font-medium md:table-cell"
                        >
                          <button
                            type="button"
                            onClick={() => handleTierSort(tier, 'account')}
                            className="inline-flex cursor-pointer items-center gap-1 font-medium text-ink-muted-subtle transition-colors hover:text-ink-primary"
                          >
                            <span>{t.wealth.colAccount}</span>
                            {renderSortIcon(activeSort, 'account')}
                          </button>
                        </th>
                        <th
                          scope="col"
                          aria-sort={getAriaSort(activeSort, 'updatedAt')}
                          className="hidden px-4 py-3 font-medium whitespace-nowrap md:table-cell"
                        >
                          <button
                            type="button"
                            onClick={() => handleTierSort(tier, 'updatedAt')}
                            className="inline-flex cursor-pointer items-center gap-1 font-medium whitespace-nowrap text-ink-muted-subtle transition-colors hover:text-ink-primary"
                          >
                            <span>{t.wealth.colUpdated}</span>
                            {renderSortIcon(activeSort, 'updatedAt')}
                          </button>
                        </th>
                        <th
                          scope="col"
                          aria-sort={getAriaSort(activeSort, 'balance')}
                          className="w-[57%] px-2 py-1 text-right font-medium md:w-auto md:px-4 md:py-3 md:whitespace-nowrap"
                        >
                          <button
                            type="button"
                            onClick={() => handleTierSort(tier, 'balance')}
                            className="ml-auto inline-flex min-h-erra-control-touch cursor-pointer items-center gap-1 font-medium whitespace-nowrap text-ink-muted-subtle transition-colors hover:text-ink-primary md:min-h-0"
                          >
                            <span>{t.wealth.colBalance}</span>
                            {renderSortIcon(activeSort, 'balance')}
                          </button>
                        </th>
                        <th
                          scope="col"
                          className="hidden px-4 py-3 font-medium whitespace-nowrap md:table-cell"
                        >
                          {t.wealth.colNote}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-hairline">
                      {sortedAccounts.map((view) => (
                        <tr key={view.account.id} className="h-[52px] transition-colors hover:bg-subtle/40">
                          <td className="px-2 py-2 align-top md:px-4 md:py-1.5 md:align-middle">
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              {onEditAccount ? (
                                <button
                                  type="button"
                                  onClick={() => onEditAccount(view.account)}
                                  className="group inline-flex min-w-0 max-w-full min-h-erra-control-touch min-[60rem]:min-h-erra-control-desktop cursor-pointer items-center gap-1.5 text-left font-medium text-ink-primary hover:underline"
                                >
                                  <span className="min-w-0 [overflow-wrap:anywhere]">{view.account.name}</span>
                                  <Pencil
                                    className="h-3 w-3 shrink-0 text-ink-muted transition-opacity md:opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
                                    aria-hidden="true"
                                  />
                                </button>
                              ) : (
                                <span className="min-w-0 font-medium text-ink-primary [overflow-wrap:anywhere]">
                                  {view.account.name}
                                </span>
                              )}
                              {view.account.category && (
                                <span className="min-w-0 text-[12px] text-ink-muted [overflow-wrap:anywhere]">
                                  {view.account.category}
                                </span>
                              )}
                              {tier === 'non_liquid' && view.isMaturingSoon && (
                                <span className="inline-flex min-w-0 items-center rounded-full bg-tier-non px-2.5 py-0.5 text-[11px] font-semibold text-ink-on-bright tabular-nums [overflow-wrap:anywhere] md:whitespace-nowrap">
                                  {view.daysToMaturity !== null && view.daysToMaturity <= 0
                                    ? t.wealth.matured
                                    : t.wealth.maturesInDays(view.daysToMaturity ?? 0)}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-[12px] text-ink-muted tabular-nums [overflow-wrap:anywhere] md:hidden">{t.wealth.colUpdated}: {formatShortDate(view.updatedAt, lang)}</p>
                          </td>
                          <td className="hidden px-4 py-3.5 text-ink-muted tabular-nums whitespace-nowrap md:table-cell">
                            {formatShortDate(view.updatedAt, lang)}
                          </td>
                          <td className="px-2 py-2 text-right align-top font-medium text-ink-primary tabular-nums [overflow-wrap:anywhere] md:px-4 md:py-3.5 md:align-middle md:whitespace-nowrap">
                            <div>
                              <PrivacyValue>{formatCurrency(view.balance, currency, lang)}</PrivacyValue>
                            </div>
                            {view.note && (
                              <p className="mt-0.5 max-w-[160px] ml-auto truncate text-[12px] font-normal text-ink-muted md:hidden">
                                <PrivacyValue className="block truncate">{view.note}</PrivacyValue>
                              </p>
                            )}
                          </td>
                          <td className="hidden px-4 py-3.5 text-[12px] text-ink-muted md:table-cell">
                            {view.note ? (
                              <span
                                title={privacyBlur ? undefined : view.note}
                                tabIndex={privacyBlur ? undefined : 0}
                                className="block max-w-[220px] truncate outline-none focus-visible:rounded focus-visible:outline-2 focus-visible:outline-ink-slate"
                              >
                                <PrivacyValue className="block max-w-[220px] truncate">
                                  {view.note}
                                </PrivacyValue>
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="h-12 border-t border-border-hairline bg-subtle/60 font-semibold text-ink-primary">
                        <td className="px-2 py-3 [overflow-wrap:anywhere] md:hidden">
                          {t.wealth.tierTotal(meta.label)}
                        </td>
                        <td className="hidden px-4 py-3 md:table-cell" colSpan={2}>
                          {t.wealth.tierTotal(meta.label)}
                        </td>
                        <td className="px-2 py-3 text-right tabular-nums [overflow-wrap:anywhere] md:px-4 md:whitespace-nowrap">
                          <PrivacyValue>{formatCurrency(tierSummary.total, currency, lang)}</PrivacyValue>
                        </td>
                        <td className="hidden px-4 py-3 md:table-cell" />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
};
