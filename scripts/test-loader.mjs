import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
let decodeGzip = false;
import { loadAsehDataset, mergeProjects } from '../src/data/asehLoader.ts';
globalThis.fetch = async (url) => {
  if (!url.startsWith('./')) throw Error('Unexpected external request');
  try { const bytes = await readFile(new URL('../public/'+url.slice(2),import.meta.url)); return new Response(decodeGzip && url.endsWith('.json.gz') ? gunzipSync(bytes) : bytes); }
  catch { return new Response(null,{status:404}); }
};
const d = await loadAsehDataset();
assert.equal(d.activeBatch,'overview');
assert.equal(d.expansion.counts.project,304578);
assert.equal(d.opportunities.length,1172);
assert(d.projects.length>=11500);
assert(d.scientists.length>0);
assert(d.projects.some(p=>p.sourceId && p.provider==='NIH'));
assert(d.projects.some(p=>p.sourceId && p.provider==='CORDIS'));
assert.equal(d.projectById.size,d.projects.length);
const page=d.expansion.batches.find(b=>b.id.startsWith('nih-'));
decodeGzip=true;
const other=await loadAsehDataset(undefined,page.id);
assert.equal(other.activeBatch,page.id);
assert.equal(other.opportunities.length,1172);
assert.equal(other.projectById.size,other.projects.length);
assert(other.projects.some(p=>p.sourceId && p.provider==='NIH'));
assert(other.scientists.length>=d.scientists.length);
assert.equal((await loadAsehDataset()).activeBatch,'overview');
const merged=mergeProjects([{id:'a',provider:'CORDIS',summary:'old',people:[{id:'person',name:'Name'}]}],[{id:'a',provider:'CORDIS',orgs:[{id:'org',name:'Org'}]}]);
assert.equal(merged.length,1);
assert.equal(merged[0].summary,'old');
assert.equal(merged[0].people.length,1);
assert.equal(merged[0].orgs.length,1);
console.log('Loader integration verified:',d.projects.length,'overview projects,',other.projects.length,'batch projects,',d.opportunities.length,'preserved opportunities,',d.scientists.length,'scientists');
