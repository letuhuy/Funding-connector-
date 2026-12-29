import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { applyPhase2b, loadPhase2b, selectPhase2b } from '../src/data/phase2b.ts';
import { classifyProjectDiscipline, projectDisciplineBasis, projectDisciplineLabel } from '../src/data/disciplines.ts';
const base = new URL('../public/classification/', import.meta.url);
const manifest = JSON.parse(await fs.readFile(new URL('manifest.json',base),'utf8'));
const index = {manifest,rows:new Map()};
for (const file of manifest.files) {
  const bytes = await fs.readFile(new URL(file.path,base));
  assert.equal(bytes.length,file.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),file.sha256);
  const raw=gunzipSync(bytes);
  assert.equal(raw.length,file.decodedBytes);
  assert.equal(createHash('sha256').update(raw).digest('hex'),file.decodedSha256);
  const rows=JSON.parse(raw);
  assert.equal(rows.length,file.count);
  for (const row of rows) {assert(!index.rows.has(row[0])); index.rows.set(row[0],row);}
}
const makeProject=(id)=>({id,provider:id.startsWith('gtr:')?'UKRI':id.startsWith('cordis:')?'CORDIS':id.startsWith('exporter:')?'NIH':'NSF',title:'Example study',kind:'project',discipline:'Unclassified',topics:[],_search:'example study'});
test('all shipped shards verify, and settings expand monotonically',()=>{
  assert.equal(index.rows.size,manifest.records);
  const counts={conservative:0,balanced:0,exploratory:0};
  for (const id of index.rows.keys()) {
    const p=makeProject(id);
    const [a,b,c]=Object.keys(counts).map(m=>selectPhase2b(index,p,m));
    assert(!a||b);assert(!b||c);
    if(a){assert.notEqual(a.basis,'transfer');assert.notEqual(a.basis,'tentative');counts.conservative++;}
    if(b)counts.balanced++;
    if(c)counts.exploratory++;
  }
  assert.deepEqual(counts,{conservative:45267,balanced: 162864,exploratory:200518});
});
test('provider transfer and threshold boundaries remain explicit',()=>{
  const m={manifest:{domains:['Arts & Humanities'],subdisciplines:['Archaeology']},rows:new Map()};
  m.rows.set('id',['id',0,0,4,70000,70000,0]);
  const p={...makeProject('id'),provider:'UKRI'};
  assert.equal(selectPhase2b(m,p,'conservative'),null);
  const b=selectPhase2b(m,p,'balanced');
  assert.equal(b.basis,'tentative');assert(b.subdisciplineTentative);
  assert.equal(selectPhase2b(m,{...p,provider:'NIH'},'balanced').basis,'transfer');
  m.rows.set('id',['id',0,0,4,69999,70000,0]);
  assert.equal(selectPhase2b(m,p,'balanced'),null);
  assert.equal(selectPhase2b(m,p,'exploratory').domain,'Arts & Humanities');
});
test('original project is immutable, text search and graph labels follow selected mode',()=>{
  const row=[...index.rows.values()].find(r=>r[3]===4&&r[4]>=60000&&r[4]<70000);
  const p=makeProject(row[0]);
  const raw={projects:[p],projectById:new Map([[p.id,p]])};
  const a=applyPhase2b(raw,index,'conservative');
  const b=applyPhase2b(raw,index,'exploratory');
  assert.equal(a.projects[0].phase2b,null);
  assert.equal(classifyProjectDiscipline(a.projects[0]).primaryId,'unclassified');
  assert(b.projects[0].phase2b);
  assert(b.projects[0]._search.includes(b.projects[0].phase2b.domain.toLowerCase()));
  assert.equal(b.projectById.get(p.id),b.projects[0]);
  assert.equal(p.discipline,'Unclassified');assert.equal(p.phase2b,undefined);assert.equal(p._search,'example study');
  assert.equal(classifyProjectDiscipline(b.projects[0]).basis,'inferred');
  assert.match(projectDisciplineBasis(b.projects[0]),/Tentative|Provisional/);
  assert(projectDisciplineLabel(b.projects[0]).includes(b.projects[0].phase2b.domain));
});
test('actual static loader decodes and verifies all files',async()=>{
 const old=globalThis.fetch;
 globalThis.fetch=async url=>{try {const name=String(url).split('/').at(-1);return new Response(await fs.readFile(new URL(name,base)));}catch{return new Response('not found',{status:404});}};
 try {assert.equal((await loadPhase2b()).rows.size,index.rows.size);}finally{globalThis.fetch=old;}
});
