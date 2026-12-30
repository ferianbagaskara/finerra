import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  Plus,
} from 'lucide-react';
import { useFinerraView } from '../store/useFinerraView';
import { useI18n } from '../store/useLanguageStore';
import { ConflictBanner } from './ConflictBanner';
import { DataExportsModal } from './DataExportsModal';
import { DiskWriteErrorBanner } from './DiskWriteErrorBanner';
import { FileStatusPill } from './FileStatusPill';
import { FocusRefreshBanner } from './FocusRefreshBanner';
import { FinerraLogo } from './Logo';
import { SettingsPopover } from './SettingsPopover';
import { MAIN_CONTENT_ID, SkipToMain } from './SkipToMain';

import { WorkspaceNavigation } from './WorkspaceNavigation';

interface AppShellProps {
  children: React.ReactNode;
  demo?: { onExit: () => void };
  onOpenBulkUpdate: () => void;
  onOpenAddPurchase: () => void;
  onOpenAddPlan?: () => void;
  dataExportsOpen?: boolean;
  onDataExportsOpenChange?: (open: boolean) => void;
}

export const AppShell: React.FC<AppShellProps> = ({
  children,
  demo,
  onOpenBulkUpdate,
  onOpenAddPurchase,
  onOpenAddPlan,
  dataExportsOpen,
  onDataExportsOpenChange,
}) => {
  const { t } = useI18n();
  const activeTab = useFinerraView((s) => s.activeTab);
  const privacyBlur = useFinerraView((s) => s.privacyBlur);
  const togglePrivacyBlur = useFinerraView((s) => s.togglePrivacyBlur);

  const [internalFileMenuOpen, setInternalFileMenuOpen] = useState(false);
  const [activePopover, setActivePopover] = useState<
    'file' | 'settings' | null
  >(null);
  const fileMenuOpen = dataExportsOpen ?? internalFileMenuOpen;
  const setFileMenuOpen = onDataExportsOpenChange ?? setInternalFileMenuOpen;

  const isSelfDebtTab = activeTab === 'self_debt';
  const isSelfPlanTab = activeTab === 'self_plan';
  const primaryCtaLabel = isSelfPlanTab ? t.selfPlan.addPlan : isSelfDebtTab
    ? t.shell.addPurchase
    : t.shell.updateBalances;
  const handlePrimaryCta = isSelfPlanTab ? onOpenAddPlan : isSelfDebtTab ? onOpenAddPurchase : onOpenBulkUpdate;

  return (
    <div className="min-h-screen bg-canvas text-ink-primary">
      <SkipToMain />
      <header className="relative z-20 bg-canvas">
        <div className="mx-auto flex min-h-erra-header-mobile max-w-erra-frame items-center justify-between gap-2 px-erra-gutter-mobile py-4 max-[360px]:gap-1 min-[60rem]:grid min-[60rem]:min-h-erra-header-desktop min-[60rem]:grid-cols-[minmax(max-content,1fr)_auto_minmax(max-content,1fr)] min-[60rem]:items-center min-[60rem]:gap-3 min-[60rem]:px-erra-gutter-desktop">
          {/* Left: Brand Lockup */}
          <div className="flex min-w-0 items-center">
            <FinerraLogo
              markSize={24}
              hideWordmarkOnTiny
              className="shrink-0"
            />
          </div>

          <WorkspaceNavigation />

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
              className="inline-flex h-erra-control-touch w-erra-control-touch shrink-0 cursor-pointer items-center justify-center rounded-erra-pill border border-control-border bg-elevated text-ink-muted transition-colors hover:bg-subtle hover:text-ink-primary min-[60rem]:h-erra-control-desktop min-[60rem]:w-erra-control-desktop"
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
                className={`${isSelfPlanTab ? "hidden min-[60rem]:inline-flex" : "inline-flex"} h-erra-control-touch w-erra-control-touch shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-erra-pill bg-cta-marigold px-0 text-[14px] font-semibold text-ink-on-bright transition-colors hover:bg-cta-marigold-hover min-[60rem]:h-erra-control-desktop min-[60rem]:w-auto min-[60rem]:px-4`}
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="hidden min-[60rem]:inline">
                  {primaryCtaLabel}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main id={MAIN_CONTENT_ID} tabIndex={-1} className="mx-auto flex max-w-erra-frame flex-col gap-erra-section px-erra-gutter-mobile pt-erra-page-top pb-[calc(6.75rem+env(safe-area-inset-bottom))] min-[60rem]:px-erra-gutter-desktop min-[60rem]:pb-12">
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
              className="min-h-erra-control-touch cursor-pointer rounded-erra-pill border border-control-border px-4 text-[13px] font-semibold"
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

      <WorkspaceNavigation mobile />

      {!demo && (
        <DataExportsModal open={fileMenuOpen} onOpenChange={setFileMenuOpen} />
      )}
    </div>
  );
};
