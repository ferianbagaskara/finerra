import { reloadAndOpenFile } from './browser-file-helpers.mjs';
import { navigateTab } from './browser-file-helpers.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { installFileHarness, openFile, disk, downloadText } from './browser-file-helpers.mjs';

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const url = server.resolvedUrls.local[0].replace(/\x1B\[[0-9;]*m/g, '');
const executablePath = [
  process.env.CHROMIUM_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
]
  .filter(Boolean)
  .find(existsSync);
const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : {}),
  headless: true,
});
const checks = [];
const errors = [];
const mark = (name) => {
  checks.push(name);
  console.log(`[PASS] ${name}`);
};
const fixture = {
  schemaVersion: 1,
  meta: {
    revision: 5,
    updatedAt: '2026-12-28T10:00:00.000Z',
    currency: 'IDR',
    extension: 'keep',
  },
  accounts: [
    {
      id: 'cash',
      name: 'Private cash',
      tier: 'full_liquid',
      createdAt: '2026-01-01',
    },
    {
      id: 'locked',
      name: 'Private deposit',
      tier: 'non_liquid',
      createdAt: '2026-01-01',
      category: 'Deposit',
      maturityDate: '2027-05-01',
    },
  ],
  snapshots: [
    {
      id: 'old-cash',
      accountId: 'cash',
      date: '2026-11-30',
      balance: 100,
      note: 'Private old note',
    },
    {
      id: 'new-cash',
      accountId: 'cash',
      date: '2026-12-15',
      balance: 200,
      note: 'Private current note',
    },
    { id: 'old-locked', accountId: 'locked', date: '2026-11-30', balance: 300 },
  ],
  selfDebtItems: [],
};
async function makePage({
  lang = 'en',
  theme = 'light',
  width = 1440,
  height = 900,
  blockedIdb = false,
  linked = true,
} = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    serviceWorkers: 'block',
  });
  await installFileHarness(context, { supported: linked });
  await context.addInitScript(
    ({ lang, theme, blockedIdb }) => {
      const RealDate = Date;
      class Clock extends RealDate {
        constructor(...args) {
          super(...(args.length ? args : ['2026-12-29T05:00:00Z']));
        }
        static now() {
          return new RealDate('2026-12-29T05:00:00Z').getTime();
        }
      }
      window.Date = Clock;
      localStorage.setItem('finerra-lang', lang);
      localStorage.setItem('finerra-theme', theme);
      if (blockedIdb)
        Object.defineProperty(window, 'indexedDB', { value: undefined });
      window.__idbOpens = 0;
      if (window.indexedDB) {
        const open = indexedDB.open.bind(indexedDB);
        indexedDB.open = (...args) => { window.__idbOpens++; return open(...args); };
      }
      window.__csp = [];
      document.addEventListener('securitypolicyviolation', (event) =>
        window.__csp.push(event.violatedDirective),
      );
    },
    { lang, theme, blockedIdb },
  );
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => {
    if (
      !r.url().startsWith('http://127.0.0.1:') &&
      !r.url().startsWith('blob:') &&
      !r.url().startsWith('data:')
    )
      errors.push(r.url());
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto(url);
  await disk(page, 'private.json', fixture);
  return { page, context };
}
async function openFixture(page, data = fixture) { await openFile(page, data); }
async function dumpDb(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('finerra-local-db');
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('finerra-kv', 'readonly');
          const store = tx.objectStore('finerra-kv');
          const keys = store.getAllKeys();
          const values = store.getAll();
          tx.oncomplete = () => {
            db.close();
            resolve(JSON.stringify([keys.result, values.result]));
          };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      }),
  );
}
async function currentData(page) { return JSON.parse(await disk(page)); }
async function closeToGate(page) {
  await page.getByRole('button', { name: /File status and actions/ }).click();
  await page.getByRole('button', { name: /Close \/ Switch file/ }).click();
  await page.getByRole('button', { name: 'Try demo', exact: true }).waitFor();
}
async function goTab(page, name) { await navigateTab(page, name); }
try {
  // Chart values are readable without hover, share real plotted data, and never leak in privacy mode.
  for (const width of [320, 390, 1440]) for (const theme of ['light', 'dark']) for (const lang of ['en', 'id']) {
    const { page, context } = await makePage({ width, height: width === 320 ? 640 : 900, theme, lang });
    const fileBefore = await disk(page);
    await openFixture(page);
    const summary = page.locator('.chart-data summary').first();
    await summary.waitFor();
    assert.equal(await summary.textContent(), lang === 'en' ? 'View chart values' : 'Lihat nilai grafik');
    assert.equal(await page.locator('.chart-data table').count(), 0, 'closed table does not mount a long history');
    assert.equal(await page.locator('.chart-data p').first().evaluate(e => getComputedStyle(e).fontSize), '14px');
    await summary.focus();
    await page.keyboard.press('Enter');
    const table = page.locator('.chart-data table');
    await table.waitFor();
    assert.equal(await table.locator('tbody tr').count(), 2);
    const values = await table.locator('tbody td').allTextContents();
    assert.deepEqual(values, lang === 'en' ? ['Rp 400.00', 'Rp 500.00'] : ['Rp 400,00', 'Rp 500,00']);
    const region = page.locator('.chart-data [role="region"]');
    await region.focus();
    assert.equal(await region.evaluate(e => getComputedStyle(e).outlineWidth), '2px');
    assert(await summary.evaluate(e => e.getBoundingClientRect().height) >= (width < 960 ? 44 : 40));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal page overflow');
    await page.getByRole('button', { name: lang === 'en' ? 'Hide balances' : 'Sembunyikan saldo', exact: true }).click();
    assert.equal(await page.locator('.chart-data').count(), 0, 'privacy removes text summary, table and region accessible names');
    const ax = await page.locator('main').ariaSnapshot();
    assert(!ax.includes('500.00') && !ax.includes('500,00'));
    await page.getByRole('button', { name: lang === 'en' ? 'Show balances' : 'Tampilkan saldo', exact: true }).click();
    await goTab(page, 'Insights');
    await page.locator('.chart-data').first().waitFor();
    assert.equal(await page.locator('.chart-data').count(), 2, 'no purchase data or invented zero summaries');
    await page.locator('.chart-data summary').first().click();
    await page.locator('.chart-data table').first().waitFor();
    assert.equal(await page.locator('.chart-data table').first().locator('thead th').count(), 5, 'all plotted wealth series available');
    assert.equal(await disk(page), fileBefore, 'reading chart values must not write to the financial file');
    assert.deepEqual(await page.evaluate(() => window.__csp), []);
    await context.close();
  }
  mark('chart-values-exact-keyboard-privacy-12-viewport-theme-language-configurations');
  {
    const { page, context } = await makePage();
    await page.getByRole('button', { name: 'Try demo', exact: true }).click();
    await page.getByText('Sample data only.', { exact: false }).waitFor();
    assert(!await page.locator('main').textContent().then(s => s.includes('all four pages') || s.includes('browser copy')));
    await goTab(page, 'Insights');
    assert.equal(await page.locator('.chart-data').count(), 4);
    for (const summary of await page.locator('.chart-data summary').all()) {
      await summary.click();
      await summary.locator('..').locator('table').waitFor();
    }
    assert.equal(await page.locator('.chart-data table').count(), 4);
    await page.getByRole('button', { name: 'Hide balances', exact: true }).click();
    assert.equal(await page.locator('.chart-data').count(), 0);
    await context.close();
  }
  mark('read-only-demo-and-all-four-insights-chart-alternatives');
  // Full monetary displays may wrap; rendering them must never round stored precision.
  for (const width of [320, 390, 1440]) for (const theme of ['light', 'dark']) {
    const { page, context } = await makePage({ width, height: 640, theme });
    const precise = { ...fixture, accounts: [fixture.accounts[0]], snapshots: [{ ...fixture.snapshots[1], balance: 123456789012.12345 }] };
    await openFixture(page, precise);
    const original = await disk(page);
    const value = page.locator('section[aria-label="Key metrics"] [data-numeric="true"]').first();
    assert.equal(await value.textContent(), 'Rp 123,456,789,012.12');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'full monetary value reflows without horizontal page overflow');
    await page.locator('.chart-data summary').click();
    await page.locator('.chart-data table').waitFor();
    assert.equal(await page.locator('.chart-data td').last().textContent(), 'Rp 123,456,789,012.12');
    assert.equal(JSON.parse(await disk(page)).snapshots[0].balance, 123456789012.12345);
    assert.equal(await disk(page), original, 'reading formatted money preserves exact file bytes');
    await context.close();
  }
  mark('large-monetary-values-wrap-and-preserve-imported-precision');
  // Both untouched and successfully edited linked files stay isolated from preview.
  for (const edited of [false, true]) {
    const { page, context } = await makePage();
    await openFixture(page);
    if (edited) {
      await page
        .getByRole('button', { name: 'Update balances', exact: true })
        .click();
      await page.locator('#bulk-input-cash').fill('201');
      await page
        .getByRole('button', { name: 'Save balances', exact: true })
        .click();
      await page
        .getByRole('heading', { name: 'Update balances', exact: true })
        .waitFor({ state: 'hidden' });
    }
    await closeToGate(page);
    const before = await dumpDb(page);
    const diskBefore = await disk(page);
    const stateBefore = await page.evaluate(() => ({
      reads: window.__fileReads,

      writes: window.__writes,
    }));
    await page.getByRole('button', { name: 'Try demo', exact: true }).click();
    await page
      .getByRole('heading', { name: 'Read-only demo', exact: true })
      .waitFor();
    for (const name of ['Wealth', 'Self-Debt', 'Self-Plan', 'Insights', 'Overview'])
      await goTab(page, name);
    assert.equal(
      await page.getByText('Private cash', { exact: true }).count(),
      0,
    );
    assert.equal(
      await page
        .getByRole('button', {
          name: /File status|Update balances|Add purchase|Reopen as active/,
        })
        .count(),
      0,
    );
    await page.keyboard.press('Control+s');
    await page.keyboard.press('Meta+s');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    assert.deepEqual(
      await page.evaluate(() => ({
        reads: window.__fileReads,

        writes: window.__writes,
      })),
      stateBefore,
    );
    assert.equal(await disk(page), diskBefore);
    assert.equal(await dumpDb(page), before);
    await page.getByRole('button', { name: 'Exit demo', exact: true }).click();
    await page.getByRole('button', { name: 'Open existing file', exact: true }).waitFor();
    assert.equal(await dumpDb(page), before);
    await page.getByRole('button', { name: 'Try demo', exact: true }).click();
    await page
      .getByRole('heading', { name: 'Read-only demo', exact: true })
      .waitFor();
    await reloadAndOpenFile(page);
    await page
      .getByRole('heading', { name: 'Read-only demo', exact: true })
      .waitFor();
    assert.equal(
      await page.evaluate(() => window.__idbOpens),
      0,
      'Demo refresh must not hydrate any financial storage',
    );
    assert.equal(await page.evaluate(() => window.__fileReads), 0);
    assert.equal(await dumpDb(page), before);
    await page.getByRole('button', { name: 'Exit demo', exact: true }).click();
    // A reload discards the live session; exit returns to explicit file selection.
    await page
      .getByRole('heading', { name: /Overview|Open or create|Close or switch file|Your wealth and purchase plans/ })
      .first()
      .waitFor();
    assert.equal(
      await page.evaluate(() => sessionStorage.getItem('finerra-demo-preview')),
      null,
    );
    assert.equal(await dumpDb(page), before);
    assert.equal(await page.evaluate(() => window.__writes), 0);
    await context.close();
    mark(
      `demo-isolation-${edited ? 'edited-file' : 'linked-file'}-refresh-shortcuts-exit`,
    );
  }
  // Both locales/themes and compact screens: preview, real forms, disclosures.
  let configurations = 0;
  for (const lang of ['en', 'id'])
    for (const theme of ['light', 'dark'])
      for (const width of [320, 390, 768, 1024, 1440]) {
        const { page, context } = await makePage({
          lang,
          theme,
          width,
          height: width === 320 ? 568 : 900,
        });
        const welcome = page.locator('main section').first();
        await welcome.waitFor();
        // Welcome may scroll vertically on small screens. Every primary control
        // must actually be reachable, including below-fold ones.
        for (const control of await welcome.locator('button:visible,select:visible').all()) {
          await control.scrollIntoViewIfNeeded();
          const rect = await control.boundingBox();
          assert(rect && rect.x >= 0 && rect.x+rect.width <= width+1 &&
            rect.y >= -1 && rect.y+rect.height <= page.viewportSize().height+1,
            `Welcome control clipped at ${lang}/${theme}/${width}: ${JSON.stringify(rect)}`);
        }
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        await page
          .getByRole('button', {
            name: lang === 'en' ? 'Try demo' : 'Coba demo',
            exact: true,
          })
          .click();
        await page
          .getByRole('heading', {
            name: lang === 'en' ? 'Read-only demo' : 'Demo hanya-baca',
            exact: true,
          })
          .waitFor();
        assert.equal(
          await page.evaluate(() => document.activeElement?.tagName),
          'H2',
        );
        for (const name of ['Overview', 'Wealth', 'Self-Debt', 'Self-Plan', 'Insights']) {
          await goTab(page, name);
          assert(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth + 1,
            ),
            `${lang}/${theme}/${width}/${name} overflow`,
          );
        }
        await page
          .getByRole('button', {
            name: lang === 'en' ? 'Exit demo' : 'Keluar demo',
            exact: true,
          })
          .click();
        await openFixture(page);
        await goTab(page, 'Wealth');
        const original = await disk(page);
        const opener = page.getByRole('button', { name: 'Private deposit', exact: true });
        await opener.click();
        const optional = page
          .locator('details')
          .filter({ has: page.locator('#account-category') });
        assert.equal(await optional.getAttribute('open'), '');
        await optional.locator('summary').click();
        assert.equal(await optional.getAttribute('open'), null);
        await optional.locator('summary').click();
        assert.equal(
          await page.locator('#account-maturity').inputValue(),
          '2027-05-01',
        );
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        );
        const dialog = page.getByRole('dialog');
        const history = dialog.locator('details > summary').filter({hasText:lang==='en'?'Balance history':'Riwayat saldo'});
        await history.click();
        const edit = dialog.getByRole('button',{name:lang==='en'?/^Edit snapshot from /:/^Ubah catatan tanggal /});
        await edit.scrollIntoViewIfNeeded();await edit.focus();await page.keyboard.press('Enter');
        const inline = dialog.getByRole('textbox',{name:lang==='en'?'Edit snapshot balance':'Ubah saldo catatan'});
        await inline.waitFor();await inline.scrollIntoViewIfNeeded();await inline.focus();
        const inputBox = await inline.boundingBox(), dialogBox=await dialog.boundingBox();
        assert(inputBox&&dialogBox&&inputBox.x>=dialogBox.x&&inputBox.x+inputBox.width<=dialogBox.x+dialogBox.width+1,'Inline balance field clipped horizontally');
        await page.keyboard.press('Tab');
        assert(await dialog.evaluate(e=>e.contains(document.activeElement)),'Inline keyboard focus remains inside dialog');
        const row=inline.locator('xpath=ancestor::li');
        await row.getByRole('button',{name:lang==='en'?'Cancel':'Batal',exact:true}).click();
        await inline.waitFor({state:'hidden'});
        await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
        await opener.and(page.locator(':focus')).waitFor();
        const bulkOpener = page.getByRole('button',{name:lang==='en'?'Update balances':'Perbarui saldo',exact:true});
        await page
          .getByRole('button', {
            name: lang === 'en' ? 'Update balances' : 'Perbarui saldo',
            exact: true,
          })
          .click();
        const save = page.getByRole('button', {
          name: lang === 'en' ? 'Save balances' : 'Simpan saldo',
          exact: true,
        });
        await save.waitFor();
        assert(await save.isDisabled());
        const box = await save.boundingBox();
        assert(
          box &&
            box.y >= 0 &&
            box.y + box.height <= (width === 320 ? 568 : 900),
          'Save reachable in compact drawer',
        );
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        );
        if (
          lang === 'en' &&
          theme === 'dark' &&
          width === 390 &&
          process.env.UX_SCREENSHOT_DIR
        )
          await page.screenshot({
            path: `${process.env.UX_SCREENSHOT_DIR}/finerra-ux-mobile.png`,
            fullPage: true,
          });
        await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
        await bulkOpener.and(page.locator(':focus')).waitFor();
        await goTab(page,'Self-Debt');
        const addPurchase=page.getByRole('button',{name:lang==='en'?'Add purchase':'Tambah barang',exact:true}).first();
        await addPurchase.click();await dialog.waitFor();
        const purchaseBox=await dialog.boundingBox();
        assert(purchaseBox&&purchaseBox.x>=0&&purchaseBox.y>=0&&purchaseBox.x+purchaseBox.width<=width+1&&purchaseBox.y+purchaseBox.height<=page.viewportSize().height+1,'Purchase dialog fits viewport');
        await page.keyboard.press('Tab');assert(await dialog.evaluate(e=>e.contains(document.activeElement)));
        await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await addPurchase.and(page.locator(':focus')).waitFor();
        assert.equal(await disk(page),original,'Navigating and canceling every editor must not write');
        assert.equal(await page.evaluate(()=>window.__writes),0);
        assert.deepEqual(await page.evaluate(() => window.__csp), []);
        await context.close();
        configurations++;
        console.log(`[CONFIG] ${lang}/${theme}/${width}`);
      }
  mark(`responsive-${configurations}-locale-theme-screen-configurations`);
  const { page, context } = await makePage();
  await openFixture(page);
  await page
    .getByText('Latest balance recorded: Dec 15, 2026', { exact: true })
    .waitFor();
  await page
    .getByText('1 of 2 accounts recorded this month', { exact: true })
    .waitFor();
  await page
    .getByRole('button', { name: 'Update balances', exact: true })
    .click();
  const save = page.getByRole('button', { name: 'Save balances', exact: true });
  assert(await save.isDisabled());
  assert.equal(await page.getByRole('dialog').getByRole('checkbox').count(), 0);
  await page.locator('#bulk-input-cash').fill('200.00');
  await page.getByText('0 balances changed', { exact: true }).waitFor();
  assert(await save.isDisabled());
  await page.locator('#bulk-note-locked').fill('Review note');
  assert(await save.isDisabled(), 'A note alone cannot create a balance snapshot');
  await page.locator('#bulk-input-locked').fill('301');
  await save.click();
  await page.getByRole('heading', { name: 'Update balances', exact: true }).waitFor({ state: 'hidden' });
  let data = await currentData(page);
  assert.equal(data.snapshots.filter((s) => s.accountId === 'cash').length, 2);
  const recorded = data.snapshots.find((s) => s.accountId === 'locked' && s.date === '2026-12-29');
  assert.equal(recorded.balance, 301);
  assert.equal(recorded.note, 'Review note');
  mark('bulk-changes-only-payload-count-projection-and-note-requires-new-balance');
  await page
    .getByRole('button', { name: 'Update balances', exact: true })
    .click();
  await page.locator('#bulk-snapshot-date').fill('2026-11-30');
  assert.equal(await page.locator('#bulk-input-cash').inputValue(), '100');
  await page.locator('#bulk-note-cash').fill('Correct old note');
  await page.locator('#bulk-snapshot-date').fill('2026-12-29');
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click();
  assert.equal(
    await page.locator('#bulk-note-cash').inputValue(),
    'Correct old note',
  );
  assert.equal(
    await page.locator('#bulk-snapshot-date').inputValue(),
    '2026-11-30',
  );
  await save.click();
  await page
    .getByRole('heading', { name: 'Update balances', exact: true })
    .waitFor({ state: 'hidden' });
  data = await currentData(page);
  assert.equal(data.snapshots.find((s) => s.id === 'old-cash').balance, 100);
  assert.equal(
    data.snapshots.find((s) => s.id === 'old-cash').note,
    'Correct old note',
  );
  assert.equal(data.snapshots.find((s) => s.id === 'new-cash').balance, 200);
  mark(
    'historical-note-only-preserves-old-and-current-balances-date-change-confirmation',
  );
  // Existing atomic stale-tab guard still wins against a stale open form.
  const other = await context.newPage();
  await other.goto(url);
  await other.getByRole('button', { name: 'Open existing file', exact: true }).click();
  await other.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  await page
    .getByRole('button', { name: 'Update balances', exact: true })
    .click();
  await page.locator('#bulk-input-cash').fill('999');
  await other
    .getByRole('button', { name: 'Update balances', exact: true })
    .click();
  await other.locator('#bulk-input-cash').fill('350');
  await other
    .getByRole('button', { name: 'Save balances', exact: true })
    .click();
  await other
    .getByRole('heading', { name: 'Update balances', exact: true })
    .waitFor({ state: 'hidden' });
  const latest = JSON.stringify(await currentData(other));
  await save.click();
  await page
    .getByRole('heading', { name: 'Recovery copy', exact: true })
    .waitFor();
  assert.equal(JSON.stringify(await currentData(other)), latest);
  await context.close();
  mark('stale-other-tab-save-cannot-overwrite-newer-copy');
  const sameTab = await makePage();
  await openFixture(sameTab.page);
  await sameTab.page
    .getByRole('button', { name: 'Update balances', exact: true })
    .click();
  await sameTab.page.locator('#bulk-input-cash').fill('777');
  await sameTab.page
    .getByRole('button', { name: 'Add new account', exact: true })
    .click();
  await sameTab.page.locator('#account-name').fill('New account');
  await sameTab.page
    .getByRole('button', { name: 'Add account', exact: true })
    .click();
  await sameTab.page
    .getByText(
      'Your data changed while this form was open. Close and reopen it before saving.',
      { exact: true },
    )
    .waitFor();
  assert(
    await sameTab.page
      .getByRole('button', { name: 'Save balances', exact: true })
      .isDisabled(),
  );
  assert.equal(
    (await currentData(sameTab.page)).snapshots.find(
      (entry) => entry.id === 'new-cash',
    ).balance,
    200,
  );
  await sameTab.context.close();
  mark('same-tab-mutation-blocks-stale-balance-form');
  // Failed file write plus unavailable recovery storage never permits browser editing.
  const volatile = await makePage({ blockedIdb: true });
  await openFixture(volatile.page);
  await volatile.page.evaluate(() => { window.__fileTest.failWrite = true; });
  const originalDisk = await disk(volatile.page);
  await volatile.page.getByRole('button', { name: 'Update balances', exact: true }).click();
  await volatile.page.locator('#bulk-input-cash').fill('260');
  await volatile.page.getByRole('button', { name: 'Save balances', exact: true }).click();
  await volatile.page.getByRole('heading', { name: 'Recovery copy', exact: true }).waitFor();
  assert.equal(await volatile.page.getByRole('button', { name: 'Try demo', exact: true }).count(), 0);
  assert(await volatile.page.evaluate(() => {
    const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented;
  }));
  assert.equal(await volatile.page.getByRole('button', { name: 'Update balances', exact: true }).count(), 0);
  assert.equal(await volatile.page.getByRole('button', { name: /Continue with this file|Resume current file/ }).count(), 0);
  const recovered = await downloadText(volatile.page, volatile.page.getByRole('button', { name: 'Download recovery JSON', exact: true }));
  assert(JSON.parse(recovered).snapshots.some(s => s.accountId === 'cash' && s.balance === 260));
  assert.equal(await disk(volatile.page), originalDisk);
  assert.equal(await volatile.page.getByRole('button', { name: 'Try demo', exact: true }).count(), 0);
  await volatile.page.getByRole('heading', { name: 'Recovery copy', exact: true }).waitFor();
  assert.equal(await volatile.page.getByRole('button', { name: /File status.*Saved/ }).count(), 0);
  await volatile.context.close();
  mark('volatile-failed-file-save-blocks-editing-demo-unload-and-download-never-claims-saved');
  const unsupported = await makePage({ linked: false });
  assert(await unsupported.page.getByRole('button', { name: 'Open existing file', exact: true }).isDisabled());
  assert(await unsupported.page.getByRole('button', { name: 'Create new file', exact: true }).isDisabled());
  assert.equal(await unsupported.page.locator('input[type=file]').count(), 0);
  await unsupported.page.getByRole('button', { name: 'Try demo', exact: true }).click();
  await unsupported.page.getByRole('heading', { name: 'Read-only demo', exact: true }).waitFor();
  assert.equal(await unsupported.page.getByRole('button', { name: 'Update balances', exact: true }).count(), 0);
  await unsupported.context.close();
  mark('unsupported-browser-has-demo-without-browser-edit-fallback');
  const empty = await makePage();
  await openFixture(empty.page, { ...fixture, accounts: [], snapshots: [] });
  await empty.page
    .getByText('No balances recorded yet', { exact: true })
    .waitFor();
  await empty.page
    .getByText('Not enough earlier balance history to compare', { exact: true })
    .waitFor();
  await empty.context.close();
  mark('empty-overview-does-not-invent-recency-or-growth');
  const money = await makePage();
  await openFixture(money.page);
  await money.page
    .getByRole('button', { name: 'Open settings', exact: true })
    .click();
  await money.page.locator('#settings-currency-select').selectOption('USD');
  await money.page.waitForFunction(
    () => document.querySelector('#settings-currency-select')?.value === 'USD',
  );
  await money.page.keyboard.press('Escape');
  const moneyData = await currentData(money.page);
  assert.equal(moneyData.meta.currency, 'USD');
  assert.deepEqual(moneyData.snapshots, fixture.snapshots);
  await money.context.close();
  mark('currency-label-changes-without-converting-amounts');
  const blocked = await makePage();
  await blocked.page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'finerra-demo-preview') throw new Error('blocked');
      return original.call(this, key, value);
    };
  });
  await blocked.page
    .getByRole('button', { name: 'Try demo', exact: true })
    .click();
  await blocked.page
    .getByRole('alert')
    .filter({ hasText: /cannot keep this preview separate/ })
    .waitFor();
  assert.equal(
    await blocked.page
      .getByRole('heading', { name: 'Read-only demo', exact: true })
      .count(),
    0,
  );
  assert.equal(await blocked.page.locator('main button').count(), 3);
  assert.equal(await blocked.page.getByRole('button', { name: /Download example data/ }).count(), 0);
  await blocked.context.close();
  mark('blocked-demo-marker-retains-three-action-welcome-with-honest-error');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ checks, configurations, errors }, null, 2));
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close().catch(() => {});
  server.httpServer.closeAllConnections?.();
  server.httpServer.close();
}
