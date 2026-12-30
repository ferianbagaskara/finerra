import { useEffect, useState } from 'react';
import { createDemoView } from '../store/demo';
import { FinerraViewContext, useFinerraView } from '../store/useFinerraView';
import { useI18n } from '../store/useLanguageStore';
import { AppShell } from './AppShell';
import { OverviewPage } from '../pages/OverviewPage';
import { WealthPage } from '../pages/WealthPage';
import { SelfDebtPage } from '../pages/SelfDebtPage';
import { SelfPlanPage } from '../pages/SelfPlanPage';
import { InsightsPage } from '../pages/InsightsPage';

function DemoPages({ onExit }: { onExit: () => void }) {
  const activeTab = useFinerraView((s) => s.activeTab);
  const { t } = useI18n();
  useEffect(() => {
    document.title = `${t.comfort.demoTitle} · Finerra`;
    // A browser Save Page shortcut must never reach the real file's quickSave.
    const blockSave = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's')
        event.preventDefault();
    };
    window.addEventListener('keydown', blockSave);
    document.querySelector<HTMLElement>('main h2')?.focus();
    return () => window.removeEventListener('keydown', blockSave);
  }, [t]);
  return (
    <AppShell
      demo={{ onExit }}
      onOpenBulkUpdate={() => {}}
      onOpenAddPurchase={() => {}}
    >
      {activeTab === 'overview' && <OverviewPage />}
      {activeTab === 'wealth' && <WealthPage />}
      {activeTab === 'self_debt' && <SelfDebtPage />}
      {activeTab === 'self_plan' && <SelfPlanPage />}
      {activeTab === 'insights' && <InsightsPage />}
    </AppShell>
  );
}
export function DemoPreview({ onExit }: { onExit: () => void }) {
  const [store] = useState(createDemoView);
  return (
    <FinerraViewContext.Provider value={store}>
      <DemoPages onExit={onExit} />
    </FinerraViewContext.Provider>
  );
}
