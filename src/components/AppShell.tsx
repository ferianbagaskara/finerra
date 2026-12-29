import React, { useState } from 'react';
import {
  Clock,
  Eye,
  EyeOff,
  LayoutDashboard,
  Plus,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { FinerraTab } from '../store/useFinerraStore';
import { useFinerraView } from '../store/useFinerraView';
import { useI18n } from '../store/useLanguageStore';
import { ConflictBanner } from './ConflictBanner';
import { DataExportsModal } from './DataExportsModal';
import { DiskWriteErrorBanner } from './DiskWriteErrorBanner';
import { FileStatusPill } from './FileStatusPill';
import { FocusRefreshBanner } from './FocusRefreshBanner';
import { FinerraLogo } from './Logo';
import { SettingsPopover } from './SettingsPopover';

interface NavItem {
  id: FinerraTab;
  label: string;
  icon: React.FC<{ className?: string }>;
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'wealth', label: 'Wealth', icon: Wallet },
  { id: 'self_debt', label: 'Self-Debt', icon: Clock },
  { id: 'insights', label: 'Insights', icon: TrendingUp },
] as const;

interface AppShellProps {
  children: React.ReactNode;
  demo?: { onExit: () => void };
  onOpenBulkUpdate: () => void;
  onOpenAddPurchase: () => void;
  dataExportsOpen?: boolean;
  onDataExportsOpenChange?: (open: boolean) => void;
}

