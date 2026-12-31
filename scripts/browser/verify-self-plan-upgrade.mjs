import { reloadAndOpenFile } from './browser-file-helpers.mjs';
// Exercise a real previous build (not a simulated schema-only downgrade) on
// the same browser profile and exact native-like file bytes.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { installFileHarness, disk, navigateTab, openFile } from './browser-file-helpers.mjs';

const old = process.env.FINERRA_SELF_PLAN_PREVIOUS_DIST;
assert(old, 'Set FINERRA_SELF_PLAN_PREVIOUS_DIST to the previous public main build.');
const server=await preview({preview:{host:'127.0.0.1',port:0}});
const url=server.resolvedUrls.local[0].replace(/\x1B\[[0-9;]*m/g,'');
const executablePath=[process.env.CHROMIUM_PATH,'/usr/bin/google-chrome','/usr/bin/chromium'].filter(Boolean).find(existsSync);
const browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{})});
const context=await browser.newContext({serviceWorkers:'block'});
await installFileHarness(context);
const page=await context.newPage();
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
let served=path.resolve(old);
await context.route(url+'**',async route=>{
  const parsed=new URL(route.request().url());
  let relative=decodeURIComponent(parsed.pathname).replace(/^\/finerra\//,'');
  if(!relative||relative.endsWith('/'))relative+='index.html';
  const file=path.resolve(served,relative);
  if(!file.startsWith(served+path.sep)){await route.abort();return;}
  const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.woff':'font/woff','.webmanifest':'application/manifest+json','.png':'image/png'}[path.extname(file)]??'application/octet-stream';
  try{await route.fulfill({status:200,body:await readFile(file),contentType:mime});}catch{await route.fulfill({status:404,body:'Not found'});}
});
const fixture={schemaVersion:1,meta:{revision:5,updatedAt:'2026-12-28T12:00:00Z',currency:'IDR',extension:'keep'},accounts:[{id:'acct',name:'Existing precision account',tier:'full_liquid',extension:'keep'}],snapshots:[{id:'snap',accountId:'acct',date:'2026-12-28',balance:123.456789}],selfDebtItems:[{id:'sd',name:'Existing purchase',purchasePrice:999.123456,boughtDate:'2026-01-01',refreshDate:'2028-01-01',note:'  keep  '}],extension:{raw:'keep'}};
try {
  await page.goto(url);
  await openFile(page,JSON.stringify(fixture,null,1)+'\n');
  const before=await disk(page);
  await navigateTab(page,'Self-Debt');
  // Old application writes a real precise metadata-only change.
  await page.getByRole('button',{name:'Existing purchase',exact:true}).click();
  let dialog=page.getByRole('dialog');await dialog.waitFor();
  await dialog.locator('#sd-category').fill('Workspace');
  await dialog.getByRole('button',{name:'Save changes',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  const oldEdited=await disk(page);
  assert.notEqual(oldEdited,before);
  const oldData=JSON.parse(oldEdited);
  assert.equal(oldData.schemaVersion,1);
  assert.equal(oldData.selfDebtItems[0].purchasePrice,fixture.selfDebtItems[0].purchasePrice);
  assert.deepEqual(oldData.snapshots,fixture.snapshots);
  served=path.resolve('dist');
  await reloadAndOpenFile(page);
  await page.getByRole('heading',{name:'Self-Debt',exact:true}).waitFor();
  await navigateTab(page,'Self-Plan');
  assert.equal(await disk(page),oldEdited);
  assert.equal(await page.evaluate(()=>window.__writes),0);
  await page.getByRole('button',{name:'Add plan',exact:true}).click();
  dialog=page.getByRole('dialog');await dialog.waitFor();
  await dialog.locator('#sp-name').fill('Upgrade plan');await dialog.locator('#sp-price').fill('1234');await dialog.locator('#sp-life').fill('24');
  await dialog.getByRole('button',{name:'Save',exact:true}).click();await dialog.waitFor({state:'hidden'});
  const v2Raw=await disk(page);const v2=JSON.parse(v2Raw);
  assert.equal(v2.schemaVersion,2);assert.equal(v2.selfPlanItems.length,1);
  assert.deepEqual(v2.accounts,oldData.accounts);assert.deepEqual(v2.snapshots,oldData.snapshots);assert.deepEqual(v2.selfDebtItems,oldData.selfDebtItems);assert.deepEqual(v2.extension,oldData.extension);
  // Old build must fail closed (including previously stored linked handle).
  served=path.resolve(old);await reloadAndOpenFile(page);
  await page.getByRole('button',{name:'Try demo',exact:true}).waitFor();
  assert.equal(await page.locator('nav:visible').count(),0);
  assert.equal(await disk(page),v2Raw);assert.equal(await page.evaluate(()=>window.__writes),0);
  // An explicit pick in the old build is also rejected, never overwritten.
  await page.getByRole('button',{name:'Open existing file',exact:true}).click();
  await page.getByRole('alert').filter({hasText:/schemaVersion 1|unsupported/i}).waitFor();
  assert.equal(await disk(page),v2Raw);assert.equal(await page.evaluate(()=>window.__writes),0);
  served=path.resolve('dist');await reloadAndOpenFile(page);
  // The downgrade may have removed the remembered route, not the document.
  if(await page.getByRole('button',{name:'Try demo',exact:true}).isVisible())await page.getByRole('button',{name:'Open existing file',exact:true}).click();
  await page.locator('nav:visible').waitFor();
  await navigateTab(page,'Self-Plan');
  assert(await page.getByText('Upgrade plan',{exact:true}).first().isVisible());
  assert.equal(await disk(page),v2Raw);assert.equal(await page.evaluate(()=>window.__writes),0);
  assert.deepEqual(errors,[]);
  console.log('[PASS] Exact old main native file edit -> same profile current build v1 no-write open -> explicit v2 plan -> old build refuses -> current reopens exact v2; zero lost data.');
} finally {await context.close();await browser.close();server.httpServer?.close();}
