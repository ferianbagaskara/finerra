// Production entry-point regression: one immutable dist at root + project path,
// and opt-in exact previous production worker retirement on the same origin.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { installFileHarness, openFile, disk, kv, downloadText, acknowledgeRescue } from './browser-file-helpers.mjs';

const current = path.resolve('dist');
const previous = process.env.FINERRA_PREVIOUS_DIST;
let old = Boolean(previous);
const mime = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.json':'application/json', '.woff':'font/woff', '.woff2':'font/woff2', '.png':'image/png', '.webmanifest':'application/manifest+json' };
const server = createServer(async (req,res) => {
  const pathname = new URL(req.url,'http://localhost').pathname;
  if (pathname === '/migration-observer') {res.writeHead(200,{'content-type':'text/html'});res.end('<!doctype html><title>Migration observer</title>');return;}
  if (pathname === '/gimerra/sibling.js' || pathname === '/portfolio-worker.js') {
    res.writeHead(200,{'content-type':'text/javascript','cache-control':'no-store'});
    res.end("self.addEventListener('install', e => e.waitUntil(self.skipWaiting()));"); return;
  }
  const relative = pathname.startsWith('/finerra/') ? pathname.slice('/finerra/'.length) : pathname.slice(1);
  const root = old ? previous : current;
  const file = path.resolve(root,relative || 'index.html');
  try {
    if (!file.startsWith(path.resolve(root)+path.sep) || !(await stat(file)).isFile()) throw Error('not found');
    res.writeHead(200,{'content-type':mime[path.extname(file)] || 'application/octet-stream','cache-control':'no-store'});
    res.end(await readFile(file));
  } catch { res.writeHead(404);res.end('not found'); }
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const executablePath = [process.env.CHROMIUM_PATH,'/usr/bin/google-chrome','/usr/bin/chromium'].filter(Boolean).find(existsSync);
const browser = await chromium.launch({executablePath,headless:true});
const errors=[];
const fixture={schemaVersion:1,meta:{revision:7,updatedAt:'2026-12-28T00:00:00Z',currency:'IDR'},accounts:[{id:'cash',name:'Synthetic portable account',tier:'full_liquid'}],snapshots:[{id:'s',accountId:'cash',date:'2026-12-15',balance:123.45678}],selfDebtItems:[],extension:{raw:'Unicode café 保持'}};
const raw=JSON.stringify(fixture,null,2).replace(/\n/g,'\r\n')+'\r\n';
const journal='finerra:fallback-working-copy:v1';
async function context(width=1440,theme='light',supported=true) {
  const c=await browser.newContext({viewport:{width,height:width===320?640:900},colorScheme:theme,hasTouch:width===320});
  await installFileHarness(c,{supported});
  await c.addInitScript(theme=>{
    localStorage.setItem('finerra-theme',theme);localStorage.setItem('finerra-lang','en');
    window.__csp=[];document.addEventListener('securitypolicyviolation',e=>window.__csp.push(e.violatedDirective));
  },theme);
  const page=await c.newPage();page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(!r.url().startsWith(origin)&&!r.url().startsWith('blob:')&&!r.url().startsWith('data:'))errors.push(r.url());});
  return {c,page};
}
async function normal(page) {
  await page.getByRole('button',{name:'Open existing file',exact:true}).waitFor();
  assert.deepEqual(await page.locator('main button').allTextContents(),['Open existing file','Create new file','Try demo']);
  assert.equal(await page.getByRole('button',{name:/Continue|Resume|Recovery|Recover|Recent/}).count(),0);
  assert.equal(await page.locator('link[rel=manifest],link[rel=apple-touch-icon]').count(),0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
}
try {
  if(previous) {
    // Old plugin-generated worker, not a synthetic substitute. Original dist is
    // built from the exact preceding main commit documented by the caller.
    assert((await readFile(path.join(previous,'sw.js'),'utf8')).includes('precacheAndRoute'));
    const {c,page}=await context(1440,'dark');
    await page.goto(origin+'/finerra/');await openFile(page,raw,'original.json');
    await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
    await page.reload();await page.getByRole('heading',{name:'Overview',exact:true}).waitFor();
    assert(await page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/finerra/sw.js')));
    // Keep a form draft and an unmounted lazy view through the deployment.
    await page.getByRole('button',{name:'Update balances',exact:true}).click();
    await page.locator('#bulk-input-cash').fill('1000');
    await page.evaluate(()=>window.__upgradeSentinel='no forced reload');
    old=false;
    await page.evaluate(async()=>{const regs=await navigator.serviceWorker.getRegistrations();await regs.find(r=>r.scope.endsWith('/finerra/')).update();});
    await page.waitForFunction(async()=>Boolean((await navigator.serviceWorker.getRegistrations()).find(r=>r.scope.endsWith('/finerra/'))?.waiting));
    assert.equal(await page.locator('#bulk-input-cash').inputValue(),'1000');
    assert.equal(await page.evaluate(()=>window.__upgradeSentinel),'no forced reload');
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Wealth',exact:true}).click();
    await page.getByRole('heading',{name:'Wealth',exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.__upgradeSentinel),'no forced reload','Old lazy chunks stay available while old tab is open');
    assert.equal(await disk(page,'original.json'),raw);
    const recovery={data:{...fixture,extension:{raw:'unsaved exact recovery café'}},fileName:'unsaved.json',isDirty:true,lastSavedAt:'2026-12-31T00:00:00Z'};
    await kv(page,journal,recovery);await page.reload();await page.getByRole('heading',{name:'Recovery copy',exact:true}).waitFor();
    const before=await kv(page,journal);
    const expectedDownload=await downloadText(page,page.getByRole('button',{name:'Download recovery JSON',exact:true}));
    const siblingNames=await page.evaluate(async()=>{
      localStorage.setItem('gimerra-data','sibling-private');sessionStorage.setItem('finerra-migration-sentinel','keep');
      const names=['gimerra-cache-v1','finerra-unrelated-notes','workbox-precache-v2-'+location.origin+'/','finerra-precache-v2-'+location.origin+'/gimerra/'];
      for(const name of names){const cache=await caches.open(name);await cache.put(location.origin+'/sentinel',new Response('keep exact'));}
      await navigator.serviceWorker.register('/gimerra/sibling.js',{scope:'/gimerra/'});
      await navigator.serviceWorker.register('/portfolio-worker.js',{scope:'/'});
      window.__upgradeSentinel='no forced reload';return names;
    });
    const installed=await page.evaluate(()=>caches.keys());
    assert(installed.includes('finerra-precache-v2-'+origin+'/finerra/'));
    assert.equal(await page.evaluate(()=>window.__upgradeSentinel),'no forced reload');
    assert.deepEqual(await kv(page,journal),before);
    assert.equal(await disk(page,'original.json'),raw);
    // No eager cleanup: naturally close the last old controlled tab, while a
    // neutral observer in the same profile checks activation/unregistration.
    const observer=await c.newPage();await observer.goto(origin+'/migration-observer');
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('finerra-migration-sentinel')),'keep');
    await page.close();
    await observer.waitForFunction(async()=>!(await navigator.serviceWorker.getRegistrations()).some(r=>r.scope.endsWith('/finerra/')));
    const next=await c.newPage();next.setDefaultTimeout(15000);await next.goto(origin+'/finerra/');
    await next.getByRole('heading',{name:'Protect your unsaved data',exact:true}).waitFor();

    assert.deepEqual(await kv(next,journal),before);
    assert.equal(await downloadText(next,next.getByRole('button',{name:'Download recovery JSON',exact:true})),expectedDownload);
    assert.deepEqual(await kv(next,journal),before,'Download cannot clear guard or original recovery');
    const remaining=await next.evaluate(()=>caches.keys());
    assert(!remaining.includes('finerra-precache-v2-'+origin+'/finerra/'));
    for(const name of siblingNames)assert(remaining.includes(name));
    const scopeList=await next.evaluate(async()=>(await navigator.serviceWorker.getRegistrations()).map(r=>r.scope));
    assert(scopeList.includes(origin+'/gimerra/'));assert(scopeList.includes(origin+'/'));
    assert.equal(await next.evaluate(()=>localStorage.getItem('gimerra-data')),'sibling-private');

    assert(await next.getByRole('button',{name:'Back to welcome',exact:true}).isDisabled());
    await acknowledgeRescue(next);await normal(next);
    assert.deepEqual(await kv(next,journal),before,'Acknowledgment leaves persisted guard intact');
    await next.reload();await next.getByRole('heading',{name:'Protect your unsaved data',exact:true}).waitFor();
    assert.equal(await disk(next,'original.json'),raw);
    assert.deepEqual(await next.evaluate(()=>window.__csp),[]);
    await c.close();console.log('[PASS] Exact old installed Workbox build → same-origin retirement: open draft and old lazy chunks preserved until natural close; no data loss or sibling worker/cache deletion; guard survives download and acknowledgment.');
  } else console.log('[NOTE] Exact old-worker upgrade requires FINERRA_PREVIOUS_DIST; root/prefix tests still mandatory.');
  old=false;
  for(const base of ['/','/finerra/']) for(const width of [320,1440]) for(const theme of ['light','dark']) {
    const {c,page}=await context(width,theme);
    // Prove a new root deployment never unregisters an unrelated root worker.
    await page.goto(origin+base);await normal(page);
    if(base==='/') {await page.evaluate(()=>navigator.serviceWorker.register('/portfolio-worker.js',{scope:'/'}));await page.reload();await normal(page);assert((await page.evaluate(async()=>(await navigator.serviceWorker.getRegistrations()).map(r=>r.scope))).includes(origin+'/'));}
    const failed=[];page.on('response',r=>{if(r.status()>=400)failed.push(r.url());});
    await page.getByRole('button',{name:'Try demo',exact:true}).click();await page.getByRole('heading',{name:'Read-only demo',exact:true}).waitFor();
    await page.getByRole('button',{name:'Exit demo',exact:true}).click();await normal(page);
    await openFile(page,raw,'portable.json');assert.equal(await disk(page,'portable.json'),raw);assert.equal(await page.evaluate(()=>window.__writes),0);
    await page.reload();await normal(page);assert.equal(await page.evaluate(()=>window.__writes),0);
    await openFile(page,undefined,'portable.json');
    await page.getByRole('button',{name:/File status and actions/}).click();await page.getByRole('button',{name:'Close / Switch file',exact:true}).click();await normal(page);
    await page.reload();await normal(page);assert.equal(await disk(page,'portable.json'),raw);
    await page.getByRole('button',{name:'Create new file',exact:true}).click();await page.getByRole('heading',{name:'Overview',exact:true}).waitFor();
    assert.equal(JSON.parse(await disk(page,'recovered.json')).accounts.length,0);assert.equal(await disk(page,'portable.json'),raw);
    assert.equal(await page.evaluate(()=>window.__writes),1);assert.deepEqual(await page.evaluate(()=>window.__csp),[]);assert.deepEqual(failed,[]);
    assert.equal((await page.evaluate(async()=>(await navigator.serviceWorker.getRegistrations()).map(r=>r.scope))).filter(scope=>scope.endsWith('/finerra/')).length,0);
    await c.close();console.log(`[PASS] ${base} ${width}px ${theme}: open/create/demo, zero-write reload, 3-action switch, no PWA or missing assets.`);
  }

  {
    const {c,page:a}=await context();await a.goto(origin+'/finerra/');await normal(a);
    await openFile(a,raw,'alpha.json');
    const b=await c.newPage();await b.goto(origin+'/finerra/');await normal(b);
    const beta=JSON.stringify({...fixture,extension:{identity:'beta'}});
    await openFile(b,beta,'beta.json');
    await a.reload();await normal(a);await b.reload();await normal(b);
    assert.equal(await a.getByRole('heading',{name:'Overview',exact:true}).count(),0);
    assert.equal(await b.getByRole('heading',{name:'Overview',exact:true}).count(),0);
    assert.equal(await disk(a,'alpha.json'),raw);assert.equal(await disk(b,'beta.json'),beta);
    assert.equal(await a.evaluate(()=>window.__writes),0);assert.equal(await b.evaluate(()=>window.__writes),0);
    await openFile(a,undefined,'alpha.json');assert.equal(await disk(a,'alpha.json'),raw);
    await openFile(b,undefined,'beta.json');assert.equal(await disk(b,'beta.json'),beta);
    const archive={data:fixture,rawText:raw,fileName:'archived-exact.json',lastSavedAt:'2026-12-31T00:00:00Z',isDirty:false};
    await kv(a,'finerra:recovery-archive:v1',[archive]);await a.reload();await normal(a);
    await openFile(a,undefined,'alpha.json');await a.getByRole('button',{name:/File status and actions/}).click();
    await a.getByText('Older recovery copies',{exact:true}).click();
    assert.equal(await downloadText(a,a.getByRole('button',{name:/Download recovery JSON · 1 · archived-exact.json/})),raw);
    assert.deepEqual(await kv(a,'finerra:recovery-archive:v1'),[archive]);assert.equal(await kv(a,journal),undefined);
    await c.close();console.log('[PASS] alpha/beta tabs never auto-open each other on refresh; supported archive-only originals remain independently exportable.');
    const u=await context(320,'dark',false);await u.page.goto(origin+'/finerra/');await normal(u.page);
    await kv(u.page,'finerra:recovery-archive:v1',[archive]);await u.page.reload();
    await u.page.getByRole('heading',{name:'Export previous copies',exact:true}).waitFor();
    await u.page.getByText('Older recovery copies',{exact:true}).click();
    assert.equal(await downloadText(u.page,u.page.getByRole('button',{name:/Download recovery JSON · 1 · archived-exact.json/})),raw);
    assert.deepEqual(await kv(u.page,'finerra:recovery-archive:v1'),[archive]);assert.equal(await kv(u.page,journal),undefined);
    await u.page.getByRole('checkbox').check();await u.page.getByRole('button',{name:'Back to welcome',exact:true}).click();await normal(u.page);
    assert(await u.page.getByRole('button',{name:'Open existing file',exact:true}).isDisabled());
    await u.c.close();console.log('[PASS] Unsupported archive-only user can export original bytes without an editable file or fourth normal action.');
  }
  {
    const {c,page}=await context();await page.goto(origin+'/');await normal(page);
    await page.evaluate(async()=>{
      const cache=await caches.open('finerra-precache-v2-'+location.origin+'/');await cache.put('/root-sentinel',new Response('keep'));
      await navigator.serviceWorker.register('/sw.js',{scope:'/'});await navigator.serviceWorker.ready;
    });
    assert((await page.evaluate(async()=>(await navigator.serviceWorker.getRegistrations()).map(r=>r.scope))).includes(origin+'/'));
    assert((await page.evaluate(()=>caches.keys())).includes('finerra-precache-v2-'+origin+'/'));
    await c.close();console.log('[PASS] Retirement script refuses nonhistorical root scope; no root cache deletion or unregister.');
  }
  assert.deepEqual(errors,[]);
} finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
