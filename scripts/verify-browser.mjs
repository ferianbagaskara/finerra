import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from 'node:process';
import { URL } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

function resolveChromiumPath() {
  const candidates = [
    env.CHROMIUM_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p));
}

function makeSyntheticData(revision = 1, updatedAt = '2026-12-26T10:00:00.000Z') {
  return {
    schemaVersion: 1,
    meta: {
      revision,
      updatedAt,
      currency: 'IDR',
      customTag: 'synthetic-fixture',
    },
    accounts: [
      { id: 'acc-bca', name: 'BCA Checking', tier: 'full_liquid', category: 'Bank', createdAt: '2026-08-01' },
      { id: 'acc-seabank', name: 'SeaBank Cash', tier: 'full_liquid', category: 'Digital Bank', createdAt: '2026-08-01' },
      { id: 'acc-bibit', name: 'Bibit Money Market', tier: 'semi_liquid', category: 'Mutual Fund', createdAt: '2026-08-01' },
      { id: 'acc-deposit', name: 'Time Deposit 6M', tier: 'non_liquid', category: 'Deposit', maturityDate: '2027-01-10', createdAt: '2026-08-01' },
    ],
    snapshots: [
      { id: 's-1', accountId: 'acc-bca', date: '2026-09-30', balance: 24000000 },
      { id: 's-2', accountId: 'acc-bibit', date: '2026-09-30', balance: 40000000 },
      { id: 's-3', accountId: 'acc-deposit', date: '2026-09-30', balance: 50000000 },
      { id: 's-4', accountId: 'acc-bca', date: '2026-10-31', balance: 26500000 },
      { id: 's-5', accountId: 'acc-seabank', date: '2026-10-31', balance: 8000000 },
      { id: 's-6', accountId: 'acc-bibit', date: '2026-10-31', balance: 41200000 },
      { id: 's-7', accountId: 'acc-bca', date: '2026-11-30', balance: 28000000 },
      { id: 's-8', accountId: 'acc-bibit', date: '2026-11-30', balance: 42500000 },
      { id: 's-9', accountId: 'acc-bca', date: '2026-12-26', balance: 30000000, note: 'Year-end bonus' },
      { id: 's-10', accountId: 'acc-seabank', date: '2026-12-26', balance: 9500000 },
      { id: 's-11', accountId: 'acc-bibit', date: '2026-12-26', balance: 44000000 },
      { id: 's-12', accountId: 'acc-deposit', date: '2026-12-26', balance: 50000000 },
    ],
    selfDebtItems: [
      { id: 'sd-laptop', name: 'Laptop Pro 14', category: 'Work', purchasePrice: 24000000, boughtDate: '2026-06-01', refreshDate: '2028-06-01' },
      { id: 'sd-shoes', name: 'Running Shoes', category: 'Health', purchasePrice: 2400000, boughtDate: '2026-10-01', refreshDate: '2027-10-01' },
      { id: 'sd-old', name: 'Old Keyboard', category: 'Desk', purchasePrice: 1200000, boughtDate: '2025-01-01', refreshDate: '2026-01-01' },
    ],
  };
}

function stripAnsi(str) {
  return str.replace(/\x1B\[[0-9;]*m/g, '');
}

async function seedFallbackRecord(page, record) {
  await page.evaluate(async (rec) => {
    await new Promise((resolve, reject) => {
      const req = indexedDB.open('finerra-local-db');
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('finerra-kv')) {
          req.result.createObjectStore('finerra-kv');
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('finerra-kv', 'readwrite');
        tx.objectStore('finerra-kv').put(rec, 'finerra:fallback-working-copy:v1');
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      };
      req.onerror = () => reject(req.error);
    });
  }, record);
}

async function readFallbackRecord(page) {
  return page.evaluate(async () => {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('finerra-local-db');
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('finerra-kv')) {
          req.result.createObjectStore('finerra-kv');
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('finerra-kv', 'readonly');
        const getReq = tx.objectStore('finerra-kv').get('finerra:fallback-working-copy:v1');
        getReq.onsuccess = () => {
          db.close();
          resolve(getReq.result ?? null);
        };
        getReq.onerror = () => {
          db.close();
          reject(getReq.error);
        };
      };
      req.onerror = () => reject(req.error);
    });
  });
}

async function clearFinerraIdb(page) {
  await page.evaluate(async () => {
    await new Promise((resolve) => {
      const req = indexedDB.open('finerra-local-db');
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('finerra-kv')) {
          req.result.createObjectStore('finerra-kv');
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('finerra-kv', 'readwrite');
        tx.objectStore('finerra-kv').clear();
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
      };
      req.onerror = () => resolve();
    });
  });
}

