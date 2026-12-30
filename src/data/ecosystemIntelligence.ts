/** Phase 3A: local, transparent research-topic retrieval and observed-relationship intelligence.
 * No network, no model inference, no probability of award. The loaded dataset is never mutated.
 */
import type { AsehDataset, AsehOpportunity, AsehProject, FunderEntity, ScientistEntity, OrganizationEntity } from '../types/commons';

export type CallState = 'posted' | 'watch' | 'expired';
export type BudgetFit = 'overlap' | 'outside' | 'unknown' | 'not_requested';
export interface DiscoveryQuery {
  topic: string;
  methods?: string;
  budget?: number | null;
  currency?: string;
  eligibilityTerm?: string;
  minTopicCoverage?: number;
}
export interface ResearchEvidence {
  score: number; terms: string[]; titleTerms: string[]; methodTerms: string[];
  labelTerms: string[]; provisionalTerms: string[]; directTerms: string[];
  provisionalLabelOnly: boolean;
}
export interface ProjectHit { project: AsehProject; evidence: ResearchEvidence }
export interface CallHit { opportunity: AsehOpportunity; evidence: ResearchEvidence; state: CallState;
  budgetFit: BudgetFit; eligibilityMention: boolean | null; days: number | null; dateNote?: string }
export type LinkedEntity = ScientistEntity | FunderEntity | OrganizationEntity;
export interface EntityHit { entity: LinkedEntity; projectCount: number; totalLinkedProjects: number;
  evidence: ProjectHit[]; calls: CallHit[]; score: number }
