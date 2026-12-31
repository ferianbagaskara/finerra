import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useShortcutPreferences } from './store/useShortcutPreferences';
import { ConnectionGate, WelcomeLoading } from './components/ConnectionGate';
import { ReplaceDocumentDialog } from './components/ReplaceDocumentDialog';
import { ToastContainer } from './components/ToastContainer';
import { FileSaveAnnouncement } from './components/FileSaveAnnouncement';
import type { Account, LiquidityTier, SelfDebtItem, SelfPlanItem } from './engine/types';
import {
  resolveAddTargetForTab,
  useKeyboardShortcuts,
} from './hooks/useKeyboardShortcuts';
import { registerWindowFocusCheck } from './storage/conflictGuard';
import { isPersistentKvAvailable } from './storage/kv';
import { registerBeforeUnloadGuard } from './storage/fallback';
import { canEditFile, useFinerraStore } from './store/useFinerraStore';
import { isDemoCopyUnsafe, isDemoSession, setDemoSession } from './store/demo';
import { useI18n } from './store/useLanguageStore';
const DemoPreview = lazy(() =>
  import('./components/DemoPreview').then((m) => ({ default: m.DemoPreview })),
);

const AppShell = lazy(() =>
  import('./components/AppShell').then((m) => ({ default: m.AppShell })),
);
const OverviewPage = lazy(() =>
  import('./pages/OverviewPage').then((m) => ({ default: m.OverviewPage })),
);
const WealthPage = lazy(() =>
  import('./pages/WealthPage').then((m) => ({ default: m.WealthPage })),
);
const SelfDebtPage = lazy(() =>
  import('./pages/SelfDebtPage').then((m) => ({ default: m.SelfDebtPage })),
);
const SelfPlanPage = lazy(() =>
  import('./pages/SelfPlanPage').then((m) => ({ default: m.SelfPlanPage })),
);
const SelfPlanDialog = lazy(() =>
  import('./components/SelfPlanDialog').then((m) => ({ default: m.SelfPlanDialog })),
);
const InsightsPage = lazy(() =>
  import('./pages/InsightsPage').then((m) => ({ default: m.InsightsPage })),
);
const BulkUpdateDrawer = lazy(() =>
  import('./components/BulkUpdateDrawer').then((m) => ({
    default: m.BulkUpdateDrawer,
  })),
);
const AccountModal = lazy(() =>
  import('./components/AccountModal').then((m) => ({
    default: m.AccountModal,
  })),
);
const SelfDebtModal = lazy(() =>
  import('./components/SelfDebtModal').then((m) => ({
    default: m.SelfDebtModal,
  })),
);

const TabFallback = () => (
  <div
    className="h-[320px] rounded-2xl border border-border-hairline bg-surface"
    aria-busy="true"
  />
);

interface AccountModalState {
  open: boolean;
  account: Account | null;
  defaultTier?: LiquidityTier;
}

interface SelfDebtModalState {
  open: boolean;
  item: SelfDebtItem | null;
}

export function App() {
  // Keep the existing unsaved-copy warning across preview transitions. This
  // reads only in-memory flags; it never hydrates or saves a real document.
  useEffect(
    () =>
      registerBeforeUnloadGuard(() => {
        const state = useFinerraStore.getState();
        return state.isDirty || state.isSaving;
      }),
    [],
  );
  const [demo, setDemo] = useState(isDemoSession);
  const startDemo = () => {
    const live = useFinerraStore.getState();
    if (
      live.isSaving ||
      live.pendingReplacement ||
      isDemoCopyUnsafe(
        live.isDirty,
        live.hasUnpersistedEdits,
        isPersistentKvAvailable(),
      )
    )
      return false;
    // If session storage is blocked, do not enter a preview that could silently
    // resume a real file after refresh. The downloadable example remains usable.
    if (!setDemoSession(true)) return false;
    setDemo(true);
    return true;
  };
  const exitDemo = () => {
    setDemoSession(false);
    setDemo(false);
  };
  return demo ? (
    <Suspense fallback={<TabFallback />}>
      <DemoPreview onExit={exitDemo} />
    </Suspense>
  ) : (
    <LiveApp onTryDemo={startDemo} />
  );
}

