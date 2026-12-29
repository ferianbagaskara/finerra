import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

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
  linked = false,
} = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    serviceWorkers: 'block',
  });
  await context.addInitScript(
    ({ lang, theme, blockedIdb, linked, fixture }) => {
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
      window.__writes = 0;
      window.__fileReads = 0;
      window.__idbOpens = 0;
      window.__fileContent = JSON.stringify(fixture);
      if (window.indexedDB) {
        const open = indexedDB.open.bind(indexedDB);
        indexedDB.open = (...args) => {
          window.__idbOpens++;
          return open(...args);
        };
      }
      if (linked) {
        const handle = {
          kind: 'file',
          name: 'private.json',
          queryPermission: async () => 'granted',
          requestPermission: async () => 'granted',
          getFile: async () => {
            window.__fileReads++;
            return new File([window.__fileContent], 'private.json', {
              type: 'application/json',
              lastModified: 1700000000000,
            });
          },
          createWritable: async () => {
            let next = '';
            return {
              write: async (value) => {
                next = String(value);
              },
              close: async () => {
                window.__fileContent = next;
                window.__writes++;
              },
              abort: async () => {},
            };
          },
        };
        window.showOpenFilePicker = async () => [handle];
        window.showSaveFilePicker = async () => handle;
      } else {
        window.showOpenFilePicker = undefined;
        window.showSaveFilePicker = undefined;
      }
      window.__csp = [];
      document.addEventListener('securitypolicyviolation', (event) =>
        window.__csp.push(event.violatedDirective),
      );
    },
    { lang, theme, blockedIdb, linked, fixture },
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
  return { page, context };
}
async function importData(page, data = fixture) {
  await page.locator('input[type=file]').setInputFiles({
    name: 'private.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
}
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
async function currentData(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('finerra-local-db');
        req.onsuccess = () => {
          const db = req.result;
          const read = db
            .transaction('finerra-kv')
            .objectStore('finerra-kv')
            .get('finerra:fallback-working-copy:v1');
          read.onsuccess = () => {
            db.close();
            resolve(read.result?.data);
          };
          read.onerror = () => reject(read.error);
        };
        req.onerror = () => reject(req.error);
      }),
  );
}
async function closeToGate(page) {
  await page.getByRole('button', { name: /File status and actions/ }).click();
  await page.getByRole('menuitem', { name: /Close \/ Switch file/ }).click();
  await page.getByRole('button', { name: 'Try demo', exact: true }).waitFor();
}
async function goTab(page, name) {
  await page
    .locator('nav:visible')
    .getByRole('button', { name, exact: true })
    .click();
  await page.getByRole('heading', { name, exact: true }).waitFor();
}
try {
  // Entry point, real browser data, and a linked file are kept outside preview.
  for (const linked of [false, true]) {
    const { page, context } = await makePage({ linked });
    if (linked) {
      await page.getByRole('button', { name: /Open existing file/ }).click();
      await page
        .getByRole('heading', { name: 'Overview', exact: true })
        .waitFor();
    } else await importData(page);
    if (!linked) {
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
    const stateBefore = await page.evaluate(() => ({
      reads: window.__fileReads,
      content: window.__fileContent,
      writes: window.__writes,
    }));
    await page.getByRole('button', { name: 'Try demo', exact: true }).click();
    await page
      .getByRole('heading', { name: 'Read-only demo', exact: true })
      .waitFor();
    for (const name of ['Wealth', 'Self-Debt', 'Insights', 'Overview'])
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
    if (!linked)
      assert(
        await page.evaluate(() => {
          const event = new Event('beforeunload', { cancelable: true });
          window.dispatchEvent(event);
          return event.defaultPrevented;
        }),
        'The real dirty-copy unload guard must remain active in preview',
      );
    await page.keyboard.press('Control+s');
    await page.keyboard.press('Meta+s');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    assert.deepEqual(
      await page.evaluate(() => ({
        reads: window.__fileReads,
        content: window.__fileContent,
        writes: window.__writes,
      })),
      stateBefore,
    );
    assert.equal(await dumpDb(page), before);
    await page.getByRole('button', { name: 'Exit demo', exact: true }).click();
    await page.getByRole('button', { name: /Resume current file/ }).waitFor();
    assert.equal(await dumpDb(page), before);
    await page.getByRole('button', { name: 'Try demo', exact: true }).click();
    await page
      .getByRole('heading', { name: 'Read-only demo', exact: true })
      .waitFor();
    await page.reload();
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
    // A reload discards the in-memory live session; boot may resume the saved copy.
    await page
      .getByRole('heading', { name: /Overview|Open or create/ })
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
      `demo-isolation-${linked ? 'linked-file' : 'browser-copy'}-refresh-shortcuts-exit`,
    );
  }
  // Both locales/themes and compact screens: preview, real forms, disclosures.
  let configurations = 0;
  for (const lang of ['en', 'id'])
    for (const theme of ['light', 'dark'])
      for (const width of [320, 390, 1440]) {
        const { page, context } = await makePage({
          lang,
          theme,
          width,
          height: width === 320 ? 568 : 900,
        });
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
        for (const name of ['Overview', 'Wealth', 'Self-Debt', 'Insights']) {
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
        await importData(page);
        await goTab(page, 'Wealth');
        await page
          .getByRole('button', { name: 'Private deposit', exact: true })
          .click();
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
        await page.keyboard.press('Escape');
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
        assert.deepEqual(await page.evaluate(() => window.__csp), []);
        await context.close();
        configurations++;
        console.log(`[CONFIG] ${lang}/${theme}/${width}`);
      }
  mark(`responsive-${configurations}-locale-theme-screen-configurations`);
  const { page, context } = await makePage();
  await importData(page);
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
  await page.locator('#bulk-input-cash').fill('250');
  await page
    .getByRole('checkbox', { name: 'Include Private cash', exact: true })
    .uncheck();
  assert(await save.isDisabled());
  await page.getByText('1 selected · 0 changed', { exact: true }).waitFor();
  await page.locator('#bulk-note-locked').fill('Review note');
  await save.click();
  await page
    .getByRole('heading', { name: 'Update balances', exact: true })
    .waitFor({ state: 'hidden' });
  let data = await currentData(page);
  assert.equal(data.snapshots.filter((s) => s.accountId === 'cash').length, 2);
  assert.equal(
    data.snapshots.find(
      (s) => s.accountId === 'locked' && s.date === '2026-12-29',
    ).balance,
    300,
  );
  mark('bulk-selection-gates-payload-count-projection-and-note-only-change');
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
    .getByText(/Could not save|could not be saved|failed/i)
    .first()
    .waitFor();
  assert.equal(JSON.stringify(await currentData(other)), latest);
  await context.close();
  mark('stale-other-tab-save-cannot-overwrite-newer-copy');
  const sameTab = await makePage();
  await importData(sameTab.page);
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
  // Storage failure must remain truthful after import and after downloading.
  const volatile = await makePage({ blockedIdb: true });
  await importData(volatile.page);
  await volatile.page
    .getByRole('button', { name: 'Update balances', exact: true })
    .click();
  await volatile.page.locator('#bulk-input-cash').fill('260');
  await volatile.page
    .getByRole('button', { name: 'Save balances', exact: true })
    .click();
  await volatile.page
    .getByRole('heading', { name: 'Update balances', exact: true })
    .waitFor({ state: 'hidden' });
  await closeToGate(volatile.page);
  assert(
    await volatile.page
      .getByRole('button', { name: 'Try demo', exact: true })
      .isDisabled(),
  );
  await volatile.page
    .getByText(
      /Save or download a backup of your current changes before trying the demo/,
    )
    .waitFor();
  assert(
    await volatile.page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  );
  await volatile.page
    .getByRole('button', { name: /Resume current file/ })
    .click();
  mark('volatile-unsaved-copy-blocks-demo-and-retains-unload-protection');

  await volatile.page
    .getByRole('button', {
      name: /File status and actions \(Not saved in browser\)/,
    })
    .waitFor();
  const download = volatile.page.waitForEvent('download');
  await volatile.page.keyboard.press('Control+s');
  await download;
  await volatile.page
    .getByRole('button', {
      name: /File status and actions \(Not saved in browser\)/,
    })
    .waitFor();
  await closeToGate(volatile.page);
  await volatile.page.getByText('Keep this tab open and download a backup. Browser storage could not preserve your changes.', { exact: true }).waitFor();
  assert.equal(await volatile.page.getByText('A browser copy is saved. Download a backup to keep a separate file.', { exact: true }).count(), 0);
  await volatile.context.close();
  mark('volatile-import-backup-and-switch-never-claim-saved-in-browser');
  const empty = await makePage();
  await importData(empty.page, { ...fixture, accounts: [], snapshots: [] });
  await empty.page
    .getByText('No balances recorded yet', { exact: true })
    .waitFor();
  await empty.page
    .getByText('Not enough earlier balance history to compare', { exact: true })
    .waitFor();
  await empty.context.close();
  mark('empty-overview-does-not-invent-recency-or-growth');
  const money = await makePage();
  await importData(money.page);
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
  await blocked.page
    .getByRole('button', { name: /Download example data/ })
    .waitFor();
  await blocked.context.close();
  mark('blocked-demo-marker-retains-download-fallback');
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
