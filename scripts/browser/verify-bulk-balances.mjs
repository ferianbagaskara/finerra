import { openSavedRecovery } from './browser-file-helpers.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { installFileHarness, openFile, disk, downloadText } from './browser-file-helpers.mjs';

const executablePath=[process.env.CHROMIUM_PATH,'/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].filter(Boolean).find(existsSync);
const previous=process.env.FINERRA_BULK_BASELINE_DIST;
const server=await preview({...(previous?{build:{outDir:previous}}:{}),preview:{host:'127.0.0.1',port:0}});
const url=server.resolvedUrls.local[0].replace(/\x1B\[[0-9;]*m/g,'');
const browser=await chromium.launch({...(executablePath?{executablePath}:{}),headless:true});
const today='2026-12-29', last='2026-12-15', errors=[];
const fixture={schemaVersion:1,meta:{revision:5,updatedAt:'2026-12-28T00:00:00.000Z',currency:'IDR',extension:'keep'},accounts:[{id:'cash',name:'Precision cash',tier:'full_liquid',createdAt:'2026-01-01'},{id:'locked',name:'Deposit',tier:'non_liquid',createdAt:'2026-01-01'},{id:'unrecorded',name:'Unrecorded account',tier:'semi_liquid',createdAt:'2026-01-01'}],snapshots:[{id:'cash-old',accountId:'cash',date:'2026-11-30',balance:100,note:'Original history'},{id:'cash-latest',accountId:'cash',date:last,balance:200.12345,notes:{cash:'Existing legacy note'},extension:'preserve'},{id:'locked-old',accountId:'locked',date:'2026-11-30',balance:300,note:'Keep deposit'}],selfDebtItems:[]};
let groups=0;const pass=message=>{groups++;console.log(`[PASS] ${message}`);};
async function makePage({width=1440,height=900,theme='light',lang='en',data=fixture,holdFonts=false,font=16}={}) {
 const context=await browser.newContext({viewport:{width,height},colorScheme:theme,serviceWorkers:'block',hasTouch:width<960});await installFileHarness(context);
 const heldFonts=[];let release=!holdFonts;
 if(holdFonts)await context.route(/\.woff2?(?:\?.*)?$/,route=>{if(release)return route.continue();heldFonts.push(route);});
 await context.addInitScript(({theme,lang})=>{const RealDate=Date;class Clock extends RealDate{constructor(...args){super(...(args.length?args:['2026-12-29T05:00:00Z']));}static now(){return new RealDate('2026-12-29T05:00:00Z').getTime();}}window.Date=Clock;localStorage.setItem('finerra-lang',lang);localStorage.setItem('finerra-theme',theme);window.__bulkCsp=[];document.addEventListener('securitypolicyviolation',e=>window.__bulkCsp.push(e.violatedDirective));},{theme,lang});
 const page=await context.newPage();page.setDefaultTimeout(9000);if(font!==16){const cdp=await context.newCDPSession(page);await cdp.send('Page.setFontSizes',{fontSizes:{standard:font,fixed:font}});}page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith(url))errors.push(r.url());});await page.goto(url,holdFonts?{waitUntil:'domcontentloaded'}:{});await openFile(page,data,'bulk-synthetic.json');
 return {page,context,lang,heldFonts,raw:()=>disk(page,'bulk-synthetic.json'),async releaseFonts(){release=true;await Promise.all(heldFonts.map(route=>route.continue()));await page.evaluate(()=>document.fonts.ready);},async close(){assert.deepEqual(await page.evaluate(()=>window.__bulkCsp),[]);await context.close();}};
}
async function openUpdate(page,lang='en'){await page.getByRole('button',{name:lang==='en'?'Update balances':'Perbarui saldo',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.waitFor();await dialog.locator('#bulk-input-cash').waitFor();return dialog;}
const cash=p=>p.locator('#bulk-input-cash'), deposit=p=>p.locator('#bulk-input-locked'), unrecorded=p=>p.locator('#bulk-input-unrecorded');
const save=(p,lang='en')=>p.getByRole('button',{name:lang==='en'?'Save balances':'Simpan saldo',exact:true});
const parse=async session=>JSON.parse(await session.raw());
async function assertUntouched(session,raw){assert.equal(await session.raw(),raw);}
async function compactGeometry(page,dialog,label) {
 const field=dialog.locator('input[id^="bulk-input-"]').first();
 const g=await field.evaluate(e=>{const r=e.parentElement.getBoundingClientRect(),body=e.closest('.overflow-y-auto'),b=body.getBoundingClientRect();return {height:r.height,visible:Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top),margin:b.bottom-r.bottom,scrollTop:body.scrollTop,scrollWidth:body.scrollWidth,clientWidth:body.clientWidth};});
 assert(g.height>=44&&g.visible>=g.height-.5&&g.margin>=12&&g.scrollTop===0,`${label}: full 44px first amount with >=12px spare space and no scroll; observed ${JSON.stringify(g)}`);
 assert(g.scrollWidth<=g.clientWidth+1,`${label}: no horizontal clipping`);
 const lang=await page.evaluate(()=>localStorage.getItem('finerra-lang'));
 for(const name of lang==='en'?['Cancel','Save balances']:['Batal','Simpan saldo']){
  const b=await dialog.getByRole('button',{name,exact:true}).boundingBox();
  assert(b&&b.height>=44&&b.y>=0&&b.y+b.height<=page.viewportSize().height&&b.x>=0&&b.x+b.width<=page.viewportSize().width+1,`${label}: persistent ${name} is a fully visible 44px action`);
 }
 return g;
}
async function centered(page,dialog){const rect=await dialog.boundingBox(),viewport=page.viewportSize();assert(rect.width<=560.5&&rect.x>=15.5&&rect.y>=15.5&&rect.x+rect.width<=viewport.width-15.5&&rect.y+rect.height<=viewport.height-15.5,`Dialog bounds ${JSON.stringify(rect)}`);assert(Math.abs(rect.x+rect.width/2-viewport.width/2)<=1.5&&Math.abs(rect.y+rect.height/2-viewport.height/2)<=1.5,'Update balances must be centered');}
try {
 const session=await makePage(),{page}=session,original=await session.raw();let dialog=await openUpdate(page);
 assert.equal(await dialog.getByRole('checkbox').count(),0,'Remove account selection checkboxes');assert.equal(await dialog.getByRole('button',{name:'Select all',exact:true}).count(),0,'Remove selection toolbar');await centered(page,dialog);if(process.env.FINERRA_BULK_SCREENSHOTS)await page.screenshot({path:`${process.env.FINERRA_BULK_SCREENSHOTS}/desktop-light.png`});
 assert.equal(await dialog.getByRole('textbox',{name:'Precision cash balance (IDR)',exact:true}).count(),1,'Account balance has one clear contextual native accessible name');assert.equal(await cash(page).evaluate(e=>e.labels.length),1,'Exactly one native label');assert.equal(await cash(page).inputValue(),'200.12345','Prefill exact imported balance without rounding');assert.equal(await deposit(page).inputValue(),'300');assert.equal(await unrecorded(page).inputValue(),'0');assert(await save(page).isDisabled());
 await cash(page).fill('0200.1234500');await deposit(page).fill('300.00');await unrecorded(page).fill('0.00');assert(await save(page).isDisabled(),'Formatting alone is not a change');await page.locator('#bulk-snapshot-date').fill(last);assert.equal(await page.getByRole('button',{name:'Load date',exact:true}).count(),0,'Formatting must not mark form dirty');assert.equal(await cash(page).inputValue(),'200.12345');await page.locator('#bulk-snapshot-date').fill(today);await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await assertUntouched(session,original);pass('No selection, centered editor, exact imported prefill, formatting/date change and no-op keep bytes');
 dialog=await openUpdate(page);await deposit(page).fill('0');for(const invalid of ['','-10','abc10','1e20','1,2','10.123','1,000,000,000,000,000.01']){await cash(page).fill(invalid);assert(await save(page).isDisabled(),`Invalid amount ${invalid} must block entire batch`);await assertUntouched(session,original);}await page.getByRole('button',{name:'Cancel',exact:true}).click();await dialog.waitFor({state:'hidden'});await assertUntouched(session,original);pass('Mixed invalid input blocks all writes; Cancel leaves exact original');
 dialog=await openUpdate(page);await cash(page).fill('250.12');await page.locator('#bulk-note-cash').fill('Updated cash');await save(page).click();await dialog.waitFor({state:'hidden'});let saved=await parse(session);assert.equal(saved.meta.revision,fixture.meta.revision+1);assert.equal(saved.snapshots.length,fixture.snapshots.length+1);assert.deepEqual(saved.snapshots.slice(0,fixture.snapshots.length),fixture.snapshots);assert.equal(saved.snapshots.at(-1).balance,250.12);assert.equal(saved.snapshots.at(-1).note,'Updated cash');assert.equal(await page.evaluate(()=>window.__writes),1);pass('Only one changed account creates one snapshot; untouched legacy notes/history/recency exact');
 dialog=await openUpdate(page);await cash(page).fill('250.1200');await deposit(page).fill('0');await unrecorded(page).fill('50');await save(page).dblclick();await dialog.waitFor({state:'hidden'});let multiple=await parse(session);assert.equal(multiple.meta.revision,saved.meta.revision+1);assert.deepEqual(multiple.snapshots.slice(0,saved.snapshots.length),saved.snapshots);assert.equal(multiple.snapshots.length,saved.snapshots.length+2);assert.equal(multiple.snapshots.find(s=>s.accountId==='locked'&&s.date===today).balance,0);assert.equal(multiple.snapshots.find(s=>s.accountId==='unrecorded'&&s.date===today).balance,50);assert.equal(await page.evaluate(()=>window.__writes),2);pass('Multiple meaningful changes including explicit zero commit once; formatting-only row untouched');
 dialog=await openUpdate(page);await page.locator('#bulk-snapshot-date').fill(last);assert.equal(await cash(page).inputValue(),'200.12345');await page.locator('#bulk-note-cash').fill('Corrected legacy note');await save(page).click();await dialog.waitFor({state:'hidden'});let note=await parse(session);assert.equal(note.snapshots.length,multiple.snapshots.length);assert.equal(note.meta.revision,multiple.meta.revision+1);let exact=note.snapshots.find(s=>s.id==='cash-latest');assert.equal(exact.date,last);assert.equal(exact.balance,200.12345);assert.equal(exact.note,'Corrected legacy note');assert.equal(exact.extension,'preserve');assert.deepEqual(note.snapshots.filter(s=>s.id!=='cash-latest'),multiple.snapshots.filter(s=>s.id!=='cash-latest'));pass('Deliberate exact-date note edit changes same history only, never rounds its balance');
 const rawNote=await session.raw();dialog=await openUpdate(page);await page.locator('#bulk-snapshot-date').fill('2026-12-28');await page.locator('#bulk-note-locked').fill('Do not invent snapshot');assert(await save(page).isDisabled(),'No exact-date record: note cannot invent a new snapshot');await dialog.getByText('Change this balance to add a note for this date.').first().waitFor();await page.getByRole('button',{name:'Cancel',exact:true}).click();await dialog.waitFor({state:'hidden'});await assertUntouched(session,rawNote);await session.close();pass('Note-only on new date blocks recording unchanged balance');
 const mobileData={...fixture,accounts:[...fixture.accounts,...Array.from({length:8},(_,i)=>({id:`extra-${i}`,name:`Long synthetic account title ${i} for scroll verification`,tier:'full_liquid',createdAt:'2026-01-01'}))]};
 // Previously the real bundled font arriving after the first render could
 // change the fixed header by a complete line. Hold font requests deliberately,
 // then finish loading and prove both layouts leave usable editing space.
 const shortConfigurations=['en','id'].flatMap(lang=>['light','dark'].flatMap(theme=>[false,true].map(long=>({width:320,height:480,font:16,lang,theme,long}))));
 shortConfigurations.push({width:320,height:480,font:32,lang:'en',theme:'light',long:true},{width:320,height:480,font:32,lang:'id',theme:'dark',long:true},{width:640,height:450,font:32,lang:'en',theme:'dark',long:true},{width:640,height:450,font:32,lang:'id',theme:'light',long:true});
 for(const {width,height,font,lang,theme,long} of shortConfigurations){
  const data=structuredClone(mobileData);
  if(long){data.accounts[0].name='Primary shared household emergency savings account';data.snapshots[1].balance=98765432109876.25;}
  const m=await makePage({width,height,font,theme,lang,data,holdFonts:true});
  try{
   const raw=await m.raw();const d=await openUpdate(m.page,lang);assert.equal(await m.page.evaluate(()=>getComputedStyle(document.documentElement).fontSize),`${font}px`);
   await m.page.waitForFunction(()=>document.querySelector('#bulk-input-cash')?.value.length>0);
   assert(m.heldFonts.length>0,'Real local font requests are held rather than assuming fallback metrics');
   assert.equal(await m.page.evaluate(()=>document.fonts.status),'loading');
   await centered(m.page,d);await compactGeometry(m.page,d,`${lang}/${theme}/${long?'long':'normal'}/font-held`);
   await m.releaseFonts();assert.equal(await m.page.evaluate(()=>document.fonts.status),'loaded');
   await compactGeometry(m.page,d,`${lang}/${theme}/${long?'long':'normal'}/font-loaded`);
   const review=d.getByRole('button',{name:lang==='en'?'Review totals':'Tinjau total',exact:true});
   const bodyBefore=await d.locator('.overflow-y-auto').first().evaluate(e=>e.clientHeight);
   await cash(m.page).fill(lang==='en'?'300.12':'300,12');
   await review.click();
   const projection=d.getByRole('region',{name:lang==='en'?'Review totals':'Tinjau total',exact:true});
   await projection.and(m.page.locator(':focus')).waitFor();
   await projection.getByText(lang==='en'?'Projected total':'Proyeksi total',{exact:true}).waitFor();
   assert.equal(await projection.getByText(lang==='en'?'Rp 600.12':'Rp 600,12',{exact:true}).count(),1,'Live projection uses actual change');
   assert.equal(await d.locator('.overflow-y-auto').first().evaluate(e=>e.clientHeight),bodyBefore,'Review does not shrink or obscure the edit scroll body');
   await cash(m.page).fill(lang==='en'?'301.12':'301,12');
   assert.equal(await projection.getByText(lang==='en'?'Rp 601.12':'Rp 601,12',{exact:true}).count(),1,'Open review remains live while editing');
   for(const name of lang==='en'?['Cancel','Save balances']:['Batal','Simpan saldo']){
    const b=await d.getByRole('button',{name,exact:true}).boundingBox();
    assert(b&&b.height>=44&&b.y>=0&&b.y+b.height<=height,'Save/Cancel stay fixed when reviewing totals');
   }
   await d.getByRole('button',{name:lang==='en'?'Back to balances':'Kembali ke saldo',exact:true}).click();
   await projection.waitFor({state:'hidden'});
   await review.and(m.page.locator(':focus')).waitFor();
   await compactGeometry(m.page,d,'collapsed review');
   await cash(m.page).fill('-10');assert(await save(m.page,lang).isDisabled());
   await d.getByRole('button',{name:lang==='en'?'Cancel':'Batal',exact:true}).click();
   await d.waitFor({state:'hidden'});await assertUntouched(m,raw);assert.equal(await m.page.evaluate(()=>window.__writes),0);
   pass(`${width}x${height}/${font}px default ${lang}/${theme}/${long?'long':'normal'}: held/loaded font, complete input and spare space, review disclosure, fixed actions and exact no-write`);
  }finally{await m.close();}
 }
 const resizeReview=await makePage({width:320,height:480,theme:'dark',lang:'en',data:mobileData});
 try {
  const raw=await resizeReview.raw(),d=await openUpdate(resizeReview.page);
  const lastField=d.locator('input[id^="bulk-input-"]').last();
  await lastField.focus();
  const body=d.locator('.bulk-scroll');
  assert(await body.evaluate(e=>e.scrollTop)>100,'Actual edit is far down a long list');
  await d.getByRole('button',{name:'Review totals',exact:true}).click();
  await d.getByRole('region',{name:'Review totals',exact:true}).and(resizeReview.page.locator(':focus')).waitFor();
  await resizeReview.page.setViewportSize({width:320,height:700});
  await d.getByRole('button',{name:'Review totals',exact:true}).waitFor({state:'hidden'});
  await lastField.and(resizeReview.page.locator(':focus')).waitFor();
  assert(await lastField.evaluate(e=>{let r=e.getBoundingClientRect(),b=e.closest('.bulk-scroll').getBoundingClientRect();return r.top>=b.top-1&&r.bottom<=b.bottom+1;}),'Previous edited account is visibly focused after review disappears on resize');
  await d.getByText('Projected total',{exact:true}).waitFor();
  await d.getByRole('button',{name:'Cancel',exact:true}).click();await d.waitFor({state:'hidden'});
  await assertUntouched(resizeReview,raw);assert.equal(await resizeReview.page.evaluate(()=>window.__writes),0);
  pass('Review from last account: resizing to regular-height footer restores the visible prior input without a write');
 }finally{await resizeReview.close();}
 const mobile=await makePage({width:320,height:480,theme:'dark',lang:'id',data:mobileData});dialog=await openUpdate(mobile.page,'id');await centered(mobile.page,dialog);if(process.env.FINERRA_BULK_SCREENSHOTS)await mobile.page.screenshot({path:`${process.env.FINERRA_BULK_SCREENSHOTS}/mobile-dark.png`});assert.equal(await dialog.getByRole('checkbox').count(),0);const fields=dialog.locator('input[id^="bulk-input-"]');await compactGeometry(mobile.page,dialog,'Original 320px short-screen keyboard journey');await fields.first().locator('..').click({position:{x:5,y:22}});assert(await fields.first().evaluate(e=>e===document.activeElement),'Whole 44px labeled amount control focuses the balance input');await mobile.page.keyboard.press('Enter');assert(await fields.nth(1).evaluate(e=>e===document.activeElement),'Enter moves to next balance');await cash(mobile.page).fill('1.234,50');await save(mobile.page,'id').scrollIntoViewIfNeeded();const footer=await save(mobile.page,'id').boundingBox();assert(footer.y>=0&&footer.y+footer.height<=480,'Mobile Save reachable');assert(await mobile.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await mobile.page.keyboard.press('Control+Enter');await dialog.waitFor({state:'hidden'});assert.equal((await parse(mobile)).snapshots.find(s=>s.accountId==='cash'&&s.date===today).balance,1234.5);assert.equal(await mobile.page.evaluate(()=>window.__writes),1);await mobile.close();pass('320px centered scroll, accessible keyboard progression and Indonesian decimal save');
 const failure=await makePage();const before=await failure.raw();dialog=await openUpdate(failure.page);await cash(failure.page).fill('700');await failure.page.evaluate(()=>{window.__fileTest.failWrite=true;});await save(failure.page).click();await failure.page.getByRole('heading',{name:'Recovery copy',exact:true}).waitFor();await assertUntouched(failure,before);const recovered=JSON.parse(await downloadText(failure.page,failure.page.getByRole('button',{name:'Download recovery JSON',exact:true})));assert.equal(recovered.snapshots.find(s=>s.accountId==='cash'&&s.date===today).balance,700);assert.deepEqual(recovered.snapshots.slice(0,fixture.snapshots.length),fixture.snapshots);assert.equal(await failure.page.getByText('Updated 1 balance.',{exact:true}).count(),0);await failure.page.evaluate(()=>{window.__fileTest.failWrite=false;});await failure.page.getByRole('button',{name:'Save recovery to new file',exact:true}).click();await openSavedRecovery(failure.page);await failure.page.getByRole('heading',{name:'Overview',exact:true}).waitFor();await assertUntouched(failure,before);assert.deepEqual(JSON.parse(await disk(failure.page,'recovered.json')).snapshots,recovered.snapshots);dialog=await openUpdate(failure.page);assert(await save(failure.page).isDisabled(),'Recovered file reopens unchanged, no phantom save');await failure.page.keyboard.press('Escape');await failure.close();pass('Failed disk write retains exact original and intended recovery, verified new file reopens without phantom changes');
 const compact=await makePage({width:390,height:568,theme:'light',data:mobileData});await compact.page.getByRole('button',{name:'Hide balances'}).click();dialog=await openUpdate(compact.page);await centered(compact.page,dialog);const compactSave=await save(compact.page).boundingBox();assert(compactSave.y>=0&&compactSave.y+compactSave.height<=568);assert(await dialog.locator('input[id^="bulk-input-"]').last().count()>0);await compact.page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await compact.page.getByRole('button',{name:'Show balances'}).waitFor();await compact.close();pass('390px centered dialog keeps persistent footer and preserves privacy mode after cancel');
 const conflict=await makePage();dialog=await openUpdate(conflict.page);await cash(conflict.page).fill('800');const remote={...fixture,meta:{...fixture.meta,revision:6,updatedAt:'2026-12-29T06:00:00.000Z'},snapshots:[...fixture.snapshots,{id:'external',accountId:'locked',date:today,balance:700}]};const remoteRaw=JSON.stringify(remote);await disk(conflict.page,'bulk-synthetic.json',remoteRaw);await save(conflict.page).click();await conflict.page.getByRole('heading',{name:'Recovery copy',exact:true}).waitFor();assert.equal(await conflict.raw(),remoteRaw);const conflicted=JSON.parse(await downloadText(conflict.page,conflict.page.getByRole('button',{name:'Download recovery JSON',exact:true})));assert.equal(conflicted.snapshots.find(s=>s.accountId==='cash'&&s.date===today).balance,800);assert.equal(await conflict.page.getByText('Updated 1 balance.',{exact:true}).count(),0);await conflict.close();pass('External stale-file conflict retains exact newer bytes, attempted change only in recovery');
 assert.deepEqual(errors,[]);console.log(`Bulk balances: ${groups} scenario groups passed.`);
} finally {await browser.close();await server.close();}