async function setTheme(page, target) {
  const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
  if ((target === 'dark') === isDark) return;
  const settingsBtn = page.getByRole('button', { name: /Open settings/i });
  await settingsBtn.click();
  await page.getByRole('button', { name: target === 'dark' ? 'Dark' : 'Light', exact: true }).click();
  await page.keyboard.press('Escape');
}

const executablePath = resolveChromiumPath();
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const rawUrl = server.resolvedUrls.local[0];
const url = stripAnsi(rawUrl);
assert(url.endsWith('/finerra/'), `Expected /finerra/ preview URL, got ${url}`);

const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : {}),
  headless: true,
});

const summary = {
  url,
  executablePath: executablePath ?? 'playwright-default',
  checks: [],
  metrics: {},
};

const pageErrors = [];
const externalRequests = [];
const cspViolations = [];

function attachCspMonitor(targetPage, label) {
  targetPage.on('console', (msg) => {
    const text = msg.text();
    if (/content security policy|violates the following.*directive|unsafe-eval|font-src/i.test(text)) {
      cspViolations.push(`${label} console(${msg.type()}): ${text}`);
    }
  });
  return targetPage.addInitScript((ctxLabel) => {
    window.__CSP_VIOLATIONS__ = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      window.__CSP_VIOLATIONS__.push(
        `${ctxLabel}: ${e.violatedDirective} blocked ${e.blockedURI}`,
      );
    });
  }, label);
}

async function collectCspViolations(targetPage) {
  const found = await targetPage
    .evaluate(() => (Array.isArray(window.__CSP_VIOLATIONS__) ? window.__CSP_VIOLATIONS__ : []))
    .catch(() => []);
  cspViolations.push(...found);
}

function mark(name) {
  summary.checks.push(name);
  console.log(`[PASS] ${name}`);
}

