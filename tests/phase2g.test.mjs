import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadPhase2cd,selectPhase2cd} from '../src/data/phase2cd.ts';
import {loadPhase2g,selectPhase2g,applyPhase2g,validatePhase2gJoin} from '../src/data/phase2g.ts';
import {classifyProjectDiscipline,projectDisciplineBasis} from '../src/data/disciplines.ts';
const originalFetch=globalThis.fetch;
globalThis.fetch=async url=>new Response(await readFile(new URL('../public/'+String(url).replace(/^\.\//,''),import.meta.url)));
const prior=await loadPhase2cd(), g=await loadPhase2g(prior);
const provider=id=>id.startsWith('cordis:')?'CORDIS':id.startsWith('exporter:')?'NIH':id.startsWith('gtr:')?'UKRI':'other';
const totals={conservative:0,balanced:0,exploratory:0};
let src=0, cand=0, abstain=0, multiSrc=0, multiCand=0, tie=0;
let samples=[];
for(const id of prior.rows.keys()){
  const p={id,provider:provider(id)};
  const old=selectPhase2cd(prior,p,'exploratory');
  const a=selectPhase2g(g,p,'conservative'),b=selectPhase2g(g,p,'balanced'),c=selectPhase2g(g,p,'exploratory');
  assert.equal(a,null);
  if(old) assert.equal(c,null);
  if(b){src++; assert.deepEqual(c,b);assert.equal(b.evidence.kind,'provider_taxonomy');assert.equal(b.confidence,null);assert(b.secondaryDomains.every(s=>s.provenance==='source-reported'&&s.score===undefined));if(b.secondaryDomains.length)multiSrc++;if(b.evidence.primaryTie)tie++;}
  if(c&&!b){cand++;assert.equal(c.evidence.kind,'provisional_evidence');assert.equal(c.basis,'tentative');assert.equal(c.confidence,null);assert(c.secondaryDomains.every(s=>s.provenance==='provisional'&&s.score===undefined));if(c.secondaryDomains.length)multiCand++;}
  if(g.rows.has(id)&&!c)abstain++;
  for(const mode of Object.keys(totals))if(selectPhase2cd(prior,p,mode)||selectPhase2g(g,p,mode))totals[mode]++;
  if(c?.secondaryDomains.length && !samples.some(s=>s.kind===c.evidence.kind))samples.push({id,provider:p.provider,kind:c.evidence.kind,discipline:'Unclassified',topics:[],title:'Sample',_search:'sample'});
}
assert.deepEqual(totals,{conservative:50912,balanced:211610,exploratory:381804});
assert.deepEqual({src,cand,abstain,multiSrc,multiCand,tie},{src:7983,cand:43938,abstain:22779,multiSrc:4973,multiCand:370,tie:2034});
assert.equal(selectPhase2g(g,{id:samples[0].id,provider:'wrong'},'exploratory'),null);
const invalid={...g,rows:new Map(g.rows)};invalid.rows.delete(samples[0].id);assert.throws(()=>validatePhase2gJoin(invalid,prior));
const raw={projects:samples,relationships:[{id:'unchanged'}]};
const d=applyPhase2g(raw,prior,g,'exploratory');
assert.equal(d.relationships,raw.relationships);
for (const p of d.projects){assert.equal(p.discipline,'Unclassified');assert.equal(p.phase2b.engine,'phase2g');assert(p._search.includes(p.phase2b.domain.toLowerCase()));assert(projectDisciplineBasis(p).includes('Phase 2G'));const cls=classifyProjectDiscipline(p);assert.equal(cls.engine,'phase2g');assert(cls.isMultidisciplinary);assert(Math.abs(cls.mix.reduce((a,x)=>a+x.weight,0)-1)<1e-10);}
assert(samples.every(p=>p.phase2b===undefined&&p._search==='sample'));
assert(applyPhase2g(raw,prior,g,'conservative').projects.every(p=>p.phase2b===null&&p._search==='sample'));
// A corrupted sidecar must fail closed and leave the prior index usable.
const cleanFetch=globalThis.fetch;
globalThis.fetch=async url=>{
  if(String(url).includes('v2g/part-00')) return new Response(new Uint8Array([1,2,3]));
  return cleanFetch(url);
};
const corruptLoader=await import('../src/data/phase2g.ts?corruption-test');
await assert.rejects(corruptLoader.loadPhase2g(prior),/integrity failure/);
assert.equal(prior.rows.size,404583);
globalThis.fetch=originalFetch;
console.log('Phase 2H exact join, mode coverage, source/provisional provenance, abstention, no mutation:',totals,{src,cand,abstain,multiSrc,multiCand,tie});
