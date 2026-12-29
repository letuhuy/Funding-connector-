import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
registerHooks({ resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&!s.endsWith('.ts'))return n(s+'.ts',c);throw e;}}});
const { loadSemanticModel, cosine, rankSemanticCorpus } = await import('../src/data/semanticModel.ts');
const { loadAsehDataset } = await import('../src/data/asehLoader.ts');
const { buildUniverseLayout } = await import('../src/data/universeLayout.ts');
const { runUniverseNlSearch } = await import('../src/data/nlSearchEngine.ts');
const root = new URL('../public/',import.meta.url);
globalThis.fetch=async url=>{
  const u=String(url);
  let rel=u.startsWith('./')?u.slice(2):u.replace('https://example.test/','');
  assert(!rel.startsWith('http'), 'Unexpected external inference call');
  try{return new Response(await readFile(new URL(rel,root)));}catch{return new Response(null,{status:404});}
};
const m=await loadSemanticModel('https://example.test/semantic-model/');
const cases=JSON.parse(await readFile(new URL('semantic-model/reference.json',root),'utf8'));
for(const c of cases){
  assert.deepEqual(m.tokenize(c.text),c.ids,'Tokenizer parity: '+c.text);
  assert(cosine(m.embed(c.text),Float32Array.from(c.vector))>0.995,'Quantization parity: '+c.text);
}
const words=['evolution of human cooperation and social behavior','cultural transmission and cooperative social groups','semiconductor fabrication and transistor design'];
const vecs=words.map(x=>m.embed(x));
const relevant=cosine(vecs[0],vecs[1]), irrelevant=cosine(vecs[0],vecs[2]);
assert(relevant>irrelevant+0.05,'Semantic relevance must outrank unrelated topic');
console.log('Model parity and semantic discrimination passed', {relevant,irrelevant});
const d=await loadAsehDataset();
const l=buildUniverseLayout(d);
const docs=d.projects.map(p=>({id:p.id,kind:'project',text:[p.title,p.discipline,...(p.topics||[]),p.summary?.slice(0,2200)].filter(Boolean).join(' ')}));
const vectors=new Float32Array(docs.length*256);
for(let i=0;i<docs.length;i++)vectors.set(m.embed(docs[i].text),i*256);
const query='human origins evolutionary cooperation';
const hits=rankSemanticCorpus(m.embed(query),vectors,docs,256);
assert(hits.length>0,'Real corpus semantic matches');
const scores=new Map(hits.map(x=>[x.id,x.similarity]));
const result=runUniverseNlSearch(query,l,d,undefined,scores);
assert(result.matchCount>0&&result.engineLabel.includes('Potion 8M'));
assert(hits.some(h=>result.directMatchIds.has(h.id)), 'Model-driven result is in hybrid result');
const semanticId=d.projects.find(p=>p.people?.length)?.id;
const injected=new Map([[semanticId,0.85]]);
const direct=runUniverseNlSearch('zzzxxyqvv projects',l,d,undefined,injected);
assert(direct.directMatchIds.has(semanticId),'Semantic-only candidate survives lexical gate');
const filtered=runUniverseNlSearch('zzzxxyqvv projects over $999999999999999',l,d,undefined,injected);
assert(!filtered.directMatchIds.has(semanticId),'Hard filter remains enforced');
const scientistResult=runUniverseNlSearch('scientists zzzxxyqvv',l,d,undefined,injected);
assert(scientistResult.researchEvidenceById.size>0,'Semantic project evidence propagates to researchers');
for(const [person,evidence] of scientistResult.researchEvidenceById){
  assert(d.scientists.find(s=>s.id===person).projectIds.includes(evidence.projectId));
}
console.log('Hybrid real-data test passed',hits.length,'project candidates; model-dimensionality',m.manifest.dimensions);
