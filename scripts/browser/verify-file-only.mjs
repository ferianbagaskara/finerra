import { reloadAndOpenFile } from './browser-file-helpers.mjs';
import { openSavedRecovery } from './browser-file-helpers.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const url = server.resolvedUrls.local[0];
const executablePath = [
  process.env.CHROMIUM_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
]
  .filter(Boolean)
  .find(existsSync);
const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : {}),
  headless: true,
});
const errors = [];
const checks = [];
const mark = (s) => {
  checks.push(s);
  console.log('[PASS]', s);
};
const fixture = {
  schemaVersion: 1,
  meta: {
    revision: 3,
    updatedAt: '2026-12-28T12:00:00Z',
    currency: 'IDR',
    custom: 'preserved',
  },
  accounts: [{ id: 'cash', name: 'Recovery account', tier: 'full_liquid' }],
  snapshots: [{ id: 's', accountId: 'cash', date: '2026-12-28', balance: 100 }],
  selfDebtItems: [],
};
async function setup({ supported = true, width = 1440, theme = 'light' } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: width === 320 ? 568 : 900 },
    serviceWorkers: 'block',
  });
  await context.addInitScript(
    ({ supported, theme }) => {
      localStorage.setItem('finerra-lang', 'en');
      localStorage.setItem('finerra-theme', theme);
      window.__permission = 'granted';
      window.__fail = false;
      window.__writes = 0;
      const proto = FileSystemFileHandle.prototype;
      const original = proto.createWritable;
      window.__nativeCreateWritable = original;
      proto.queryPermission = async () => window.__permission;
      proto.requestPermission = async () => window.__permission;
      proto.createWritable = async function (...args) {
        if (window.__fail) throw new Error('Synthetic disk failure');
        const writer = await original.apply(this, args);
        const close = writer.close.bind(writer);
        writer.close = async () => {
          await close();
          window.__writes++;
        };
        return writer;
      };
      window.__chosen = 'active.json';
      window.__saveTarget = 'recovered.json';
      window.showOpenFilePicker = supported
        ? async () => [
            (await navigator.storage.getDirectory()).getFileHandle
              ? await (
                  await navigator.storage.getDirectory()
                ).getFileHandle(window.__chosen, { create: true })
              : null,
          ]
        : undefined;
      window.showSaveFilePicker = supported
        ? async () =>
            await (
              await navigator.storage.getDirectory()
            ).getFileHandle(window.__saveTarget, { create: true })
        : undefined;
    },
    { supported, theme },
  );
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  page.on('request', (r) => {
    if (
      !r.url().startsWith(url.split('/finerra/')[0]) &&
      !r.url().startsWith('blob:') &&
      !r.url().startsWith('data:')
    )
      errors.push(r.url());
  });
  await page.goto(url);
  await page.getByRole('button', { name: 'Try demo', exact: true }).waitFor();
  return { page, context };
}
async function disk(page, name, content) {
  return page.evaluate(
    async ({ name, content }) => {
      const h = await (
        await navigator.storage.getDirectory()
      ).getFileHandle(name, { create: true });
      if (content !== undefined) {
        const w = await window.__nativeCreateWritable.call(h);
        await w.write(content);
        await w.close();
      }
      return (await h.getFile()).text();
    },
    { name, content },
  );
}
async function kv(page, key, value) {
  return page.evaluate(
    ({ key, value }) =>
      new Promise((resolve, reject) => {
        const r = indexedDB.open('finerra-local-db');
        r.onsuccess = () => {
          const db = r.result,
            tx = db.transaction(
              'finerra-kv',
              value === undefined ? 'readonly' : 'readwrite',
            ),
            s = tx.objectStore('finerra-kv');
          const op = value === undefined ? s.get(key) : s.put(value, key);
          tx.oncomplete = () => {
            db.close();
            resolve(op.result);
          };
          tx.onerror = () => reject(tx.error);
        };
        r.onerror = () => reject(r.error);
      }),
    { key, value },
  );
}
const open = async (p) => {
  await p
    .getByRole('button', { name: 'Open existing file', exact: true })
    .click();
  await p.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
};
try {
  for (const width of [320, 390, 768, 1024, 1440])
    for (const theme of ['light', 'dark']) {
      const { page, context } = await setup({ supported: false, width, theme });
      assert(
        await page
          .getByRole('button', { name: 'Create new file', exact: true })
          .isDisabled(),
      );
      assert(
        await page
          .getByRole('button', { name: 'Open existing file', exact: true })
          .isDisabled(),
      );
      assert.equal(await page.locator('input[type=file]').count(), 0);
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await page.getByRole('button', { name: 'Try demo', exact: true }).click();
      await page
        .getByRole('heading', { name: 'Read-only demo', exact: true })
        .waitFor();
      await page.keyboard.press('Control+s');
      assert.equal(await page.evaluate(() => window.__writes), 0);
      assert.equal(
        await page
          .getByRole('button', { name: 'Update balances', exact: true })
          .count(),
        0,
      );
      await context.close();
    }
  mark(
    'unsupported-10-viewports-themes-read-only-demo-and-no-edit-import-shortcut',
  );
  const { page, context } = await setup();
  await disk(page, 'active.json', JSON.stringify(fixture, null, 2));
  await open(page);
  assert.equal(await page.evaluate(() => window.__writes), 0);
  await page
    .getByRole('button', { name: 'Open settings', exact: true })
    .click();
  await page.locator('#settings-currency-select').selectOption('USD');
  await page.waitForFunction(
    () => document.querySelector('#settings-currency-select')?.value === 'USD',
  );
  await page.keyboard.press('Escape');
  assert.equal(
    JSON.parse(await disk(page, 'active.json')).meta.currency,
    'USD',
  );
  assert.equal(await kv(page, 'finerra:fallback-working-copy:v1'), undefined);
  await reloadAndOpenFile(page);
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.__writes), 0);
  mark(
    'native-like-persistable-file-handle-direct-edit-readback-and-reload-zero-writes',
  );
  // Permission is lost after a successful file read. The attempted edit becomes recovery, never a normal browser document.
  await page.evaluate(() => (window.__permission = 'denied'));
  await page
    .getByRole('button', { name: 'Open settings', exact: true })
    .click();
  await page.locator('#settings-currency-select').selectOption('EUR');
  await page
    .getByRole('heading', { name: 'Recovery copy', exact: true })
    .waitFor();
  assert.equal(
    JSON.parse(await disk(page, 'active.json')).meta.currency,
    'USD',
  );
  assert.equal(await page.locator('#settings-currency-select').count(), 0);
  const rescue = await kv(page, 'finerra:fallback-working-copy:v1');
  assert.equal(rescue.data.meta.currency, 'EUR');
  const download = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download recovery JSON', exact: true })
    .click();
  await download;
  assert.deepEqual(await kv(page, 'finerra:fallback-working-copy:v1'), rescue);
  assert.equal(
    await page.getByRole('button', { name: /File status/ }).count(),
    0,
  );
  mark(
    'permission-loss-blocks-editing-retains-attempt-and-download-does-not-clear-or-claim-saved',
  );
  await page.evaluate(() => (window.__permission = 'granted'));
  await page
    .getByRole('button', { name: 'Save recovery to new file', exact: true })
    .click();
  await openSavedRecovery(page);
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  assert.equal(
    JSON.parse(await disk(page, 'recovered.json')).meta.currency,
    'EUR',
  );
  assert.equal(
    JSON.parse(await disk(page, 'active.json')).meta.currency,
    'USD',
  );
  assert.equal(await kv(page, 'finerra:fallback-working-copy:v1'), undefined);
  assert.deepEqual(await kv(page, 'finerra:recovery-archive:v1'), [rescue]);
  mark(
    'recovery-save-as-verified-new-file-retains-original-file-and-raw-rescue-archive',
  );
  await context.close();
  // Actual old envelope shape: clean drafts still require recovery, not auto-edit.
  for (const isDirty of [false, true]) {
    const { page, context } = await setup({ width: 320 });
    const record = {
      data: fixture,
      fileName: 'old.json',
      isDirty,
      lastSavedAt: '2026-12-28T12:00:00Z',
    };
    await kv(page, 'finerra:fallback-working-copy:v1', record);
    await kv(page, 'finerra:previous-working-copy:v1', {
      record,
      savedAt: 'old',
      reason: 'old',
    });
    await reloadAndOpenFile(page);
    await page
      .getByRole('heading', { name: 'Recovery copy', exact: true })
      .waitFor();
    assert.equal(
      await page
        .getByRole('heading', { name: 'Overview', exact: true })
        .count(),
      0,
    );
    await page
      .getByRole('button', { name: 'Save recovery to new file', exact: true })
      .click();
    await openSavedRecovery(page);
    await page
      .getByRole('heading', { name: 'Overview', exact: true })
      .waitFor();
    assert.deepEqual(JSON.parse(await disk(page, 'recovered.json')), fixture);
    assert.deepEqual(await kv(page, 'finerra:recovery-archive:v1'), [record]);
    assert.deepEqual(
      (await kv(page, 'finerra:previous-working-copy:v1')).record,
      record,
    );
    await context.close();
  }
  mark(
    'legacy-clean-and-dirty-no-raw-version-upgrades-preserve-original-and-previous-records',
  );
  const fail = await setup();
  await disk(fail.page, 'active.json', JSON.stringify(fixture));
  await open(fail.page);
  await fail.page.evaluate(() => (window.__fail = true));
  await fail.page
    .getByRole('button', { name: 'Open settings', exact: true })
    .click();
  await fail.page.locator('#settings-currency-select').selectOption('SGD');
  await fail.page
    .getByRole('heading', { name: 'Recovery copy', exact: true })
    .waitFor();
  await reloadAndOpenFile(fail.page);
  await fail.page
    .getByRole('heading', { name: 'Recovery copy', exact: true })
    .waitFor();
  assert.equal(
    await fail.page
      .getByRole('button', { name: 'Retry disk save', exact: true })
      .count(),
    0,
    'A lost raw disk baseline must not be retried after reload',
  );
  await disk(
    fail.page,
    'recovered.json',
    JSON.stringify({ ...fixture, meta: { ...fixture.meta, revision: 99 } }),
  );
  await fail.page
    .getByRole('button', { name: 'Save recovery to new file', exact: true })
    .click();
  await fail.page.getByRole('alert').first().waitFor();
  assert.equal(
    JSON.parse(await disk(fail.page, 'recovered.json')).meta.revision,
    99,
  );
  assert.equal(
    (await kv(fail.page, 'finerra:fallback-working-copy:v1')).data.meta
      .currency,
    'SGD',
  );
  await fail.context.close();
  mark(
    'failed-save-reload-recovery-no-unknown-baseline-retry-and-no-nonempty-overwrite',
  );
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ checks, errors }, null, 2));
} finally {
  await browser.close();
  server.httpServer?.close();
}