try {
  // 0. Static check on built CSS: zero inlined data: font subsets
  const distAssetsDir = path.join(process.cwd(), 'dist', 'assets');
  const distAssets = await readdir(distAssetsDir);
  const woff2Files = distAssets.filter((f) => f.endsWith('.woff2'));
  assert(woff2Files.length > 0, 'Expected emitted .woff2 font files in dist/assets');
  for (const cssFile of distAssets.filter((f) => f.endsWith('.css'))) {
    const cssText = await readFile(path.join(distAssetsDir, cssFile), 'utf8');
    assert(!/data:(?:font|application\/font)/i.test(cssText), `Found inlined font data URI in ${cssFile}`);
  }
  mark('built-fonts-emitted-as-files');

  // --- Context 1: Fallback browser (no File System Access API) ---
  const fbCtx = await browser.newContext({ colorScheme: 'light', viewport: { width: 1440, height: 900 } });
  const page = await fbCtx.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('request', (r) => {
    const reqUrl = r.url();
    if (!reqUrl.startsWith('http://127.0.0.1:') && !reqUrl.startsWith('data:') && !reqUrl.startsWith('blob:')) {
      externalRequests.push(reqUrl);
    }
  });
  await attachCspMonitor(page, 'fallback');
  await page.addInitScript(() => {
    delete window.showOpenFilePicker;
    delete window.showSaveFilePicker;
  });

  // 1. Boot, Font, Favicon, Clean URL
  await page.goto(url);
  await page.getByRole('heading', { name: /Open or create your finance data file/i }).waitFor();
  assert.equal(await page.title(), 'Finerra');
  assert.equal(page.url(), url, 'Base URL must remain clean');
  const fontLoaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].some((f) => f.family.includes('Plus Jakarta Sans') && f.status === 'loaded');
  });
  assert(fontLoaded, 'Plus Jakarta Sans font must load locally');
  const favUrl = await page.locator('link[rel="icon"]').evaluate((el) => el.href);
  assert.equal(favUrl, new URL('favicon.svg', url).href);
  const favResp = await page.request.get(favUrl);
  assert(favResp.ok());
  assert.match(favResp.headers()['content-type'], /^image\/svg\+xml/i);
  mark('boot-font-favicon-clean-url');

  // 2. Welcome Gate across 320/390/768/960/1440 x Light/Dark
  for (const theme of ['light', 'dark']) {
    await setTheme(page, theme);
    for (const width of [1440, 960, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 840 });
      const m = await page.evaluate(() => {
        const card = document.querySelector('main section');
        const header = document.querySelector('header');
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          cardWidth: card ? Math.round(card.getBoundingClientRect().width) : 0,
          headerHeight: header ? Math.round(header.getBoundingClientRect().height) : 0,
        };
      });
      assert(!m.overflow, `Welcome overflow at ${width}px (${theme})`);
      assert(m.cardWidth <= 561, `Welcome card width ${m.cardWidth} > 560 at ${width}px`);
      if (width === 1440) {
        assert(m.headerHeight >= 80 && m.headerHeight <= 84, `Desktop welcome header height ${m.headerHeight}`);
        summary.metrics.welcomeCardWidth1440 = m.cardWidth;
      }
      if (width === 390) {
        assert(m.headerHeight >= 74 && m.headerHeight <= 78, `Mobile welcome header height ${m.headerHeight}`);
      }
    }
  }
  await setTheme(page, 'light');
  await page.setViewportSize({ width: 1440, height: 900 });
  mark('welcome-gate-responsive-themes');

  // 3. Invalid JSON rejection
  const fileInput = page.locator('input[type="file"]');
  await fileInput.setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{not valid json'),
  });
  await page.getByRole('alert').waitFor();
  await page.getByRole('heading', { name: /Open or create your finance data file/i }).waitFor();
  mark('invalid-json-rejected');

  // 4. Import synthetic data & test workspace geometry across 320/390/768/960/1440 x Light/Dark x 4 tabs
  const synthetic = makeSyntheticData();
  await fileInput.setInputFiles({
    name: 'finance-data.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(synthetic, null, 2)),
  });
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  assert.equal(await page.title(), 'Overview · Finerra');
  assert.equal(page.url(), url, 'Workspace must keep clean base URL');

  // Exact 1440px desktop geometry across all 4 tabs
  const tabDefs = [
    { name: 'Overview', key: '1', kpi30: true },
    { name: 'Wealth', key: '2', kpi30: false },
    { name: 'Self-Debt', key: '3', kpi30: false },
    { name: 'Insights', key: '4', kpi30: true },
  ];
  summary.metrics.desktop1440 = {};
  for (const tab of tabDefs) {
    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: tab.name, exact: true }).click();
    await page.getByRole('heading', { name: tab.name, exact: true }).waitFor();
    const m = await page.evaluate(() => {
      const header = document.querySelector('header');
      const main = document.querySelector('main');
      const nav = document.querySelector('nav[aria-label="Primary navigation"]');
      const navBtns = [...nav.querySelectorAll('button')];
      const h1 = document.querySelector('main h1');
      const h1Style = getComputedStyle(h1);
      const kpiSection = document.querySelector('main section[aria-label]');
      const kpiRect = kpiSection.getBoundingClientRect();
      const firstKpi = kpiSection.firstElementChild;
      const firstKpiStyle = getComputedStyle(firstKpi);
      const firstKpiRect = firstKpi.getBoundingClientRect();
      const kpiValue = firstKpi.querySelector('p');
      const kpiValueFont = getComputedStyle(kpiValue).fontSize;
      const mainStyle = getComputedStyle(main);
      const navRect = nav.getBoundingClientRect();
      const headerUtils = [...header.querySelectorAll('button')].filter(
        (b) => !nav.contains(b),
      );
      return {
        headerHeight: Math.round(header.getBoundingClientRect().height),
        mainWidth: Math.round(main.getBoundingClientRect().width),
        mainPadX: Math.round(parseFloat(mainStyle.paddingLeft)),
        navHeight: Math.round(navRect.height),
        navBtnHeights: navBtns.map((b) => Math.round(b.getBoundingClientRect().height)),
        navBtnFont: getComputedStyle(navBtns[0]).fontSize,
        utilityHeights: headerUtils.map((b) => Math.round(b.getBoundingClientRect().height)),
        h1FontSize: h1Style.fontSize,
        h1FontWeight: h1Style.fontWeight,
        kpiTopY: Math.round(kpiRect.top),
        kpiGap: getComputedStyle(kpiSection).columnGap,
        kpiHeight: Math.round(firstKpiRect.height),
        kpiRadius: firstKpiStyle.borderRadius,
        kpiPadding: firstKpiStyle.padding,
        kpiValueFont,
      };
    });
    assert(m.headerHeight >= 80 && m.headerHeight <= 84, `${tab.name} headerHeight=${m.headerHeight}`);
    assert.equal(m.mainWidth, 1200, `${tab.name} mainWidth`);
    assert.equal(m.mainPadX, 24, `${tab.name} mainPadX`);
    assert.equal(m.navHeight, 50, `${tab.name} navHeight`);
    assert(m.navBtnHeights.every((h) => h === 40), `${tab.name} navBtnHeights=${m.navBtnHeights}`);
    assert.equal(m.navBtnFont, '14px', `${tab.name} navBtnFont`);
    assert(m.utilityHeights.every((h) => h === 40), `${tab.name} utilityHeights=${m.utilityHeights}`);
    assert.equal(m.h1FontSize, '20px', `${tab.name} h1FontSize`);
    assert.equal(m.h1FontWeight, '600', `${tab.name} h1FontWeight`);
    assert(Math.abs(m.kpiTopY - 128) <= 2, `${tab.name} kpiTopY=${m.kpiTopY} (expected ~128)`);
    assert(m.kpiHeight >= 156, `${tab.name} kpiHeight=${m.kpiHeight} (< 156)`);
    assert.equal(m.kpiRadius, '24px', `${tab.name} kpiRadius`);
    assert.equal(m.kpiPadding, '20px', `${tab.name} kpiPadding`);
    assert.equal(m.kpiGap, '16px', `${tab.name} kpiGap`);
    if (tab.kpi30) assert.equal(m.kpiValueFont, '30px', `${tab.name} kpiValueFont`);
    summary.metrics.desktop1440[tab.name] = { kpiTopY: m.kpiTopY, kpiHeight: m.kpiHeight, kpiValueFont: m.kpiValueFont };
  }

  // Standard 560px modals & drawer checks
  await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Overview', exact: true }).click();
  await page.getByRole('button', { name: /Update balances/i }).click();
  const drawer = page.getByRole('dialog');
  await drawer.waitFor();
  assert.equal(Math.round((await drawer.boundingBox()).width), 560, 'BulkUpdateDrawer width');
  await page.keyboard.press('Escape');
  await drawer.waitFor({ state: 'hidden' });

  await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Wealth', exact: true }).click();
  await page.getByRole('button', { name: 'Add account', exact: true }).first().click();
  const accModal = page.getByRole('dialog');
  await accModal.waitFor();
  assert.equal(Math.round((await accModal.boundingBox()).width), 560, 'AccountModal width');
  await page.keyboard.press('Escape');
  await accModal.waitFor({ state: 'hidden' });

  await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Self-Debt', exact: true }).click();
  await page.getByRole('button', { name: /Add purchase/i }).click();
  const sdModal = page.getByRole('dialog');
  await sdModal.waitFor();
  assert.equal(Math.round((await sdModal.boundingBox()).width), 560, 'SelfDebtModal width');
  await page.keyboard.press('Escape');
  await sdModal.waitFor({ state: 'hidden' });

  const fileTrigger = page.getByRole('button', { name: /File status and actions/i });
  await fileTrigger.click();
  await page.getByRole('menuitem', { name: /Data & CSV exports/i }).click();
  const exportModal = page.getByRole('dialog');
  await exportModal.waitFor();
  assert.equal(Math.round((await exportModal.boundingBox()).width), 560, 'DataExportsModal width');
  await page.keyboard.press('Escape');
  await exportModal.waitFor({ state: 'hidden' });
  mark('desktop-1440-geometry-and-560px-dialogs');

  // 5. Keyboard flows & popover coordination
  await fileTrigger.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menu').waitFor();
  const settingsBtn = page.getByRole('button', { name: /Open settings/i });
  await settingsBtn.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('dialog', { name: 'Settings' }).waitFor();
  assert.equal(await fileTrigger.getAttribute('aria-expanded'), 'false', 'File menu must close when Settings opens');
  await page.keyboard.press('Escape');
  await settingsBtn.and(page.locator(':focus')).waitFor();
  assert.equal(await settingsBtn.getAttribute('aria-expanded'), 'false');

  await page.keyboard.press('2');
  assert.equal(await page.title(), 'Wealth · Finerra');
  await page.keyboard.press('3');
  assert.equal(await page.title(), 'Self-Debt · Finerra');
  await page.keyboard.press('4');
  assert.equal(await page.title(), 'Insights · Finerra');
  await page.keyboard.press('1');
  assert.equal(await page.title(), 'Overview · Finerra');
  await page.keyboard.press('Shift+H');
  await page.getByText(/Chart hidden in privacy mode/i).waitFor();
  await page.keyboard.press('Shift+H');
  mark('keyboard-shortcuts-popover-coordination-privacy');

  // Cross-viewport x Light/Dark overflow + 960px header collision + mobile dock/popovers
  for (const theme of ['light', 'dark']) {
    await setTheme(page, theme);
    for (const width of [960, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 840 });
      for (const tab of tabDefs) {
        const navSelector = width >= 960 ? 'nav[aria-label="Primary navigation"]' : 'nav[aria-label="Mobile navigation"]';
        await page.locator(navSelector).getByRole('button', { name: tab.name, exact: true }).click();
        await page.getByRole('heading', { name: tab.name, exact: true }).waitFor();
        const check = await page.evaluate((w) => {
          const overflow = document.documentElement.scrollWidth > window.innerWidth;
          let headerCollision = false;
          if (w >= 960) {
            const container = document.querySelector('header > div');
            const [brand, nav, utils] = [...container.children].map((n) => n.getBoundingClientRect());
            headerCollision = !(brand.right <= nav.left + 1 && nav.right <= utils.left + 1 && utils.right <= window.innerWidth + 1);
          }
          let mobileNavOk = true;
          let mobileTouchOk = true;
          if (w < 960) {
            const mobNav = document.querySelector('nav[aria-label="Mobile navigation"]');
            const navBtns = [...mobNav.querySelectorAll('button')];
            mobileNavOk = navBtns.every((b) => {
              const r = b.getBoundingClientRect();
              return r.height >= 44 && r.width >= 44;
            });
            const desktopNav = document.querySelector('nav[aria-label="Primary navigation"]');
            const headerBtns = [...document.querySelectorAll('header button')].filter(
              (b) => !desktopNav.contains(b),
            );
            mobileTouchOk = headerBtns.every((b) => {
              const r = b.getBoundingClientRect();
              return r.height >= 44 && r.width >= 44;
            });
          }
          return { overflow, headerCollision, mobileNavOk, mobileTouchOk };
        }, width);
        assert(!check.overflow, `Overflow at ${width}px ${theme} ${tab.name}`);
        assert(!check.headerCollision, `Header collision at ${width}px ${theme} ${tab.name}`);
        assert(check.mobileNavOk, `Mobile nav target < 44px at ${width}px`);
        assert(check.mobileTouchOk, `Header touch target < 44px at ${width}px`);
      }
      if (width === 320 || width === 390) {
        await page.getByRole('button', { name: /Open settings/i }).click();
        const popBox = await page.getByRole('dialog', { name: 'Settings' }).boundingBox();
        assert(popBox && popBox.x >= 0 && popBox.x + popBox.width <= width + 1, `Settings popover clipped at ${width}px`);
        await page.keyboard.press('Escape');
      }
    }
  }
  await setTheme(page, 'light');
  await page.setViewportSize({ width: 1440, height: 900 });
  mark('cross-theme-responsive-matrix-320-390-768-960-1440');

  // 6. Refresh / Resume & Last Tab + Close / Switch flow
  await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Self-Debt', exact: true }).click();
  await page.getByRole('heading', { name: 'Self-Debt', exact: true }).waitFor();
  await page.reload();
  await page.getByRole('heading', { name: 'Self-Debt', exact: true }).waitFor();
  assert.equal(page.url(), url, 'Reload must keep clean base URL');
  assert.equal(await page.title(), 'Self-Debt · Finerra');

  await page.getByRole('button', { name: /File status and actions/i }).click();
  await page.getByRole('menuitem', { name: /Close \/ Switch file/i }).click();
  const switchH1 = page.getByRole('heading', { name: /Close or switch file/i });
  await switchH1.waitFor();
  await switchH1.and(page.locator(':focus')).waitFor();
  await page.getByRole('button', { name: /Resume current file/i }).click();
  await page.getByRole('heading', { name: 'Self-Debt', exact: true }).waitFor();
  mark('refresh-resume-last-tab-and-switch-flow');

  // 7. Same-browser upgrade (legacy schemaVersion 1 missing meta.currency) + sibling storage isolation + corrupted cache
  await page.evaluate(async () => {
    localStorage.setItem('gimme-theme', 'dark');
    localStorage.setItem('sibling-key', 'safe');
    sessionStorage.setItem('gimme-session', 'keep');
    if ('caches' in window) {
      const c = await caches.open('gimme-cache-v1');
      await c.put(new Request(`${location.origin}/gimme-test`), new Response('ok'));
    }
  });
  await seedFallbackRecord(page, {
    data: {
      schemaVersion: 1,
      meta: { revision: 3, updatedAt: '2026-01-10T00:00:00.000Z' },
      accounts: [{ id: 'leg-1', name: 'Legacy Bank', tier: 'full_liquid' }],
      snapshots: [{ id: 'ls-1', accountId: 'leg-1', date: '2026-01-10', balance: 5000000 }],
      selfDebtItems: [],
      legacyTag: 'preserve-v1',
    },
    isDirty: false,
    fileName: 'legacy.json',
    lastSavedAt: '2026-01-10T00:00:00.000Z',
  });
  await page.reload();
  await page.getByRole('heading', { name: 'Self-Debt', exact: true }).waitFor();
  await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Wealth', exact: true }).click();
  await page.getByText('Legacy Bank').waitFor();
  await page.getByText(/Rp 5,000,000\.00/).first().waitFor();
  const persistedLegacy = await readFallbackRecord(page);
  assert.equal(persistedLegacy.data.legacyTag, 'preserve-v1', 'Unknown field must be preserved on upgrade');
  assert.equal(await page.evaluate(() => localStorage.getItem('gimme-theme')), 'dark');
  assert.equal(await page.evaluate(() => localStorage.getItem('sibling-key')), 'safe');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('gimme-session')), 'keep');

  // Corrupted / incompatible copy
  await seedFallbackRecord(page, {
    data: { schemaVersion: 99, broken: true },
    isDirty: true,
    fileName: 'future.json',
  });
  await page.reload();
  await page.getByRole('heading', { name: /Open or create your finance data file/i }).waitFor();
  await page.getByRole('button', { name: /Export preserved data/i }).waitFor();
  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await clearFinerraIdb(page);
  await collectCspViolations(page);
  mark('legacy-upgrade-corrupt-recovery-sibling-isolation');

  // 8. Dirty replacement preview/cancel/confirm + invalid import preserves active doc
  const seedForReplace = makeSyntheticData(1);
  await page.goto(url);
  await page.getByRole('heading', { name: /Open or create your finance data file/i }).waitFor();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'active-doc.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(seedForReplace, null, 2)),
  });
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  // Create a dirty edit in fallback mode
  await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Wealth', exact: true }).click();
  await page.getByRole('button', { name: 'Add account', exact: true }).first().click();
  await page.getByLabel(/Account name/i).fill('Dirty Keep Bank');
  await page.getByRole('dialog').getByRole('button', { name: /Add account/i }).click();
  await page.getByText('Dirty Keep Bank', { exact: true }).waitFor();

  // Switch gate -> invalid JSON preserves active document
  await page.getByRole('button', { name: /File status and actions/i }).click();
  await page.getByRole('menuitem', { name: /Close \/ Switch file/i }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'dup.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"schemaVersion":1,"schemaVersion":1}'),
  });
  await page.getByRole('alert').waitFor();
  await page.getByRole('button', { name: /Resume current file/i }).click();
  await page.getByText('Dirty Keep Bank', { exact: true }).waitFor();

  // Switch gate -> valid alternate file triggers ReplaceDocumentDialog; Cancel preserves, Confirm replaces
  const replacementData = makeSyntheticData(1);
  replacementData.accounts = [{ id: 'acc-rep', name: 'Replacement Bank', tier: 'full_liquid', category: 'Bank' }];
  replacementData.snapshots = [{ id: 's-rep', accountId: 'acc-rep', date: '2026-12-26', balance: 1234567 }];
  replacementData.selfDebtItems = [];

  await page.getByRole('button', { name: /File status and actions/i }).click();
  await page.getByRole('menuitem', { name: /Close \/ Switch file/i }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'replacement.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(replacementData, null, 2)),
  });
  const replaceDlg = page.getByRole('dialog', { name: /Replace current unsaved file/i });
  await replaceDlg.waitFor();
  await replaceDlg.getByText('replacement.json').waitFor();
  await replaceDlg.getByRole('button', { name: /Cancel/i }).click();
  await replaceDlg.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: /Resume current file/i }).click();
  await page.getByText('Dirty Keep Bank', { exact: true }).waitFor();

  await page.getByRole('button', { name: /File status and actions/i }).click();
  await page.getByRole('menuitem', { name: /Close \/ Switch file/i }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'replacement.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(replacementData, null, 2)),
  });
  await page.getByRole('dialog', { name: /Replace current unsaved file/i }).getByRole('button', { name: /Replace current file/i }).click();
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Wealth', exact: true }).click();
  await page.getByText('Replacement Bank', { exact: true }).waitFor();
  await collectCspViolations(page);
  mark('dirty-replacement-confirm-cancel-and-invalid-import');

  // 9. Boot-fallback scoped cache recovery (sibling isolation incl. 'finerra' substring) in fresh context with SW blocked
  await fbCtx.close();
  const bootCtx = await browser.newContext({
    colorScheme: 'light',
    viewport: { width: 1440, height: 900 },
    serviceWorkers: 'block',
  });
  const bootPage = await bootCtx.newPage();
  bootPage.setDefaultTimeout(6000);
  await attachCspMonitor(bootPage, 'boot-fallback');
  await bootPage.goto(url);
  await bootPage.getByRole('heading', { name: /Open or create your finance data file/i }).waitFor();
  await bootPage.evaluate(async () => {
    localStorage.setItem('gimme-theme', 'dark');
    localStorage.setItem('sibling-key', 'safe');
    sessionStorage.setItem('gimme-session', 'keep');
    if ('caches' in window) {
      const sc = await caches.open('gimme-cache-v1');
      await sc.put(new Request(`${location.origin}/gimme-test`), new Response('ok'));
      const ss = await caches.open('sibling-finerra-notes');
      await ss.put(new Request(`${location.origin}/sibling-finerra-test`), new Response('ok'));
      const fc = await caches.open('finerra-test-cache');
      await fc.put(new Request(`${location.origin}/finerra-test`), new Response('ok'));
    }
  });
  await bootPage.route('**/assets/*.js', (route) => route.abort());
  await bootPage.reload();
  const refreshBtn = bootPage.locator('#finerra-boot-refresh-cache');
  await refreshBtn.waitFor({ state: 'visible', timeout: 8000 });
  await bootPage.unroute('**/assets/*.js');
  await refreshBtn.click();
  await bootPage.getByRole('heading', { name: /Open or create your finance data file/i }).waitFor();
  const afterRecovery = await bootPage.evaluate(async () => {
    const keys = 'caches' in window ? await caches.keys() : [];
    return {
      cacheKeys: keys,
      gimmeTheme: localStorage.getItem('gimme-theme'),
      siblingKey: localStorage.getItem('sibling-key'),
      gimmeSession: sessionStorage.getItem('gimme-session'),
    };
  });
  assert(!afterRecovery.cacheKeys.includes('finerra-test-cache'), 'Finerra cache must be deleted');
  assert(afterRecovery.cacheKeys.includes('gimme-cache-v1'), 'Sibling cache must be preserved');
  assert(afterRecovery.cacheKeys.includes('sibling-finerra-notes'), 'Sibling cache containing finerra substring must be preserved');
  assert.equal(afterRecovery.gimmeTheme, 'dark');
  assert.equal(afterRecovery.siblingKey, 'safe');
  assert.equal(afterRecovery.gimmeSession, 'keep');
  await collectCspViolations(bootPage);
  mark('boot-fallback-scoped-cache-recovery');
  await bootCtx.close();

  // --- Context 2: Mocked File System Access API (permission denied, conflict, failed write, bad readback, retry, nonempty target) ---
  const fsCtx = await browser.newContext({ colorScheme: 'light', viewport: { width: 1440, height: 900 } });
  const fsPage = await fsCtx.newPage();
  fsPage.setDefaultTimeout(6000);
  fsPage.on('pageerror', (e) => pageErrors.push(String(e)));
  await attachCspMonitor(fsPage, 'file-system');

  const initialFsPayload = JSON.stringify(makeSyntheticData(1), null, 2) + '\n';
  await fsPage.addInitScript((initialRaw) => {
    window.__MOCK_FS__ = {
      content: initialRaw,
      lastModified: 1700000000000,
      permission: 'granted',
      requestPermissionResult: 'granted',
      failWrite: false,
      corruptReadback: false,
      writeCount: 0,
    };
    const handle = {
      kind: 'file',
      name: 'finance-data.json',
      async getFile() {
        return new File([window.__MOCK_FS__.content], 'finance-data.json', {
          type: 'application/json',
          lastModified: window.__MOCK_FS__.lastModified,
        });
      },
      async queryPermission() {
        return window.__MOCK_FS__.permission;
      },
      async requestPermission() {
        window.__MOCK_FS__.permission = window.__MOCK_FS__.requestPermissionResult;
        return window.__MOCK_FS__.permission;
      },
      async createWritable() {
        let buffer = '';
        return {
          async write(chunk) {
            if (window.__MOCK_FS__.failWrite) throw new Error('Simulated disk full');
            buffer = String(chunk);
          },
          async close() {
            window.__MOCK_FS__.writeCount += 1;
            if (window.__MOCK_FS__.corruptReadback) {
              window.__MOCK_FS__.content = '{"corrupted":true}';
            } else {
              window.__MOCK_FS__.content = buffer;
            }
            window.__MOCK_FS__.lastModified += 1000;
          },
          async abort() {},
        };
      },
    };
    window.__MOCK_HANDLE__ = handle;
    window.showOpenFilePicker = async () => [handle];
    window.showSaveFilePicker = async () => handle;
  }, initialFsPayload);

  await fsPage.goto(url);
  // Create New refuses nonempty target file
  await fsPage.getByRole('button', { name: /Create new file/i }).click();
  await fsPage.getByRole('alert').filter({ hasText: /already contains data/i }).waitFor();
  assert.equal(await fsPage.evaluate(() => window.__MOCK_FS__.writeCount), 0, 'Create New must never write to nonempty target');
  mark('fs-create-new-refuses-nonempty-target');

  await fsPage.getByRole('button', { name: /Open existing file/i }).click();
  await fsPage.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  await fsPage.getByRole('button', { name: /File status and actions \(Saved to disk\)/i }).waitFor();

  // Conflict check: externally advance virtual disk to rev 2
  await fsPage.evaluate(() => {
    const parsed = JSON.parse(window.__MOCK_FS__.content);
    parsed.meta.revision = 2;
    parsed.meta.updatedAt = '2026-12-26T11:00:00.000Z';
    window.__MOCK_FS__.content = JSON.stringify(parsed, null, 2) + '\n';
  });
  await fsPage.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Wealth', exact: true }).click();
  await fsPage.getByRole('button', { name: 'Add account', exact: true }).first().click();
  await fsPage.getByLabel(/Account name/i).fill('Conflict Test Bank');
  await fsPage.getByRole('dialog').getByRole('button', { name: /Add account/i }).click();
  await fsPage.getByRole('dialog').getByRole('alert').waitFor();
  await fsPage.getByRole('dialog').getByRole('button', { name: /Cancel/i }).click();
  await fsPage.getByRole('alert').filter({ hasText: /changed outside this tab/i }).waitFor();
  assert.equal(
    await fsPage.evaluate(() => JSON.parse(window.__MOCK_FS__.content).meta.revision),
    2,
    'External rev 2 must remain untouched on conflict',
  );
  await fsPage.getByRole('button', { name: /Reload latest from file/i }).click();
  await fsPage.getByRole('button', { name: /File status and actions \(Saved to disk\)/i }).waitFor();
  mark('fs-conflict-fail-closed-and-reload');

  // Failed write + recovery via Retry disk save
  await fsPage.evaluate(() => {
    window.__MOCK_FS__.failWrite = true;
  });
  await fsPage.getByRole('button', { name: 'Add account', exact: true }).first().click();
  await fsPage.getByLabel(/Account name/i).fill('Retry Test Bank');
  await fsPage.getByRole('dialog').getByRole('button', { name: /Add account/i }).click();
  await fsPage.getByRole('dialog').getByRole('alert').waitFor();
  await fsPage.getByRole('dialog').getByRole('button', { name: /Cancel/i }).click();
  await fsPage.getByRole('alert').filter({ hasText: /Disk save failed/i }).waitFor();
  await fsPage.getByRole('button', { name: /File status and actions \(Save error\)/i }).waitFor();
  const dirtySaved = await readFallbackRecord(fsPage);
  assert(dirtySaved?.isDirty === true, 'Failed write must persist dirty copy in IndexedDB');

  await fsPage.evaluate(() => {
    window.__MOCK_FS__.failWrite = false;
  });
  await fsPage.getByRole('button', { name: /Retry disk save/i }).click();
  await fsPage.getByRole('button', { name: /File status and actions \(Saved to disk\)/i }).waitFor();
  assert(
    await fsPage.evaluate(() =>
      JSON.parse(window.__MOCK_FS__.content).accounts.some((a) => a.name === 'Retry Test Bank'),
    ),
    'Retried disk write must persist account to disk',
  );
  mark('fs-failed-write-recovery-retry');

  // Bad readback verification check
  await fsPage.evaluate(() => {
    window.__MOCK_FS__.corruptReadback = true;
  });
  await fsPage.getByRole('button', { name: 'Add account', exact: true }).first().click();
  await fsPage.getByLabel(/Account name/i).fill('Readback Test Bank');
  await fsPage.getByRole('dialog').getByRole('button', { name: /Add account/i }).click();
  await fsPage.getByRole('dialog').getByRole('alert').waitFor();
  await fsPage.getByRole('dialog').getByRole('button', { name: /Cancel/i }).click();
  await fsPage.getByRole('alert').filter({ hasText: /could not be verified/i }).waitFor();
  mark('fs-readback-verification-failure-caught');

  // Permission denied on save (non-prompting background check)
  await fsPage.evaluate(() => {
    window.__MOCK_FS__.corruptReadback = false;
    window.__MOCK_FS__.permission = 'prompt';
    window.__MOCK_FS__.requestPermissionResult = 'denied';
  });
  await fsPage.getByRole('button', { name: 'Add account', exact: true }).first().click();
  await fsPage.getByLabel(/Account name/i).fill('Denied Perm Bank');
  await fsPage.getByRole('dialog').getByRole('button', { name: /Add account/i }).click();
  await fsPage.getByRole('dialog').getByRole('alert').waitFor();
  await fsPage.getByRole('dialog').getByRole('button', { name: /Cancel/i }).click();
  await fsPage.getByRole('alert').filter({ hasText: /permission is required/i }).waitFor();
  await fsPage.getByRole('button', { name: /File status and actions \(Save error\)/i }).waitFor();
  assert.equal(
    await fsPage.evaluate(() => window.__MOCK_FS__.permission),
    'prompt',
    'Background save must not silently call requestPermission',
  );
  mark('fs-permission-denied-protected');

  await collectCspViolations(fsPage);
  await fsCtx.close();

  assert.deepEqual(cspViolations, [], `Unexpected CSP violations: ${cspViolations.join('; ')}`);
  assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join('; ')}`);
  assert.deepEqual(externalRequests, [], `Unexpected external requests: ${externalRequests.join('; ')}`);

  console.log(JSON.stringify({ status: 'PASS', ...summary }, null, 2));
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await browser.close().catch(() => {});
  server.httpServer.closeAllConnections?.();
  server.httpServer.close();
}
