import { useEffect, useLayoutEffect, useRef, useState, type FC } from 'react';
import { Check, ChevronDown, Clock, LayoutDashboard, MoreHorizontal, ShoppingBag, TrendingUp, Wallet } from 'lucide-react';
import type { FinerraTab } from '../store/useFinerraStore';
import { useFinerraView } from '../store/useFinerraView';
import { useI18n } from '../store/useLanguageStore';
import { useHeaderDisclosure } from './useHeaderDisclosure';

interface NavItem {
  id: FinerraTab;
  label: string;
  icon: FC<{ className?: string }>;
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'wealth', label: 'Wealth', icon: Wallet },
  { id: 'self_debt', label: 'Self-Debt', icon: Clock },
  { id: 'self_plan', label: 'Self-Plan', icon: ShoppingBag },
  { id: 'insights', label: 'Insights', icon: TrendingUp },
];

const GRID = ['grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-4'] as const;

export function WorkspaceNavigation({ mobile = false }: { mobile?: boolean }) {
  const { t } = useI18n();
  const activeTab = useFinerraView((s) => s.activeTab);
  const setActiveTab = useFinerraView((s) => s.setActiveTab);
  const { open, setOpen, closeAndRestore, panelId, containerRef, triggerRef } = useHeaderDisclosure();
  const dock = useRef<HTMLElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  const [directCount, setDirectCount] = useState(3);
  const lastFocused = useRef<string | null>(null);

  // Keep the stable first three destinations when they fit. On an unusually
  // narrow dock or enlarged default font, move the trailing ones into More.
  // Measure actual full labels instead of shrinking/truncating the text.
  useLayoutEffect(() => {
    if (!mobile || !choices.current || !probe.current) return;
    const grid = choices.current;
    const labels = probe.current;
    const measure = () => {
      const width = grid.clientWidth;
      if (!width) return;
      const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
      const widths = [...labels.children].map((child) => child.getBoundingClientRect().width);
      const more = widths[3] ?? 0;
      let count = 3;
      while (count > 0) {
        const cell = (width - gap * count) / (count + 1);
        if (cell >= Math.max(...widths.slice(0, count), more)) break;
        count--;
      }
      const focused = document.activeElement;
      if (focused instanceof HTMLButtonElement && focused.dataset.navIndex !== undefined && grid.contains(focused)) {
        const index = Number(focused.dataset.navIndex);
        if (focused.dataset.navExtra === 'true' ? index < count : index >= count) triggerRef.current?.focus();
      }
      setDirectCount(count);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    for (const child of labels.children) observer.observe(child);
    return () => observer.disconnect();
  }, [mobile, t.nav.more, triggerRef]);

  useEffect(() => { setOpen(false); }, [activeTab, setOpen]);
  useEffect(() => {
    // Avoid a stale open panel when the desktop/mobile layout switches.
    const node = dock.current;
    if (!node) return;
    const observer = new ResizeObserver(() => {
      if (node.getClientRects().length) return;
      setOpen(false);
      // If the focused dock disappears at the breakpoint, retain keyboard
      // context on the visible dock, falling back to its More disclosure.
      const prior = lastFocused.current;
      const focused = document.activeElement;
      if (prior && (focused === document.body || node.contains(focused))) {
        const other = document.querySelector<HTMLElement>(`[data-workspace-dock="${mobile ? 'desktop' : 'mobile'}"]`);
        if (other?.getClientRects().length) {
          const direct = [...other.querySelectorAll<HTMLButtonElement>('button[data-nav-id]')]
            .find((button) => button.dataset.navId === prior && button.getClientRects().length);
          (direct ?? other.querySelector<HTMLButtonElement>('button[aria-controls]'))?.focus();
        }
      }
      lastFocused.current = null;
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [setOpen]);

  const count = mobile ? directCount : 3;
  const direct = NAV_ITEMS.slice(0, count);
  const extra = NAV_ITEMS.slice(count);
  const activeInMore = extra.find((item) => item.id === activeTab);
  const buttonClass = mobile
    ? 'flex min-h-erra-nav-item-mobile min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-erra-pill px-1 py-1 text-erra-nav-mobile font-semibold leading-tight'
    : 'inline-flex h-erra-nav-item-desktop cursor-pointer items-center justify-center whitespace-nowrap rounded-erra-pill px-3.5 text-erra-nav font-semibold min-[67.5rem]:px-4';
  const colors = (active: boolean) => active
    ? 'bg-pill-active text-pill-active-ink'
    : 'text-ink-muted-subtle hover:bg-subtle hover:text-ink-primary';

  return (
    <nav ref={dock} data-workspace-dock={mobile ? 'mobile' : 'desktop'}
      onFocusCapture={(event) => {
        if (event.target instanceof HTMLButtonElement) lastFocused.current = event.target.dataset.navId ?? 'more';
      }}
      onBlurCapture={(event) => {
        const related = event.relatedTarget;
        // A hidden dock can lose focus to body at a breakpoint. Keep that
        // identity only until its resize observer transfers focus.
        if (!event.currentTarget.getClientRects().length && (!related || related === document.body)) return;
        if (!(related instanceof Node) || !event.currentTarget.contains(related)) lastFocused.current = null;
      }}
      aria-label={mobile ? t.nav.mobileAria : t.nav.primaryAria}
      className={mobile
        ? 'fixed inset-x-erra-nav-outer-gap bottom-[calc(var(--erra-navigation-bottom-offset)+env(safe-area-inset-bottom))] z-30 mx-auto max-w-[448px] rounded-erra-pill border border-border-hairline bg-elevated p-erra-nav-padding-mobile min-[60rem]:hidden'
        : 'hidden h-erra-nav-desktop items-center rounded-erra-pill border border-border-hairline bg-elevated p-erra-nav-padding-desktop min-[60rem]:flex'}>
      {mobile && <div aria-hidden="true" className="pointer-events-none invisible absolute h-0 w-0 overflow-hidden">
        <div ref={probe} className="flex w-max items-start gap-0 text-erra-nav-mobile font-semibold leading-tight">
          {[...NAV_ITEMS.slice(0, 3).map((item) => item.label), t.nav.more].map((label) =>
            <span key={label} className="inline-block w-max shrink-0 whitespace-nowrap px-1">{label}</span>)}
        </div>
      </div>}
      <div ref={choices} className={mobile ? `grid ${GRID[count]} gap-erra-nav-gap` : 'flex items-center gap-erra-nav-gap'}>
        {direct.map((item, index) => {
          const Icon = item.icon;
          return <button key={item.id} type="button" data-nav-index={index} data-nav-id={item.id}
            aria-current={activeTab === item.id ? 'page' : undefined}
            onClick={() => setActiveTab(item.id)} className={`${buttonClass} ${colors(activeTab === item.id)}`}>
            {mobile && <Icon className="size-erra-icon shrink-0" aria-hidden="true" />}
            <span className="whitespace-nowrap">{item.label}</span>
          </button>;
        })}
        <div ref={containerRef} data-workspace-disclosure className="relative min-w-0">
          <button ref={triggerRef} type="button" aria-controls={panelId} aria-expanded={open}
            aria-current={activeInMore && !open ? 'page' : undefined}
            aria-label={activeInMore ? t.nav.moreCurrent(activeInMore.label) : t.nav.more}
            onClick={() => setOpen(!open)}
            className={`${buttonClass} ${mobile ? 'w-full' : 'gap-1'} ${colors(Boolean(activeInMore))}`}>
            {mobile && <MoreHorizontal className="size-erra-icon shrink-0" aria-hidden="true" />}
            <span className="whitespace-nowrap">{t.nav.more}</span>
            {!mobile && <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          </button>
          <div id={panelId} role="group" aria-label={t.nav.moreDestinations} hidden={!open}
            className={`absolute right-0 z-50 w-52 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-border-hairline bg-elevated p-2 ${mobile ? 'bottom-[calc(100%+1rem)] max-h-[calc(100dvh-7rem)]' : 'top-[calc(100%+0.75rem)] max-h-[calc(100dvh-7rem)]'}`}>
            {open && extra.map((item) => {
              const Icon = item.icon;
              const selected = activeTab === item.id;
              return <button key={item.id} type="button" data-nav-id={item.id} data-nav-extra="true" data-nav-index={NAV_ITEMS.indexOf(item)} aria-current={selected ? 'page' : undefined}
                onClick={() => { setActiveTab(item.id); closeAndRestore(); }}
                className={`flex min-h-erra-control-touch w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-left text-erra-nav font-semibold min-[60rem]:min-h-erra-control-desktop ${colors(selected)}`}>
                <Icon className="size-erra-icon shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 break-words">{item.label}</span>
                {selected && <Check className="size-erra-icon shrink-0" aria-hidden="true" />}
              </button>;
            })}
          </div>
        </div>
      </div>
    </nav>
  );
}
