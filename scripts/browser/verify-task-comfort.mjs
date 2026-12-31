import { reloadAndOpenFile } from './browser-file-helpers.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { installFileHarness, openFile, navigateTab, disk } from './browser-file-helpers.mjs';

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const url = server.resolvedUrls.local[0].replace(/\x1B\[[0-9;]*m/g, '');
const executablePath = [process.env.CHROMIUM_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean).find(existsSync);
const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
const errors = [];
const name = 'finance-household-december-2026-long-file-name.json';
const fixture = {
  schemaVersion: 1, meta: { revision: 4, updatedAt: '2026-12-29T10:00:00Z', currency: 'IDR' },
  accounts: [{ id: 'cash', name: 'SyntheticLongHouseholdSavingsAccountWithoutSpaces', tier: 'full_liquid', createdAt: '2026-01-01' }, { id: 'other', name: 'A shorter account', tier: 'full_liquid', createdAt: '2026-01-01' }],
  snapshots: [{ id: 'old', accountId: 'cash', date: '2026-11-30', balance: 40000000000000.02 }, { id: 'new', accountId: 'cash', date: '2026-12-29', balance: 98765432109876.25 }, { id: 'other-balance', accountId: 'other', date: '2026-12-28', balance: 12.34567 }],
  selfDebtItems: [],
};
async function make(width, lang, theme, forcedColors = 'none', font = 16) {
  const context = await browser.newContext({ viewport: { width, height: width < 400 ? 480 : width === 640 ? 450 : 900 }, serviceWorkers: 'block', forcedColors, hasTouch: width < 960 });
  await installFileHarness(context);
  await context.addInitScript(({ lang, theme }) => {
    localStorage.setItem('finerra-lang', lang);
    localStorage.setItem('finerra-theme', theme);
    const RealDate = Date;
    class Clock extends RealDate {
      constructor(...args) { super(...(args.length ? args : ['2026-12-29T05:00:00Z'])); }
      static now() { return new RealDate('2026-12-29T05:00:00Z').getTime(); }
    }
    window.Date = Clock;
    window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective));
  }, { lang, theme });
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  const cdp = await context.newCDPSession(page); await cdp.send('Page.setFontSizes', { fontSizes: { standard: font, fixed: font } });
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', r => { if (!r.url().startsWith('http://127.0.0.1:') && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) errors.push(r.url()); });
  await page.goto(url);
  return { page, context };
}
async function visiblePrimary(page, label, mobile) {
  const b = page.getByRole('button', { name: label, exact: true });
  assert.equal(await b.count(), 1, 'one visible primary route action');
  assert.equal((await b.innerText()).trim(), label, 'not an unlabeled icon');
  const rect = await b.boundingBox(); assert(rect && rect.height >= (mobile ? 44 : 40));
  assert(rect.x >= 0 && rect.x + rect.width <= page.viewportSize().width + 1 && rect.y >= 0 && rect.y + rect.height <= page.viewportSize().height, 'first-screen task is reachable');
  return b;
}
async function noOverflow(page) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'whole page does not overflow');
}
try {
  for (const [width, lang, theme, font] of [[320,'en','light',16],[320,'en','dark',16],[320,'id','light',16],[320,'id','dark',16],[390,'en','light',16],[390,'id','dark',16],[640,'en','dark',32],[1440,'en','light',16],[1440,'id','dark',16]]) {
    const mobile = width < 960, { page, context } = await make(width, lang, theme, 'none', font);
    try {
      await openFile(page, fixture, name); const raw = await disk(page, name);
      const label = lang === 'en' ? 'Update balances' : 'Perbarui saldo';
      const update = await visiblePrimary(page, label, mobile);
      assert.equal(await update.evaluate(e => !!e.closest('main')), mobile);
      await update.click(); const dialog = page.getByRole('dialog'); await dialog.waitFor();
      await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' }); await update.and(page.locator(':focus')).waitFor();
      await noOverflow(page);
      const longAmount = lang === 'en' ? 'Rp 98,765,432,109,876.25' : 'Rp 98.765.432.109.876,25';
      assert(await page.getByText(longAmount, { exact: true }).count() > 0, 'lossless high-value display');
      assert(await page.locator('main section[aria-label]').first().getByText(lang === 'en' ? 'Rp 98,765,432,109,888.60' : 'Rp 98.765.432.109.888,60', {exact:true}).isVisible(), 'existing computed KPI displayed without a second rounded cent');
      const chart = page.locator('.chart-data summary').first(); await chart.click();
      await page.locator('.chart-data table').getByText(lang === 'en' ? 'Rp 40,000,000,000,000.02' : 'Rp 40.000.000.000.000,02', {exact:true}).waitFor();
      await chart.click();
      for (const item of await page.getByText(longAmount, { exact: true }).all()) {
        assert(await item.evaluate(e => { const card = e.closest('section'); return !card || card.scrollWidth <= card.clientWidth + 2; }), 'exact long amount remains within its card');
      }
      await navigateTab(page, 'Wealth');
      const view = page.getByRole('button', { name: lang === 'en' ? 'View accounts' : 'Lihat rekening', exact: true });
      assert(await view.isVisible());
      const add = page.getByRole('button', { name: lang === 'en' ? 'Add account' : 'Tambah rekening', exact: true }).first();
      if (mobile) assert((await add.boundingBox()).y < page.viewportSize().height, 'Add account before scrolling through the summaries');
      await view.click();
      const list = page.getByRole('region', { name: lang === 'en' ? 'Account list by liquidity' : 'Daftar rekening menurut likuiditas' });
      await list.and(page.locator(':focus')).waitFor();
      assert.equal(page.url(), url, 'account jump has no hash');
      const table = list.getByRole('table').first();
      const amount = table.locator('tbody').getByText(longAmount, { exact: true });
      assert(await amount.isVisible(), 'complete original display amount exists in account row');
      if (mobile) {
        assert(await amount.evaluate(e => {
          const wrap = e.closest('table').parentElement, r = wrap.getBoundingClientRect();
          return wrap.scrollWidth <= wrap.clientWidth + 1 && [...e.getClientRects()].every(rect => rect.left >= r.left - 1 && rect.right <= r.right + 1);
        }), 'all exact amount lines lie within visible table; no horizontal pan needed');
        assert.equal(await table.locator('tbody').getByText(lang === 'en' ? /^Updated: / : /^Diperbarui: /).count(), 2, 'visible dates remain alongside each account');
      }
      const rowNames = async () => table.locator('tbody tr').evaluateAll(rows => rows.map(row => row.querySelector('td button').textContent.trim()));
      const originalOrder = await rowNames();
      const labels = lang === 'en' ? ['Account', 'Updated', 'Balance'] : ['Rekening', 'Diperbarui', 'Saldo'];
      for (const field of labels) {
        const sort = table.getByRole('button', {name: new RegExp('^' + field + '(?::|$)')});
        await sort.focus(); await page.keyboard.press('Enter');
        assert.deepEqual(await rowNames(), [fixture.accounts[1].name, fixture.accounts[0].name], 'ascending order for ' + field);
        await page.keyboard.press('Enter');
        assert.deepEqual(await rowNames(), [fixture.accounts[0].name, fixture.accounts[1].name], 'descending order for ' + field);
        await page.keyboard.press('Enter');
        assert.deepEqual(await rowNames(), originalOrder, 'third activation restores order for ' + field);
      }
      const edit = list.getByRole('button', { name: fixture.accounts[0].name, exact: true });
      assert((await edit.boundingBox()).height >= (mobile ? 44 : 40));
      await edit.click(); await dialog.waitFor(); await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' });
      await edit.and(page.locator(':focus')).waitFor(); await noOverflow(page);
      await navigateTab(page, 'Self-Plan');
      assert.equal(await page.evaluate(() => scrollY), 0, 'switching from a scrolled account list starts at the new heading');
      const plan = await visiblePrimary(page, lang === 'en' ? 'Add plan' : 'Tambah rencana', mobile);
      assert(await plan.evaluate(e => !!e.closest('main section')), 'first plan action in its empty-state card');
      await plan.click(); await dialog.waitFor(); await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' }); await plan.and(page.locator(':focus')).waitFor();
      assert.equal(await disk(page, name), raw); assert.equal(await page.evaluate(() => window.__writes), 0); assert.deepEqual(await page.evaluate(() => window.__csp), []);
      console.log(`[PASS] ${width}px/${font}px defaults ${lang}/${theme}: labeled primary, full exact account balance, all sorting, contextual first plan, exact canceled bytes`);
    } finally { await context.close(); }
  }
  for (const width of [320, 1440]) {
    const { page, context } = await make(width, 'en', 'light');
    try {
      const empty = { ...fixture, accounts: [], snapshots: [] };
      await openFile(page, empty, name); const raw = await disk(page, name);
      for (const tab of ['Overview', 'Wealth', 'Insights']) {
        await navigateTab(page, tab);
        assert.equal(await page.getByRole('button', { name: 'Update balances', exact: true }).count(), 0, 'no nonexistent balances to update');
        const first = await visiblePrimary(page, 'Add your first account', width < 960);
        await first.click(); const dialog = page.getByRole('dialog'); await dialog.getByRole('heading', { name: 'Add account', exact: true }).waitFor();
        await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' }); await first.and(page.locator(':focus')).waitFor();
      }
      await page.locator('main').focus(); await page.keyboard.press('u'); await page.getByRole('dialog').getByRole('heading', { name: 'Add account', exact: true }).waitFor();
      await page.keyboard.press('Escape'); assert.equal(await disk(page, name), raw);
      console.log(`[PASS] ${width}px empty account route/shortcut actions are useful, no false Update balances`);
    } finally { await context.close(); }
  }
  {
    const { page, context } = await make(390, 'en', 'dark', 'active');
    try {
      await openFile(page, fixture, name);
      assert(await page.evaluate(() => matchMedia('(forced-colors: active)').matches));
      const selected = page.locator('nav:visible [aria-current="page"]');
      await page.keyboard.press('Tab'); await selected.focus();
      const states = await selected.evaluate(e => { const s = getComputedStyle(e); return { decoration: s.textDecorationLine, border: s.borderTopWidth, outline: s.outlineStyle, outlineWidth: s.outlineWidth }; });
      assert.equal(states.decoration, 'underline'); assert.equal(states.border, '1px'); assert.equal(states.outline, 'solid'); assert.equal(states.outlineWidth, '2px');
      const settings = page.getByRole('button', { name: 'Open settings' });
      await settings.click();
      await page.keyboard.press('u'); await page.keyboard.press('n'); await page.keyboard.press('2');
      assert(await page.getByRole('heading', { name: 'Overview', exact: true }).isVisible()); assert.equal(await page.getByRole('dialog').count(), 0);
      await page.getByText('Keyboard shortcuts', { exact: true }).click();
      const checkbox = page.getByRole('checkbox', { name: 'Enable single-key shortcuts' }); assert(await checkbox.isChecked()); await checkbox.uncheck();
      await page.keyboard.press('Escape'); await page.keyboard.press('2'); await page.keyboard.press('n'); await page.keyboard.press('u');
      assert(await page.getByRole('heading', { name: 'Overview', exact: true }).isVisible()); assert.equal(await page.getByRole('dialog').count(), 0);
      await reloadAndOpenFile(page); await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
      await page.keyboard.press('2'); assert(await page.getByRole('heading', { name: 'Overview', exact: true }).isVisible());
      await settings.click(); await page.getByText('Keyboard shortcuts', { exact: true }).click(); assert(!await checkbox.isChecked()); await checkbox.check();
      await page.keyboard.press('Escape'); await page.keyboard.press('2'); await page.getByRole('heading', { name: 'Wealth', exact: true }).waitFor();
      await page.keyboard.press('Shift+H'); await page.getByRole('button', { name: 'Show balances', exact: true }).waitFor();
      await page.getByRole('button', { name: /File status and actions/ }).click();
      const fileLabel = page.getByText(name, { exact: true });
      assert(await fileLabel.isVisible()); assert(await fileLabel.evaluate(e => getComputedStyle(e).overflowWrap === 'anywhere' && e.scrollWidth <= e.clientWidth + 1));
      assert(await page.getByText('To continue on another device, open the latest transferred or synced JSON. Finerra does not sync files.', { exact: true }).isVisible());
      await page.keyboard.press('Escape'); assert.equal(await page.evaluate(() => window.__writes), 0);
      await noOverflow(page); assert.deepEqual(await page.evaluate(() => window.__csp), []);
      console.log('[PASS] forced-colors current/focus cue; shortcuts off, reload, on; privacy modifier preserved; truthful full-name file handoff');
    } finally { await context.close(); }
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); await new Promise(resolve => server.httpServer.close(resolve)); }
