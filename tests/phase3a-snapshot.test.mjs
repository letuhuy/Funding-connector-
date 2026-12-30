import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadAsehDataset} from '../src/data/asehLoader.ts';
import {loadPhase2cd} from '../src/data/phase2cd.ts';
import {loadPhase2g,applyPhase2g} from '../src/data/phase2g.ts';
import {discoverEcosystem,callState} from '../src/data/ecosystemIntelligence.ts';
globalThis.fetch=async url=>new Response(await readFile(new URL('../public/'+String(url).replace(/^\.\//,''),import.meta.url)));
const raw=await loadAsehDataset();
assert.equal(raw.opportunities.length,1172);
const prior=await loadPhase2cd(),g=await loadPhase2g(prior),d=applyPhase2g(raw,prior,g,'exploratory');
assert.equal(d.projects.length,11723);
const asOf='2026-12-30', allStates={posted:0,watch:0,expired:0};
raw.opportunities.forEach(o=>allStates[callState(o,asOf).state]++);
console.log('Snapshot scope:',d.projects.length,d.opportunities.length,allStates);
for(const topic of ['archeology','anthropologists','biologists','climate adaptation','neuroscience','zzzznonexistenttopic']){
  const start=performance.now(),r=await discoverEcosystem(d,{topic},{asOf});
  assert.equal(r.projectCount,d.projects.length);
  assert(r.posted.every(c=>c.state==='posted'&&c.evidence.terms.length>0));
  assert(r.watch.every(c=>c.state==='watch'));
  assert(r.scientists.every(e=>e.evidence.every(h=>e.entity.projectIds.includes(h.project.id))));
  assert(r.funders.every(e=>e.evidence.every(h=>e.entity.loadedProjectIds.includes(h.project.id))));
  assert.equal(r.domains.reduce((a,x)=>a+x.matched,0),r.matchedProjects);
  if(topic.startsWith('zzzz'))assert.equal(r.matchedProjects+r.postedCount+r.watchCount,0);else assert(r.matchedProjects>0);
  console.log(topic,JSON.stringify({matchedProjects:r.matchedProjects,posted:r.postedCount,watch:r.watchCount,expired:r.expiredMatches,researchers:r.matchingScientists,funders:r.matchingFunders,institutions:r.matchingOrganizations,elapsedMs:Math.round(performance.now()-start)}));
}
