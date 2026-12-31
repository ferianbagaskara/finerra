import { openSavedRecovery } from './browser-file-helpers.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { installFileHarness, openFile, disk, downloadText } from './browser-file-helpers.mjs';

const baseline=process.env.FINERRA_FORMS_BASELINE_DIST;
const shots=process.env.FINERRA_FORMS_SCREENSHOTS;if(shots)mkdirSync(shots,{recursive:true});
const server=await preview({...(baseline?{build:{outDir:baseline}}:{}),preview:{host:'127.0.0.1',port:0}});
const url=server.resolvedUrls.local[0].replace(/\x1B\[[0-9;]*m/g,'');
const executablePath=[process.env.CHROMIUM_PATH,'/usr/bin/google-chrome','/usr/bin/chromium'].filter(Boolean).find(existsSync);
const browser=await chromium.launch({...(executablePath?{executablePath}:{}),headless:true});
const day='2026-12-30', filename='forms-synthetic.json', errors=[];
const fixture={schemaVersion:1,meta:{revision:12,updatedAt:'2026-12-29T00:00:00Z',currency:'IDR',ext:'keep'},accounts:[{id:'cash',name:'Precision account',tier:'full_liquid',category:'  imported category  ',extension:'keep'}],snapshots:[{id:'cash-old',accountId:'cash',date:'2026-12-15',balance:200.12345,note:'Existing precise balance'}],selfDebtItems:[{id:'purchase',name:'Precision purchase',purchasePrice:1000.123456,boughtDate:'2026-01-01',refreshDate:'2028-01-01',category:'  imported category  ',note:'  imported note  ',extension:{keep:true}}],extension:'keep root'};
async function profile({lang='en',width=1440,theme='light',data=fixture}={}) {
  const context=await browser.newContext({viewport:{width,height:width<=390?568:900},colorScheme:theme,serviceWorkers:'block'});
  await installFileHarness(context);
  await context.addInitScript(({day,lang})=>{const Native=Date;class Clock extends Native{constructor(...args){super(...(args.length?args:[day+'T12:00:00Z']));}static now(){return new Native(day+'T12:00:00Z').getTime();}}window.Date=Clock;localStorage.setItem('finerra-lang',lang);window.__csp=[];document.addEventListener('securitypolicyviolation',e=>window.__csp.push(e.violatedDirective));},{day,lang});
  const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith(url)&&!r.url().startsWith('blob:')&&!r.url().startsWith('data:'))errors.push(r.url());});
  await page.goto(url);await openFile(page,JSON.stringify(data,null,2)+'\n',filename);
  return {context,page,lang,dialog:page.getByRole('dialog'),raw:()=>disk(page,filename),writes:()=>page.evaluate(()=>window.__writes),async close(){assert.deepEqual(await page.evaluate(()=>window.__csp),[]);await context.close();}};
}
async function go(p,tab){await p.page.locator('nav:visible').getByRole('button',{name:tab,exact:true}).click();await p.page.getByRole('heading',{name:tab,exact:true}).waitFor();}
async function addAccount(p,name='Synthetic account'){await go(p,'Wealth');await p.page.getByRole('button',{name:p.lang==='en'?'Add account':'Tambah rekening',exact:true}).first().click();await p.dialog.locator('#account-name').fill(name);return p.dialog.getByRole('button',{name:p.lang==='en'?'Add account':'Tambah rekening',exact:true});}
async function addPurchase(p,name='Synthetic purchase'){await go(p,'Self-Debt');await p.page.getByRole('button',{name:p.lang==='en'?'Add purchase':'Tambah barang',exact:true}).first().click();await p.dialog.locator('#sd-name').fill(name);return p.dialog.getByRole('button',{name:p.lang==='en'?'Add purchase':'Tambah barang',exact:true});}
async function editPurchase(p){await go(p,'Self-Debt');await p.page.getByRole('button',{name:'Precision purchase',exact:true}).click();await p.dialog.locator('#sd-price').waitFor();return p.dialog.getByRole('button',{name:p.lang==='en'?'Save changes':'Simpan perubahan',exact:true});}
async function editAccount(p){await go(p,'Wealth');await p.page.getByRole('button',{name:'Precision account',exact:true}).click();await p.dialog.locator('#account-name').waitFor();return p.dialog.getByRole('button',{name:p.lang==='en'?'Save changes':'Simpan perubahan',exact:true});}
async function closePanel(p){await editPurchase(p);await p.dialog.getByRole('button',{name:'Close early (broken / sold)',exact:true}).click();await p.dialog.locator('#sd-resale').waitFor();return p.dialog.getByRole('button',{name:'Mark closed early',exact:true});}
async function save(p,button){await button.click();await p.dialog.waitFor({state:'hidden'});}
async function unchanged(p,raw,writes=0){assert.equal(await p.raw(),raw);assert.equal(await p.writes(),writes);}
async function invalid(p,input,button,raw,values){for(const bad of values){await input.fill(bad);assert.equal(await input.inputValue(),bad,'Malformed raw input must remain visible');assert(await button.isDisabled(),'Invalid amount must block save');if(bad.trim()&&bad!=='0')assert.equal(await input.getAttribute('aria-invalid'),'true');await unchanged(p,raw);}}
async function editorLayout(p,field,saveButton,label) {
  await field.scrollIntoViewIfNeeded();
  const bounds=await p.dialog.boundingBox(),input=await field.boundingBox(),footer=await saveButton.boundingBox(),viewport=p.page.viewportSize();
  assert(bounds.x>=-1&&bounds.y>=-1&&bounds.x+bounds.width<=viewport.width+1&&bounds.y+bounds.height<=viewport.height+1,`${label}: dialog fits the actual viewport`);
  assert(input.x>=bounds.x-1&&input.x+input.width<=bounds.x+bounds.width+1,`${label}: amount control not horizontally clipped`);
  assert(footer.y>=0&&footer.y+footer.height<=viewport.height+1,`${label}: actual footer or action remains reachable`);
  if(shots)await p.page.screenshot({path:`${shots}/${label}.png`});
}
const pass=message=>console.log('[PASS]',message);
try {
  if(baseline) {
    const a=await profile();let button=await addAccount(a);await a.dialog.locator('#account-initial-balance').fill('-10');const displayed=await a.dialog.locator('#account-initial-balance').inputValue();await save(a,button);let data=JSON.parse(await a.raw());assert.equal(data.snapshots.at(-1).balance,10);console.log('[RED VERIFIED] initial -10 displayed',displayed,'and persisted +10');await a.close();
    const b=await profile();button=await addAccount(b);await b.dialog.locator('#account-initial-balance').fill('abc');await save(b,button);data=JSON.parse(await b.raw());assert.equal(data.accounts.length,fixture.accounts.length+1);assert.equal(data.snapshots.length,fixture.snapshots.length);console.log('[RED VERIFIED] nonblank abc initial balance silently became optional blank and account saved');await b.close();
    const c=await profile();button=await addPurchase(c);await c.dialog.locator('#sd-price').fill('-19.999');const cDisplay=await c.dialog.locator('#sd-price').inputValue();await save(c,button);data=JSON.parse(await c.raw());assert.equal(data.selfDebtItems.at(-1).purchasePrice,19.99);console.log('[RED VERIFIED] purchase -19.999 displayed',cDisplay,'and persisted 19.99');await c.close();
    const d=await profile();button=await editPurchase(d);const imported=await d.dialog.locator('#sd-price').inputValue();await save(d,button);data=JSON.parse(await d.raw());assert.equal(data.selfDebtItems[0].purchasePrice,1000.12);assert.equal(data.meta.revision,13);assert.equal(data.selfDebtItems[0].note,'imported note');console.log('[RED VERIFIED] untouched purchase displayed',imported,'and actual file price 1000.123456→1000.12, note trimmed, revision advanced');await d.close();
    const e=await profile();button=await closePanel(e);await e.dialog.locator('#sd-resale').fill('abc');await save(e,button);data=JSON.parse(await e.raw());assert.equal(data.selfDebtItems[0].closedEarlyDate,day);assert.equal(data.selfDebtItems[0].resalePrice,undefined);console.log('[RED VERIFIED] malformed nonempty resale abc silently omitted while closing purchase');await e.close();
    const f=await profile();button=await editAccount(f);await save(f,button);data=JSON.parse(await f.raw());assert.equal(data.meta.revision,13);assert.equal(data.accounts[0].category,'imported category');console.log('[RED VERIFIED] account unchanged Save trimmed category and incremented revision');await f.close();
    assert.fail('Six actual persisted-data defects reproduced on prior public main.');
  }

  const a=await profile(), original=await a.raw();let button=await addAccount(a);const initial=a.dialog.locator('#account-initial-balance');
  await invalid(a,initial,button,original,['-10','abc','abc10','1e20','1,2','9.999','1,000,000,000,000,001','999,999,999,999,999.99']);await editorLayout(a,initial,button,'account-invalid-desktop');
  await initial.fill('0');await button.dblclick();await a.dialog.waitFor({state:'hidden'});let data=JSON.parse(await a.raw());
  assert.equal(data.meta.revision,13);assert.equal(data.accounts.length,2);assert.equal(data.snapshots.at(-1).balance,0);assert.equal(await a.writes(),1);assert.deepEqual(data.snapshots[0],fixture.snapshots[0]);
  button=await addAccount(a,'No initial observation');await save(a,button);data=JSON.parse(await a.raw());assert.equal(data.meta.revision,14);assert.equal(data.accounts.length,3);assert.equal(data.snapshots.length,2);assert.equal(await a.writes(),2);
  await a.close();pass('initial amount strict: malformed not erased, explicit zero writes one observation, optional blank none, rapid double-submit once');

  const idInitial=await profile({lang:'id',width:320,theme:'dark',data:{...fixture,meta:{...fixture.meta,currency:'USD'}}}),idRaw=await idInitial.raw();
  button=await addAccount(idInitial,'ID currency synthetic');const idField=idInitial.dialog.locator('#account-initial-balance');
  await invalid(idInitial,idField,button,idRaw,['-10','abc','1,2,3','1.000,001']);await editorLayout(idInitial,idField,button,'account-invalid-320-id');
  await idField.fill('1.234,56');await save(idInitial,button);data=JSON.parse(await idInitial.raw());assert.equal(data.snapshots.at(-1).balance,1234.56);assert.equal(data.meta.currency,'USD');assert.equal(await idInitial.writes(),1);await idInitial.close();pass('ID localized initial amount and USD label preserve exact numeric value, no conversion');

  const ac=await profile(),acRaw=await ac.raw();button=await editAccount(ac);await save(ac,button);await unchanged(ac,acRaw);button=await editAccount(ac);await ac.dialog.locator('#account-name').fill('Updated precision account');await save(ac,button);data=JSON.parse(await ac.raw());assert.deepEqual(data.accounts[0],{...fixture.accounts[0],name:'Updated precision account'});assert.deepEqual(data.snapshots,fixture.snapshots);assert.equal(data.meta.revision,13);assert.equal(await ac.writes(),1);await ac.close();pass('account no-op zero writes; metadata-only preserves raw category, extensions and all imported snapshot precision');

  const history=await profile();button=await editAccount(history);
  await history.dialog.locator('details > summary').filter({hasText:'Balance history'}).click();
  await history.dialog.getByRole('button',{name:'Add snapshot',exact:true}).click();
  const newSnapshot=history.dialog.getByRole('textbox',{name:'New snapshot balance',exact:true});
  await newSnapshot.fill('300.25');await history.dialog.getByRole('button',{name:'Save',exact:true}).click();await newSnapshot.waitFor({state:'hidden'});
  data=JSON.parse(await history.raw());assert.equal(data.meta.revision,13);assert.equal(data.snapshots.at(-1).balance,300.25);
  await history.dialog.getByRole('button',{name:'Edit snapshot from Dec 30, 2026',exact:true}).click();
  const historyValue=history.dialog.getByRole('textbox',{name:'Edit snapshot balance',exact:true});await historyValue.fill('333.33');await historyValue.locator('xpath=ancestor::li').getByRole('button',{name:'Save',exact:true}).click();await historyValue.waitFor({state:'hidden'});
  data=JSON.parse(await history.raw());assert.equal(data.meta.revision,14);assert.equal(data.snapshots.at(-1).balance,333.33);
  const deleteButton=history.dialog.getByRole('button',{name:'Delete snapshot from Dec 30, 2026',exact:true});const row=history.dialog.locator('li').filter({hasText:'Dec 30, 2026'});await deleteButton.click();await row.getByRole('button',{name:'Confirm',exact:true}).click();await row.waitFor({state:'hidden'});
  data=JSON.parse(await history.raw());assert.equal(data.meta.revision,15);assert.deepEqual(data.snapshots,fixture.snapshots);
  await history.dialog.locator('#account-name').fill('After verified history');await save(history,button);data=JSON.parse(await history.raw());
  assert.equal(data.meta.revision,16);assert.deepEqual(data.accounts[0],{...fixture.accounts[0],name:'After verified history'});assert.deepEqual(data.snapshots,fixture.snapshots);assert.deepEqual(data.selfDebtItems,fixture.selfDebtItems);assert.equal(await history.writes(),4);
  await history.close();pass('same account dialog verified Add/Edit/Delete history then ordinary metadata Save, four exact intended writes without rebase across other mutations');

  const p=await profile(),pRaw=await p.raw();button=await addPurchase(p);const price=p.dialog.locator('#sd-price');
  await invalid(p,price,button,pRaw,['','-19.999','abc10','0','1e20','1,2','10.123','999,999,999,999,999.99']);await editorLayout(p,price,button,'purchase-invalid-desktop');
  await price.fill('1,234.50');await button.dblclick();await p.dialog.waitFor({state:'hidden'});data=JSON.parse(await p.raw());
  assert.equal(data.meta.revision,13);assert.equal(data.selfDebtItems.length,2);assert.equal(data.selfDebtItems.at(-1).purchasePrice,1234.5);assert.equal(await p.writes(),1);
  await p.close();pass('purchase amount strict positive: malformed/zero rejected, valid amount and double-click exactly one write');

  for(const lang of ['en','id']){
    const edit=await profile({lang,width:lang==='id'?320:1440,theme:lang==='id'?'dark':'light'}),raw=await edit.raw();
    button=await editPurchase(edit);const field=edit.dialog.locator('#sd-price');
    assert.equal(await field.inputValue(),lang==='en'?'1,000.123456':'1.000,123456');if(lang==='id')await editorLayout(edit,field,button,'purchase-exact-320-id');await save(edit,button);await unchanged(edit,raw);
    button=await editPurchase(edit);await field.fill(lang==='en'?'01000.12345600':'01000,12345600');await save(edit,button);await unchanged(edit,raw);
    button=await editPurchase(edit);await edit.dialog.locator('#sd-note').fill('New deliberate note');await save(edit,button);
    data=JSON.parse(await edit.raw());assert.deepEqual(data.selfDebtItems[0],{...fixture.selfDebtItems[0],note:'New deliberate note'});assert.equal(data.meta.revision,13);assert.equal(await edit.writes(),1);
    button=await editPurchase(edit);await field.fill(lang==='en'?'12.34':'12,34');await save(edit,button);data=JSON.parse(await edit.raw());
    assert.equal(data.meta.revision,14);assert.equal(data.selfDebtItems[0].purchasePrice,12.34);assert.equal(await edit.writes(),2);assert.equal(data.selfDebtItems[0].note,'New deliberate note');await edit.close();pass(`purchase ${lang}: exact prefill, no-op/format-only zero writes, note-only preservation and valid amount`);
  }

  for(const resale of ['', '0', '123.45']){
    const closing=await profile(),raw=await closing.raw();button=await closePanel(closing);const field=closing.dialog.locator('#sd-resale');
    await invalid(closing,field,button,raw,['-10','abc','abc10','1,2','10.123','1e20']);
    await field.fill(resale);
    const closeDate=closing.dialog.locator('#sd-close-date');await closeDate.fill('2025-12-31');assert(await button.isDisabled());await unchanged(closing,raw);await closeDate.fill(day);
    if(resale==='0'){await button.dblclick();await closing.dialog.waitFor({state:'hidden'});}else await save(closing,button);
    data=JSON.parse(await closing.raw());
    assert.deepEqual(data.selfDebtItems[0],{...fixture.selfDebtItems[0],closedEarlyDate:day,...(resale!==''?{resalePrice:Number(resale)}:{})});assert.equal(data.meta.revision,13);assert.equal(await closing.writes(),1);
    await closing.close();pass(`resale input: invalid amount/date blocked, ${resale===''?'optional blank':resale==='0'?'explicit zero (double-click once)':'valid positive amount'} preserved distinctly`);
  }

  // External file materialization after a form opened: the rejected user edit is
  // recoverable, but cannot overwrite the newer file or silently round precision.
  const stale=await profile();button=await editPurchase(stale);await stale.dialog.locator('#sd-note').fill('Rejected attempt');
  const newer={...fixture,meta:{...fixture.meta,revision:13},selfDebtItems:[{...fixture.selfDebtItems[0],note:'Newer external note'}]},newerRaw=JSON.stringify(newer);
  await disk(stale.page,filename,newerRaw);await button.click();await stale.page.getByRole('heading',{name:'Recovery copy',exact:true}).waitFor();
  assert.equal(await stale.raw(),newerRaw);assert.equal(await stale.writes(),0);
  const attempt=JSON.parse(await downloadText(stale.page,stale.page.getByRole('button',{name:'Download recovery JSON',exact:true})));
  assert.deepEqual(attempt.selfDebtItems[0],{...fixture.selfDebtItems[0],note:'Rejected attempt'});await stale.close();pass('stale external purchase write preserves exact newer bytes and precise rejected recovery');

  const failed=await profile(),failedRaw=await failed.raw();button=await editPurchase(failed);await failed.dialog.locator('#sd-price').fill('999.99');
  await failed.page.evaluate(()=>window.__fileTest.failWrite=true);await button.click();await failed.page.getByRole('heading',{name:'Recovery copy',exact:true}).waitFor();await unchanged(failed,failedRaw);
  const rescue=JSON.parse(await downloadText(failed.page,failed.page.getByRole('button',{name:'Download recovery JSON',exact:true})));assert.equal(rescue.selfDebtItems[0].purchasePrice,999.99);assert.deepEqual(rescue.snapshots,fixture.snapshots);
  await failed.page.evaluate(()=>window.__fileTest.failWrite=false);await failed.page.getByRole('button',{name:'Save recovery to new file',exact:true}).click();await openSavedRecovery(failed.page);await failed.page.getByRole('heading',{name:'Overview',exact:true}).waitFor();assert.deepEqual(JSON.parse(await disk(failed.page,'recovered.json')),rescue);assert.equal(await failed.raw(),failedRaw);await failed.close();pass('failed purchase write keeps intended precise rescue, Save As actual file verified and original unchanged');
  assert.deepEqual(errors,[]);console.log('Financial forms: 12 scenario groups passed.');
} finally {await browser.close();await server.close();}
