import assert from 'node:assert/strict';
import {callState,callBudgetFit,discoverEcosystem,researchTokens,scoreEvidence,rankCalls} from '../src/data/ecosystemIntelligence.ts';
import {buildDatasetObject} from '../src/data/asehLoader.ts';
const asOf='2026-12-30';
assert(!researchTokens('microbiologist').includes('biology'));
assert.deepEqual(researchTokens('Archeology, archaeologists, anthropologists, biologists, behavioural studies'),['archaeology','anthropology','biology','behavioral']);
const p=(id,title,year,more={})=>({id,title,provider:'UKRI',year:String(year),status:'completed',discipline:'Unclassified',funders:[{id:'f1',name:'Research Council'}],people:[{id:'s1',name:'Researcher One'}],orgs:[{id:'o1',name:'University One'}],...more});
const call=(id,title,status='posted',deadline='2027-01-30',more={})=>({id,title,provider:'Grants.gov',status,deadline,deadlineKind:'dated',funders:[{id:'f2',name:'Science Agency'}],min:10000,max:100000,currency:'USD',...more});
const opportunities=[
  call('open','Archaeological research awards','posted','2027-01-30',{eligibility:'Universities and nonprofits'}),
  call('today','Archaeology field work','posted_closing_today',asOf),
  call('past','Archaeology','posted','2026-12-29'),
  call('forecast','Archaeology','forecast','2027-02-01',{deadlineKind:'estimated'}),
  call('unknown','Archaeology','date_window','2027-02-01'),
  call('closed','Archaeology','closed','2027-02-01'),
  call('rolling','Archaeology','posted',null,{deadlineKind:'rolling',min:null,max:null}),
  call('bad-date','Archaeology','posted','2027-02-30'),
  call('other-currency','Archaeology','posted','2027-02-01',{currency:'GBP'}),
  call('outside','Archaeology','posted','2027-03-01',{min:200000,max:300000}),
  call('unrelated','Marine biochemistry'),
  call('bad-status','Archaeology','posted_closing_today','2027-02-01'),
  call('not-posted','Archaeology','rolling_unverified',null,{deadlineKind:'rolling'}),
];
assert.equal(callState(opportunities[2],asOf).state,'expired');
assert.equal(callState(opportunities[5],asOf).state,'expired');
assert.equal(callState(opportunities[7],asOf).state,'watch');
assert.equal(callState(opportunities[1],asOf).days,0);
assert.equal(callState(opportunities[6],asOf).state,'posted');
assert.equal(callState(opportunities[11],asOf).state,'watch');
assert.deepEqual(callState({...opportunities[0],deadline:'2076-10-01'},asOf).state,'watch');
assert.equal(callState({...opportunities[0],deadline:'2076-10-01'},asOf).days,null);
assert.match(callState({...opportunities[0],deadline:'2076-10-01'},asOf).dateNote,/placeholder/);
const q={topic:'archeology',budget:50000,currency:'USD',eligibilityTerm:'university'};
assert.equal(callBudgetFit(opportunities[0],q),'overlap');
assert.equal(callBudgetFit(opportunities[8],q),'unknown');
assert.equal(callBudgetFit(opportunities[9],q),'outside');
assert.equal(callBudgetFit(opportunities[6],q),'unknown');
assert.equal(callBudgetFit({...opportunities[0],max:null},q),'unknown');
assert.equal(callBudgetFit({...opportunities[0],max:0},q),'unknown');
assert.equal(callBudgetFit({...opportunities[0],min:90000,max:10000},q),'unknown');
assert.equal(callBudgetFit(opportunities[0],{topic:'test'}),'not_requested');
const projects=[];
for(let i=0;i<25;i++)projects.push(p('old'+i,i===0?'Archaeology in Asia':'Marine ecology',2021));
for(let i=0;i<25;i++)projects.push(p('new'+i,i<5?'Archaeological field work':'Marine ecology',2024));
projects.push(p('source','Ancient settlements',2024,{topics:['Archaeology'],people:[{id:'s2',name:'Researcher Two'}]}));
projects.push(p('inferred','Unrelated title',2024,{phase2b:{domain:'Arts & Humanities',subdiscipline:'Archaeology',basis:'tentative',engine:'phase2g'}}));
projects.push(p('unlinked','Archaeology field report',2025,{people:[],orgs:[],funders:[]}));
projects.push(p('unrelated','Anthropological genetics',2025,{people:[{id:'s3',name:'Archaeologist Name Only'}],orgs:[],funders:[]}));
const d=buildDatasetObject({snapshot:'2026-12-23',projects,opportunities,sources:[],funders:[],stats:{}},{sources:[],batches:[],counts:{project:0}},[],'overview');
const before=JSON.stringify(d.projects);const result=await discoverEcosystem(d,q,{asOf,limit:40});
assert.equal(result.matchedProjects,9);
assert.equal(result.postedCount,5);
assert.equal(result.watchCount,5);
assert.equal(result.expiredMatches,2);
assert.equal(result.matchingScientists,2);
assert.equal(result.matchingFunders,2);
assert(!result.scientists.some(h=>h.entity.id==='s3'));
assert(result.scientists.every(h=>h.evidence.every(e=>h.entity.projectIds.includes(e.project.id))));
assert(result.funders.every(h=>h.evidence.every(e=>h.entity.loadedProjectIds.includes(e.project.id))&&h.calls.every(c=>h.entity.opportunityIds.includes(c.opportunity.id))));
assert(result.projects.find(h=>h.project.id==='inferred').evidence.provisionalLabelOnly);
assert(result.projects[0].evidence.score>result.projects.find(h=>h.project.id==='inferred').evidence.score);
assert(result.posted.find(h=>h.opportunity.id==='open').eligibilityMention);
assert(!result.posted.some(h=>h.opportunity.id==='past'||h.opportunity.id==='forecast'));
assert.equal(result.trends[0].before.total,25);
assert.equal(result.trends[0].before.matched,1);
assert.equal(result.trends[0].after.total,29);
assert.equal(result.trends[0].after.matched,8);
assert(result.trends[0].delta>0);
assert.equal(before,JSON.stringify(d.projects));
assert.equal(result.domains.reduce((a,x)=>a+x.matched,0),result.matchedProjects);
const all=await discoverEcosystem(d,{topic:'archeology genetics',minTopicCoverage:1},{asOf});
assert.equal(all.matchedProjects,0);
const many=buildDatasetObject({snapshot:'2026-12-23',projects:[],opportunities:Array.from({length:45},(_,i)=>call('many'+i,'Archaeology')),sources:[],funders:[],stats:{}},{sources:[],batches:[],counts:{project:0}},[],'overview');
const callFull=await discoverEcosystem(many,q,{asOf,limit:2});
assert.equal(callFull.posted.length,45);
assert(callFull.truncated);
const limited=await discoverEcosystem(d,q,{asOf,limit:2});
assert.equal(limited.projects.length,2);
assert.equal(limited.matchedProjects,9);
assert(limited.truncated);
const abort=new AbortController();abort.abort();
await assert.rejects(discoverEcosystem(d,q,{asOf,signal:abort.signal}),{name:'AbortError'});
await assert.rejects(discoverEcosystem(d,{topic:'the research and study'},{asOf}),/specific research topic/);
console.log('Phase 3A synthetic checks passed', {matchedProjects:result.matchedProjects,posted:result.postedCount,watch:result.watchCount,expired:result.expiredMatches,linkedResearchers:result.matchingScientists,linkedFunders:result.matchingFunders});
