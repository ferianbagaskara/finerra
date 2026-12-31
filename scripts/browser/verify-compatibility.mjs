import { reloadAndOpenFile } from './browser-file-helpers.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium, firefox, webkit } from 'playwright-core';
import { preview } from 'vite';
import { kv, downloadText, navigateTab } from './browser-file-helpers.mjs';
import { assertNativeSelect } from './select-role.mjs';

// Explicitly selected engines must really launch and pass. No simulated
// browser support or skip on failure. Native OS picker UI is out of scope.
const requested=(process.env.FINERRA_COMPAT_ENGINES||'chromium,firefox,webkit').split(',').map(x=>x.trim()).filter(Boolean);
const types={chromium,firefox,webkit};
for(const engine of requested)assert(Object.hasOwn(types,engine),`Unknown browser ${engine}`);
const shots=process.env.FINERRA_COMPAT_SCREENSHOTS;
if(shots)mkdirSync(shots,{recursive:true});
const chromiumPath=[process.env.CHROMIUM_PATH,'/usr/bin/google-chrome','/usr/bin/chromium'].filter(Boolean).find(existsSync);
const server=await preview({preview:{host:'127.0.0.1',port:0}});
const url=server.resolvedUrls.local[0].replace(/\x1B\[[0-9;]*m/g,'');
const errors=[], results=[];
const journal='finerra:fallback-working-copy:v1';
const fixture={schemaVersion:1,meta:{revision:9,updatedAt:'2026-12-29T00:00:00Z',currency:'IDR'},accounts:[{id:'synthetic',name:'Synthetic café account',tier:'full_liquid'}],snapshots:[{id:'s',accountId:'synthetic',date:'2026-12-15',balance:123.456789,note:'Exact synthetic note'}],selfDebtItems:[]};
async function setup(browser,width,height,theme) {
  const context=await browser.newContext({viewport:{width,height},colorScheme:theme,reducedMotion:'reduce',serviceWorkers:'block'});
  await context.addInitScript(theme=>{
    localStorage.setItem('finerra-theme',theme);localStorage.setItem('finerra-lang','en');
    const Native=Date;class Clock extends Native{constructor(...args){super(...(args.length?args:['2026-12-30T12:00:00Z']));}static now(){return new Native('2026-12-30T12:00:00Z').getTime();}}window.Date=Clock;
    window.__compatCsp=[];document.addEventListener('securitypolicyviolation',e=>window.__compatCsp.push(e.violatedDirective));
  },theme);
  const page=await context.newPage();page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith(url)&&!r.url().startsWith('blob:')&&!r.url().startsWith('data:'))errors.push(r.url());});
  await page.goto(url);await page.getByRole('button',{name:'Try demo',exact:true}).waitFor();await page.evaluate(()=>document.fonts.ready);
  return {context,page};
}
async function assertLayout(page,width,where) {
  const m=await page.evaluate(()=>{
    const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,height:r.height};};
    const visible=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0;};
    return {
      overflow:document.documentElement.scrollWidth>innerWidth+1,
      header:[...document.querySelectorAll('header button')].filter(visible).map(rect),
      nav:[...document.querySelectorAll('nav')].filter(visible).map(n=>({rect:rect(n),buttons:[...n.querySelectorAll('button')].map(rect),current:n.querySelectorAll('[aria-current=page]').length})),
      tables:[...document.querySelectorAll('table')].filter(visible).map(t=>({rect:rect(t.parentElement),scrollWidth:t.parentElement.scrollWidth,clientWidth:t.parentElement.clientWidth,overflowX:getComputedStyle(t.parentElement).overflowX})),
    };
  });
  assert(!m.overflow,`${where}: page horizontal overflow at ${width}`);
  for(const box of m.header)assert(box.left>=-1&&box.right<=width+1,`${where}: clipped header control ${JSON.stringify(box)}`);
  for(const n of m.nav){
    assert(n.rect.left>=-1&&n.rect.right<=width+1&&n.current===1,`${where}: visible nav frame/active state`);
    for(const b of n.buttons)assert(b.left>=n.rect.left-1&&b.right<=n.rect.right+1,`${where}: clipped nav button`);
  }
  for(const t of m.tables){
    assert(t.rect.left>=-1&&t.rect.right<=width+1,`${where}: table wrapper clips page`);
    if(t.scrollWidth>t.clientWidth+1)assert(['auto','scroll'].includes(t.overflowX),`${where}: real table overflow has no scroll container`);
  }
}
async function settingKeyboard(page,width,height) {
  const trigger=page.getByRole('button',{name:'Open settings',exact:true});
  await trigger.focus();await page.keyboard.press('Enter');
  const panel=page.getByRole('group',{name:'Settings',exact:true});await panel.waitFor();
  const box=await panel.boundingBox();assert(box.x>=-1&&box.x+box.width<=width+1&&box.y>=-1&&box.y+box.height<=height+1,'Settings panel remains viewport-contained');
  await page.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
  await trigger.and(page.locator(':focus')).waitFor();
}
try {
  for(const engine of requested) {
    const browser=await types[engine].launch({headless:true,...(engine==='chromium'&&chromiumPath?{executablePath:chromiumPath}:{})});
    try {
      let scenarios=0, nativeCapability=null;
      for(const width of [320,390,768,1024,1440]) for(const theme of ['light','dark']){
        const height=width===320?480:width===390?844:900;
        const {context,page}=await setup(browser,width,height,theme);
        try {
          const native=await page.evaluate(()=>typeof window.showOpenFilePicker==='function'&&typeof window.showSaveFilePicker==='function');
          if(nativeCapability===null)nativeCapability=native;
          assert.equal(native,nativeCapability);
          assert.equal(await page.getByRole('button',{name:'Open existing file',exact:true}).isDisabled(),!native);
          assert.equal(await page.getByRole('button',{name:'Create new file',exact:true}).isDisabled(),!native);
          assert.equal(await page.locator('input[type=file]').count(),0);
          assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
          const welcome=await page.locator('main > section').first().boundingBox();
          assert(welcome.x>=0&&welcome.x+welcome.width<=width+1&&welcome.width<=561&&welcome.y>=0);
          await assertLayout(page,width,'welcome');
          await assertNativeSelect(page.locator('#welcome-currency'));
          if(engine==='chromium'&&width===390&&theme==='dark'){
            await page.emulateMedia({forcedColors:'active'});
            const forced=await page.locator('#welcome-currency').evaluate(e=>[matchMedia('(forced-colors: active)').matches,getComputedStyle(e).appearance,getComputedStyle(e.nextElementSibling).display]);
            assert.deepEqual(forced,[true,'auto','none'],'Native system arrow is restored in forced colors');
            await page.emulateMedia({forcedColors:'none'});
          }
          for(const c of await page.locator('main button:visible, main select:visible').all()){
            await c.scrollIntoViewIfNeeded();const b=await c.boundingBox();
            assert(b.x>=-1&&b.x+b.width<=width+1&&b.y>=-1&&b.y+b.height<=height+1,'Welcome controls reachable on short screen');
          }
          await page.evaluate(()=>scrollTo(0,0));
          if(shots&&((width===1440&&theme==='light')||(width===390&&theme==='dark')))await page.screenshot({path:`${shots}/finerra-${engine}-welcome-${width}-${theme}.png`});
          await settingKeyboard(page,width,height);
          await page.getByRole('button',{name:'Try demo',exact:true}).click();
          await page.getByRole('heading',{name:'Read-only demo',exact:true}).waitFor();
          for(const tab of ['Overview','Wealth','Self-Debt','Self-Plan','Insights']){
            const nav=page.locator('nav:visible');await navigateTab(page,tab,nav);
            const active=nav.locator('[aria-current=page]:visible');assert.equal(await active.count(),1);assert((await active.getAttribute('aria-label')||await active.textContent()).includes(tab));
            await assertLayout(page,width,tab);
            if(tab==='Self-Debt'&&width<768){
              const sort=page.locator('#self-debt-mobile-sort');
              await assertNativeSelect(sort);
              await sort.selectOption('monthlyBurn');
              assert.equal(await sort.inputValue(),'monthlyBurn');
              await assertNativeSelect(sort);
              if(shots&&width===390&&theme==='dark')await sort.locator('..').screenshot({path:`${shots}/finerra-${engine}-dark-sort.png`});
              await sort.selectOption('');
            }
            assert.equal(await page.getByRole('button',{name:'Update balances',exact:true}).count(),0);
            assert.equal(await page.getByRole('button',{name:'Add purchase',exact:true}).count(),0);
            assert.equal(await page.getByRole('button',{name:/File status and actions/}).count(),0);
            await page.evaluate(()=>scrollTo(0,0));
            if(shots&&((width===1440&&theme==='light')||(width===390&&theme==='dark'))&&['Wealth','Self-Debt'].includes(tab))await page.screenshot({path:`${shots}/finerra-${engine}-${tab.toLowerCase()}-${width}-${theme}.png`});
          }
          await settingKeyboard(page,width,height);
          await page.keyboard.press('Control+s');
          await reloadAndOpenFile(page);await page.getByRole('heading',{name:'Read-only demo',exact:true}).waitFor();
          assert.equal(await kv(page,journal),undefined,'Read-only demo must not write an emergency document');
          await page.getByRole('button',{name:'Exit demo',exact:true}).click();await page.getByRole('button',{name:'Try demo',exact:true}).waitFor();
          assert.equal(await page.getByRole('button',{name:'Open existing file',exact:true}).isDisabled(),!native);
          assert.deepEqual(await page.evaluate(()=>window.__compatCsp),[]);
          scenarios++;
          console.log(`[PASS] ${engine} ${width}px ${theme}: real capability, demo navigation, table containment, settings and isolated refresh`);
        } finally {await context.close();}
      }
      // Actual browser IDB and Blob-download roundtrip, not a fabricated
      // writable file mode: unsupported browsers must retain recovery only.
      const {context,page}=await setup(browser,390,568,'dark');
      try {
        const record={data:fixture,fileName:'compat-recovery.json',isDirty:true,lastSavedAt:'2026-12-29T00:00:00Z'};
        await kv(page,journal,record);await reloadAndOpenFile(page);
        await page.getByRole('heading',{name:'Recovery copy',exact:true}).waitFor();
        assert.equal(await page.getByRole('heading',{name:'Overview',exact:true}).count(),0);
        if(!nativeCapability)assert.equal(await page.getByRole('button',{name:'Save recovery to new file',exact:true}).count(),0);
        assert.deepEqual(JSON.parse(await downloadText(page,page.getByRole('button',{name:'Download recovery JSON',exact:true}))),fixture);
        assert.deepEqual(await kv(page,journal),record);
        assert.deepEqual(await page.evaluate(()=>window.__compatCsp),[]);
        console.log(`[PASS] ${engine}: actual IndexedDB recovery download retains exact data and no editable fallback`);
      } finally {await context.close();}
      results.push({engine,version:browser.version(),nativePickerPair:nativeCapability,viewportThemeScenarios:scenarios,realRecoveryDownload:true});
    } finally {await browser.close();}
  }
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({results,pageCspOutboundErrors:errors,limitations:'Synthetic headless engine QA. Native OS picker prompts, physical devices and branded Edge/Safari not exercised; linked editable OPFS verification remains in verify:ci.'},null,2));
} finally {await server.close();}