export interface Trend { provider: string; before: {matched:number,total:number}; after: {matched:number,total:number}; delta: number | null }
export interface DomainCount { domain: string; matched: number; all: number; provisional: number }
export interface DiscoveryResult {
  query: DiscoveryQuery; projectCount: number; matchedProjects: number; callCount: number;
  postedCount: number; watchCount: number; expiredMatches: number; projects: ProjectHit[];
  posted: CallHit[]; watch: CallHit[]; scientists: EntityHit[]; funders: EntityHit[]; organizations: EntityHit[];
  matchingScientists: number; matchingFunders: number; matchingOrganizations: number;
  trends: Trend[]; domains: DomainCount[]; window: {before: string; after: string} | null;
  missingYear: number; snapshot: string; asOf: string; scope: string; truncated: boolean;
}
const STOP = new Set('a an the for of and or in on by with to from at is are was were be been it its this that these those as study research project funding grant grants awards opportunity opportunities work use using looking seeking scientists scientist researchers researcher investigate investigating science scientific more about related'.split(' '));
// Narrow lexical equivalents only. Broad concept groups are NOT synonyms.
const ALIASES: Record<string,string> = {
  archeology:'archaeology', archeological:'archaeology', archaeological:'archaeology', archaeologist:'archaeology', archaeologists:'archaeology',
  archeologist:'archaeology', archeologists:'archaeology', anthropologist:'anthropology', anthropologists:'anthropology', anthropological:'anthropology',
  biologist:'biology', biologists:'biology', biological:'biology', neurologist:'neurology', neurologists:'neurology', neurological:'neurology',
  epidemiologist:'epidemiology', epidemiologists:'epidemiology', epidemiological:'epidemiology',
  ecologist:'ecology', ecologists:'ecology', ecological:'ecology', psychologist:'psychology', psychologists:'psychology',
  psychological:'psychology', behavioural:'behavioral', behaviour:'behavior', behaviours:'behavior',
  modelling:'modeling', modeled:'modeling',
  palaeontology:'paleontology', paleontologist:'paleontology', palaeontologist:'paleontology',
  palaeolithic:'paleolithic', organisation:'organization', organisations:'organization',
  genetics:'genetics', genetic:'genetics', genomic:'genomics', genome:'genomics',
};
function canonical(word:string):string {
  if(ALIASES[word]) return ALIASES[word];
  if(word.length>5 && word.endsWith('ies')) return word.slice(0,-3)+'y';
  if(word.length>4 && word.endsWith('s') && !/(ss|us|is|ics)$/.test(word)) return word.slice(0,-1);
  return word;
}
export function researchTokens(text:string):string[] {
  return Array.from(new Set((text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().match(/[a-z0-9]+/g)||[])
    .filter(x=>x.length>=2 && !STOP.has(x)).map(canonical).filter(x=>!STOP.has(x))));
}
function hits(terms:string[], body:Set<string>) {return terms.filter(t=>body.has(t));}
function normalizedDate(date?:string|null): string|null {
  if(!date || !/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(date))return null;
  const d=date.slice(0,10), time=Date.parse(d+'T00:00:00Z');
  return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===d?d:null;
}
export function callState(o:AsehOpportunity, asOf:string):{state:CallState;days:number|null;dateNote?:string} {
  const date=normalizedDate(o.deadline);
  const today=normalizedDate(asOf);
  const days=date&&today?Math.round((Date.parse(date)-Date.parse(today))/86400000):null;
  const s=(o.status||'').toLowerCase().trim().replace(/[ -]+/g,'_');
  if(['expired','closed','archived','cancelled','canceled','withdrawn'].includes(s)||(days!==null&&days<0)) return {state:'expired',days};
  // Unusually distant source dates are preserved but not treated as actionable
  // countdowns. Some real portal records are dated 2076; no assumption of rolling.
  if(days!==null&&days>365*10)return {state:'watch',days:null,dateNote:'Source deadline more than 10 years away; verify whether it is a placeholder or extended intake.'};
  // Only source-posted calls can be candidates; no inference from dates, rolling status or forecasts.
  if(!today || !['posted','posted_closing_today'].includes(s) || o.deadlineKind==='estimated' ||
    (!!o.deadline&&!date) || (s==='posted_closing_today'&&days!==0)) return {state:'watch',days};
  return {state:'posted',days};
}
function amount(x:unknown):number|null {
  if(typeof x!=='number' && (typeof x!=='string'||!x.trim()))return null;
  const n=Number(x);return Number.isFinite(n)&&n>0?n:null;
}
export function callBudgetFit(o:AsehOpportunity, q:DiscoveryQuery):BudgetFit {
  if(q.budget===null||q.budget===undefined||!Number.isFinite(q.budget)||q.budget<=0)return 'not_requested';
  if(!o.currency||o.currency.toUpperCase()!==q.currency?.toUpperCase())return 'unknown';
  const lo=amount(o.min),hi=amount(o.max);
  if(lo!==null&&hi!==null&&lo>hi)return 'unknown';
  if((lo!==null&&q.budget<lo)||(hi!==null&&q.budget>hi))return 'outside';
  // A single endpoint does not prove the requested amount is in range.
  return lo!==null&&hi!==null?'overlap':'unknown';
}
export function scoreEvidence(topic:string[], methods:string[], title:string, body:string, sourceLabels:string, derivedLabels:string,
  provisionalLabels:string, threshold:number):ResearchEvidence|null {
  const tt=new Set(researchTokens(title)), bt=new Set(researchTokens(body)), st=new Set(researchTokens(sourceLabels)), dt=new Set(researchTokens(derivedLabels)), pt=new Set(researchTokens(provisionalLabels));
  const titleTerms=hits(topic,tt), directTerms=topic.filter(t=>tt.has(t)||bt.has(t)||st.has(t));
  const labelTerms=hits(topic,dt).filter(t=>!directTerms.includes(t));
  const provisionalTerms=hits(topic,pt).filter(t=>!directTerms.includes(t)&&!labelTerms.includes(t));
  const terms=topic.filter(t=>directTerms.includes(t)||labelTerms.includes(t)||provisionalTerms.includes(t));
  const coverage=terms.length/topic.length;
  if(!topic.length||!terms.length||coverage<threshold)return null;
  const methodTerms=methods.filter(t=>tt.has(t)||bt.has(t)||st.has(t));
  // Direct text and source fields have stronger weight than derived labels. A
  // provisional-only label must remain visible as such and cannot outscore direct matches.
  const direct=directTerms.length/topic.length, derived=labelTerms.length/topic.length;
  const relevance=0.75*direct+0.25*titleTerms.length/topic.length+0.40*derived+0.22*provisionalTerms.length/topic.length;
  const score=Math.round(100*(methods.length?0.85*relevance+0.15*methodTerms.length/methods.length:relevance));
  return {score,terms,titleTerms,methodTerms,labelTerms,provisionalTerms,directTerms,provisionalLabelOnly:!directTerms.length&&!labelTerms.length&&!!provisionalTerms.length};
}
const rankProject=(a:ProjectHit,b:ProjectHit)=>b.evidence.score-a.evidence.score||a.project.id.localeCompare(b.project.id);
export function rankCalls(a:CallHit,b:CallHit) {
  const fit=(x:CallHit)=>x.budgetFit==='overlap'?1:x.budgetFit==='outside'?-1:0;
  return (b.evidence.score+8*fit(b))-(a.evidence.score+8*fit(a))||
    Number(b.eligibilityMention===true)-Number(a.eligibilityMention===true)||
    (a.days??Infinity)-(b.days??Infinity)||a.opportunity.id.localeCompare(b.opportunity.id);
}
export function scopeText(d:AsehDataset) {
  const loaded=d.projects.length.toLocaleString('en-US');
  return d.coverage?.isFullArchive? loaded+' loaded projects · full available archive (not all global research)':
    loaded+' loaded projects · coverage-limited sample (adjust in Universe)';
}
function projectYear(p:AsehProject) {
  const date=normalizedDate(p.start);
  const y=date?date.slice(0,4):p.year;
  return y&&/^\d{4}$/.test(y)?Number(y):null;
}
const pause=()=>new Promise<void>(r=>setTimeout(r,0));
function abort(signal?:AbortSignal){if(signal?.aborted)throw new DOMException('Discovery cancelled','AbortError');}
export async function discoverEcosystem(d:AsehDataset,q:DiscoveryQuery,options:{asOf?:string;signal?:AbortSignal;progress?:(n:number)=>void;limit?:number}={}):Promise<DiscoveryResult> {
  const {signal,progress}=options, limit=Math.max(1,Math.min(100,options.limit??40));
  const asOf=options.asOf||new Date().toISOString().slice(0,10);
  const topic=researchTokens(q.topic).slice(0,30), methods=researchTokens(q.methods||'').slice(0,20);
  if(!topic.length)throw new Error('Enter a specific research topic or question.');
  const threshold=Math.max(0.1,Math.min(1,q.minTopicCoverage??0.5));
  const matched=new Map<string,ProjectHit>(), domains=new Map<string,DomainCount>(), trends=new Map<string,Trend>();
  const snapshotYear=Number(d.snapshot.slice(0,4)), last=Math.min(snapshotYear,Number(asOf.slice(0,4)))-1;
  const window=Number.isFinite(last)&&last>=1900?{before:`${last-5}–${last-3}`,after:`${last-2}–${last}`}:null;
  let missingYear=0;
  for(let i=0;i<d.projects.length;i++){
    if(i%600===0){abort(signal);progress?.(Math.round(70*i/Math.max(1,d.projects.length)));await pause();}
    const p=d.projects[i], phase=p.phase2b;
    const source=[p.discipline,...(p.topics||[])].filter(v=>v&&!['unknown','unclassified','unlabelled'].includes(v.toLowerCase())).join(' ');
    const provenance=phase?.basis==='tentative'||phase?.basis==='transfer'||phase?.basis==='inferred';
    // Keep secondary provider taxonomy and provisional tags separate. A tentative
    // subdiscipline never becomes provider evidence, regardless of primary basis.
    const derived=[provenance?null:phase?.domain,provenance||phase?.subdisciplineTentative?null:phase?.subdiscipline,...(phase?.secondaryDomains||[]).filter(s=>s.provenance==='source-reported').map(s=>s.domain)].filter(Boolean).join(' ');
    const provisional=[provenance?phase?.domain:null,provenance||phase?.subdisciplineTentative?phase?.subdiscipline:null,...(phase?.secondaryDomains||[]).filter(s=>s.provenance==='provisional').map(s=>s.domain)].filter(Boolean).join(' ');
    const domain=phase?.domain||'No active sidecar label';
    const dc=domains.get(domain)||{domain,matched:0,all:0,provisional:0};dc.all++;domains.set(domain,dc);
    const h=scoreEvidence(topic,methods,p.title||'',p.summary||'',source,derived,provisional,threshold);
    if(h){matched.set(p.id,{project:p,evidence:h});dc.matched++;if(provenance)dc.provisional++;}
    const y=projectYear(p);
    if(y===null)missingYear++;
    if(window&&y!==null&&y>=last-5&&y<=last) {
      const provider=p.provider||'Unspecified provider';
      const tr=trends.get(provider)||{provider,before:{matched:0,total:0},after:{matched:0,total:0},delta:null};
      const period=y<=last-3?tr.before:tr.after;period.total++;if(h)period.matched++;trends.set(provider,tr);
    }
  }
  abort(signal);progress?.(70);
  const posted:CallHit[]=[],watch:CallHit[]=[];let expiredMatches=0;
  const callById=new Map<string,CallHit>();
  for(const o of d.opportunities) {
    const e=scoreEvidence(topic,methods,o.title||'',o.summary||'','','','',threshold);
    if(!e)continue;
    const {state,days,dateNote}=callState(o,asOf);
    if(state==='expired'){expiredMatches++;continue;}
    const eligibility=researchTokens(q.eligibilityTerm||'');
    const eligibilityText=new Set(researchTokens(o.eligibility||''));
    const eligibilityMention=eligibility.length&&o.eligibility?eligibility.every(t=>eligibilityText.has(t)):null;
    const hit:CallHit={opportunity:o,evidence:e,state,days,dateNote,budgetFit:callBudgetFit(o,q),eligibilityMention};
    (state==='posted'?posted:watch).push(hit);callById.set(o.id,hit);
  }
  posted.sort(rankCalls);watch.sort(rankCalls);
  // Rank people and entities solely by observed links to matching projects, or for
  // funders, matching posted/watch calls. No inference of collaboration availability.
  async function linked(entities:LinkedEntity[]):Promise<{hits:EntityHit[];count:number}> {
    const selected:EntityHit[]=[];
    for(let i=0;i<entities.length;i++){
      if(i%400===0){abort(signal);await pause();}
      const entity=entities[i];const ids=new Set(entity.kind==='funder'?entity.loadedProjectIds:entity.projectIds);
      const evidence:ProjectHit[]=[];let totalLinkedProjects=0,projectCount=0;
      for(const id of ids){
        if(d.projectById.has(id))totalLinkedProjects++;
        const h=matched.get(id);if(!h)continue;
        projectCount++;evidence.push(h);evidence.sort(rankProject);if(evidence.length>3)evidence.pop();
      }
      const calls=entity.kind==='funder'?[...new Set(entity.opportunityIds)].map(id=>callById.get(id)).filter((x):x is CallHit=>!!x).sort(rankCalls):[];
      if(!projectCount&&!calls.length)continue;
      const score=Math.max(evidence[0]?.evidence.score??0,calls[0]?.evidence.score??0);
      selected.push({entity,projectCount,totalLinkedProjects,evidence,calls:calls.slice(0,3),score});
    }
    selected.sort((a,b)=>b.score-a.score||b.projectCount-a.projectCount||a.entity.id.localeCompare(b.entity.id));
    return {count:selected.length,hits:selected.slice(0,limit)};
  }
  const scientists=await linked(d.scientists);progress?.(85);
  const funders=await linked(d.funderDirectory);progress?.(92);
  const organizations=await linked(d.organizations);progress?.(98);abort(signal);
  const projects=[...matched.values()].sort(rankProject).slice(0,limit);
  const trendRows=[...trends.values()].sort((a,b)=>a.provider.localeCompare(b.provider));
  for(const t of trendRows)if(t.before.total>=20&&t.after.total>=20)
    t.delta=100*(t.after.matched/t.after.total-t.before.matched/t.before.total);
  progress?.(100);
  return {query:q,projectCount:d.projects.length,matchedProjects:matched.size,callCount:d.opportunities.length,
    postedCount:posted.length,watchCount:watch.length,expiredMatches,projects,posted,watch,
    scientists:scientists.hits,funders:funders.hits,organizations:organizations.hits,matchingScientists:scientists.count,matchingFunders:funders.count,
    matchingOrganizations:organizations.count,trends:trendRows,domains:[...domains.values()].sort((a,b)=>b.matched-a.matched||a.domain.localeCompare(b.domain)),
    snapshot:d.snapshot,asOf,scope:scopeText(d),missingYear,window,truncated:matched.size>limit||posted.length>limit||watch.length>limit||scientists.count>limit||funders.count>limit||organizations.count>limit};
}