export const AppShell: React.FC<AppShellProps> = ({
  children,
  demo,
  onOpenBulkUpdate,
  onOpenAddPurchase,
  dataExportsOpen,
  onDataExportsOpenChange,
}) => {
  const { t } = useI18n();
  const activeTab = useFinerraView((s) => s.activeTab);
  const setActiveTab = useFinerraView((s) => s.setActiveTab);
  const privacyBlur = useFinerraView((s) => s.privacyBlur);
  const togglePrivacyBlur = useFinerraView((s) => s.togglePrivacyBlur);

  const [internalFileMenuOpen, setInternalFileMenuOpen] = useState(false);
  const [activePopover, setActivePopover] = useState<
    'file' | 'settings' | null
  >(null);
  const fileMenuOpen = dataExportsOpen ?? internalFileMenuOpen;
  const setFileMenuOpen = onDataExportsOpenChange ?? setInternalFileMenuOpen;

  const isSelfDebtTab = activeTab === 'self_debt';
  const primaryCtaLabel = isSelfDebtTab
    ? t.shell.addPurchase
    : t.shell.updateBalances;
  const handlePrimaryCta = isSelfDebtTab ? onOpenAddPurchase : onOpenBulkUpdate;

  return (
    <div className="min-h-screen bg-canvas text-ink-primary">
      <header className="relative z-20 bg-canvas">
        <div className="mx-auto flex min-h-erra-header-mobile max-w-erra-frame items-center justify-between gap-2 px-erra-gutter-mobile py-4 max-[360px]:gap-1 min-[960px]:grid min-[960px]:min-h-erra-header-desktop min-[960px]:grid-cols-[minmax(max-content,1fr)_auto_minmax(max-content,1fr)] min-[960px]:items-center min-[960px]:gap-3 min-[960px]:px-erra-gutter-desktop">
          {/* Left: Brand Lockup */}
          <div className="flex min-w-0 items-center">
            <FinerraLogo
              markSize={24}
              hideWordmarkOnTiny
              className="shrink-0"
            />
          </div>

          {/* Center: Desktop Floating Pill Nav Dock */}
          <nav
            aria-label={t.nav.primaryAria}
            className="hidden h-erra-nav-desktop items-center gap-erra-nav-gap rounded-erra-pill border border-border-hairline bg-elevated p-erra-nav-padding-desktop min-[960px]:flex"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex h-erra-nav-item-desktop cursor-pointer items-center justify-center whitespace-nowrap rounded-erra-pill px-3.5 text-erra-nav font-semibold transition-colors min-[1080px]:px-4 ${
                    active
                      ? 'bg-pill-active text-pill-active-ink'
                      : 'text-ink-muted-subtle hover:bg-subtle hover:text-ink-primary'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Right: File Status Pill · Privacy Toggle · Settings Gear · Primary CTA */}
          <div className="flex shrink-0 items-center justify-end gap-1.5 max-[360px]:gap-1 md:gap-2">
            {!demo && (
              <FileStatusPill
                open={activePopover === 'file'}
                onOpenChange={(next) => setActivePopover(next ? 'file' : null)}
                onOpenDataExports={() => setFileMenuOpen(true)}
              />
            )}

            <button
              type="button"
              onClick={togglePrivacyBlur}
              aria-pressed={privacyBlur}
              aria-label={
                privacyBlur ? t.shell.showBalances : t.shell.hideBalances
              }
              title={
                privacyBlur
                  ? t.shell.showBalancesTitle
                  : t.shell.hideBalancesTitle
              }
              className="inline-flex h-erra-control-touch w-erra-control-touch shrink-0 cursor-pointer items-center justify-center rounded-erra-pill border border-border-hairline bg-elevated text-ink-muted transition-colors hover:bg-subtle hover:text-ink-primary min-[960px]:h-erra-control-desktop min-[960px]:w-erra-control-desktop"
            >
              {privacyBlur ? (
                <EyeOff className="size-erra-icon" aria-hidden="true" />
              ) : (
                <Eye className="size-erra-icon" aria-hidden="true" />
              )}
            </button>

            <SettingsPopover
              showCurrency={!demo}
              open={activePopover === 'settings'}
              onOpenChange={(next) =>
                setActivePopover(next ? 'settings' : null)
              }
            />

            {!demo && (
              <button
                type="button"
                onClick={handlePrimaryCta}
                aria-label={primaryCtaLabel}
                className="inline-flex h-erra-control-touch w-erra-control-touch shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-erra-pill bg-cta-marigold px-0 text-[14px] font-semibold text-ink-on-bright transition-colors hover:bg-cta-marigold-hover min-[960px]:h-erra-control-desktop min-[960px]:w-auto min-[960px]:px-4"
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="hidden min-[960px]:inline">
                  {primaryCtaLabel}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-erra-frame flex-col gap-erra-section px-erra-gutter-mobile pt-erra-page-top pb-[calc(6.75rem+env(safe-area-inset-bottom))] min-[960px]:px-erra-gutter-desktop min-[960px]:pb-12">
        {demo ? (
          <section
            aria-label={t.comfort.demoTitle}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-hairline bg-surface p-4"
          >
            <div className="min-w-0 flex-1">
              <h2 tabIndex={-1} autoFocus className="text-[14px] font-semibold">
                {t.comfort.demoTitle}
              </h2>
              <p className="mt-1 text-[12px] text-ink-muted">
                {t.comfort.demoDescription}
              </p>
            </div>
            <button
              type="button"
              onClick={demo.onExit}
              className="min-h-erra-control-touch cursor-pointer rounded-erra-pill border border-border-hairline px-4 text-[13px] font-semibold"
            >
              {t.comfort.exitDemo}
            </button>
          </section>
        ) : (
          <>
            <ConflictBanner />
            <DiskWriteErrorBanner />
            <FocusRefreshBanner />
          </>
        )}
        {children}
      </main>

      {/* Mobile & Tablet Floating Bottom Pill Nav */}
      <nav
        aria-label={t.nav.mobileAria}
        className="fixed inset-x-erra-nav-outer-gap bottom-[calc(var(--erra-navigation-bottom-offset)+env(safe-area-inset-bottom))] z-30 mx-auto max-w-[448px] rounded-erra-pill border border-border-hairline bg-elevated p-erra-nav-padding-mobile min-[960px]:hidden"
      >
        <div className="grid grid-cols-4 gap-erra-nav-gap">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(item.id)}
                className={`flex min-h-erra-nav-item-mobile min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-erra-pill px-1 py-1 text-erra-nav-mobile font-semibold transition-colors ${
                  active
                    ? 'bg-pill-active text-pill-active-ink'
                    : 'text-ink-muted-subtle hover:bg-subtle hover:text-ink-primary'
                }`}
              >
                <Icon className="size-erra-icon" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {!demo && (
        <DataExportsModal open={fileMenuOpen} onOpenChange={setFileMenuOpen} />
      )}
    </div>
  );
};
