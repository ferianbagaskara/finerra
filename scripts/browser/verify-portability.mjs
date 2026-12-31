import { reloadAndOpenFile } from './browser-file-helpers.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { installFileHarness, openFile, disk, downloadText, kv } from './browser-file-helpers.mjs';

const executablePath = [process.env.CHROMIUM_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean).find(existsSync);
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const url = server.resolvedUrls.local[0].replace(/\x1B\[[0-9;]*m/g, '');
const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), headless: true });
const file = 'portable-synthetic.json';
const date = '2026-12-29';
const journal = 'finerra:fallback-working-copy:v1';
const fixture = {
  schemaVersion: 1,
  meta: { revision: 19, updatedAt: '2026-12-28T00:00:00.000Z', currency: 'USD', extension: { source: 'Synthetic transfer' } },
  accounts: [
    { id: 'cash', name: 'Travel cash — café', tier: 'full_liquid', createdAt: '2026-01-01', extension: { label: '跨设备' } },
    { id: 'reserve', name: 'Reserve account', tier: 'semi_liquid', createdAt: '2026-01-01' },
  ],
  snapshots: [
    { id: 'cash-before', accountId: 'cash', date: '2026-12-15', balance: 123.45678, notes: { cash: 'Keep legacy note' }, extension: [1, 2] },
    { id: 'reserve-before', accountId: 'reserve', date: '2026-12-16', balance: 50 },
  ],
  selfDebtItems: [
    { id: 'purchase', name: 'Portable synthetic purchase', purchasePrice: 1000.12, boughtDate: '2026-12-01', refreshDate: '2027-12-01', note: 'Keep purchase', extension: { value: true } },
  ],
  extension: { source: 'Synthetic Unicode — café' },
};
// Preserve original CRLF formatting and whitespace, including unknown fields.
const original = JSON.stringify(fixture, null, 2).replace(/\n/g, '\r\n') + '\r\n';
const errors = [];
async function profile({supported = true, width = 1440, theme = 'light'} = {}) {
  const context = await browser.newContext({ viewport: {width, height:width===320?568:900}, serviceWorkers:'block', colorScheme:theme, hasTouch:width<960 });
  await installFileHarness(context,{supported});
  await context.addInitScript(({date,theme})=>{
    const RealDate=Date;
    class Clock extends RealDate{constructor(...args){super(...(args.length?args:[date+'T12:00:00Z']));}static now(){return new RealDate(date+'T12:00:00Z').getTime();}}
    window.Date=Clock;
    localStorage.setItem('finerra-lang','en');
    localStorage.setItem('finerra-theme',theme);
    window.__csp=[];document.addEventListener('securitypolicyviolation',e=>window.__csp.push(e.violatedDirective));
  },{date,theme});
  const page=await context.newPage();page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith(url)&&!r.url().startsWith('blob:')&&!r.url().startsWith('data:'))errors.push(r.url());});
  await page.goto(url);await page.getByRole('button',{name:'Try demo',exact:true}).waitFor();
  return {page,context,raw:()=>disk(page,file), writes:()=>page.evaluate(()=>window.__writes),close:async()=>{assert.deepEqual(await page.evaluate(()=>window.__csp),[]);await context.close();}};
}
async function bulk(p, account, value) {
  await p.page.getByRole('button',{name:'Update balances',exact:true}).click();
  const dialog=p.page.getByRole('dialog');
  await dialog.locator('#bulk-input-'+account).fill(value);
  return dialog;
}
async function save(p) {
  await p.page.getByRole('button',{name:'Save balances',exact:true}).click();
}
async function backup(p) {
  await p.page.getByRole('button',{name:/File status and actions/}).click();
  return downloadText(p.page,p.page.getByRole('button',{name:'Download backup JSON',exact:true}));
}
async function open(p, raw) {
  assert.equal(await kv(p.page,journal),undefined,'Fresh profile must have no emergency journal');
  await openFile(p.page,raw,file);
  assert.equal(await p.raw(),raw,'Opening portable JSON must not rewrite bytes');
  assert.equal(await p.writes(),0);
}
try {
  const a=await profile(), b=await profile({theme:'dark',width:768});
  await a.page.evaluate(()=>localStorage.setItem('isolation-test','A only'));
  assert.equal(await b.page.evaluate(()=>localStorage.getItem('isolation-test')),null);
  await open(a,original); await open(b,original);
  // Independent contexts model two browser installations. Actual OPFS file handles
  // perform writes. Copying A's bytes to B's distinct OPFS file models a provider
  // or manual transfer that has FINISHED; it is not a live sync/locking test.
  const stale=await bulk(b,'reserve','99');
  const aDialog=await bulk(a,'cash','250.25');await save(a);await aDialog.waitFor({state:'hidden'});
  const latest=await a.raw(), latestData=JSON.parse(latest);
  assert.equal(latestData.meta.revision,20);assert.equal(await a.writes(),1);
  assert.deepEqual(latestData.snapshots.slice(0,2),fixture.snapshots);
  assert.equal(latestData.snapshots.at(-1).balance,250.25);
  for(const key of ['accounts','selfDebtItems','extension'])assert.deepEqual(latestData[key],fixture[key],key);
  assert.deepEqual(latestData.meta.extension,fixture.meta.extension);
  assert.equal(await b.raw(),original,'Profiles have physically separate browser files');
  const exported=await backup(a);
  assert.equal(exported,latest,'Downloaded backup equals verified serialized file bytes after an edit');
  assert.equal(await a.writes(),1,'Backup is not a second save');
  assert.equal(await kv(a.page,journal),undefined);
  console.log('[PASS] Independent profile native file edit, exact downloaded backup and preserved historical/domain/extension fields');

  await disk(b.page,file,exported);
  await save(b);
  await b.page.getByRole('heading',{name:'Recovery copy',exact:true}).waitFor();
  await stale.waitFor({state:'hidden'});
  assert.equal(await b.raw(),latest,'Stale B cannot overwrite the delivered A bytes');
  assert.equal(await b.writes(),0);
  assert.equal(await a.raw(),latest);
  const rescue=await downloadText(b.page,b.page.getByRole('button',{name:'Download recovery JSON',exact:true}));
  const rescueData=JSON.parse(rescue);
  assert.equal(rescueData.snapshots.at(-1).accountId,'reserve');
  assert.equal(rescueData.snapshots.at(-1).balance,99);
  assert.deepEqual(rescueData.snapshots.slice(0,2),fixture.snapshots);
  const held=await kv(b.page,journal);
  assert.deepEqual(held.data,rescueData,'Downloaded rejected attempt retained as explicit emergency recovery');
  await reloadAndOpenFile(b.page);await b.page.getByRole('heading',{name:'Recovery copy',exact:true}).waitFor();
  assert.deepEqual(await kv(b.page,journal),held,'Rejected attempt survives B reload');
  assert.equal(await b.raw(),latest);
  assert.equal(await b.page.getByRole('button',{name:'Retry disk save',exact:true}).count(),0,'No retry of unknown/stale baseline after reload');
  assert.equal(await kv(a.page,journal),undefined,'Recovery journals are independent');
  console.log('[PASS] Materialized newer remote bytes reject stale save; original and explicit rescue survive reload');

  const c=await profile({width:1024,theme:'dark'});
  await open(c,exported);
  await c.page.getByRole('button',{name:'Wealth',exact:true}).click();
  await c.page.getByRole('button',{name:'Travel cash — café',exact:true}).waitFor();
  await c.page.getByRole('button',{name:'Self-Debt',exact:true}).click();
  await c.page.getByRole('button',{name:'Portable synthetic purchase',exact:true}).waitFor();
  await c.page.getByRole('button',{name:'Overview',exact:true}).click();
  const cDialog=await bulk(c,'reserve','125.50');await save(c);await cDialog.waitFor({state:'hidden'});
  const roundTrip=await backup(c);
  const result=JSON.parse(roundTrip);
  assert.equal(roundTrip,await c.raw());assert.equal(result.meta.revision,21);assert.equal(await c.writes(),1);
  assert.deepEqual(result.snapshots.slice(0,latestData.snapshots.length),latestData.snapshots);
  assert.equal(result.snapshots.at(-1).balance,125.5);
  assert.deepEqual(result.selfDebtItems,fixture.selfDebtItems);
  assert.deepEqual(result.accounts,fixture.accounts);
  assert.deepEqual(result.extension,fixture.extension);
  // Open the returned bytes in the original installation via the real switch flow.
  await a.page.getByRole('button',{name:/File status and actions/}).click();
  await a.page.getByRole('button',{name:'Close / Switch file',exact:true}).click();
  await a.page.getByRole('heading',{name:'Close or switch file',exact:true}).waitFor();
  await disk(a.page,file,roundTrip);
  await openFile(a.page,undefined,file);
  assert.equal(await a.raw(),roundTrip);assert.equal(await a.writes(),1,'Return and reopen adds no write');
  const returned=await bulk(a,'reserve','125.5000');
  assert(await returned.getByRole('button',{name:'Save balances',exact:true}).isDisabled(),'Returned balance is current, formatting-only no-op');
  await a.page.keyboard.press('Escape');await returned.waitFor({state:'hidden'});
  assert.equal(await a.raw(),roundTrip);
  console.log('[PASS] A → independent C linked-file reopen/edit/export → A switch/reopen, current balance and exact file verified');

  const unsupported=await profile({supported:false,width:320,theme:'dark'});
  assert(await unsupported.page.getByRole('button',{name:'Open existing file',exact:true}).isDisabled());
  assert(await unsupported.page.getByRole('button',{name:'Create new file',exact:true}).isDisabled());
  assert.equal(await unsupported.page.locator('input[type=file]').count(),0);
  // An old emergency copy can be transferred out, never activated as an editable browser document.
  await kv(unsupported.page,journal,{data:result,fileName:'transferred.json',isDirty:true,lastSavedAt:'2026-12-29T00:00:00Z'});
  await reloadAndOpenFile(unsupported.page);
  await unsupported.page.getByRole('heading',{name:'Recovery copy',exact:true}).waitFor();
  const download=await downloadText(unsupported.page,unsupported.page.getByRole('button',{name:'Download recovery JSON',exact:true}));
  assert.deepEqual(JSON.parse(download),result);
  assert.equal(await unsupported.page.getByRole('button',{name:'Update balances',exact:true}).count(),0);
  assert.equal(await unsupported.page.getByRole('heading',{name:'Overview',exact:true}).count(),0);
  assert.equal(await unsupported.writes(),0);
  assert.deepEqual((await kv(unsupported.page,journal)).data,result);
  console.log('[PASS] Unsupported profile offers recovery transfer only, no writable import or misleading save');

  for(const p of [a,b,c,unsupported])await p.close();
  assert.deepEqual(errors,[]);
  console.log('Portable JSON: 4 scenario groups passed; no page/CSP/outbound errors.');
} finally {await browser.close();await server.close();}
