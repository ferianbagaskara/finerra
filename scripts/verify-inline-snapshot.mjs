import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { installFileHarness, openFile, disk, downloadText } from './browser-file-helpers.mjs';

const executablePath=[process.env.CHROMIUM_PATH,'/usr/bin/google-chrome','/usr/bin/chromium'].filter(Boolean).find(existsSync);
const server=await preview({...(process.env.FINERRA_INLINE_BASELINE_DIST?{build:{outDir:process.env.FINERRA_INLINE_BASELINE_DIST}}:{}),preview:{host:'127.0.0.1',port:0}});
const url=server.resolvedUrls.local[0].replace(/\x1B\[[0-9;]*m/g,'');
const browser=await chromium.launch({...(executablePath?{executablePath}:{}),headless:true});
const day='2026-12-29', originalDate='2026-12-15', errors=[];
const fixture={schemaVersion:1,meta:{revision:5,updatedAt:'2026-12-28T00:00:00.000Z',currency:'IDR'},accounts:[{id:'cash',name:'Precision account',tier:'full_liquid'}],snapshots:[{id:'precision',accountId:'cash',date:originalDate,balance:200.12345,notes:{cash:'Original note'},extension:'keep'}],selfDebtItems:[]};
async function profile(lang='en', data=fixture) {
  const context=await browser.newContext({viewport:{width:lang==='id'?320:1440,height:lang==='id'?568:900},colorScheme:lang==='id'?'dark':'light',serviceWorkers:'block'});
  await installFileHarness(context);
  await context.addInitScript(({day,lang})=>{const Native=Date;class Clock extends Native{constructor(...args){super(...(args.length?args:[day+'T12:00:00Z']));}static now(){return new Native(day+'T12:00:00Z').getTime();}}window.Date=Clock;localStorage.setItem('finerra-lang',lang);window.__csp=[];document.addEventListener('securitypolicyviolation',e=>window.__csp.push(e.violatedDirective));},{day,lang});
  const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith(url))errors.push(r.url());});
  await page.goto(url);await openFile(page,data,'precision.json');await page.getByRole('button',{name:'Wealth',exact:true}).click();
  const account=page.getByRole('button',{name:'Precision account',exact:true});
  await account.click();
  const dialog=page.getByRole('dialog');
  const history=dialog.locator('details > summary').filter({hasText:lang==='en'?'Balance history':'Riwayat saldo'});
  await history.click();
  return {context,page,dialog,lang,history,raw:()=>disk(page,'precision.json'),writes:()=>page.evaluate(()=>window.__writes),close:async()=>{assert.deepEqual(await page.evaluate(()=>window.__csp),[]);await context.close();}};
}
const saveName=p=>p.lang==='en'?'Save':'Simpan';
const value=p=>p.dialog.getByRole('textbox',{name:p.lang==='en'?'Edit snapshot balance':'Ubah saldo catatan'});
const date=p=>p.dialog.getByLabel(p.lang==='en'?'Edit snapshot date':'Ubah tanggal catatan');
async function edit(p, name=p.lang==='en'?/^Edit snapshot from /:/^Ubah catatan tanggal /) {
  await p.dialog.getByRole('button',{name}).first().click();await value(p).waitFor();
  return value(p).locator('xpath=ancestor::li').getByRole('button',{name:saveName(p),exact:true});
}
async function saveEdit(p,button){await button.click();await value(p).waitFor({state:'hidden'});}
try {
  const p=await profile(), raw=await p.raw();let save=await edit(p);
  const prefill=await value(p).inputValue();
  await saveEdit(p,save);
  assert.equal(JSON.parse(await p.raw()).snapshots[0].balance,fixture.snapshots[0].balance,'Opening and saving without changes must never round actual file bytes');
  assert.equal(prefill,'200.12345','Exact imported balance must be prefilled, not rounded');
  assert.equal(await p.raw(),raw);assert.equal(await p.writes(),0);
  save=await edit(p);await value(p).fill('0200.1234500');await saveEdit(p,save);
  assert.equal(await p.raw(),raw);assert.equal(await p.writes(),0);
  console.log('[PASS] Exact imported precision and formatting-only no-op perform zero writes');

  save=await edit(p);
  for(const bad of ['','-10','abc10','1e20','1,2','20.123','1,000,000,000,000,000.01']) {
    await value(p).fill(bad);assert.equal(await value(p).inputValue(),bad,'Invalid input must remain visible, not sanitized into a different amount');
    assert(await save.isDisabled(),'Malformed/blank amount blocks Save');
    assert.equal(await value(p).getAttribute('aria-invalid'),'true');
    assert.equal(await p.raw(),raw);
  }
  await value(p).fill('200.12345');await date(p).fill('2026-12-16');await saveEdit(p,save);
  let doc=JSON.parse(await p.raw());assert.equal(doc.meta.revision,6);assert.equal(doc.snapshots.length,1);
  assert.deepEqual(doc.snapshots[0],{...fixture.snapshots[0],date:'2026-12-16'});
  assert.equal(await p.writes(),1);
  console.log('[PASS] Invalid edits fail closed; date-only move preserves exact amount, ID, note and extension');

  save=await edit(p);await value(p).fill('0');await save.dblclick();await value(p).waitFor({state:'hidden'});
  doc=JSON.parse(await p.raw());assert.equal(doc.meta.revision,7);assert.equal(doc.snapshots[0].balance,0);assert.equal(await p.writes(),2);
  assert.deepEqual(doc.snapshots[0].notes,fixture.snapshots[0].notes);
  await p.close();console.log('[PASS] Explicit zero, rapid double-click commits once, existing note retained');

  const id=await profile('id');save=await edit(id);assert.equal(await value(id).inputValue(),'200,12345');
  await value(id).fill('200,123450');await saveEdit(id,save);assert.equal(await id.writes(),0);
  save=await edit(id);await value(id).fill('1.234,56');await saveEdit(id,save);
  assert.equal(JSON.parse(await id.raw()).snapshots[0].balance,1234.56);
  assert.equal(await id.writes(),1);await id.close();console.log('[PASS] Indonesian imported precision no-op and valid decimal edit on 320px');

  const adding=await profile(), before=await adding.raw();
  await adding.dialog.getByRole('button',{name:'Add snapshot',exact:true}).click();
  const add=adding.dialog.getByRole('textbox',{name:'New snapshot balance'}), addDate=adding.dialog.getByLabel('New snapshot date');
  const addSave=adding.dialog.getByRole('button',{name:'Save',exact:true});
  for(const bad of ['-4','a21','', '1.234']){await add.fill(bad);assert.equal(await add.inputValue(),bad);assert(await addSave.isDisabled());assert.equal(await adding.raw(),before);}
  await addDate.fill(originalDate);await add.fill('200.1234500');await addSave.click();await add.waitFor({state:'hidden'});
  assert.equal(await adding.raw(),before);assert.equal(await adding.writes(),0);
  await adding.dialog.getByRole('button',{name:'Add snapshot',exact:true}).click();await addDate.fill(day);await add.fill('0');await addSave.click();await add.waitFor({state:'hidden'});
  doc=JSON.parse(await adding.raw());assert.equal(doc.meta.revision,6);assert.deepEqual(doc.snapshots[0],fixture.snapshots[0]);assert.equal(doc.snapshots.at(-1).balance,0);assert.equal(doc.snapshots.at(-1).date,day);assert.equal(await adding.writes(),1);
  await adding.close();console.log('[PASS] Inline add rejects malformed input; same-date no-op and explicit new-date zero retain history');
  const collisionFixture={...fixture,snapshots:[...fixture.snapshots,{id:'other-day',accountId:'cash',date:'2026-12-16',balance:350,note:'Another actual observation'}]};
  const collision=await profile('en',collisionFixture), collisionRaw=await collision.raw();
  save=await edit(collision,/Edit snapshot from Dec 15, 2026/);
  await date(collision).fill('2026-12-16');
  assert(await save.isDisabled(),'A date-only move must not silently delete another recorded balance');
  await collision.dialog.getByText('A balance is already recorded on this date. Choose another date.',{exact:true}).waitFor();
  assert.equal(await collision.raw(),collisionRaw);assert.equal(await collision.writes(),0);
  await collision.close();console.log('[PASS] Occupied-date move is blocked without erasing either snapshot');

  const conflict=await profile();save=await edit(conflict);await value(conflict).fill('333.33');
  const remote={...fixture,meta:{...fixture.meta,revision:6},snapshots:[...fixture.snapshots,{id:'other-device',accountId:'cash',date:'2026-12-16',balance:444}]};
  const remoteRaw=JSON.stringify(remote);await disk(conflict.page,'precision.json',remoteRaw);
  await save.click();await conflict.page.getByRole('heading',{name:'Recovery copy',exact:true}).waitFor();
  assert.equal(await conflict.raw(),remoteRaw);assert.equal(await conflict.writes(),0);
  const rescue=JSON.parse(await downloadText(conflict.page,conflict.page.getByRole('button',{name:'Download recovery JSON',exact:true})));
  assert.deepEqual(rescue.snapshots,[{...fixture.snapshots[0],balance:333.33}]);
  await conflict.close();console.log('[PASS] External stale-file edit retains newer bytes and isolated rejected-precision recovery');

  assert.deepEqual(errors,[]);console.log('Inline snapshot safety: 7 groups passed.');
} finally {await browser.close();await server.close();}
