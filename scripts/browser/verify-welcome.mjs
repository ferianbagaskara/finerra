import { reloadAndOpenFile } from './browser-file-helpers.mjs';
import { openSavedRecovery } from './browser-file-helpers.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { installFileHarness, disk, kv, downloadText, openFile } from './browser-file-helpers.mjs';

const baseline=process.env.FINERRA_WELCOME_BASELINE_DIST;
const screenshots=process.env.FINERRA_WELCOME_SCREENSHOTS;
if(screenshots)mkdirSync(screenshots,{recursive:true});
const server=await preview({...(baseline?{build:{outDir:baseline}}:{}),preview:{host:'127.0.0.1',port:0}});
const url=server.resolvedUrls.local[0].replace(/\x1B\[[0-9;]*m/g,'');
const executablePath=[process.env.CHROMIUM_PATH,'/usr/bin/google-chrome','/usr/bin/chromium'].filter(Boolean).find(existsSync);
const browser=await chromium.launch({...(executablePath?{executablePath}:{}),headless:true});
const issues=[], errors=[];
const fixture={schemaVersion:1,meta:{revision:3,updatedAt:'2026-12-28T00:00:00Z',currency:'IDR'},accounts:[{id:'cash',name:'Synthetic account',tier:'full_liquid'}],snapshots:[{id:'s',accountId:'cash',date:'2026-12-15',balance:123.456}],selfDebtItems:[]};
const mark=name=>console.log('[PASS]',name);
const check=(value,message)=>{if(!value)issues.push(message);};
const eq=(actual,expected,message)=>check(actual===expected,`${message}: expected ${expected}, got ${actual}`);
const near=(actual,expected,message,tolerance=1)=>check(Math.abs(actual-expected)<=tolerance,`${message}: expected ${expected}, got ${actual}`);
function names(lang) {return lang==='id'?{open:'Buka file yang ada',create:'Buat file baru',demo:'Coba demo',settings:'Buka pengaturan',switch:'Tutup atau ganti file',resume:'Lanjutkan dengan file ini',download:'Unduh JSON pemulihan'}:{open:'Open existing file',create:'Create new file',demo:'Try demo',settings:'Open settings',switch:'Close or switch file',resume:'Continue with this file',download:'Download recovery JSON'};}
async function profile({width=1440,height=900,theme='light',lang='en',supported=true,touch=false,font=16,delayHydration=false}={}) {
  const context=await browser.newContext({viewport:{width,height},colorScheme:theme,hasTouch:touch,serviceWorkers:'block'});
  await installFileHarness(context,{supported});
  await context.addInitScript(({theme,lang,delayHydration})=>{
    localStorage.setItem('finerra-theme',theme);localStorage.setItem('finerra-lang',lang);
    window.__welcomeCsp=[];document.addEventListener('securitypolicyviolation',e=>window.__welcomeCsp.push(e.violatedDirective));
    if(delayHydration) {
      const nativeOpen=IDBFactory.prototype.open;
      const setter=Object.getOwnPropertyDescriptor(IDBRequest.prototype,'onsuccess');
      IDBFactory.prototype.open=function(...args) {
        const req=nativeOpen.apply(this,args);
        if(args[0]==='finerra-local-db')Object.defineProperty(req,'onsuccess',{configurable:true,get(){return setter.get.call(this);},set(fn){setter.set.call(this,typeof fn==='function'?function(e){setTimeout(()=>fn.call(this,e),900);}:fn);}});
        return req;
      };
    }
  },{theme,lang,delayHydration});
  const page=await context.newPage();page.setDefaultTimeout(12000);
  if(font!==16){const cdp=await context.newCDPSession(page);await cdp.send('Page.setFontSizes',{fontSizes:{standard:font,fixed:font}});}
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith(url)&&!r.url().startsWith('blob:')&&!r.url().startsWith('data:'))errors.push(r.url());});
  const n=names(lang);
  await page.goto(url,{waitUntil:'domcontentloaded'});
  if(!delayHydration)await page.getByRole('button',{name:n.open,exact:true}).waitFor();
  return {page,context,n,theme,lang,width,height,touch,font,async close(){assert.deepEqual(await page.evaluate(()=>window.__welcomeCsp),[]);await context.close();}};
}
async function measure(p) {
  const {page,n,width,height,theme,lang,font}=p;
  await page.evaluate(()=>document.fonts.ready);
  const card=page.locator('main > section').first(), open=page.getByRole('button',{name:n.open,exact:true}),create=page.getByRole('button',{name:n.create,exact:true}),demo=page.getByRole('button',{name:n.demo,exact:true});
  const data=await page.evaluate(({n})=>{
    const find=(name)=>Array.from(document.querySelectorAll('button')).find(e=>e.textContent.trim()===name);
    const header=document.querySelector('header'),inner=header.firstElementChild,main=document.querySelector('main'),card=main.querySelector('section'),heading=card.querySelector('h1'),subtitle=heading.parentElement.querySelector('p');
    const rect=e=>({x:e.getBoundingClientRect().x,y:e.getBoundingClientRect().y,w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height,bottom:e.getBoundingClientRect().bottom,right:e.getBoundingClientRect().right});
    const style=e=>{const s=getComputedStyle(e);return {rect:rect(e),padding:parseFloat(s.paddingTop),paddingX:parseFloat(s.paddingLeft),radius:parseFloat(s.borderTopLeftRadius),borderWidth:s.borderTopWidth,borderColor:s.borderTopColor,fill:s.backgroundColor,ink:s.color,font:s.fontSize,weight:s.fontWeight,line:s.lineHeight,letter:s.letterSpacing,align:s.textAlign,shadow:s.boxShadow,marginTop:parseFloat(s.marginTop),gap:s.rowGap};};
    const button=name=>{const e=find(name),icon=e.querySelector('svg');return {...style(e),icon:icon?rect(icon):null};};
    const demoSection=card.querySelector('[data-welcome-section=demo]'),privacy=card.querySelector('[data-welcome-section=privacy]');
    const select=card.querySelector('select');
    return {desktop:matchMedia('(min-width:60rem)').matches,coarse:matchMedia('(pointer:coarse)').matches,rootFont:getComputedStyle(document.documentElement).fontSize,scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight,header:style(header),inner:style(inner),main:style(main),card:style(card),heading:style(heading),subtitle:style(subtitle),open:button(n.open),create:button(n.create),demo:button(n.demo),
      demoSection:demoSection?style(demoSection):null,privacy:privacy?style(privacy):null,
      privacyIcon:privacy?.querySelector('svg')?rect(privacy.querySelector('svg')):null,privacySecond:privacy?.querySelector('p + p')?style(privacy.querySelector('p + p')):null,
      cardLogos:card.querySelectorAll('svg[viewBox="0 0 64 64"]').length,
      headerMark:rect(header.querySelector('svg[viewBox="0 0 64 64"]')),headerControls:header.querySelectorAll('button').length,headerSettings:style(header.querySelector('button')),
      currencyRow:rect(select.closest('label')),
      demoHelp:demoSection?.querySelector('p')?style(demoSection.querySelector('p')):null,
      headerLogos:header.querySelectorAll('svg[viewBox="0 0 64 64"]').length,
      currencyBeforeCreate:!!(select.compareDocumentPosition(find(n.create))&Node.DOCUMENT_POSITION_FOLLOWING),
      currencyFont:getComputedStyle(select).fontSize,footerCount:main.querySelectorAll('footer').length};
  },{n});
  const prefix=`${width}x${height}/${theme}/${lang}/font${font}`;
  console.log('[GEOMETRY]',prefix,JSON.stringify(data));
  const desktop=data.desktop,control=desktop&&!data.coarse?40:44,gutter=desktop?24:16,pad=desktop?20:16,outer=desktop?32:24;
  eq(data.headerLogos,1,prefix+' header single brand mark');near(data.headerMark.w,24,prefix+' brand mark size');near(data.headerMark.h,24,prefix+' brand mark height');eq(data.headerControls,1,prefix+' single settings control');near(data.headerSettings.rect.h,control,prefix+' settings height');near(data.headerSettings.rect.w,control,prefix+' settings width');eq(data.cardLogos,0,prefix+' no duplicate mark in card');eq(data.footerCount,0,prefix+' no duplicate slogan footer');
  near(data.header.rect.h,desktop?82:76,prefix+' header');near(data.inner.rect.w,Math.min(width,1200),prefix+' header frame');near(data.inner.paddingX,gutter,prefix+' header gutter');
  near(data.main.padding,outer,prefix+' main vertical padding');near(data.main.paddingX,gutter,prefix+' main gutter');
  near(data.card.rect.w,Math.min(560,width-2*gutter),prefix+' card width');near(data.card.radius,desktop?24:16,prefix+' card radius');near(data.card.padding,pad,prefix+' card padding');near(data.card.paddingX,pad,prefix+' card horizontal padding');
  eq(data.card.borderWidth,'1px',prefix+' card structural border');eq(data.card.borderColor,theme==='dark'?'rgb(42, 48, 60)':'rgb(230, 232, 236)',prefix+' subtle border');eq(data.card.shadow,'none',prefix+' no shadow');
  eq(data.heading.font,'20px',prefix+' title font');eq(data.heading.line,'26px',prefix+' title line');eq(data.heading.weight,'600',prefix+' title weight');eq(data.heading.letter,'-0.5px',prefix+' title tracking');eq(data.heading.align,'left',prefix+' title alignment');eq(data.subtitle.font,'14px',prefix+' subtitle font');eq(data.subtitle.line,'21px',prefix+' subtitle line');near(data.subtitle.rect.y-data.heading.rect.bottom,8,prefix+' heading gap');
  for(const [name,b] of [['Open',data.open],['Create',data.create],['Demo',data.demo]]) {
    check(b.rect.h>=control-.5,prefix+' '+name+' control min height');
    if(lang==='en'&&font===16)near(b.rect.h,control,prefix+' '+name+' standard height');
    near(b.rect.w,data.card.rect.w-2*pad-2,prefix+' '+name+' full width');
    eq(b.font,'14px',prefix+' '+name+' font');near(b.icon?.w??0,16,prefix+' '+name+' icon');near(b.icon?.h??0,16,prefix+' '+name+' icon height');
  }
  eq(data.open.fill,'rgb(245, 184, 46)',prefix+' primary accent');eq(data.open.ink,'rgb(17, 17, 17)',prefix+' primary dark ink');check(data.open.borderWidth==='0px'||data.open.borderColor==='rgba(0, 0, 0, 0)',prefix+' primary borderless');
  for(const b of [data.create,data.demo]){eq(b.borderWidth,'1px',prefix+' secondary boundary');eq(b.borderColor,theme==='dark'?'rgb(130, 140, 156)':'rgb(125, 133, 145)',prefix+' secondary control border');}
  near(data.open.rect.y-data.subtitle.rect.bottom,20,prefix+' title/actions gap');
  check(data.currencyBeforeCreate,prefix+' currency before Create');near(data.currencyRow.y-data.open.rect.bottom,8,prefix+' Open/currency gap');near(data.create.rect.y-data.currencyRow.bottom,8,prefix+' currency/Create gap');if(!desktop)eq(data.currencyFont,'16px',prefix+' mobile currency select');
  check(data.demoSection&&data.privacy,prefix+' separated demo/privacy sections');
  if(data.demoHelp){near(data.demoHelp.rect.y-data.demo.rect.bottom,8,prefix+' demo help gap');eq(data.demoHelp.font,'14px',prefix+' demo help font');eq(data.demoHelp.line,'21px',prefix+' demo help line');}
  if(data.demoSection&&data.privacy){const section=data.privacy;eq(section.borderWidth,'1px',prefix+' privacy divider');eq(section.borderColor,data.card.borderColor,prefix+' subtle divider');near(section.marginTop,20,prefix+' section margin');near(section.padding,16,prefix+' section padding');eq(data.privacy.font,'14px',prefix+' privacy font');eq(data.privacy.line,'21px',prefix+' privacy line');eq(data.privacy.align,'left',prefix+' privacy alignment');near(data.privacyIcon?.w??0,16,prefix+' drive icon');near(data.privacySecond?.marginTop??-1,4,prefix+' privacy paragraphs gap');eq(data.demoSection.borderWidth,'0px',prefix+' no separate demo divider');near(data.demo.rect.y-data.create.rect.bottom,8,prefix+' Create/demo gap');}
  assert.equal(await card.locator('button').count(),3,prefix+' exactly three normal actions');

  check(data.scrollWidth<=width,prefix+' no horizontal page overflow');
  const available=height-data.header.rect.h-2*outer;
  if(data.card.rect.h<=available)near(data.card.rect.y+data.card.rect.h/2,data.header.rect.h+(height-data.header.rect.h)/2,prefix+' safe centered');
  else near(data.card.rect.y,data.header.rect.h+outer,prefix+' safe top on short screen');
  for(const controlLocator of await card.locator('button:visible,select:visible').all()){await controlLocator.scrollIntoViewIfNeeded();const box=await controlLocator.boundingBox();check(box&&box.x>=0&&box.x+box.width<=width+1&&box.y>=-1&&box.y+box.height<=height+1,prefix+' reachable control '+await controlLocator.textContent());}
  await page.evaluate(()=>scrollTo(0,0));
  if(screenshots&&font===16&&lang==='en'&&(width===1440||width===390))await page.screenshot({path:`${screenshots}/welcome-${width}-${theme}.png`});
}
async function settingsKeyboard(p) {
  const {page,n,width,height}=p;const settings=page.getByRole('button',{name:n.settings,exact:true});
  await settings.focus();await page.keyboard.press('Enter');const panel=page.locator(`[id="${await settings.getAttribute('aria-controls')}"]`);await panel.waitFor();
  const box=await panel.boundingBox();assert(box.x>=0&&box.x+box.width<=width+1&&box.y>=0&&box.y+box.height<=height+1,'Settings remains entirely reachable');
  await page.keyboard.press('Escape');await panel.waitFor({state:'hidden'});await settings.and(page.locator(':focus')).waitFor();
  await page.keyboard.press('Tab');const focus=page.getByRole('button',{name:n.open,exact:true});await focus.and(page.locator(':focus')).waitFor();
  assert.equal(await focus.evaluate(e=>getComputedStyle(e).outlineWidth),'2px');await page.evaluate(()=>scrollTo(0,0));
}
try {
  for(const [width,height] of [[320,480],[390,844],[768,900],[1024,768],[1440,900]])for(const theme of ['light','dark']){
    const p=await profile({width,height,theme});
    await measure(p);if(!baseline)await settingsKeyboard(p);await p.close();
  }
  // A real browser default font preference, not CSS root-font manipulation.
  for(const width of [1199,1200]) {
    const p=await profile({width,height:850,font:20,lang:'id',theme:'dark'});
    eq(await p.page.evaluate(()=>getComputedStyle(document.documentElement).fontSize),'20px','actual browser default font');
    eq(await p.page.evaluate(()=>matchMedia('(min-width:60rem)').matches),width>=1200,'60rem browser breakpoint');
    await measure(p);if(!baseline)await settingsKeyboard(p);await p.close();
  }
  const smallFont=await profile({width:320,height:480,font:20,theme:'dark',touch:true,lang:'id'});await measure(smallFont);if(!baseline)await settingsKeyboard(smallFont);await smallFont.close();
  const coarse=await profile({width:1024,height:768,touch:true,lang:'id'});await measure(coarse);if(!baseline)await settingsKeyboard(coarse);await coarse.close();
  const recovery=await profile({width:320,height:480,theme:'dark',lang:'en'});
  const legacy={data:fixture,fileName:'very-long-synthetic-portable-recovery-filename-for-a-safe-scroll-check.json',isDirty:true,lastSavedAt:'2026-12-28T00:00:00Z'};
  await kv(recovery.page,'finerra:fallback-working-copy:v1',legacy);await reloadAndOpenFile(recovery.page);
  await recovery.page.getByRole('heading',{name:'Recovery copy',exact:true}).waitFor();await recovery.page.evaluate(()=>document.fonts.ready);
  const recoveryCard=recovery.page.locator('main > section').first(), recoveryBox=await recoveryCard.boundingBox();
  check(recoveryBox.y>=76&&recoveryBox.x>=0,'Overflow recovery card starts below header, never clips top');
  assert.equal(await recovery.page.getByRole('heading',{name:'Overview',exact:true}).count(),0);
  const recoveryStyle=await recovery.page.getByRole('region',{name:'Recovery copy',exact:true}).evaluate(section=>{
    const title=section.querySelector('h2'),body=section.querySelector('p:last-of-type');
    return {padding:getComputedStyle(section).paddingTop,title:getComputedStyle(title).fontSize,titleLine:getComputedStyle(title).lineHeight,body:getComputedStyle(body).fontSize,bodyLine:getComputedStyle(body).lineHeight};
  });
  for (const [key,want] of Object.entries({padding:'16px',title:'16px',titleLine:'22px',body:'14px',bodyLine:'21px'}))eq(recoveryStyle[key],want,'recovery '+key);
  assert.equal(await recovery.page.getByRole('button',{name:recovery.n.open,exact:true}).count(),0,'Rescue is separate from normal welcome');
  if(screenshots)await recovery.page.screenshot({path:`${screenshots}/recovery-320-dark.png`,fullPage:true});
  if(!baseline) {
    for(const btn of await recoveryCard.locator('button:visible:not(:disabled)').all()){await btn.scrollIntoViewIfNeeded();const box=await btn.boundingBox();assert(box.x>=0&&box.x+box.width<=321&&box.y>=-1&&box.y+box.height<=481);}
    const recoveryRaw=await downloadText(recovery.page,recovery.page.getByRole('button',{name:'Download recovery JSON',exact:true}));
    assert.deepEqual(JSON.parse(recoveryRaw),fixture);assert.equal(await recovery.page.evaluate(()=>window.__writes),0);
    assert.deepEqual(await kv(recovery.page,'finerra:fallback-working-copy:v1'),legacy);
    await recovery.page.getByRole('button',{name:'Save recovery to new file',exact:true}).click();await openSavedRecovery(recovery.page);await recovery.page.getByRole('heading',{name:'Overview',exact:true}).waitFor();
    assert.deepEqual(JSON.parse(await disk(recovery.page,'recovered.json')),fixture);
    assert.equal(await recovery.page.evaluate(()=>window.__writes),1);
    mark('short recovery remains first; exact downloaded and verified new file');
  }
  await recovery.close();

  if(!baseline) {
    const active=await profile();
    const selection=active.page.locator('main select');await selection.selectOption('USD');
    await active.page.getByRole('button',{name:active.n.create,exact:true}).click();await active.page.getByRole('heading',{name:'Overview',exact:true}).waitFor();
    const raw=await disk(active.page,'recovered.json');assert.equal(JSON.parse(raw).meta.currency,'USD');assert.equal(await active.page.evaluate(()=>window.__writes),1);
    await active.page.getByRole('button',{name:/File status and actions/}).click();await active.page.getByRole('button',{name:'Close / Switch file',exact:true}).click();
    const switchTitle=active.page.getByRole('heading',{name:active.n.switch,exact:true});await switchTitle.and(active.page.locator(':focus')).waitFor();
    assert.equal(await active.page.getByRole('button',{name:active.n.resume,exact:true}).count(),0);
    await active.page.evaluate(()=>window.__fileTest.chosen='recovered.json');
    await active.page.getByRole('button',{name:active.n.open,exact:true}).click();await active.page.getByRole('heading',{name:'Overview',exact:true}).waitFor();
    assert.equal(await disk(active.page,'recovered.json'),raw);assert.equal(await active.page.evaluate(()=>window.__writes),1);await active.close();mark('currency choice, real Create, close/switch focus and explicit zero-write reopen');

    const open=await profile();const initial=JSON.stringify(fixture,null,2);await openFile(open.page,initial,'portable-welcome.json');
    assert.equal(await disk(open.page,'portable-welcome.json'),initial);assert.equal(await open.page.evaluate(()=>window.__writes),0);await open.close();mark('actual Open existing file preserves exact bytes');

    const unsupported=await profile({width:390,height:480,supported:false,theme:'dark',lang:'id'});
    assert(await unsupported.page.getByRole('button',{name:unsupported.n.open,exact:true}).isDisabled());
    assert(await unsupported.page.getByRole('button',{name:unsupported.n.create,exact:true}).isDisabled());assert(await unsupported.page.locator('main select').isDisabled());
    const warning=await unsupported.page.locator('main [role=status]').boundingBox(), disabledOpen=await unsupported.page.getByRole('button',{name:unsupported.n.open,exact:true}).boundingBox();assert(warning.y<disabledOpen.y,'Unsupported capability explained before file actions');
    await unsupported.page.getByRole('button',{name:unsupported.n.demo,exact:true}).click();await unsupported.page.getByRole('heading',{name:'Demo hanya-baca',exact:true}).waitFor();
    assert.equal(await unsupported.page.evaluate(()=>window.__writes),0);await unsupported.close();mark('unsupported locale keeps disabled file actions and isolated demo');

    const loading=await profile({delayHydration:true,width:390,height:480});
    const status=loading.page.getByRole('heading',{name:'Loading Finerra',exact:true});await status.waitFor({timeout:5000});
    assert.equal(await loading.page.getByRole('button',{name:loading.n.open,exact:true}).count(),0);
    await loading.page.getByRole('button',{name:loading.n.open,exact:true}).waitFor();assert.equal(await loading.page.evaluate(()=>window.__writes),0);
    await loading.close();mark('loading uses same shell, no premature file actions or writes');
  }
  assert.deepEqual(errors,[]);
  assert.equal(issues.length,0,issues.join('\n'));
  console.log(baseline ? 'Erra welcome: 14 alternate-build geometry configurations passed (visual-only; file journeys not run).' : 'Erra welcome: 14 geometry configurations plus actual file/recovery/loading journeys passed.');
} finally {await browser.close();await server.close();}
