import { performance } from 'node:perf_hooks';
import { createServer } from 'vite';
import { profiles, fixture } from './benchmark-fixtures.mjs';

// Pure computation diagnostic; no timing thresholds. Vite loads the project's
// TypeScript modules using existing tooling. No browser/network or real data.
const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom', logLevel:'error' });
try {
  const { computeMonthlyWealthSeries, computeWealthSummary } = await server.ssrLoadModule('/src/engine/wealth.ts');
  for(const profile of profiles) {
    const {accounts,snapshots}=fixture(profile);
    const series=()=>computeMonthlyWealthSeries(accounts,snapshots,'2026-12-29','ALL');
    const summary=()=>computeWealthSummary(accounts,snapshots,'2026-12-29');
    for (const [name,run] of [['series',series],['summary',summary]]) {
      run(); // warm each operation
      const samples=[];
      for(let i=0;i<5;i++){const start=performance.now();run();samples.push(Math.round((performance.now()-start)*10)/10);}
      console.log(JSON.stringify({profile:profile.name,operation:name,samplesMs:samples,medianMs:[...samples].sort((a,b)=>a-b)[2]}));
    }
  }
} finally {await server.close();}
