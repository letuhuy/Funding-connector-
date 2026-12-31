import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { AsehDataset, SelectedEntity, SavedState, ItemActionStatus } from '../types/commons';
import { discoverEcosystem, scopeText, rankCalls, type DiscoveryResult, type DiscoveryQuery, type CallHit, type EntityHit, type ProjectHit, type ResearchEvidence } from '../data/ecosystemIntelligence';
import { Search, ArrowUpRight, Bookmark, Telescope, Users, Landmark, Building2, TrendingUp, FileText, ArrowRight, SlidersHorizontal } from 'lucide-react';
import { MobileBottomSheet } from './MobileBottomSheet';

type Tab = 'calls'|'funders'|'scientists'|'organizations'|'projects'|'trends';
const control='w-full rounded-lg border border-[#314159] bg-[#0C1523] px-3 py-2.5 text-[15px] md:text-sm text-[#E7ECF2] focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/70';
const panel='rounded-xl border border-[#253348] bg-[#0C1421]';
const muted='text-[#95ABC3]';
const smallBtn='min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#334761] px-3 py-2 text-xs text-[#D6E3F2] hover:bg-[#1A2B42]';
const money=(v:string|number|null|undefined,currency:string|null|undefined)=>v===null||v===undefined||v===''||!Number.isFinite(Number(v))?'not reported':`${currency||'Currency unreported'} ${Number(v).toLocaleString('en-US',{maximumFractionDigits:2})}${Number(v)===0?' (verify)':''}`;
const fitLabel={overlap:'Within reported range',outside:'Outside reported range',unknown:'Budget fit unverified',not_requested:''};
const n=(v:number)=>v.toLocaleString('en-US');
const pct=(a:number,b:number)=>b?(100*a/b).toFixed(1)+'%':'—';
function EvidenceBadge({ e }: {e:ResearchEvidence}) {
  return <span title="Heuristic text and label relevance, not a probability of award or scientific quality" className="inline-flex items-center gap-2 shrink-0 rounded-md bg-[#132232] px-2.5 py-1.5 font-mono text-xs text-[#9EDDD2]">
    <span className="font-semibold">{e.score}/100</span><span className="text-[#95ABC3]">relevance</span>
  </span>;
}
function EvidenceTerms({e}:{e:ResearchEvidence}) {
  return <div className="space-y-1 text-xs text-[#9CB1CA]">
    {!!e.directTerms.length&&<div><span className="text-[#CEDEED]">Source text/labels:</span> {e.directTerms.join(', ')}</div>}
    {!!e.labelTerms.length&&<div><span className="text-[#D4B978]">Derived label evidence:</span> {e.labelTerms.join(', ')}</div>}
    {!!e.provisionalTerms.length&&<div><span className="text-[#D4B978]">Inferred/provisional label:</span> {e.provisionalTerms.join(', ')}{e.provisionalLabelOnly?' · label only (no direct text match)':''}</div>}
    {!!e.methodTerms.length&&<div><span className="text-[#CEDEED]">Methods:</span> {e.methodTerms.join(', ')}</div>}
  </div>;
}
export function EcosystemIntelligence({dataset,classificationLabel,savedState,onSelect,onSetStatus,onUniverse}:{
  dataset:AsehDataset;classificationLabel:string;savedState:SavedState;onSelect:(e:SelectedEntity)=>void;
  onSetStatus:(id:string,status:ItemActionStatus|null)=>void;onUniverse:()=>void;
}) {
  const [topic,setTopic]=useState(''),[methods,setMethods]=useState(''),[budget,setBudget]=useState(''),[currency,setCurrency]=useState('USD');
  const [eligibility,setEligibility]=useState(''),[threshold,setThreshold]=useState('0.5'),[optionsOpen,setOptionsOpen]=useState(false);
  const [result,setResult]=useState<DiscoveryResult|null>(null),[tab,setTab]=useState<Tab>('calls'),[callTab,setCallTab]=useState<'posted'|'watch'>('posted');
  const [sort,setSort]=useState<'relevance'|'deadline'|'amount'>('relevance'),[hideOutside,setHideOutside]=useState(false);
  const [running,setRunning]=useState(false),[progress,setProgress]=useState(0),[error,setError]=useState('');
  const [sortSheetOpen,setSortSheetOpen]=useState(false);
  const run=useRef<AbortController|null>(null);
  const resultsRef=useRef<HTMLElement|null>(null);
  // Invalidation prevents results from one coverage or classification mode being silently reused.
  useEffect(()=>{ run.current?.abort(); run.current=null; setResult(null);setRunning(false);setError(''); return ()=>{run.current?.abort();run.current=null;}; },[dataset,classificationLabel]);
  async function search(e:FormEvent) {
    e.preventDefault();run.current?.abort();setError('');
    if(!topic.trim()){setError('Enter a research topic or question.');return;}
    if(budget.trim()&&(!Number.isFinite(Number(budget))||Number(budget)<=0)){setError('Enter a positive budget or leave it blank.');return;}
    setOptionsOpen(false);
    if(typeof document!=='undefined'&&document.activeElement instanceof HTMLElement)document.activeElement.blur();
    const controller=new AbortController();run.current=controller;setRunning(true);setProgress(0);setResult(null);
    const q:DiscoveryQuery={topic:topic.trim(),methods:methods.trim(),budget:budget.trim()?Number(budget):null,currency,eligibilityTerm:eligibility.trim(),minTopicCoverage:Number(threshold)};
    try {
      const r=await discoverEcosystem(dataset,q,{signal:controller.signal,progress:setProgress});
      if(run.current===controller){
        setResult(r);setTab('calls');setCallTab(r.postedCount||!r.watchCount?'posted':'watch');setSort('relevance');
        window.setTimeout(()=>resultsRef.current?.scrollIntoView({behavior:'smooth',block:'start'}),80);
      }
    }catch(err){if(run.current===controller&&!controller.signal.aborted)setError(err instanceof Error?err.message:'Discovery failed.');}
    finally{if(run.current===controller){setRunning(false);run.current=null;}}
  }
  function cancel(){run.current?.abort();run.current=null;setRunning(false);}
  function saveButton(id:string){const active=!!savedState.statuses[id]&&savedState.statuses[id]!=='dismissed'; return <button type="button" className={smallBtn} aria-pressed={active} onClick={()=>onSetStatus(id,active?null:'saved')}><Bookmark size={14} fill={active?'currentColor':'none'}/>{active?'Saved':'Save'}</button>}
  function projectRow(h:ProjectHit){return <article key={h.project.id} className={panel+' p-4 space-y-3'}>
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><div className="text-xs text-[#94A9C2]">{h.project.provider||'Source'} · {h.project.year||h.project.start?.slice(0,4)||'Year unreported'} · {h.project.status||'Status unreported'}</div><button onClick={()=>onSelect({kind:'project',item:h.project})} className="text-left mt-1 text-base font-medium leading-snug text-[#F5EFE0] hover:underline">{h.project.title}</button></div><EvidenceBadge e={h.evidence}/></div>
    <EvidenceTerms e={h.evidence}/><div className="flex flex-wrap gap-2">{saveButton(h.project.id)}<button className={smallBtn} onClick={()=>onSelect({kind:'project',item:h.project})}>Inspect source <ArrowUpRight size={13}/></button></div>
  </article>}
  function callRow(h:CallHit){const o=h.opportunity;return <article key={o.id} className={panel+' p-4 sm:p-5 space-y-3'}>
    <div className="flex items-start flex-wrap justify-between gap-3"><div className="min-w-0 flex-1">
      <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs text-[#94A9C2]"><span className={h.state==='posted'?'text-[#72D8B4]':'text-[#E2BB77]'}>{h.state==='posted'?'Posted at source snapshot':'Watchlist · not verified open'}</span><span>· {o.funders?.map(f=>f.name).join(' · ')||o.provider||'Source'}</span></div>
      <button onClick={()=>onSelect({kind:'opportunity',item:o})} className="mt-1 text-left font-serif text-lg leading-snug text-[#F5EFE0] hover:underline">{o.title}</button>
    </div><EvidenceBadge e={h.evidence}/></div>
    <div className="grid sm:grid-cols-2 gap-2 rounded-lg border border-[#253348] bg-[#09111D] p-3 text-xs">
      <div><span className={muted}>Deadline</span><div className="mt-1 text-sm text-[#E7ECF2]">{o.deadline|| (o.deadlineKind==='rolling'?'Rolling (verify)':'Not reported')}{o.deadlineKind==='estimated'?' (estimated)':''}{h.days!==null?` · ${h.days} days`:''}</div>{h.dateNote&&<div className="mt-1 text-[#E2BB77]">{h.dateNote}</div>}</div>
      <div><span className={muted}>Reported award range</span><div className="mt-1 text-sm text-[#E7ECF2]">{money(o.min,o.currency)} – {money(o.max,o.currency)}</div>{fitLabel[h.budgetFit]&&<div className={h.budgetFit==='outside'?'text-[#F4B6A5]':'text-[#9CB1CA]'}>{fitLabel[h.budgetFit]}</div>}</div>
    </div>
    <EvidenceTerms e={h.evidence}/>
    <div className="text-xs leading-relaxed text-[#A7BCD3]"><span className="text-[#F1D49A]">Eligibility unverified.</span> {h.eligibilityMention!==null?(h.eligibilityMention?'Requested terms appear in eligibility text; this does not establish eligibility.':'Requested terms not found in eligibility text; this does not establish ineligibility.'):'Confirm all eligibility, dates, and award terms with the funder.'}</div>
    <div className="flex flex-wrap gap-2">{saveButton(o.id)}<button className={smallBtn} onClick={()=>onSelect({kind:'opportunity',item:o})}>Inspect record <ArrowUpRight size={13}/></button>{/^https?:\/\//i.test(o.url||'')&&<a className={smallBtn} href={o.url} target="_blank" rel="noopener noreferrer">Official listing <ArrowUpRight size={13}/></a>}</div>
  </article>}
  function entityRow(h:EntityHit){const ent=h.entity;const selected:SelectedEntity=ent.kind==='funder'?{kind:'funder',item:ent}:ent.kind==='scientist'?{kind:'scientist',item:ent}:{kind:'organization',item:ent};return <article key={ent.id} className={panel+' p-4 space-y-3'}>
    <div className="flex flex-wrap items-start justify-between gap-3"><div><button className="font-serif text-lg leading-snug text-left text-[#F5EFE0] hover:underline" onClick={()=>onSelect(selected)}>{ent.name}</button><div className="text-xs text-[#95ABC3]">{n(h.projectCount)} matching / {n(h.totalLinkedProjects)} linked loaded projects{h.calls.length?' · related calls below':''}</div></div><span className="text-xs font-mono text-[#9EDDD2]">Best evidence {h.score}/100</span></div>
    {ent.kind==='scientist'&&<div className="text-xs text-[#95ABC3]">{ent.provider||'Public grant record'}{ent.orgs.length?' · '+ent.orgs.slice(0,2).join(' · '):''}. Availability and identity across providers unverified.</div>}
    {ent.kind==='funder'&&<div className="text-xs text-[#95ABC3]">Portfolio relevance, not an invitation or commitment to fund.</div>}
    {!!h.evidence.length&&<div className="space-y-2"><div className="text-[11px] font-medium text-[#9CB1CA]">Linked project evidence</div>{h.evidence.map(p=><button key={p.project.id} className="flex w-full items-start gap-2 text-left text-sm text-[#BCD5F0] hover:underline" onClick={()=>onSelect({kind:'project',item:p.project})}><FileText size={14} className="mt-1 shrink-0"/><span className="min-w-0">{p.project.title}<span className="block text-xs text-[#8198B4]">{p.project.provider||'Source'} · {p.evidence.score}/100 · {p.evidence.terms.join(', ')}</span></span></button>)}</div>}
    {!!h.calls.length&&<div className="space-y-2"><div className="text-[11px] font-medium text-[#9CB1CA]">Linked call evidence</div>{h.calls.map(c=><button key={c.opportunity.id} className="flex w-full items-start gap-2 text-left text-sm text-[#BCD5F0] hover:underline" onClick={()=>onSelect({kind:'opportunity',item:c.opportunity})}><ArrowRight size={14} className="mt-1 shrink-0"/><span>{c.opportunity.title}<span className="block text-xs text-[#8198B4]">{c.state==='posted'?'Posted snapshot':'Watchlist'} · {c.evidence.score}/100</span></span></button>)}</div>}
    <div className="flex flex-wrap gap-2">{saveButton(ent.id)}<button className={smallBtn} onClick={()=>onSelect(selected)}>Inspect entity <ArrowUpRight size={13}/></button></div>
  </article>}
  const tabs: Array<{id:Tab;label:string;icon:typeof Telescope;count?:number}> = [
    {id:'calls',label:'Funding',icon:Landmark,count:result?.postedCount},{id:'funders',label:'Funders',icon:Telescope,count:result?.matchingFunders},
    {id:'scientists',label:'Researchers',icon:Users,count:result?.matchingScientists},{id:'organizations',label:'Institutions',icon:Building2,count:result?.matchingOrganizations},
    {id:'projects',label:'Projects',icon:FileText,count:result?.matchedProjects},{id:'trends',label:'Research signals',icon:TrendingUp}];
  const callRows=result?[...(callTab==='posted'?result.posted:result.watch)].filter(h=>!hideOutside||h.budgetFit!=='outside').sort((a,b)=>{
    if(sort==='deadline')return (a.days??Infinity)-(b.days??Infinity)||rankCalls(a,b);
    if(sort==='amount'){const max=(x:CallHit)=>x.opportunity.currency===result.query.currency&&x.opportunity.max!==null&&x.opportunity.max!==undefined&&x.opportunity.max!==''&&Number.isFinite(Number(x.opportunity.max))?Number(x.opportunity.max):-1;return max(b)-max(a)||rankCalls(a,b);}
    return rankCalls(a,b);
  }):[];
  const empty=(message:string)=><div className={panel+' px-5 py-9 text-center text-sm text-[#9CB1CA]'}>{message}</div>;
  return <div className="max-w-6xl mx-auto w-full px-3.5 sm:px-8 py-4 sm:py-10 pb-[max(2rem,env(safe-area-inset-bottom))] space-y-4 sm:space-y-5 min-w-0">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <div className="hidden sm:block text-xs font-medium text-[#C8AB65] uppercase tracking-widest">Scientific ecosystem intelligence</div>
        <h1 className="font-serif text-2xl sm:text-4xl text-[#F5EFE0] sm:mt-1 leading-tight">Discover</h1>
        <p className="hidden sm:block mt-2 text-sm text-[#9CB1CA] max-w-2xl">Find grants, research teams, institutions, and funders through evidence in the scientific universe.</p>
      </div>
      <button onClick={onUniverse} className={smallBtn}>Universe <ArrowUpRight size={14}/></button>
    </header>
    <details className="md:hidden text-xs text-[#95ABC3]">
      <summary className="cursor-pointer min-h-[36px] flex items-center select-none">{n(dataset.opportunities.length)} call records · {classificationLabel}</summary>
      <div className="pt-1 pb-2 text-[11.5px] leading-relaxed text-[#8EA2BF]">{scopeText(dataset)} · snapshot {dataset.snapshot}. Private, on-device matching with no paid AI calls.</div>
    </details>
    <div className="hidden md:block text-xs text-[#95ABC3]">{scopeText(dataset)} · {n(dataset.opportunities.length)} call records · {classificationLabel} · snapshot {dataset.snapshot}</div>
    <form className={panel+' p-3.5 sm:p-6 space-y-3 sm:space-y-4'} onSubmit={search}>
      <label className="block space-y-1.5 text-sm font-medium"><span>What research are you pursuing?</span><textarea required value={topic} onChange={e=>setTopic(e.target.value)} rows={2} maxLength={1400} className={control+' resize-y'} placeholder="e.g. biological anthropology, climate adaptation"/></label>
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">{['Archaeology','Anthropology','Climate adaptation','Neuroscience'].map(t=><button key={t} type="button" onClick={()=>setTopic(t)} className="min-h-[36px] md:min-h-0 rounded-full border border-[#334761] px-3 py-1.5 text-xs text-[#ACC0D6] hover:bg-[#1A2B42] whitespace-nowrap shrink-0">{t}</button>)}</div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={()=>setOptionsOpen(!optionsOpen)} aria-expanded={optionsOpen} className="min-h-[40px] md:min-h-0 text-xs sm:text-sm text-[#D4B978] hover:underline">{optionsOpen?'− Hide preferences':'+ Methods, budget, eligibility'}</button>
        <div className="flex items-center gap-2 ml-auto">
          {running&&<button type="button" className={smallBtn} onClick={cancel}>Cancel</button>}
          <button type="submit" disabled={running} className="min-h-[44px] rounded-xl md:rounded-lg bg-[#D4AF37] px-4 sm:px-5 py-2.5 text-sm font-semibold text-[#0C1421] inline-flex gap-2 items-center disabled:opacity-50"><Search size={16}/>{running?'Finding…':'Find'}</button>
        </div>
      </div>
      {optionsOpen&&<div className="grid gap-3 sm:grid-cols-2 pt-2 border-t border-[#1D2B3F]">
        <label className="text-xs text-[#ACBFD6]">Research methods (optional)<input className={control+' mt-1'} value={methods} onChange={e=>setMethods(e.target.value)} maxLength={500} placeholder="e.g. ethnography, Bayesian statistics"/></label>
        <label className="text-xs text-[#ACBFD6]">Eligibility terms to look for (not a decision)<input className={control+' mt-1'} value={eligibility} onChange={e=>setEligibility(e.target.value)} maxLength={250} placeholder="e.g. nonprofit, university"/></label>
        <label className="text-xs text-[#ACBFD6]">Desired award amount (optional)<span className="flex gap-2 mt-1"><input type="number" min="1" value={budget} onChange={e=>setBudget(e.target.value)} className={control+' min-w-0'} placeholder="Amount"/><select aria-label="Desired currency" className={control+' !w-24'} value={currency} onChange={e=>setCurrency(e.target.value)}>{['USD','GBP','EUR','CAD','AUD'].map(c=><option key={c}>{c}</option>)}</select></span></label>
        <label className="text-xs text-[#ACBFD6]">Topic terms required<select className={control+' mt-1'} value={threshold} onChange={e=>setThreshold(e.target.value)}><option value="0.25">Broad · at least 25%</option><option value="0.5">Balanced · at least 50%</option><option value="1">All topic terms</option></select></label>
      </div>}
      <span className="hidden sm:block text-xs text-[#95ABC3]">Private, on-device matching · no paid AI calls</span>
      {running&&<div role="status" className="text-xs text-[#9CB1CA]"><div className="h-2 mb-2 rounded-full overflow-hidden bg-[#1C3044]"><div className="bg-[#D4AF37] h-full transition-all" style={{width:progress+'%'}}/></div>Scanning loaded records and evidence links · {progress}%</div>}
      {error&&<p role="alert" className="text-sm text-[#F4B6A5]">{error}</p>}
    </form>
    {!result&&!running&&!error&&<div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">{[{icon:Landmark,label:'Funding opportunities',desc:'Separate posted calls from forecast and unverified records.'},{icon:Users,label:'Potential collaborators',desc:'Trace each recommendation to recorded research projects.'},{icon:TrendingUp,label:'Research signals',desc:'Compare topic representation within the loaded archive.'}].map(x=><div key={x.label} className={panel+' p-3.5 sm:p-4 flex sm:block items-start gap-3'}><x.icon className="text-[#D4B978] shrink-0 sm:mb-2 mt-0.5" size={20}/><div className="min-w-0"><div className="text-sm font-medium">{x.label}</div><div className="text-xs mt-0.5 sm:mt-1 text-[#9CB1CA] leading-snug">{x.desc}</div></div></div>)}</div>}
    {result&&<section ref={resultsRef} aria-label="Discovery results" className="space-y-3.5 sm:space-y-4 scroll-mt-14">
      <div role="status" className="text-xs sm:text-sm text-[#A9BFD8]"><strong className="text-[#F5EFE0]">{n(result.matchedProjects)}</strong> matching projects · <strong className="text-[#F5EFE0]">{n(result.postedCount)}</strong> posted calls <span className="hidden sm:inline">for {result.query.topic} · checked {result.asOf} UTC</span></div>
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar md:flex-wrap pb-0.5" aria-label="Result categories">{tabs.map(t=><button type="button" key={t.id} aria-pressed={tab===t.id} onClick={()=>setTab(t.id)} className={`min-h-[40px] md:min-h-0 inline-flex gap-1.5 items-center border rounded-xl md:rounded-lg px-3 py-2 text-xs sm:text-sm whitespace-nowrap shrink-0 ${tab===t.id?'border-[#D4AF37] bg-[#D4AF37]/10 text-[#F5EFE0]':'border-[#253348] bg-[#0C1421] text-[#9CB1CA]'}`}><t.icon size={15}/>{t.label}{t.count!==undefined?<span className="font-mono text-[11px] tabular-nums"> {n(t.count)}</span>:null}</button>)}</div>
      {tab==='calls'&&<>
        <div className="flex justify-between items-center gap-2">
          <div className="flex gap-1.5">
            <button onClick={()=>setCallTab('posted')} aria-pressed={callTab==='posted'} className={smallBtn+(callTab==='posted'?' !border-[#72D8B4] text-[#F5EFE0]':'')}>Posted {n(result.postedCount)}</button>
            <button onClick={()=>setCallTab('watch')} aria-pressed={callTab==='watch'} className={smallBtn+(callTab==='watch'?' !border-[#D4AF37] text-[#F5EFE0]':'')}>Watchlist {n(result.watchCount)}</button>
          </div>
          <button type="button" onClick={()=>setSortSheetOpen(true)} className="md:hidden min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-xl border border-[#2C3F5E] bg-[#0C1526] text-xs text-[#E7ECF2] shrink-0"><SlidersHorizontal size={15}/>Sort</button>
          <label className="hidden md:flex text-xs text-[#95ABC3] items-center gap-2">Sort matching calls<select value={sort} onChange={e=>setSort(e.target.value as typeof sort)} className={control+' !w-auto !py-1.5'}><option value="relevance">Relevance &amp; budget</option><option value="deadline">Nearest deadline</option><option value="amount">Award max ({result.query.currency})</option></select></label>
        </div>
        {!!result.query.budget&&<label className="hidden md:flex text-xs text-[#95ABC3] gap-2 items-center"><input type="checkbox" checked={hideOutside} onChange={e=>setHideOutside(e.target.checked)}/>Hide explicit budget incompatibilities (unknowns retained)</label>}
        <details className="md:hidden text-[11.5px] text-[#8EA2BF]">
          <summary className="cursor-pointer min-h-[36px] flex items-center select-none">Source &amp; deadline verification note</summary>
          <p className="pb-1 leading-relaxed">Posted is the recorded source status, not a live availability check. {n(result.expiredMatches)} expired/closed matches excluded. Eligibility and award amounts must be verified at source. Distant dates over 10 years are put on the Watchlist. No currency conversion.</p>
        </details>
        <p className="hidden md:block text-xs text-[#95ABC3]">Posted is the recorded source status, not a live availability check. {n(result.expiredMatches)} expired/closed matches excluded. Eligibility and award amounts must be verified at source. Distant dates over 10 years are put on the Watchlist. No currency conversion.</p>
        {callRows.length?callRows.slice(0,40).map(callRow):empty(callTab==='posted'?'No matching posted calls in these records. Try the Watchlist or Funders; historical matches are not open grants.':'No matching watchlist calls in these records.')}
      </>}
      {tab==='projects'&&(result.projects.length?result.projects.map(projectRow):empty('No matching recorded projects. Try a broader query or increase data coverage.'))}
      {tab==='funders'&&(result.funders.length?result.funders.map(entityRow):empty('No funder with a matching recorded project or call.'))}
      {tab==='scientists'&&(result.scientists.length?result.scientists.map(entityRow):empty('No researcher linked to the matching projects in the loaded dataset.'))}
      {tab==='organizations'&&(result.organizations.length?result.organizations.map(entityRow):empty('No institution linked to the matching projects in the loaded dataset.'))}
      {tab==='trends'&&<div className="space-y-4">
        <div className={panel+' p-4 space-y-3'}><h2 className="font-serif text-xl text-[#F5EFE0]">Topic representation by provider</h2><p className="text-xs text-[#95ABC3]">Share of loaded projects matching the query in two three-year windows ending before the snapshot year. Date uses recorded start year or year fallback; {n(result.missingYear)} missing years in the loaded data. Δ is suppressed below 20 records per window. Changing collection coverage, source selection and metadata may explain differences; this is not a population trend or funding-growth estimate.</p>
          {result.window&&result.trends.length?<div className="overflow-x-auto"><table className="w-full text-xs text-left min-w-[480px]"><thead className="text-[#95ABC3]"><tr><th className="py-2">Provider</th><th>{result.window.before}</th><th>{result.window.after}</th><th>Change (pp)</th></tr></thead><tbody>{result.trends.map(t=><tr key={t.provider} className="border-t border-[#253348]"><td className="py-3">{t.provider}</td><td>{pct(t.before.matched,t.before.total)} · {n(t.before.matched)}/{n(t.before.total)}</td><td>{pct(t.after.matched,t.after.total)} · {n(t.after.matched)}/{n(t.after.total)}</td><td>{t.delta===null?'Insufficient sample':(t.delta>0?'+':'')+t.delta.toFixed(1)}</td></tr>)}</tbody></table></div>:<p className="text-xs text-[#95ABC3]">No comparable dated records in this scope.</p>}
        </div>
        <div className={panel+' p-4 space-y-3'}><h2 className="font-serif text-xl text-[#F5EFE0]">Discipline representation</h2><p className="text-xs text-[#95ABC3]">Primary active classification only; each project counted once. Small or zero matching shares are signals for further investigation, not proof of neglected societal needs or undersupply. Includes provisional classifications as indicated.</p>{result.domains.map(d=><div key={d.domain} className="space-y-1"><div className="flex flex-wrap justify-between gap-1 text-xs"><span>{d.domain}</span><span className="text-[#95ABC3]">{n(d.matched)}/{n(d.all)} · {pct(d.matched,d.all)}{d.provisional?' · '+n(d.provisional)+' inferred/provisional matches':''}</span></div><div className="h-2 bg-[#1D2D40] rounded-full overflow-hidden"><div className="h-full bg-[#63C3B2]" style={{width:100*d.matched/Math.max(1,d.all)+'%'}}/></div></div>)}</div>
      </div>}
      {result.truncated&&<p className="text-xs text-[#95ABC3]">Up to 40 highest-ranked results are displayed per category; summary counts include all matching loaded records. Call sorting and filtering are applied to all matching calls before showing the top 40.</p>}
      <p className="text-xs leading-relaxed text-[#95ABC3]">Relevance is a transparent topic-term overlap heuristic, with extra weight for titles and direct source text; optional method terms, budget fit, and literal eligibility mentions help rank candidates. It is not an award probability. Links to projects and calls are observed records; recommendations are inferred and do not establish a relationship, professional status, or willingness to collaborate.</p>
      <MobileBottomSheet open={sortSheetOpen} onClose={()=>setSortSheetOpen(false)} title="Sort & filter calls" subtitle={`${n(callRows.length)} matching calls`}>
        <label className="block space-y-1.5 text-xs text-[#95ABC3]"><span>Sort matching calls</span><select value={sort} onChange={e=>setSort(e.target.value as typeof sort)} className={control}><option value="relevance">Relevance &amp; budget</option><option value="deadline">Nearest deadline</option><option value="amount">Award max ({result.query.currency})</option></select></label>
        {!!result.query.budget&&<label className="min-h-[44px] flex items-center gap-2.5 text-sm text-[#CBD5E1]"><input type="checkbox" checked={hideOutside} onChange={e=>setHideOutside(e.target.checked)} className="w-4 h-4"/>Hide explicit budget incompatibilities</label>}
        <button type="button" onClick={()=>setSortSheetOpen(false)} className="w-full min-h-[44px] rounded-xl bg-[#E7ECF2] text-[#09101E] text-sm font-semibold">Apply</button>
      </MobileBottomSheet>
    </section>}
  </div>;
}
