import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { performance } from 'node:perf_hooks';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { installFileHarness, disk, openFile } from '../browser/browser-file-helpers.mjs';
import { profiles, fixture } from './benchmark-fixtures.mjs';

// Diagnostic only. Run against npm run build, no timing-based CI threshold.
// The dates and synthetic records are deterministic; no user files are read.
const executablePath = [process.env.CHROMIUM_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean).find(existsSync);
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const url = server.resolvedUrls.local[0].replace(/\x1B\[[0-9;]*m/g, '');
const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), headless: true });
const errors = [];
const date = '2026-12-29';
async function measure(page, run) {
  const start = performance.now();
  await run();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return Math.round(performance.now()-start);
}
function summary(samples) { const sorted=[...samples].sort((a,b)=>a-b);return {min: sorted[0],median: sorted[Math.floor(sorted.length/2)],max: sorted.at(-1),samples}; }
const smoke=process.argv.includes('--smoke');
const samplesPerProfile=smoke?1:3;
const results=[];
try {
  for(const profile of smoke?profiles.filter(p=>p.name==='large'):profiles) {
    const data=fixture(profile), raw=JSON.stringify(data), runs=[];
    for(let sample=0;sample<samplesPerProfile;sample++) {
      const context=await browser.newContext({ viewport:{width:1440,height:900}, serviceWorkers:'block',colorScheme:'light',reducedMotion:'reduce' });
      await installFileHarness(context);
      await context.addInitScript(iso => {
        const RealDate=Date;
        class Clock extends RealDate {
          constructor(...args){super(...(args.length?args:[iso+'T12:00:00Z']));}
          static now(){return new RealDate(iso+'T12:00:00Z').getTime();}
        }
        window.Date=Clock;
        localStorage.setItem('finerra-lang','en');
        localStorage.setItem('finerra-theme','light');
        window.__csp=[];document.addEventListener('securitypolicyviolation', e=>window.__csp.push(e.violatedDirective));
      }, date);
      const page=await context.newPage();page.setDefaultTimeout(60000);
      page.on('pageerror',e=>errors.push(e.message));
      page.on('request',r=>{if(!r.url().startsWith(url)&&!r.url().startsWith('blob:')&&!r.url().startsWith('data:'))errors.push(r.url());});
      try {
        const timings={};
        timings.welcome=await measure(page,async()=>{await page.goto(url);await page.getByRole('button',{name:'Try demo',exact:true}).waitFor();});
        await disk(page,'benchmark.json',raw);
        timings.openOverview=await measure(page,()=>openFile(page,undefined,'benchmark.json'));
        const destination=async name=>{await page.getByRole('button',{name,exact:true}).first().click();await page.getByRole('heading',{name,exact:true}).waitFor();};
        timings.wealth=await measure(page,()=>destination('Wealth'));
        timings.selfDebt=await measure(page,()=>destination('Self-Debt'));
        timings.insights=await measure(page,()=>destination('Insights'));
        timings.balanceDialog=await measure(page,async()=>{await page.getByRole('button',{name:'Update balances',exact:true}).click();await page.getByRole('dialog').locator('#bulk-input-account-0').waitFor();});
        const balanceFields=page.getByRole('dialog').locator('input[id^="bulk-input-"]');
        assert.equal(await balanceFields.count(),profile.accounts,'Every account remains editable');
        const actualBalances=Object.fromEntries(await balanceFields.evaluateAll(fields=>fields.map(field=>[field.id,field.value])));
        const expectedBalances=Object.fromEntries(Array.from({length:profile.accounts},(_,i)=>[`bulk-input-account-${i}`,(10000+i*101+(profile.months-1)*17).toLocaleString('en-US')]));
        assert.deepEqual(actualBalances,expectedBalances,'Every prefilled balance matches deterministic history');
        await page.keyboard.press('Escape');
        assert.equal(await disk(page,'benchmark.json'),raw);
        assert.equal(await page.evaluate(()=>window.__writes),0);
        if(smoke) {
          // One genuine verified large-file mutation, with no history rounding
          // or unexpected updates. Timings remain diagnostic, never thresholds.
          await page.getByRole('button',{name:'Update balances',exact:true}).click();
          const dialog=page.getByRole('dialog');
          await dialog.locator('#bulk-input-account-0').fill('12345.67');
          await dialog.getByRole('button',{name:'Save balances',exact:true}).click();
          await dialog.waitFor({state:'hidden'});
          const saved=JSON.parse(await disk(page,'benchmark.json'));
          assert.equal(await page.evaluate(()=>window.__writes),1);
          assert.equal(saved.meta.revision,data.meta.revision+1);
          assert.deepEqual(saved.accounts,data.accounts);
          assert.deepEqual(saved.selfDebtItems,data.selfDebtItems);
          assert.deepEqual(saved.snapshots.slice(0,data.snapshots.length),data.snapshots);
          assert.equal(saved.snapshots.length,data.snapshots.length+1);
          const {accountId,date:savedDate,balance}=saved.snapshots.at(-1);
          assert.deepEqual({accountId,date:savedDate,balance},{accountId:'account-0',date,balance:12345.67});
        }
        assert.deepEqual(await page.evaluate(()=>window.__csp),[]);
        runs.push(timings);
      } finally {await context.close();}
    }
    results.push({...profile,snapshots:data.snapshots.length,utf8Bytes:Buffer.byteLength(raw),ms:Object.fromEntries(Object.keys(runs[0]).map(key=>[key,summary(runs.map(run=>run[key]))]))});
  }
  assert.deepEqual(errors,[]);
  const assets=readdirSync(new URL('../../dist/assets/',import.meta.url)).map(name=>new URL('../../dist/assets/'+name,import.meta.url)).filter(path=>statSync(path).isFile());
  const sizes={};
  for (const ext of ['js','css','woff2']) {
    const files=assets.filter(path=>path.pathname.endsWith('.'+ext)), bytes=files.map(file=>readFileSync(file));
    sizes[ext]={files:files.length,bytes:bytes.reduce((n,b)=>n+b.length,0),gzipBytes:bytes.reduce((n,b)=>n+gzipSync(b).length,0)};
  }
  console.log(JSON.stringify({node:process.version,chromium:browser.version(),samplesPerProfile,mode:smoke?'correctness smoke (no timing threshold)':'diagnostic',viewport:'1440x900',serviceWorkers:'blocked',reducedMotion:'reduce',metric:'milliseconds: driver action through visible target and two animation frames (not full chart animation/paint)',assets:sizes,results,errors},null,2));
} finally {await browser.close();await server.close();}
