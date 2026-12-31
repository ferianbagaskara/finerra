import { reloadAndOpenFile } from './browser-file-helpers.mjs';
import { openSavedRecovery } from './browser-file-helpers.mjs';
// Optional exact previous-build upgrade check. Supply FINERRA_PREVIOUS_DIST from
// the previous public-main build; no network fetch or production user data.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import {
  installFileHarness,
  disk,
  kv,
  downloadText,
} from './browser-file-helpers.mjs';
const old = process.env.FINERRA_PREVIOUS_DIST;
if (!old)
  throw new Error(
    'Set FINERRA_PREVIOUS_DIST to the built previous public main.',
  );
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
const context = await browser.newContext({ serviceWorkers: 'block' });
await installFileHarness(context);
const page = await context.newPage();
page.on('dialog', (d) => d.accept());
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
let served = old;
await context.route(url + '**', async (route) => {
  const parsed = new URL(route.request().url());
  let relative = decodeURIComponent(parsed.pathname).replace(
    /^\/finerra\//,
    '',
  );
  if (!relative || relative.endsWith('/')) relative += 'index.html';
  const file = path.resolve(served, relative);
  if (!file.startsWith(path.resolve(served) + path.sep)) {
    await route.abort();
    return;
  }
  const mime =
    {
      '.html': 'text/html',
      '.js': 'text/javascript',
      '.css': 'text/css',
      '.json': 'application/json',
      '.svg': 'image/svg+xml',
      '.woff2': 'font/woff2',
      '.webmanifest': 'application/manifest+json',
      '.png': 'image/png',
    }[path.extname(file)] ?? 'application/octet-stream';
  try {
    await route.fulfill({
      status: 200,
      body: await readFile(file),
      contentType: mime,
    });
  } catch {
    await route.fulfill({ status: 404, body: 'Not found' });
  }
});
try {
  await page.goto(url);
  const original = {
    schemaVersion: 1,
    meta: {
      revision: 7,
      updatedAt: '2026-12-28T12:00:00Z',
      currency: 'IDR',
      extension: { keep: true },
    },
    accounts: [
      { id: 'legacy', name: 'Actual old-build account', tier: 'full_liquid' },
    ],
    snapshots: [
      { id: 's', accountId: 'legacy', date: '2026-12-28', balance: 123 },
    ],
    selfDebtItems: [],
  };
  await page.locator('input[type=file]').setInputFiles({
    name: 'old-build.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(original)),
  });
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  await page
    .getByRole('button', { name: 'Open settings', exact: true })
    .click();
  await page.locator('#settings-currency-select').selectOption('USD');
  await page.waitForFunction(
    () => document.querySelector('#settings-currency-select')?.value === 'USD',
  );
  const record = await kv(page, 'finerra:fallback-working-copy:v1');
  const previous = await kv(page, 'finerra:previous-working-copy:v1');
  assert.equal(record.data.meta.currency, 'USD');
  assert(previous);
  served = path.resolve('dist');
  await reloadAndOpenFile(page);
  await page
    .getByRole('heading', { name: 'Recovery copy', exact: true })
    .waitFor();
  assert.deepEqual(await kv(page, 'finerra:fallback-working-copy:v1'), record);
  assert.deepEqual(
    await kv(page, 'finerra:previous-working-copy:v1'),
    previous,
  );
  assert.equal(
    await downloadText(
      page,
      page.getByRole('button', { name: 'Download recovery JSON', exact: true }),
    ),
    record.rawText,
  );
  await page
    .getByRole('button', { name: 'Save recovery to new file', exact: true })
    .click();
  await openSavedRecovery(page);
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  assert.deepEqual(JSON.parse(await disk(page, 'recovered.json')), record.data);
  assert.deepEqual(await kv(page, 'finerra:recovery-archive:v1'), [record]);
  assert.deepEqual(
    await kv(page, 'finerra:previous-working-copy:v1'),
    previous,
  );
  assert.deepEqual(errors, []);
  console.log(
    '[PASS] Actual previous build import/edit -> same-origin new build recovery -> exact raw download -> verified file, original/previous retained, zero page errors.',
  );
} finally {
  await context.close();
  await browser.close();
  server.httpServer?.close();
}
