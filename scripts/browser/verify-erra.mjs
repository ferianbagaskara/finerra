import { reloadAndOpenFile } from './browser-file-helpers.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { installFileHarness, openFile, disk } from './browser-file-helpers.mjs';

const executablePath = [process.env.CHROMIUM_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean).find(existsSync);
const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), headless: true });
const host = '127.0.0.1';
let server = await preview({ base: '/finerra/', preview: { host, port: 0 } });
let url = server.resolvedUrls.local[0].replace(/\x1B\[[0-9;]*m/g, '');
// Exercise the historical Pages mount explicitly; strict root/prefix asset
// validation is owned by verify-portable-boot, independent of Vite fallback.
assert(url.endsWith('/finerra/'));
const builtHtml=readFileSync(new URL('../../dist/index.html',import.meta.url),'utf8');
assert(builtHtml.indexOf('Content-Security-Policy')>=0 && builtHtml.indexOf('Content-Security-Policy')<builtHtml.indexOf('theme-init.js'), 'Prepaint script must execute after CSP declaration');
const errors = [];
let groups = 0;
// KPI geometry contract is for the populated workspace; the empty-file
// onboarding card is covered independently by verify:a11y.
const fixture = { schemaVersion: 1, meta: { revision: 1, updatedAt: '2026-12-28T00:00:00.000Z', currency: 'IDR' }, accounts: [{ id: 'erra-geometry-cash', name: 'Synthetic cash', tier: 'full_liquid' }], snapshots: [{ id: 'erra-geometry-snap', accountId: 'erra-geometry-cash', date: '2026-12-28', balance: 100 }], selfDebtItems: [] };
function pass(message) { groups++; console.log(`[PASS] ${message}`); }
async function makeContext(options = {}) {
  const context = await browser.newContext({ serviceWorkers: 'block', ...options });
  await installFileHarness(context);
  await context.addInitScript(() => {
    window.__erraCsp = [];
    document.addEventListener('securitypolicyviolation', e => window.__erraCsp.push(e.violatedDirective));
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (!r.url().startsWith(url)) errors.push(r.url()); });
  return { context, page };
}
async function welcome(page) { await page.getByRole('button', { name: 'Try demo', exact: true }).waitFor(); }
async function assertTheme(page, theme) {
  assert.equal(await page.locator('html').getAttribute('data-brand'), 'finerra');
  assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), theme === 'dark');
  const colors = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    return { canvas: getComputedStyle(document.body).backgroundColor, scheme: root.colorScheme, accent: root.getPropertyValue('--erra-accent').trim().toUpperCase(), ink: root.getPropertyValue('--erra-accent-ink').trim() };
  });
  assert.equal(colors.canvas, theme === 'dark' ? 'rgb(15, 17, 21)' : 'rgb(246, 247, 249)');
  assert.equal(colors.scheme, theme);
  assert.deepEqual(rgb(colors.accent), [245,184,46]); assert.deepEqual(rgb(colors.ink), [17,17,17]);
}
function rgb(hex) { const full=hex.length===4?'#'+[...hex.slice(1)].map(c=>c+c).join(''):hex; return [0,2,4].map(i => parseInt(full.slice(i+1,i+3),16)); }
function luminance(channels) { return channels.map(x => x/255).map(x => x <= 0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4).reduce((n,x,i)=>n+x*[.2126,.7152,.0722][i],0); }
function ratio(a,b) { const [l,h]=[luminance(a),luminance(b)].sort((x,y)=>x-y); return (h+.05)/(l+.05); }
try {
  // Real initial/preference state, explicit theme update and refresh.
  for (const system of ['light', 'dark']) {
    const {context,page}=await makeContext({colorScheme:system});
    await page.goto(url); await welcome(page); await assertTheme(page,system);
    const target=system==='dark'?'light':'dark';
    await page.getByRole('button',{name:'Open settings'}).click();
    await page.getByRole('button',{name:target==='dark'?'Dark':'Light',exact:true}).click();
    await page.keyboard.press('Escape'); await assertTheme(page,target);
    await page.reload(); await welcome(page); await assertTheme(page,target);
    assert.equal(await page.evaluate(()=>localStorage.getItem('finerra-theme')),target);
    await context.close();pass(`system ${system}, explicit ${target}, persisted reload`);
  }
  {
    const {context,page}=await makeContext({colorScheme:'dark'});
    await context.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new DOMException('blocked','SecurityError');}}));
    await page.goto(url); await welcome(page); await assertTheme(page,'dark');
    assert.deepEqual(await page.evaluate(()=>window.__erraCsp),[]);
    await context.close();pass('blocked preference storage respects OS and still mounts');
  }
  // Pre-paint selector independent of React; the detached bundle must not be needed for root appearance.
  {
    const {context,page}=await makeContext({colorScheme:'dark'});
    await context.addInitScript(()=>localStorage.setItem('finerra-theme','light'));
    await page.route('**/assets/*.js',route=>route.abort());
    await page.goto(url); assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
    assert.equal(await page.locator('html').getAttribute('data-brand'),'finerra');
    assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('dark')),false);
    await context.close();pass('external pre-paint theme script preserves explicit preference before React');
  }
  for (const width of [320,390,768,960,1024,1200,1440]) for(const theme of ['light','dark']) {
    const desktop=width>=960, height=width<=390?568:900;
    const {context,page}=await makeContext({viewport:{width,height},colorScheme:theme,hasTouch:!desktop});
    await page.goto(url); await welcome(page);await assertTheme(page,theme);
    const welcomeRect=await page.locator('main section').first().boundingBox();
    assert(welcomeRect.width<=560.5 && welcomeRect.x>=0 && welcomeRect.x+welcomeRect.width<=width+.5);
    await page.evaluate(()=>document.fonts.ready);
    await openFile(page,fixture,'erra-synthetic.json');
    assert.equal(await page.getByRole('heading',{name:'Your file is ready',exact:true}).count(),0,'Populated geometry fixture has no empty-file onboarding');
    const nav=page.locator(desktop?'nav[aria-label="Primary navigation"]':'nav').filter({visible:true});
    const overview=nav.getByRole('button',{name:'Overview',exact:true});
    const measure=await page.evaluate(()=>{
      const header=document.querySelector('header'),main=document.querySelector('main');
      const nav=[...document.querySelectorAll('nav')].find(n=>n.getBoundingClientRect().width>0);
      const active=nav.querySelector('[aria-current="page"]');
      const section=main.querySelector('section[aria-label]'),card=section.firstElementChild;
      const rect=e=>e.getBoundingClientRect();const css=e=>getComputedStyle(e); const root=css(document.documentElement);
      return {header:rect(header).height,frame:rect(main).width,gutter:parseFloat(css(main).paddingLeft),navHeight:rect(nav).height,navItemHeight:rect(active).height,navFont:css(active).fontSize,
        current:nav.querySelectorAll('[aria-current="page"]').length, navInk:css(active).color,navFill:css(active).backgroundColor, font:css(document.body).fontFamily,cardPadding:parseFloat(css(card).paddingLeft),cardRadius:parseFloat(css(card).borderRadius),
        heading:css(main.querySelector('h1')).fontSize,sectionY:rect(section).y,kpiHeight:rect(card).height,overflow:document.documentElement.scrollWidth>innerWidth,
        labels:[...nav.querySelectorAll('button span')].map(e=>({scroll:e.scrollWidth,client:e.clientWidth})),focus:root.getPropertyValue('--erra-color-focus').trim(),muted:root.getPropertyValue('--erra-color-muted').trim(),canvas:root.getPropertyValue('--erra-color-canvas').trim(),surface:root.getPropertyValue('--erra-color-surface').trim(),border:root.getPropertyValue('--erra-color-control-border').trim()};
    });
    assert.equal(measure.header,desktop?82:76);assert.equal(measure.frame,Math.min(width,1200));assert.equal(measure.gutter,desktop?24:16);
    assert.equal(measure.navHeight,desktop?50:62);assert.equal(measure.navItemHeight,desktop?40:48);assert.equal(measure.navFont,desktop?'14px':'12px');assert.equal(measure.current,1);
    assert.equal(measure.navFill,theme==='dark'?'rgb(243, 244, 246)':'rgb(31, 41, 55)'); assert.equal(measure.navInk,theme==='dark'?'rgb(17, 17, 17)':'rgb(255, 255, 255)');
    assert.equal(measure.cardPadding,desktop?20:16);assert.equal(measure.cardRadius,desktop?24:16);assert.equal(measure.heading,'20px'); if(desktop){assert.equal(measure.sectionY,128);assert(measure.kpiHeight>=156);}
    assert(!measure.overflow); assert(measure.font.includes('Plus Jakarta Sans')); assert(measure.labels.every(l=>l.scroll<=l.client+1),'No truncated mobile nav labels');
    for(const surface of [measure.canvas,measure.surface]) {assert(ratio(rgb(measure.muted),rgb(surface))>=4.5);assert(ratio(rgb(measure.focus),rgb(surface))>=3);assert(ratio(rgb(measure.border),rgb(surface))>=3);}
    if(width===320) {const status=page.getByRole('button',{name:/File status and actions/});assert.equal(await status.evaluate(e=>getComputedStyle(e).fontSize),'12px');}
    const settings=page.getByRole('button',{name:'Open settings'});await settings.click();const preferences=page.getByRole('group',{name:'Settings'});await preferences.waitFor();
    const preferenceTargets=await preferences.getByRole('button').evaluateAll(buttons=>buttons.map(e=>e.getBoundingClientRect().height));assert(preferenceTargets.every(h=>h>=(desktop?40:44)));
    await page.keyboard.press('Escape');await settings.and(page.locator(':focus')).waitFor();
    await overview.focus();await page.keyboard.press('Tab');const focus=await page.evaluate(()=>{const e=document.activeElement,c=getComputedStyle(e);return {width:c.outlineWidth,style:c.outlineStyle,offset:c.outlineOffset};});assert.deepEqual(focus,{width:'2px',style:'solid',offset:'2px'});
    await nav.getByRole('button',{name:'Wealth',exact:true}).click(); await page.getByRole('heading',{name:'Wealth',exact:true}).waitFor();
    const addAccount=page.getByRole('button',{name:'Add account',exact:true}).first();await addAccount.click();const dialog=page.getByRole('dialog');await dialog.waitFor();const box=await dialog.boundingBox();assert(box.width<=560.5&&box.x>=0&&box.x+box.width<=width+.5);
    const input=dialog.locator('input[type=text],input:not([type])').first();await input.waitFor();const inputStyle=await input.evaluate(e=>{const s=getComputedStyle(e);return {font:s.fontSize,height:e.getBoundingClientRect().height,border:s.borderColor};});
    assert.equal(inputStyle.font,desktop?'14px':'16px');assert(inputStyle.height>=(desktop?40:44));assert.equal(inputStyle.border,theme==='dark'?'rgb(130, 140, 156)':'rgb(125, 133, 145)');
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await addAccount.and(page.locator(':focus')).waitFor({timeout:2000});
    if(width===390 || width===1440) {
      const trigger=page.getByRole('button',{name:/File status and actions/});await trigger.click();
      await page.getByRole('button',{name:/Data & CSV exports/}).click();await dialog.waitFor();
      await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await trigger.and(page.locator(':focus')).waitFor({timeout:2000});
      const bulk=page.getByRole('button',{name:'Update balances',exact:true});await bulk.click();await dialog.waitFor();
      await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await bulk.and(page.locator(':focus')).waitFor({timeout:2000});
      await nav.getByRole('button',{name:'Self-Debt',exact:true}).click();await page.getByRole('heading',{name:'Self-Debt',exact:true}).waitFor();
      const addPurchase=page.getByRole('button',{name:'Add purchase',exact:true}).first();await addPurchase.click();await dialog.waitFor();
      await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await addPurchase.and(page.locator(':focus')).waitFor({timeout:2000});
    }
    assert.equal(await disk(page,'erra-synthetic.json'),JSON.stringify(fixture));assert.equal(await page.evaluate(()=>window.__writes),0);
    assert.deepEqual(await page.evaluate(()=>window.__erraCsp),[]);await context.close();pass(`${width}px ${theme}: shared frame, nav, contrast, cards, keyboard and form; exact file unchanged`);
  }
  // Optional actual public-main upgrade on the same origin and OPFS handle.
  if(process.env.FINERRA_PRE_ERRA_DIST) {
    const port=server.httpServer.address().port; await server.close();
    server=await preview({ base: '/finerra/',build:{outDir:process.env.FINERRA_PRE_ERRA_DIST},preview:{host,port,strictPort:true}});url=server.resolvedUrls.local[0].replace(/\x1B\[[0-9;]*m/g,'');
    const {context,page}=await makeContext({colorScheme:'light'});await page.goto(url);await welcome(page);
    await page.getByRole('button',{name:'Open settings'}).click();await page.getByRole('button',{name:'Dark',exact:true}).click();await page.keyboard.press('Escape');
    const priorFixture={...fixture,accounts:[{id:'erra-cash',name:'Synthetic upgrade cash',tier:'full_liquid',createdAt:'2026-12-01'}],snapshots:[{id:'erra-snapshot',accountId:'erra-cash',date:'2026-12-28',balance:123456.78,note:'Keep this synthetic history'}]};
    await openFile(page,priorFixture,'erra-upgrade.json');await page.getByRole('button',{name:'Wealth',exact:true}).click();await page.getByRole('heading',{name:'Wealth',exact:true}).waitFor();
    const raw=await disk(page,'erra-upgrade.json');await page.evaluate(()=>{localStorage.setItem('sibling-storage','keep');sessionStorage.setItem('sibling-session','keep');});
    await server.close();server=await preview({ base: '/finerra/',preview:{host,port,strictPort:true}});url=server.resolvedUrls.local[0].replace(/\x1B\[[0-9;]*m/g,'');
    await reloadAndOpenFile(page);await assertTheme(page,'dark');const reconnect=page.getByRole('button',{name:'Continue with this file',exact:true});if(await reconnect.isVisible()) await reconnect.click();
    await page.getByRole('heading',{name:'Wealth',exact:true}).waitFor();await page.getByRole('button',{name:'Synthetic upgrade cash',exact:true}).waitFor();assert.equal(await disk(page,'erra-upgrade.json'),raw);assert.equal(await page.evaluate(()=>window.__writes),0);assert.deepEqual(await page.evaluate(()=>[localStorage.getItem('sibling-storage'),sessionStorage.getItem('sibling-session')]),['keep','keep']);
    await context.close();pass('actual prior public-main build, same-origin file/theme/navigation/sibling state preserved');
  } else console.log('NOT RUN: optional actual prior build (set FINERRA_PRE_ERRA_DIST).');
  assert.deepEqual(errors,[]);console.log(`Erra token adoption: ${groups} groups passed; no page errors or outbound requests.`);
} finally {await browser.close();await server?.close();}
