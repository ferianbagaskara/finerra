import { reloadAndOpenFile } from './browser-file-helpers.mjs';
import { openSavedRecovery } from './browser-file-helpers.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { installFileHarness, openFile, disk, kv, downloadText, navigateTab } from './browser-file-helpers.mjs';

const server = await preview({ ...(process.env.FINERRA_SELF_PLAN_DIST ? { build: { outDir: process.env.FINERRA_SELF_PLAN_DIST } } : {}), preview: { host: '127.0.0.1', port: 0 } });
const url = server.resolvedUrls.local[0].replace(/\x1B\[[0-9;]*m/g, '');
const executablePath = [process.env.CHROMIUM_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean).find(existsSync);
const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
const baseline = {
  schemaVersion: 1, meta: { revision: 7, updatedAt: '2026-12-28T00:00:00Z', currency: 'USD', extension: { keep: true } },
  accounts: [{ id: 'cash', name: 'Existing bank', tier: 'full_liquid', extension: 'keep' }],
  snapshots: [{ id: 'snap', accountId: 'cash', date: '2026-12-20', balance: 5000.123456 }],
  selfDebtItems: [{ id: 'existing-debt', name: 'Existing desk', purchasePrice: 123.456789, boughtDate: '2026-01-01', refreshDate: '2028-01-01', note: '  preserved  ' }],
  extension: { custom: true },
};
const plans = {
  ...baseline, schemaVersion: 2,
  selfPlanItems: [
    { id: 'future-camera', name: 'Future camera', estimatedPrice: 1000.123456, usefulLifeMonths: 24, targetDate: '2027-01-31', category: '  imported  ', note: '  old note  ', extension: 'keep' },
    { id: 'future-chair', name: 'Future chair', estimatedPrice: 300, usefulLifeMonths: 12 },
  ],
};
const errors = [];
let scenarios = 0;
const pass = (name) => { scenarios++; console.log('[PASS]', name); };
const shots = process.env.FINERRA_SELF_PLAN_SCREENSHOTS;
if (shots) mkdirSync(shots, { recursive: true });
async function make({ width = 1440, height = width === 320 ? 480 : 900, theme = 'light', lang = 'en', font = 16, supported = true } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await installFileHarness(context, { supported });
  await context.addInitScript(({ lang, theme }) => {
    localStorage.setItem('finerra-theme', theme);
    localStorage.setItem('finerra-lang', lang);
    const Native = Date;
    class Clock extends Native {
      constructor(...args) { super(...(args.length ? args : ['2026-12-30T12:00:00Z'])); }
      static now() { return new Native('2026-12-30T12:00:00Z').getTime(); }
    }
    window.Date = Clock;
    window.__planCsp = [];
    document.addEventListener('securitypolicyviolation', e => window.__planCsp.push(e.violatedDirective));
  }, { lang, theme });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Page.setFontSizes', { fontSizes: { standard: font, fixed: font } });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
  page.on('request', r => { if (!r.url().startsWith(url) && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) errors.push(r.url()); });
  await page.goto(url);
  await page.getByRole('button', { name: lang === 'en' ? 'Try demo' : 'Coba demo', exact: true }).waitFor();
  return { page, context, width, height, lang, font, async close() {
    assert.deepEqual(await page.evaluate(() => window.__planCsp), []);
    await context.close();
  } };
}
async function writes(p) { return p.page.evaluate(() => window.__writes); }
async function data(p) { return JSON.parse(await disk(p.page)); }
async function view(p, name = 'Self-Plan') { await navigateTab(p.page, name); }
async function openDialog(p, name) {
  const trigger = p.page.getByRole('button', { name, exact: true });
  await trigger.click();
  const dialog = p.page.getByRole('dialog');
  await dialog.waitFor();
  return { dialog, trigger };
}
async function cancel(dialog) {
  await dialog.getByRole('button', { name: /^(Cancel|Batal)$/ }).last().click();
  await dialog.waitFor({ state: 'hidden' });
}
async function checkGeometry(p, label) {
  const sizes = await p.page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    headerCollision: (() => {
      const children=document.querySelector('header > div')?.children;
      if(!children||children.length!==3||!children[1].getClientRects().length)return false;
      const [brand,nav,utils]=[...children].map(n=>n.getBoundingClientRect());
      return brand.right>nav.left+1||nav.right>utils.left+1||utils.right>innerWidth+1;
    })(),
    dock: [...document.querySelectorAll('nav')].filter(n => n.getClientRects().length).map(n => ({
      labels: [...n.querySelectorAll('button[aria-controls],button[data-nav-index]')].map(b => ({
        text: b.textContent, width: b.getBoundingClientRect().width, height: b.getBoundingClientRect().height,
        fits: [...b.querySelectorAll('span')].every(s => s.getBoundingClientRect().width <= b.getBoundingClientRect().width + 1),
      })),
      active: n.querySelectorAll('[aria-current=page]').length,
    })),
    dialog: [...document.querySelectorAll('[role=dialog]')].map(e => {
      const r = e.getBoundingClientRect(); return { x:r.x, y:r.y, right:r.right, bottom:r.bottom, scroll:e.scrollWidth, width:e.clientWidth };
    }),
  }));
  assert(!sizes.headerCollision, label+' overlapping desktop header');
  assert(sizes.document <= p.width + 1, `${label} horizontal overflow ${JSON.stringify(sizes)}`);
  if (sizes.dock.length) {
    assert.equal(sizes.dock.length, 1);
    assert(sizes.dock[0].labels.length <= 4);
    assert(sizes.dock[0].labels.every(b => b.fits && b.width >= 40 && b.height >= (p.width >= 960 && p.font === 16 ? 40 : 44)), `${label} clipped or undersized dock ${JSON.stringify(sizes.dock)}`);
    assert.equal(sizes.dock[0].active, 1);
  }
  for (const r of sizes.dialog) {
    assert(r.x >= -1 && r.right <= p.width + 1 && r.y >= -1 && r.bottom <= p.height + 1 && r.scroll <= r.width + 1, `${label} dialog clipped: ${JSON.stringify(r)}`);
  }
}
async function checkMenu(p, selected = 'Overview') {
  const { page, lang } = p;
  const nav = page.locator('nav:visible');
  const more = nav.getByRole('button', { name: /^(More|Lainnya)(,|$)/ });
  await more.focus();
  await page.keyboard.press('Enter');
  const panel = nav.getByRole('group', { name: lang === 'en' ? 'More pages' : 'Halaman lainnya', exact: true });
  await panel.waitFor();
  assert.equal(await more.getAttribute('aria-expanded'), 'true');
  assert.equal(await more.evaluate(e => e === document.activeElement), true);
  const box = await panel.boundingBox();
  assert(box.x >= -1 && box.x + box.width <= p.width + 1 && box.y >= -1 && box.y + box.height <= p.height + 1, `More panel clipped ${JSON.stringify(box)}`);
  const labels = await panel.getByRole('button').allTextContents();
  assert.deepEqual(labels.slice(-2), ['Self-Plan', 'Insights']);
  if (selected === 'Self-Plan' || selected === 'Insights') {
    assert.equal(await panel.getByRole('button', { name: selected, exact: true }).getAttribute('aria-current'), 'page');
  }
  await page.keyboard.press('Tab');
  assert(await panel.getByRole('button').first().evaluate(e => e === document.activeElement));
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'hidden' });
  assert(await more.evaluate(e => e === document.activeElement));
  assert.equal(await more.getAttribute('aria-expanded'), 'false');
  assert.equal(new URL(page.url()).hash, '');
}
try {
  for (const width of [320, 390, 960, 1440]) for (const lang of ['en', 'id']) for (const theme of ['light', 'dark']) {
    const p = await make({ width, lang, theme });
    try {
      await openFile(p.page, plans);
      const raw = await disk(p.page);
      const nav = p.page.locator('nav:visible');
      assert.deepEqual(await nav.getByRole('button').allTextContents(), ['Overview','Wealth','Self-Debt',lang === 'en' ? 'More' : 'Lainnya']);
      await checkMenu(p);
      await view(p);
      assert.equal(await nav.getByRole('button', { name: /^(More|Lainnya),.*Self-Plan$/ }).getAttribute('aria-current'), 'page');
      await checkMenu(p, 'Self-Plan');
      assert(await p.page.getByText('Future camera', { exact: true }).first().isVisible() || await p.page.getByText('Future camera', { exact: true }).last().isVisible());
      await checkGeometry(p, `${width}/${lang}/${theme}`);
      if (shots && lang === 'en' && ((width === 1440 && theme === 'light') || (width === 390 && theme === 'dark'))) await p.page.screenshot({ path: `${shots}/self-plan-${width}-${theme}.png`, fullPage: true });
      const editName = lang === 'en' ? 'Edit plan: Future camera' : 'Ubah rencana: Future camera';
      const { dialog, trigger } = await openDialog(p, editName);
      await checkGeometry(p, 'plan editor');
      const save = dialog.getByRole('button', { name: /^(Save|Simpan)$/ });
      await dialog.locator('#sp-price').fill('invalid');
      assert.equal(await dialog.locator('#sp-price').getAttribute('aria-invalid'), 'true');
      assert(await save.isDisabled());
      await cancel(dialog);
      await trigger.and(p.page.locator(':focus')).waitFor();
      const purchaseName = lang === 'en' ? 'Mark as purchased: Future camera' : 'Tandai sudah dibeli: Future camera';
      const purchase = (await openDialog(p, purchaseName)).dialog;
      await checkGeometry(p, 'purchase review');
      assert.equal(await purchase.locator('#sp-date').inputValue(), '2026-12-30');
      await purchase.locator('#sp-date').fill('2027-01-01');
      assert(await purchase.getByRole('button', { name: /^(Move to Self-Debt|Pindah ke Self-Debt)$/ }).isDisabled());
      await cancel(purchase);
      await view(p, 'Insights'); await checkMenu(p, 'Insights');
      await view(p, 'Overview');
      assert.equal(await disk(p.page), raw);
      assert.equal(await writes(p), 0);
      pass(`${width}/${lang}/${theme}: stable four-slot nav, More active/keyboard, plan and review reflow, invalid input and cancel write nothing`);
    } finally { await p.close(); }
  }
  {
    const p = await make({ width: 1440 });
    try {
      await openFile(p.page, plans);
      const desktop = p.page.locator('[data-workspace-dock="desktop"]');
      const more = desktop.getByRole('button', { name: 'More', exact: true });
      await more.focus(); await p.page.keyboard.press('Enter'); await p.page.keyboard.press('Tab');
      await desktop.getByRole('button', { name: 'Self-Plan', exact: true }).and(p.page.locator(':focus')).waitFor();
      await p.page.setViewportSize({width:390,height:844});
      const mobileMore=p.page.locator('[data-workspace-dock="mobile"]').getByRole('button',{name:'More',exact:true});
      await mobileMore.and(p.page.locator(':focus')).waitFor();
      assert.equal(await mobileMore.getAttribute('aria-expanded'),'false');
      await p.page.keyboard.press('Enter'); await p.page.keyboard.press('Tab');
      await p.page.keyboard.press('Enter');
      await p.page.getByRole('heading',{name:'Self-Plan',exact:true}).waitFor();
      await checkMenu({...p,width:390,height:844},'Self-Plan');
      pass('Open desktop More at breakpoint transfers keyboard focus to the visible mobile dock; selection and hash remain correct');
    } finally { await p.close(); }
  }
  {
    const p = await make({ width: 320, height: 480, font: 32 });
    try {
      await p.page.getByRole('button', { name: 'Try demo', exact: true }).click();
      await p.page.getByRole('heading', { name: 'Read-only demo', exact: true }).waitFor();
      await checkGeometry(p, 'enlarged font dock');
      await checkMenu(p);
      for (const name of ['Overview', 'Wealth', 'Self-Debt', 'Self-Plan', 'Insights']) {
        await view(p, name); await checkGeometry(p, 'enlarged font '+name);
      }
      pass('Actual 32px Chromium default font: narrower measured overflow keeps every page reachable');
    } finally { await p.close(); }
  }
  {
    const p = await make();
    try {
      const originalRaw = JSON.stringify(baseline, null, 1)+'\n';
      await openFile(p.page, originalRaw);
      const overview = await p.page.locator('main').innerText();
      await view(p, 'Wealth'); const wealth = await p.page.locator('main').innerText();
      await view(p, 'Self-Debt'); const actual = await p.page.locator('main').innerText();
      await view(p, 'Insights'); const insights = await p.page.locator('main').innerText();
      await p.page.keyboard.press('5');
      await p.page.getByRole('heading',{name:'Self-Plan',exact:true}).waitFor();
      assert.equal(await disk(p.page), originalRaw);
      assert.equal(await writes(p), 0);
      await p.page.keyboard.press('n');
      const dialog=p.page.getByRole('dialog');await dialog.waitFor();
      assert(await dialog.getByText(/Saving your first plan upgrades this file/).isVisible());
      await dialog.locator('#sp-name').fill('New planned monitor');
      await dialog.locator('#sp-price').fill('2,800.00');
      await dialog.locator('#sp-life').fill('1');
      await dialog.locator('#sp-date').fill('2027-01-31');
      await dialog.locator('#sp-note').fill('For work');
      assert(await dialog.getByText('$3,000.00', { exact: true }).isVisible());
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      const created = await data(p);
      assert.equal(created.schemaVersion, 2); assert.equal(created.meta.revision, baseline.meta.revision+1);
      assert.deepEqual(created.accounts, baseline.accounts); assert.deepEqual(created.snapshots, baseline.snapshots); assert.deepEqual(created.selfDebtItems, baseline.selfDebtItems);
      assert.deepEqual(created.extension, baseline.extension);
      assert.equal(created.selfPlanItems.length,1); assert.equal(await writes(p),1);
      await p.page.getByRole('button',{name:'Hide balances',exact:true}).click();
      assert(await p.page.locator('main span[data-numeric=true][aria-hidden=true]').count()>0);
      assert(await p.page.getByText('Hidden value',{exact:true}).count()>0);
      await p.page.getByRole('button',{name:'Show balances',exact:true}).click();
      for (const [tab, old] of [['Overview',overview],['Wealth',wealth],['Self-Debt',actual],['Insights',insights]]) {
        await view(p,tab);
        assert.equal(await p.page.locator('main').innerText(),old,tab+' unchanged by plan');
      }
      await view(p);
      const review = (await openDialog(p, 'Mark as purchased: New planned monitor')).dialog;
      await review.locator('#sp-price').fill('2,500.00');
      await review.locator('#sp-life').fill('24');
      await review.locator('#sp-date').fill('2026-12-29');
      await review.getByRole('button',{name:'Move to Self-Debt',exact:true}).evaluate(button => { button.click(); button.click(); });
      await review.waitFor({state:'hidden'});
      const purchased = await data(p);
      assert.equal(purchased.meta.revision, baseline.meta.revision+2);
      assert.equal(await writes(p),2);
      assert.deepEqual(purchased.selfPlanItems,[]);
      assert.deepEqual(purchased.accounts, baseline.accounts); assert.deepEqual(purchased.snapshots, baseline.snapshots);
      assert.equal(purchased.selfDebtItems.length,2);
      assert.deepEqual(purchased.selfDebtItems[1],{id:created.selfPlanItems[0].id,name:'New planned monitor',purchasePrice:2500,boughtDate:'2026-12-29',refreshDate:'2028-12-29',note:'For work',convertedFromPlan:created.selfPlanItems[0]});
      assert(await p.page.getByText('Purchase saved to Self-Debt.',{exact:true}).isVisible());
      const raw = await disk(p.page);
      await reloadAndOpenFile(p.page);
      await p.page.getByRole('heading',{name:'Self-Plan',exact:true}).waitFor();
      assert.equal(await disk(p.page),raw); assert.equal(await writes(p),0);
      await view(p,'Self-Debt');
      assert(await p.page.getByRole('button',{name:'New planned monitor',exact:true}).isVisible());
      pass('Actual v1 verified file -> first explicit plan v2 -> unchanged actual views -> one atomic purchased record despite duplicate click -> resume exact raw');
    } finally { await p.close(); }
  }
  {
    const p = await make();
    try {
      await openFile(p.page,plans); await view(p);
      const raw=await disk(p.page);
      let dialog=(await openDialog(p,'Edit plan: Future camera')).dialog;
      assert.equal(await dialog.locator('#sp-price').inputValue(),'1,000.123456');
      await dialog.getByRole('button',{name:'Save',exact:true}).click(); await dialog.waitFor({state:'hidden'});
      assert.equal(await disk(p.page),raw); assert.equal(await writes(p),0);
      dialog=(await openDialog(p,'Edit plan: Future camera')).dialog;
      await dialog.locator('#sp-note').fill('Updated note');
      await dialog.getByRole('button',{name:'Save',exact:true}).click(); await dialog.waitFor({state:'hidden'});
      let saved=await data(p); assert.deepEqual(saved.selfPlanItems[0],{...plans.selfPlanItems[0],note:'Updated note'});
      dialog=(await openDialog(p,'Edit plan: Future chair')).dialog;
      await dialog.getByRole('button',{name:'Delete plan',exact:true}).click();
      await dialog.getByRole('button',{name:'Cancel',exact:true}).first().and(p.page.locator(':focus')).waitFor();
      await p.page.keyboard.press('Escape'); assert(await dialog.isVisible());
      await dialog.getByRole('button',{name:'Delete plan',exact:true}).click();
      await dialog.getByRole('button',{name:'Confirm delete',exact:true}).click();
      await dialog.waitFor({state:'hidden'});
      saved=await data(p); assert.equal(saved.selfPlanItems.length,1); assert.equal(saved.selfPlanItems[0].extension,'keep');
      assert.deepEqual(saved.selfDebtItems,plans.selfDebtItems);assert.equal(await writes(p),2);
      pass('Imported precise plan no-op, metadata-only patch preserves exact price/extensions, explicit cancel/confirm delete');
    } finally { await p.close(); }
  }
  for (const failure of ['disk full', 'external same-revision bytes']) {
    const p = await make();
    try {
      await openFile(p.page,plans); await view(p);
      const dialog=(await openDialog(p,'Mark as purchased: Future camera')).dialog;
      if (failure==='disk full') await p.page.evaluate(()=>window.__fileTest.failWrite=true);
      else await disk(p.page,'private.json',{...plans,extension:{newer:'external'}});
      const raw=await disk(p.page);
      await dialog.getByRole('button',{name:'Move to Self-Debt',exact:true}).click();
      await p.page.getByRole('heading',{name:'Recovery copy',exact:true}).waitFor();
      assert.equal(await disk(p.page),raw); assert.equal(await writes(p),0);
      assert.equal(await p.page.getByText('Purchase saved to Self-Debt.',{exact:true}).count(),0);
      const rescue=JSON.parse(await downloadText(p.page,p.page.getByRole('button',{name:'Download recovery JSON',exact:true})));
      assert.equal(rescue.selfPlanItems.length,1);
      assert.equal(rescue.selfDebtItems.length,2);
      assert.equal(rescue.selfDebtItems[1].id,plans.selfPlanItems[0].id);
      assert.deepEqual(rescue.selfDebtItems[1].convertedFromPlan,plans.selfPlanItems[0]);
      assert.deepEqual(rescue.snapshots,plans.snapshots);
      await p.page.evaluate(()=>window.__fileTest.failWrite=false);
      await p.page.getByRole('button',{name:'Save recovery to new file',exact:true}).click();
      await openSavedRecovery(p.page);
      await p.page.getByRole('heading',{name:'Overview',exact:true}).waitFor();
      assert.deepEqual(JSON.parse(await disk(p.page,'recovered.json')),rescue);
      assert.equal(await disk(p.page),raw);
      pass(failure+': plan remains in original verified file; whole attempted conversion recoverable separately; no false success or overwrite');
    } finally { await p.close(); }
  }
  {
    // Disk close succeeds, but the verification read throws once. The app
    // must not label the conversion successful or retry over unknown bytes.
    const p = await make();
    try {
      await openFile(p.page,plans); await view(p);
      await p.page.evaluate(() => {
        const proto=FileSystemFileHandle.prototype, getFile=proto.getFile;
        let failAfterClose=true;
        proto.getFile=async function(...args) {
          if(failAfterClose&&window.__writes>0){failAfterClose=false;throw new Error('Synthetic post-close readback unavailable');}
          return getFile.apply(this,args);
        };
      });
      const dialog=(await openDialog(p,'Mark as purchased: Future camera')).dialog;
      await dialog.getByRole('button',{name:'Move to Self-Debt',exact:true}).click();
      await p.page.getByRole('heading',{name:'Recovery copy',exact:true}).waitFor();
      assert.equal(await p.page.getByText('Purchase saved to Self-Debt.',{exact:true}).count(),0);
      await p.page.getByText('File save is unconfirmed.',{exact:false}).waitFor();
      assert.equal(await p.page.getByText('Your local file is not updated.',{exact:false}).count(),0);
      const committedRaw=await disk(p.page), committed=JSON.parse(committedRaw);
      assert.equal(await writes(p),1);assert.equal(committed.selfPlanItems.length,1);assert.equal(committed.selfDebtItems.length,2);
      assert.deepEqual(committed.selfDebtItems[1].convertedFromPlan,plans.selfPlanItems[0]);
      const rescue=JSON.parse(await downloadText(p.page,p.page.getByRole('button',{name:'Download recovery JSON',exact:true})));
      assert.deepEqual(rescue,committed);
      await p.page.getByRole('button',{name:'Retry disk save',exact:true}).click();
      await p.page.getByRole('heading',{name:'Recovery copy',exact:true}).waitFor();
      assert.equal(await disk(p.page),committedRaw);
      assert.equal(await writes(p),1);
      pass('Ambiguous post-close verification preserves complete recovery and original plan provenance; retry refuses changed disk, no duplicate purchase or false success');
    } finally { await p.close(); }
  }
  {
    const p=await make({width:390,theme:'dark'});
    try {
      await openFile(p.page,plans);
      const raw=await disk(p.page);
      await p.page.getByRole('button',{name:/File status and actions/}).click();
      await p.page.getByRole('button',{name:'Close / Switch file',exact:true}).click();
      await p.page.getByRole('button',{name:'Try demo',exact:true}).click();
      await p.page.getByRole('heading',{name:'Read-only demo',exact:true}).waitFor();
      await view(p);
      assert.equal(await p.page.getByRole('button',{name:'Add plan',exact:true}).count(),0);
      assert.equal(await p.page.getByRole('button',{name:/^(Edit plan:|Mark as purchased:)/}).count(),0);
      assert.equal(await p.page.getByText('Future camera',{exact:true}).count(),0);
      assert(await p.page.getByText('Laptop',{exact:true}).last().isVisible());
      await p.page.keyboard.press('Control+s');
      assert.equal(await writes(p),0);
      await reloadAndOpenFile(p.page); await p.page.getByRole('heading',{name:'Read-only demo',exact:true}).waitFor(); await view(p);
      assert.equal(await p.page.getByRole('button',{name:'Add plan',exact:true}).count(),0);
      assert.equal(await disk(p.page),raw);
      assert.equal(await writes(p),0);
      assert.equal(await kv(p.page,'finerra:fallback-working-copy:v1'),undefined);
      await p.page.getByRole('button',{name:'Exit demo',exact:true}).click();
      // Refresh discards the active session. Exit requires explicit file selection,
      // never displays private plan data or writes before the owner chooses it.
      await p.page.getByRole('button',{name:'Open existing file',exact:true}).waitFor();
      assert.deepEqual(await p.page.locator('main button').allTextContents(),['Open existing file','Create new file','Try demo']);
      assert.equal(await p.page.getByText('Future camera',{exact:true}).count(),0);
      assert.equal(await disk(p.page),raw);
      assert.equal(await writes(p),0);
      await openFile(p.page);
      await view(p);
      assert(await p.page.getByText('Future camera',{exact:true}).last().isVisible());
      assert.equal(await p.page.getByText('Laptop',{exact:true}).count(),0);
      assert.equal(await disk(p.page),raw);
      pass('Demo-only Self-Plan sample remains read-only through reload, keyboard save and explicit exit; real plan bytes and recovery untouched');
    } finally { await p.close(); }
  }
  assert.deepEqual(errors, []);
  console.log(`Self-Plan: ${scenarios} production scenario groups passed; no page, console, CSP or outbound errors.`);
} finally { await browser.close(); server.httpServer?.close(); }
