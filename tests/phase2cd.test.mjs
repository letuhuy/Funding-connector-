import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadPhase2cd,selectPhase2cd,applyPhase2cd} from '../src/data/phase2cd.ts';
import {classifyProjectDiscipline} from '../src/data/disciplines.ts';
const orig=globalThis.fetch;
globalThis.fetch=async url=>new Response(await readFile(new URL('../public/'+String(url).replace(/^\.\//,''),import.meta.url)));
const index=await loadPhase2cd();
assert.equal(index.rows.size,404583);
const counts={conservative:0,balanced:0,exploratory:0};
let fill=0, observedSecondary=0, sample;
for (const [id,r] of index.rows) {
  const p={id,provider:id.startsWith('ukri:')?'UKRI':'other'};
  const a=selectPhase2cd(index,p,'conservative'), b=selectPhase2cd(index,p,'balanced'), c=selectPhase2cd(index,p,'exploratory');
  if(a) {counts.conservative++; assert(['provider_crosswalk','source_relationship_crosswalk','inferred'].includes(a.basis));assert(a.secondaryDomains.every(s=>s.provenance==='source-reported'));}
  if(b) {counts.balanced++;assert(b.secondaryDomains.every(s=>s.provenance==='source-reported'));}
  if(c) {
    counts.exploratory++;
    if(c.engine==='phase2d'){fill++;assert(!a&&!b);assert.equal(c.basis,'tentative');assert(c.confidence>=.6);sample??=p;}
    if(c.secondaryDomains.some(s=>s.provenance==='source-reported')) observedSecondary++;
  }
}
assert.deepEqual(counts,{conservative:50912,balanced:203627,exploratory:329883});
assert.equal(fill,57366);assert(observedSecondary>0);
const raw={projects:[{...sample,discipline:'Unclassified',_search:'example',title:'Example',topics:[]} ]};
const derived=applyPhase2cd(raw,index,'exploratory');
assert.equal(raw.projects[0].phase2b,undefined);
assert.equal(derived.projects[0].discipline,'Unclassified');
assert.equal(derived.projects[0].phase2b.engine,'phase2d');
const cls=classifyProjectDiscipline(derived.projects[0]);
assert.equal(cls.provenance,'provisional');assert.notEqual(cls.primaryId,'unclassified');assert(Math.abs(cls.mix.reduce((a,m)=>a+m.weight,0)-1)<1e-10);
globalThis.fetch=orig;
console.log('Phase 2C/D verified',counts,{fill,observedSecondary});
