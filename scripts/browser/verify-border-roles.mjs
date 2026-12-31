import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { installFileHarness, openFile, disk } from './browser-file-helpers.mjs';
import { assertNativeSelect } from './select-role.mjs';

const executablePath = [process.env.CHROMIUM_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean).find(existsSync);
const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), headless: true });
const baseline = process.env.FINERRA_BORDER_BASELINE_DIST;
const server = await preview({ base: '/finerra/', ...(baseline ? { build: { outDir: baseline } } : {}), preview: { host: '127.0.0.1', port: 0 } });
const url = server.resolvedUrls.local[0].replace(/\x1B\[[0-9;]*m/g, '');
// Exercise the historical Pages mount explicitly; strict root/prefix asset
// validation is owned by verify-portable-boot, independent of Vite fallback.
assert(url.endsWith('/finerra/'));
const fixture = {
  schemaVersion: 1, meta: { revision: 1, updatedAt: '2026-12-28T00:00:00.000Z', currency: 'IDR' },
  accounts: [{ id: 'cash', name: 'Synthetic cash', tier: 'full_liquid', createdAt: '2026-11-01' }],
  snapshots: [{ id: 'snap', accountId: 'cash', date: '2026-12-28', balance: 123456.78 }],
  selfDebtItems: [{ id: 'purchase', name: 'Synthetic purchase', purchasePrice: 1000000, boughtDate: '2026-11-01', refreshDate: '2028-11-01' }],
};
const errors = [], mismatches = [];
const audit = process.argv.includes('--audit');
let count = 0;
let group = '';
function expected(ok, description) { count++; if (!ok) mismatches.push(`${group}: ${description}`); }
async function metric(locator) {
  await locator.waitFor({ state: 'visible' });
  return locator.evaluate(element => {
    const css = getComputedStyle(element), root = getComputedStyle(document.documentElement);
    const color = value => {
      const probe = document.createElement('span');
      probe.style.color = value; document.body.append(probe);
      const resolved = getComputedStyle(probe).color; probe.remove(); return resolved;
    };
    const edges = ['Top','Right','Bottom','Left'].map(side=>({width: css[`border${side}Width`], style: css[`border${side}Style`], color: css[`border${side}Color`]}));
    return { edges, focus: {width:css.outlineWidth,style:css.outlineStyle,color:css.outlineColor,offset:css.outlineOffset}, background:css.backgroundColor, radius:css.borderRadius,
      subtle:color(root.getPropertyValue('--erra-color-border')), control:color(root.getPropertyValue('--erra-color-control-border')), ring:color(root.getPropertyValue('--erra-color-focus')),
      disabled:element.matches(':disabled'), cursor:css.cursor, opacity:css.opacity };
  });
}
async function border(locator, role, label) {
  const m = await metric(locator);
  if (await locator.evaluate(e => e.tagName === 'SELECT')) await assertNativeSelect(locator);
  const ok = role === 'none' ? m.edges.every(e => e.width === '0px' || e.style === 'none' || e.color === 'rgba(0, 0, 0, 0)' || e.color === 'transparent') : m.edges.every(e => e.width === '1px' && e.style === 'solid' && e.color === m[role]);
  expected(ok, `${label}: expected ${role}, got ${JSON.stringify(m.edges[0])}`);
  if (audit) console.log(`${group} | ${label} | ${m.edges[0].width} ${m.edges[0].style} ${m.edges[0].color} | expected ${role}`);
  return m;
}
async function keyboardFocus(page, locator, role, label, backwardFirst = false) {
  await locator.focus();
  // Keyboard input establishes :focus-visible without activating the control.
  // For the final disclosure field, approaching from its previous in-panel
  // control avoids intentionally leaving/closing the native disclosure.
  if (backwardFirst) { await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab'); }
  else { await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab'); }
  const m = await border(locator, role, `${label} focused`);
  expected(await locator.evaluate(e => e.matches(':focus-visible')), `${label}: keyboard focus lost`);
  expected(m.focus.width === '2px' && m.focus.style === 'solid' && m.focus.color === m.ring && m.focus.offset === '2px', `${label}: expected separate canonical focus ring, got ${JSON.stringify(m.focus)}`);
}
async function makePage(width, theme, supported = true) {
  const context = await browser.newContext({ viewport: { width, height: width<=390?700:900 }, colorScheme: theme, serviceWorkers:'block' });
  await installFileHarness(context,{supported});
  await context.addInitScript(theme => { localStorage.setItem('finerra-theme',theme); window.__borderCsp=[]; document.addEventListener('securitypolicyviolation',e=>window.__borderCsp.push(e.violatedDirective)); },theme);
  const page=await context.newPage();page.setDefaultTimeout(7000);
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith(url))errors.push(r.url());});
  await page.goto(url);await page.getByRole('button',{name:'Try demo',exact:true}).waitFor();
  return {context,page};
}
try {
  for(const width of [320,390,1440]) for(const theme of ['light','dark']) {
    group=`${width}px ${theme}`;
    const {context,page}=await makePage(width,theme);
    const welcome=page.locator('main section[aria-labelledby="connection-gate-title"]');
    const create=page.getByRole('button',{name:'Create new file',exact:true});
    const primary=page.getByRole('button',{name:'Open existing file',exact:true});
    const settings=page.getByRole('button',{name:'Open settings'});
    await border(welcome,'subtle','welcome card');await border(create,'control','create secondary');await border(primary,'none','welcome primary');await border(settings,'control','welcome settings');await border(page.locator('#welcome-currency'),'control','welcome currency select');
    await create.hover();await border(create,'control','create hovered');await keyboardFocus(page,create,'control','create secondary');
    await openFile(page,fixture,'border-synthetic.json');
    const nav=page.locator('nav').filter({visible:true});const tabs=nav.getByRole('button');
    await border(nav,'subtle','active nav dock');for(let i=0;i<await tabs.count();i++) await border(tabs.nth(i),'none',`nav item ${i+1}`);
    const wealth=tabs.filter({hasText:'Wealth'});await wealth.hover();await border(wealth,'none','inactive nav hovered');await keyboardFocus(page,wealth,'none','inactive nav');
    const file=page.getByRole('button',{name:/File status and actions/});const eye=page.getByRole('button',{name:/Hide balances/});
    await border(file,'control','header file utility');await file.hover();await border(file,'control','file utility hovered');
    await border(eye,'control','header privacy utility');await border(settings,'control','header settings utility');
    const update=page.getByRole('button',{name:'Update balances',exact:true});await border(update,'none','primary CTA');
    await border(page.locator('main section[aria-label]').first().locator(':scope > div').first(),'subtle','KPI card');
    const range=page.getByRole('group',{name:'Total wealth chart range'}).first();await border(range,'subtle','chart range container');
    for(const name of ['6M','1Y','ALL'])await border(range.getByRole('button',{name,exact:true}),'none','range option '+name);
    const viewAll=page.getByRole('button',{name:/View all/}).first();await border(viewAll,'none','text-only View all');
    if(process.env.FINERRA_BORDER_SCREENSHOTS) await page.screenshot({path:`${process.env.FINERRA_BORDER_SCREENSHOTS}/${width}-${theme}-overview.png`});
    await settings.click();const settingsPanel=page.getByRole('group',{name:'Settings'});await border(settingsPanel,'subtle','settings popover');
    for(const field of ['Appearance','Language']){const segment=settingsPanel.getByRole('group',{name:field});await border(segment,'subtle',field+' segmented group');for(const b of await segment.getByRole('button').all())await border(b,'none',field+' option');}
    const currency=settingsPanel.getByRole('combobox');await border(currency,'control','currency select');await keyboardFocus(page,currency,'control','currency select',true);await page.keyboard.press('Escape');await settingsPanel.waitFor({state:'hidden'});
    await file.click();const menu=page.getByRole('group',{name:'File actions',exact:true});await border(menu,'subtle','file popover');for(const row of await menu.getByRole('button').all())await border(row,'none','file menu row');const menuRow=menu.getByRole('button').first();await menuRow.hover();await border(menuRow,'none','file menu row hover');await keyboardFocus(page,menuRow,'none','file menu row');await menu.getByRole('button',{name:/Data & CSV exports/}).click();
    const dialog=page.getByRole('dialog');await dialog.waitFor();await border(dialog,'subtle','data exports dialog');await border(dialog.getByRole('button',{name:'Close data and exports dialog'}),'none','exports close control');
    await border(dialog.getByRole('combobox'),'control','exports currency control');await border(dialog.getByRole('button',{name:'Export Snapshots CSV'}),'none','export action list row');
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
    await wealth.click();await page.getByRole('heading',{name:'Wealth',exact:true}).waitFor();
    const tableFrame=page.locator('main .overflow-x-auto:has(table)').first();await border(tableFrame,'subtle','wealth table frame');
    const account=page.getByRole('button',{name:'Synthetic cash',exact:true});await border(account,'none','account-name text edit action');await account.click();await dialog.waitFor();await border(dialog,'subtle','account editor');
    const accountInput=dialog.locator('input[type=text], input:not([type])').first();await border(accountInput,'control','account text input');await keyboardFocus(page,accountInput,'control','account text input');
    const cancel=dialog.getByRole('button',{name:'Cancel',exact:true});await border(cancel,'control','editor Cancel');await cancel.hover();await border(cancel,'control','editor Cancel hover');
    const closeAccount=dialog.getByRole('button',{name:'Close account modal'});await border(closeAccount,'none','account editor close');await closeAccount.hover();await border(closeAccount,'none','account editor close hover');await keyboardFocus(page,closeAccount,'none','account editor close');
    await border(dialog.getByRole('button',{name:'Full Liquid',exact:true}),'none','selected liquidity option');await border(dialog.getByRole('button',{name:'Semi-Liquid',exact:true}),'control','unselected liquidity option');
    await dialog.locator('summary').filter({hasText:'Balance history'}).click();
    const snapshotEdit=dialog.getByRole('button',{name:/Edit snapshot from/});const snapshotStyle=await border(snapshotEdit,'control','explicit snapshot Edit');expected(snapshotStyle.radius==='12px','explicit Edit must use standard 12px radius');await snapshotEdit.hover();await border(snapshotEdit,'control','snapshot Edit hover');await keyboardFocus(page,snapshotEdit,'control','snapshot Edit');
    if(process.env.FINERRA_BORDER_SCREENSHOTS)await page.screenshot({path:`${process.env.FINERRA_BORDER_SCREENSHOTS}/${width}-${theme}-account.png`});
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await update.click();await dialog.waitFor();
    await border(dialog,'subtle','centered balance editor');await border(dialog.getByRole('button',{name:/Close update balances (drawer|dialog)/}),'none','balance editor close');
    await border(dialog.getByRole('button',{name:'Cancel',exact:true}),'control','balance editor Cancel');const save=await border(dialog.getByRole('button',{name:'Save balances',exact:true}),'none','disabled primary save');expected(save.disabled,'unchanged balances must not be saveable');await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
    await tabs.filter({hasText:'Self-Debt'}).click();await page.getByRole('heading',{name:'Self-Debt',exact:true}).waitFor();
    if(width<768){const sort=page.locator('#self-debt-mobile-sort');await border(sort,'control','mobile sort select');await keyboardFocus(page,sort,'control','mobile sort select');}
    const filters=page.getByRole('group',{name:'Filter self-debt items'});await border(filters,'subtle','self-debt filters container');for(const b of await filters.getByRole('button').all())await border(b,'none','self-debt filter option');
    const purchase=page.getByRole('button',{name:'Synthetic purchase',exact:true}).filter({visible:true});await border(purchase,'none','purchase-name text edit action');await purchase.click();await dialog.waitFor();await border(dialog,'subtle','purchase editor');await border(dialog.locator('input[type=text],input:not([type])').first(),'control','purchase text input');await border(dialog.getByRole('button',{name:'Cancel',exact:true}),'control','purchase Cancel');await border(dialog.getByRole('button',{name:'Close purchase modal'}),'none','purchase editor close');await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
    expected(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal document overflow');expected(await disk(page,'border-synthetic.json')===JSON.stringify(fixture),'border-only flow changed actual file');expected(await page.evaluate(()=>window.__writes===0),'unexpected disk write');assert.deepEqual(await page.evaluate(()=>window.__borderCsp),[]);
    await context.close();console.log(`[CHECK] ${group}`);
  }
  for(const theme of ['light','dark']) {
    group=`unsupported browser ${theme}`;const {context,page}=await makePage(390,theme,false);
    const create=page.getByRole('button',{name:'Create new file',exact:true});const m=await border(create,'control','disabled secondary');expected(m.disabled&&m.cursor==='not-allowed','disabled secondary is actionable');await border(page.getByRole('button',{name:'Open existing file',exact:true}),'none','disabled primary');await border(page.getByRole('combobox'),'control','disabled select');await context.close();
  }
  // The static fallback must remain consistent even when the application assets are unavailable.
  for(const theme of ['light','dark']) {
    group=`detached boot fallback ${theme}`;const context=await browser.newContext({colorScheme:theme,serviceWorkers:'block'});
    await context.addInitScript(theme=>localStorage.setItem('finerra-theme',theme),theme);
    const page=await context.newPage();await page.route('**/assets/*',route=>route.abort());await page.goto(url);
    const card=page.locator('.finerra-boot-card'), refresh=page.getByRole('button',{name:'Refresh app cache'}), reload=page.getByRole('link',{name:'Reload Finerra'});
    await refresh.waitFor({state:'visible',timeout:7000});
    const colors=await page.evaluate(()=>[...document.querySelectorAll('.finerra-boot-card,.finerra-boot-btn-primary,.finerra-boot-btn-secondary')].map(e=>({width:getComputedStyle(e).borderTopWidth,color:getComputedStyle(e).borderTopColor})));
    expected(colors[0].width==='1px'&&colors[0].color===(theme==='dark'?'rgb(42, 48, 60)':'rgb(230, 232, 236)'),'static fallback card structural hairline');
    expected(colors[1].color==='rgba(0, 0, 0, 0)','static fallback primary no visible line');
    expected(colors[2].width==='1px'&&colors[2].color===(theme==='dark'?'rgb(130, 140, 156)':'rgb(125, 133, 145)'),'static fallback secondary control border');
    await reload.focus();await page.keyboard.press('Tab');
    const ring=await refresh.evaluate(e=>{const s=getComputedStyle(e);return [e.matches(':focus-visible'),s.outlineWidth,s.outlineStyle,s.outlineColor,s.outlineOffset];});
    expected(JSON.stringify(ring)===JSON.stringify([true,'2px','solid',theme==='dark'?'rgb(243, 244, 246)':'rgb(17, 17, 17)','2px']),'static fallback keyboard focus');
    await context.close();
  }
  assert.deepEqual(errors,[]);
  if(mismatches.length)console.error(mismatches.join('\n'));
  assert.equal(mismatches.length,0,`${mismatches.length}/${count} border role assertions failed`);
  console.log(`Erra border roles: ${count} computed assertions passed; exact file bytes unchanged.`);
} finally {await browser.close();await server.close();}