function LiveApp({ onTryDemo }: { onTryDemo: () => boolean }) {
  const { t } = useI18n();
  const isHydrated = useFinerraStore((s) => s.isHydrated);
  const isDocumentOpen = useFinerraStore(canEditFile);
  const pendingReplacement = useFinerraStore((s) => s.pendingReplacement);
  const activeTab = useFinerraStore((s) => s.activeTab);
  const setActiveTab = useFinerraStore((s) => s.setActiveTab);
  const togglePrivacyBlur = useFinerraStore((s) => s.togglePrivacyBlur);
  const quickSave = useFinerraStore((s) => s.quickSave);
  const hydrateStorage = useFinerraStore((s) => s.hydrateStorage);
  const checkDiskOnWindowFocus = useFinerraStore(
    (s) => s.checkDiskOnWindowFocus,
  );

  const [bulkUpdateOpen, setBulkUpdateOpen] = useState(false);
  const [dataExportsOpen, setDataExportsOpen] = useState(false);
  const [accountModal, setAccountModal] = useState<AccountModalState>({
    open: false,
    account: null,
  });
  const [selfDebtModal, setSelfDebtModal] = useState<SelfDebtModalState>({
    open: false,
    item: null,
  });

  const [planDialog, setPlanDialog] = useState<{ item: SelfPlanItem | null; mode: 'edit' | 'purchase' } | null>(null);

  useEffect(() => {
    if (!useFinerraStore.getState().isHydrated) void hydrateStorage();
    const unsubFocus = registerWindowFocusCheck(async () => {
      await checkDiskOnWindowFocus();
    });
    return () => {
      unsubFocus();
    };
  }, [hydrateStorage, checkDiskOnWindowFocus]);

  useEffect(() => {
    if (!isDocumentOpen) {
      document.title = 'Finerra';
      return;
    }
    const labelMap = {
      overview: 'Overview',
      wealth: 'Wealth',
      self_debt: 'Self-Debt',
      self_plan: 'Self-Plan',
      insights: 'Insights',
    } as const;
    document.title = `${labelMap[activeTab]} · Finerra`;
  }, [activeTab, isDocumentOpen]);

  useEffect(() => {
    if (!isDocumentOpen) {
      setBulkUpdateOpen(false);
      setDataExportsOpen(false);
      setAccountModal({ open: false, account: null });
      setSelfDebtModal({ open: false, item: null });
      setPlanDialog(null);
    }
  }, [isDocumentOpen]);

  const openBulkUpdate = useCallback(() => setBulkUpdateOpen(true), []);
  const openAddAccount = useCallback(
    (defaultTier?: LiquidityTier) =>
      setAccountModal({ open: true, account: null, defaultTier }),
    [],
  );
  const openEditAccount = useCallback(
    (account: Account) => setAccountModal({ open: true, account }),
    [],
  );
  const openAddPurchase = useCallback(
    () => setSelfDebtModal({ open: true, item: null }),
    [],
  );
  const openEditPurchase = useCallback(
    (item: SelfDebtItem) => setSelfDebtModal({ open: true, item }),
    [],
  );

  const openAddPlan = useCallback(() => setPlanDialog({ item: null, mode: 'edit' }), []);
  const openEditPlan = useCallback((item: SelfPlanItem) => setPlanDialog({ item, mode: 'edit' }), []);
  const openPurchasePlan = useCallback((item: SelfPlanItem) => setPlanDialog({ item, mode: 'purchase' }), []);

  const handleOpenAddForTab = useCallback(() => {
    const target = resolveAddTargetForTab(activeTab);
    if (target === 'self_plan') {
      openAddPlan();
    } else if (target === 'self_debt') {
      openAddPurchase();
    } else {
      openAddAccount();
    }
  }, [activeTab, openAddAccount, openAddPurchase, openAddPlan]);

  const handleQuickSave = useCallback(() => {
    void quickSave();
  }, [quickSave]);

  const anyOverlayOpen =
    bulkUpdateOpen ||
    dataExportsOpen ||
    accountModal.open ||
    selfDebtModal.open ||
    planDialog !== null ||
    pendingReplacement !== null;

  const singleKeyShortcuts = useShortcutPreferences((s) => s.singleKey);
  useKeyboardShortcuts({
    enabled: isDocumentOpen && !anyOverlayOpen && singleKeyShortcuts,
    activeTab,
    onSelectTab: setActiveTab,
    onOpenBulkUpdate: () => {
      // An empty account list has no balances to update.
      if (useFinerraStore.getState().data.accounts.length > 0) openBulkUpdate();
      else openAddAccount();
    },
    onOpenAdd: handleOpenAddForTab,
    onTogglePrivacyBlur: togglePrivacyBlur,
    onSave: isDocumentOpen ? handleQuickSave : undefined,
  });

  if (!isHydrated) {
    return <><FileSaveAnnouncement /><WelcomeLoading /></>;
  }

  if (!isDocumentOpen) {
    return (
      <>
        <FileSaveAnnouncement />
        <ConnectionGate onTryDemo={onTryDemo} />
        <ReplaceDocumentDialog />
        <ToastContainer />
      </>
    );
  }

  return (
    <>
      <FileSaveAnnouncement />
      <Suspense
        fallback={<div className="min-h-screen bg-canvas" aria-busy="true" />}
      >
        <AppShell
          onOpenBulkUpdate={openBulkUpdate}
          onOpenAddAccount={() => openAddAccount()}
          onOpenAddPurchase={openAddPurchase}
          onOpenAddPlan={openAddPlan}
          dataExportsOpen={dataExportsOpen}
          onDataExportsOpenChange={setDataExportsOpen}
        >
          <Suspense fallback={<TabFallback />}>
            {activeTab === 'overview' && (
              <OverviewPage
                onOpenBulkUpdate={openBulkUpdate}
                onOpenAddAccount={() => openAddAccount()}
                onOpenAddPurchase={openAddPurchase}
              />
            )}
            {activeTab === 'wealth' && (
              <WealthPage
                onOpenAddAccount={openAddAccount}
                onOpenBulkUpdate={openBulkUpdate}
                onEditAccount={openEditAccount}
              />
            )}
            {activeTab === 'self_debt' && (
              <SelfDebtPage
                onOpenAddPurchase={openAddPurchase}
                onEditPurchase={openEditPurchase}
                onReopenPurchase={(id, name) => {
                  const store = useFinerraStore.getState();
                  void store.reopenSelfDebt(id).then(
                    () =>
                      store.pushToast(
                        t.selfDebt.reopenedToast(name),
                        'success',
                      ),
                    () =>
                      store.pushToast(
                        t.selfDebt.reopenFailedToast(name),
                        'error',
                      ),
                  );
                }}
              />
            )}
            {activeTab === 'self_plan' && <SelfPlanPage onAddPlan={openAddPlan} onEditPlan={openEditPlan} onPurchasePlan={openPurchasePlan} />}
            {activeTab === 'insights' && <InsightsPage onOpenBulkUpdate={openBulkUpdate} onOpenAddAccount={() => openAddAccount()} />}
          </Suspense>

          <Suspense fallback={null}>
            {planDialog && <SelfPlanDialog item={planDialog.item} mode={planDialog.mode} onOpenChange={(open) => { if (!open) setPlanDialog(null); }} />}
            {bulkUpdateOpen && (
              <BulkUpdateDrawer
                open={bulkUpdateOpen}
                onOpenChange={setBulkUpdateOpen}
                onOpenAddAccount={() => openAddAccount()}
              />
            )}

            {accountModal.open && (
              <AccountModal
                open={accountModal.open}
                account={accountModal.account}
                defaultTier={accountModal.defaultTier}
                onOpenChange={(open) =>
                  setAccountModal((prev) => ({ ...prev, open }))
                }
              />
            )}

            {selfDebtModal.open && (
              <SelfDebtModal
                open={selfDebtModal.open}
                item={selfDebtModal.item}
                onOpenChange={(open) =>
                  setSelfDebtModal((prev) => ({ ...prev, open }))
                }
              />
            )}
          </Suspense>
        </AppShell>
      </Suspense>
      <ReplaceDocumentDialog />
      <ToastContainer />
    </>
  );
}
