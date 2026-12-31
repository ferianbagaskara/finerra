import { reloadAndOpenFile } from './browser-file-helpers.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { installFileHarness, openFile, disk, downloadText, kv, navigateTab } from './browser-file-helpers.mjs';

const baseline = process.env.FINERRA_A11Y_BASELINE_DIST;
const server = await preview({ ...(baseline ? { build: { outDir: baseline } } : {}), preview: { host: '127.0.0.1', port: 0 } });
const url = server.resolvedUrls.local[0].replace(/\x1B\[[0-9;]*m/g, '');
const executablePath = [process.env.CHROMIUM_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean).find(existsSync);
const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
const fixture = { schemaVersion: 1, meta: { revision: 3, updatedAt: '2026-12-28T00:00:00Z', currency: 'USD' }, accounts: [{ id: 'cash', name: 'Synthetic bank', tier: 'full_liquid' }], snapshots: [{ id: 'snap', accountId: 'cash', date: '2026-12-15', balance: 234.56 }], selfDebtItems: [{ id: 'purchase', name: 'Synthetic purchase', purchasePrice: 1000.1234, boughtDate: '2026-01-01', refreshDate: '2028-01-01' }] };
const errors = []; let assertions = 0;
function check(value, label) { assertions++; assert(value, label); }
async function make({ width = 320, height = 480, theme = 'dark', font = 16, supported = true, lang = 'en', motion = 'reduce' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme, reducedMotion: motion, serviceWorkers: 'block' });
  await installFileHarness(context, { supported });
  await context.addInitScript(({theme,lang}) => { localStorage.setItem('finerra-theme', theme); localStorage.setItem('finerra-lang',lang); window.__a11yCsp = []; document.addEventListener('securitypolicyviolation', e => window.__a11yCsp.push(e.violatedDirective)); }, {theme,lang});
  const page = await context.newPage(); page.setDefaultTimeout(10000);
  const cdp = await context.newCDPSession(page); await cdp.send('Page.setFontSizes', { fontSizes: { standard: font, fixed: font } });
  page.on('pageerror', e => errors.push(e.message)); page.on('request', r => { if (!r.url().startsWith(url) && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) errors.push(r.url()); });
  await page.goto(url); await page.getByRole('button', { name: lang === 'en' ? 'Try demo' : 'Coba demo', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), `${font}px`);
  return { context, page, width, height, font, lang, async close() { assert.deepEqual(await page.evaluate(() => window.__a11yCsp), []); await context.close(); } };
}
async function focus(locator) { await locator.and(locator.page().locator(':focus')).waitFor(); }
async function inViewport(p, locator, label) {
  await locator.scrollIntoViewIfNeeded(); const b = await locator.boundingBox();
  check(b && b.x >= -1 && b.x + b.width <= p.width + 1 && b.y >= -1 && b.y + b.height <= p.height + 1, `${label} ${JSON.stringify(b)}`);
}
async function skip(p, first = true) {
  const link = p.page.getByRole('link', { name: p.lang === 'en' ? 'Skip to main content' : 'Lewati ke konten utama', exact: true });
  if (first) await p.page.keyboard.press('Tab'); else await link.focus();
  await focus(link); await inViewport(p, link, 'visible keyboard skip');
  await p.page.keyboard.press('Enter'); await focus(p.page.getByRole('main'));
  check(new URL(p.page.url()).hash === '', 'Skip must not add a hash or change navigation');
}
async function disclosure(p, trigger, panelName) {
  const id = await trigger.getAttribute('aria-controls'); check(Boolean(id), 'native disclosure controls a real panel');
  const panel = p.page.locator(`[id="${id}"]`);
  check(await panel.count() === 1 && await panel.isHidden(), 'collapsed panel is hidden, target ID remains');
  check(await panel.locator('button,select').count()===0,'collapsed target retains no hidden action controls');
  check(await trigger.getAttribute('aria-haspopup') === null, 'no fake menu/dialog composite');
  await trigger.focus(); await p.page.keyboard.press('Enter'); await panel.waitFor(); await focus(trigger);
  check(await trigger.getAttribute('aria-expanded') === 'true' && await panel.getAttribute('role') === 'group', 'native group disclosure');
  check(await panel.getAttribute('aria-label') === panelName, 'labelled native disclosure');
  await inViewport(p, panel, 'popover contained');
  const first = panel.getByRole('button').first(); await p.page.keyboard.press('Tab'); await focus(first);
  await p.page.keyboard.press('Shift+Tab'); await focus(trigger);
  await p.page.keyboard.press('Tab'); await focus(first);
  const last = panel.locator('button:not(:disabled),select:not(:disabled)').last(); await last.focus(); await inViewport(p, last, 'last panel control reachable');
  check(await last.evaluate(e => !e.closest('[aria-hidden=true]')), 'focused control not aria-hidden');
  await p.page.keyboard.press('Escape'); await panel.waitFor({ state: 'hidden' }); await focus(trigger);
  check(await trigger.getAttribute('aria-expanded') === 'false', 'Escape closes native disclosure');
  await p.page.keyboard.press('Enter'); await panel.waitFor(); await last.focus(); await p.page.keyboard.press('Tab'); await panel.waitFor({ state: 'hidden' });
  check(!(await trigger.evaluate(e => e === document.activeElement)), 'Tab leaving does not steal focus');
}
async function nav(p, name) {
  const dock=p.page.locator('nav:visible');await navigateTab(p.page,name,dock);const tab=dock.getByRole('button',{name,exact:true});const active=await tab.isVisible()?tab:dock.getByRole('button',{name:new RegExp('^(More|Lainnya),.*'+name+'$')});await active.and(dock.locator('[aria-current=page]')).waitFor();if(!(await tab.isVisible())){await active.click();await tab.and(dock.locator('[aria-current=page]')).waitFor();await p.page.keyboard.press('Escape');}
  // No intermediate low-contrast selected state, even with motion allowed.
  const actual=await dock.getByRole('button').evaluateAll(nodes=>{
    const root=getComputedStyle(document.documentElement);const color=token=>{const probe=document.createElement('span');probe.style.color=root.getPropertyValue(token);document.body.append(probe);const v=getComputedStyle(probe).color;probe.remove();return v;};
    const active=color('--erra-color-active'),ink=color('--erra-color-active-ink'),muted=color('--erra-color-muted');
    return nodes.map(n=>{const c=getComputedStyle(n),selected=n.getAttribute('aria-current')==='page';return {name:n.textContent,selected,color:c.color,fill:c.backgroundColor,expectedColor:selected?ink:muted,expectedFill:selected?active:'rgba(0, 0, 0, 0)',duration:c.transitionDuration};});
  });check(actual.every(x=>x.color===x.expectedColor&&x.fill===x.expectedFill&&x.duration==='0s'),`immediate contrast-safe dock state ${JSON.stringify(actual)}`);
  await p.page.getByRole('heading',{name,exact:true}).waitFor();
}
async function visibleHeader(p) {
  const m = await p.page.evaluate(() => ({ width: document.documentElement.scrollWidth, navs: [...document.querySelectorAll('nav')].filter(e => e.getBoundingClientRect().width).map(e => e.getAttribute('aria-label')), buttons: [...document.querySelectorAll('header button')].filter(e => e.getBoundingClientRect().width && !e.closest('[hidden]')).map(e => { const r=e.getBoundingClientRect();return [r.left,r.right]; }) }));
  check(m.width <= p.width + 1, 'document must reflow'); check(m.navs.length === 1, 'one real navigation dock');
  check(m.buttons.every(([left,right]) => left >= -1 && right <= p.width+1), `no clipped header actions ${JSON.stringify(m)}`);
  if (p.font===32 && p.width===1024) check(m.navs[0]==='Mobile navigation', 'enlarged default uses the same 60rem dock breakpoint');
}
async function chartContrast(page) {
  const ticks=page.locator('.recharts-cartesian-axis-tick-value:visible');await ticks.first().waitFor();
  const ratios=await ticks.evaluateAll(nodes=>nodes.map(node=>{
    const parse=value=>value.match(/[\d.]+/g)?.map(Number).slice(0,3);
    const luminance=color=>color.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    let target=node,bg=null;
    while(target&&!bg){const value=getComputedStyle(target).backgroundColor;if(value!=='rgba(0, 0, 0, 0)'&&value!=='transparent')bg=parse(value);target=target.parentElement;}
    const ink=parse(getComputedStyle(node).fill);if(!ink||!bg)return 0;const a=luminance(ink),b=luminance(bg);return(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  }));check(ratios.length>0&&ratios.every(r=>r>=4.5),`actual chart tick text contrast ${JSON.stringify(ratios)}`);
}
async function invalid(field) {
  await field.fill('invalid'); check(await field.getAttribute('aria-invalid') === 'true', 'invalid value indicated');
  const id = await field.getAttribute('aria-describedby'); check(Boolean(id), 'invalid field describes error');
  const desc = field.page().locator(`[id="${id}"]`); await desc.waitFor(); check(Boolean((await desc.innerText()).trim()), 'actual error text present');
}
async function dismiss(p, dialog, opener) { await p.page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' }); if(opener) await focus(opener); }
async function inspectTabFocus(p, iterations) {
  for(let i=0;i<iterations;i++){await p.page.keyboard.press('Tab');const m=await p.page.evaluate(()=>{const e=document.activeElement;if(!e?.matches('a[href],button,input,select,textarea,summary,[tabindex="0"]'))return null;const r=e.getBoundingClientRect();const x=Math.max(0,Math.min(innerWidth-1,r.x+r.width/2)),y=Math.max(0,Math.min(innerHeight-1,r.y+r.height/2));const hit=document.elementFromPoint(x,y);return {name:e.getAttribute('aria-label')||e.textContent?.trim().slice(0,50),inView:r.top>=-1&&r.bottom<=innerHeight+1&&r.left>=-1&&r.right<=innerWidth+1,notHidden:!e.closest('[aria-hidden=true]'),notObscured:!hit||hit===e||e.contains(hit)};});if(m)check(m.inView&&m.notHidden&&m.notObscured,`keyboard focus visible: ${JSON.stringify(m)}`);}
}
try {
  // 640x450 is equivalent available CSS layout to a 1280x900 screen at 200% browser zoom;
  // actual CDP browser standard font 32px verifies enlarged preferences separately.
  for(const [width,height,font] of [[320,480,16],[390,568,16],[640,450,16],[320,480,32],[640,450,32],[1024,768,32],[1440,900,16]]) for(const theme of ['light','dark']){
    const p=await make({width,height,font,theme});try{
      await skip(p);check(await p.page.evaluate(()=>window.__writes)===0,'welcome keyboard no writes');
      await disclosure(p,p.page.getByRole('button',{name:'Open settings',exact:true}),'Settings');
      await p.page.getByRole('button',{name:'Create new file',exact:true}).click();await p.page.getByRole('heading',{name:'Overview',exact:true}).waitFor();
      await visibleHeader(p); const primary=p.page.getByRole('button',{name:'Add your first account',exact:true});
      if(width===320&&font===32&&theme==='dark'){await p.page.getByRole('link',{name:'Skip to main content'}).focus();await inspectTabFocus(p,12);}
      check(await primary.count()===1,'genuinely empty document has one explicit first account action');
      if(width<=390){const layout=await primary.evaluate(e=>({width:e.getBoundingClientRect().width,inner:e.parentElement.clientWidth-parseFloat(getComputedStyle(e.parentElement).paddingLeft)-parseFloat(getComputedStyle(e.parentElement).paddingRight)}));check(Math.abs(layout.width-layout.inner)<=2,'compact first-use action spans card instead of crowding guidance');}await inViewport(p,primary,'first account action reachable');
      check((await primary.boundingBox()).height>=40,'meaningful touch/desktop target');
      const raw=await disk(p.page,'recovered.json');check(JSON.parse(raw).accounts.length===0&&JSON.parse(raw).selfDebtItems.length===0,'new file truly empty');
      const status=p.page.locator('[data-file-save-status]');check(await status.getAttribute('aria-live')==='polite'&&(await status.textContent()).trim()==='Saved to file','persistent truthful file status');
      await disclosure(p,p.page.getByRole('button',{name:/File status and actions/}),'File actions');
      await disclosure(p,p.page.getByRole('button',{name:'Open settings',exact:true}),'Settings');
      await primary.scrollIntoViewIfNeeded();await primary.click();const d=p.page.getByRole('dialog');await d.waitFor();await dismiss(p,d,primary);
      check(await disk(p.page,'recovered.json')===raw,'keyboard cancel changes no data');
      await skip(p,false);
      // Auto-dismissing notification is a transient surface, not a focus trap.
      // A notification can expire between locator resolution and a synthetic click.
      // After the live-toast focus check, dismiss only the current actual DOM controls.
      await p.page.evaluate(()=>document.querySelectorAll('.finerra-toast-stack button').forEach(button=>button.click()));
      await p.page.getByRole('link',{name:'Skip to main content'}).focus();await inspectTabFocus(p,16);
      console.log(`[PASS] ${width}x${height}/${font}px/${theme}: skip, real Create, first action, disclosure, visible keyboard and zero unintended writes`);
    }finally{await p.close();}
  }
  for(const motion of ['reduce','no-preference'])for(const theme of ['light','dark']){const moving=await make({width:390,height:568,theme,motion});try{await openFile(moving.page,fixture,'motion-check.json');for(const name of ['Wealth','Self-Debt','Self-Plan','Insights','Overview'])await nav(moving,name);console.log(`[PASS] immediate selected dock contrast, ${theme}/${motion}`);}finally{await moving.close();}}
  const p=await make();try{
    await openFile(p.page,fixture,'a11y-synthetic.json');await chartContrast(p.page);const raw=await disk(p.page,'a11y-synthetic.json');
    const file=p.page.getByRole('button',{name:/File status and actions/});check((await file.getAttribute('aria-label')).startsWith('Saved to file'),'accessible name begins with visible status');
    await file.focus();await p.page.keyboard.press('Enter');const panel=p.page.getByRole('group',{name:'File actions',exact:true});await panel.waitFor();
    const privacy=p.page.getByRole('button',{name:'Hide balances',exact:true});await privacy.click();await panel.waitFor({state:'hidden'});await focus(p.page.getByRole('button',{name:'Show balances',exact:true}));
    const ax=await p.page.getByRole('main').ariaSnapshot();check(ax.includes('Hidden value')&&!ax.includes('234.56')&&!ax.includes('1,000.12'),'privacy-safe accessible replacements, no numeric label leak');
    await p.page.getByRole('button',{name:'Show balances',exact:true}).click();
    await nav(p,'Wealth');const bulk=p.page.getByRole('button',{name:'Update balances',exact:true}).first();await bulk.click();const d=p.page.getByRole('dialog');await d.waitFor();
    const balance=d.getByRole('textbox',{name:'Synthetic bank balance (USD)',exact:true});await balance.waitFor();check(await balance.evaluate(e=>e.labels.length===1),'single descriptive native balance label');await invalid(balance);check(await d.getByRole('button',{name:'Save balances',exact:true}).isDisabled(),'invalid bulk cannot save');
    check(await d.locator('[aria-live=polite]').filter({hasText:'Enter a valid non-negative amount'}).count()>0,'bulk error summary is live');
    for(const key of [...Array(12).fill('Tab'),...Array(12).fill('Shift+Tab')]){await p.page.keyboard.press(key);check(await p.page.evaluate(()=>Boolean(document.activeElement.closest('[role=dialog]'))&&!document.activeElement.closest('[aria-hidden=true]')),'modal traps focus within visible content');}await dismiss(p,d,bulk);
    const account=p.page.getByRole('button',{name:'Synthetic bank',exact:true});await account.click();await d.waitFor();await d.locator('details').filter({hasText:'Balance history'}).locator('summary').click();
    const edit=d.getByRole('button',{name:/Edit snapshot/}).first();await edit.focus();await p.page.keyboard.press('Enter');await focus(d.getByLabel('Edit snapshot date'));
    await invalid(d.getByLabel('Edit snapshot balance'));const cancel=d.getByRole('button',{name:'Cancel',exact:true}).first();await cancel.click();await focus(edit);
    const del=d.getByRole('button',{name:/Delete snapshot/}).first();await del.focus();await p.page.clock.install();await p.page.keyboard.press('Enter');const armedCancel=d.locator('li').getByRole('button',{name:'Cancel',exact:true});await focus(armedCancel);
    await p.page.clock.fastForward(6000);await focus(armedCancel);check(await disk(p.page,'a11y-synthetic.json')===raw,'armed confirmation remains non-destructive while focused');
    await p.page.keyboard.press('Escape');await focus(del);check(await d.isVisible(),'Escape cancels confirmation, not the whole dialog');await dismiss(p,d,account);
    await nav(p,'Self-Debt');const purchase=p.page.getByRole('button',{name:'Synthetic purchase',exact:true});await purchase.click();await d.waitFor();await invalid(d.locator('#sd-price'));check(await d.getByRole('button',{name:'Save changes',exact:true}).isDisabled(),'invalid purchase cannot save');await dismiss(p,d,purchase);
    check(await disk(p.page,'a11y-synthetic.json')===raw&&await p.page.evaluate(()=>window.__writes)===0,'accessibility interactions preserve exact linked bytes');
    console.log('[PASS] financial accessible names/errors, modal keyboard, inline return and destructive confirmation, privacy-safe AX');
  }finally{await p.close();}
  const debtOnly=await make({width:390,height:568,theme:'light'});try{const data={...fixture,accounts:[],snapshots:[]};await openFile(debtOnly.page,data,'debt-only.json');check(await debtOnly.page.getByRole('heading',{name:'Your file is ready'}).count()===0,'existing debt-only file is not fresh empty onboarding');check(await debtOnly.page.getByText('Synthetic purchase',{exact:true}).count()>0,'existing purchase remains visible');}finally{await debtOnly.close();}
  const p2=await make({width:390,height:568,theme:'light'});try{
    await p2.page.evaluate(()=>{window.__statusNode=document.querySelector('[data-file-save-status]');});await openFile(p2.page,fixture,'a11y-recovery.json');await chartContrast(p2.page);const raw=await disk(p2.page,'a11y-recovery.json');
    await nav(p2,'Self-Debt');const purchase=p2.page.getByRole('button',{name:'Synthetic purchase',exact:true});await purchase.click();const d=p2.page.getByRole('dialog');await d.waitFor();await d.locator('#sd-price').fill('55.55');
    await p2.page.evaluate(()=>{const proto=FileSystemFileHandle.prototype, original=proto.createWritable;proto.createWritable=async function(...args){await new Promise(r=>setTimeout(r,300));return original.apply(this,args);};window.__fileTest.failWrite=true;});
    await d.getByRole('button',{name:'Save changes',exact:true}).click();await p2.page.locator('[data-file-save-status]').filter({hasText:'Saving…'}).waitFor({state:'attached'});await p2.page.getByRole('heading',{name:'Recovery copy',exact:true}).waitFor();
    check(await p2.page.evaluate(()=>window.__statusNode===document.querySelector('[data-file-save-status]')),'file announcement live node survives connected→recovery transition');
    check((await p2.page.locator('[data-file-save-status]').textContent()).trim()==='Save error','failure announced truthfully');
    check(await disk(p2.page,'a11y-recovery.json')===raw,'failed write keeps exact original');const rescue=JSON.parse(await downloadText(p2.page,p2.page.getByRole('button',{name:'Download recovery JSON',exact:true})));check(rescue.selfDebtItems[0].purchasePrice===55.55,'explicit rescue retains intended edit');
    console.log('[PASS] persistent saving/error announcement and real recovery download without false save');
  }finally{await p2.close();}
  const u=await make({supported:false,lang:'id'});try{await skip(u);check(await u.page.getByRole('button',{name:'Buka file yang ada'}).isDisabled(),'unsupported browser open disabled');await kv(u.page,'finerra:fallback-working-copy:v1',{data:fixture,fileName:'rescue.json',isDirty:true,lastSavedAt:'2026-12-28T00:00:00Z'});await reloadAndOpenFile(u.page);await u.page.getByRole('heading',{name:'Salinan pemulihan',exact:true}).waitFor();check(await u.page.getByRole('button',{name:'Simpan pemulihan ke file baru'}).count()===0,'unsupported recovery no edit path');console.log('[PASS] localized unsupported/recovery remains truthful');}finally{await u.close();}
  assert.deepEqual(errors,[]);console.log(`Accessibility: ${assertions} deterministic assertions passed; no page/CSP/outbound errors.`);
}finally{await browser.close();await server.close();}
