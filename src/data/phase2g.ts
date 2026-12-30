import type { AsehDataset, AsehProject } from '../types/commons';
import type { ClassificationMode, Phase2bDecision } from './phase2b';
import { selectPhase2cd, type Phase2cdIndex } from './phase2cd.ts';

// No text, names, publication IDs, model margins or raw evidence in these shards.
type Row = [string, number, number, number, number, number];
interface FileEntry { path: string; count: number; bytes: number; sha256: string; decodedBytes: number; decodedSha256: string }
interface Manifest { version: string; records: number; domains: string[]; priorManifestSha256: string; sourceParquetSha256: string; files: FileEntry[] }
export interface Phase2gIndex { manifest: Manifest; rows: Map<string, Row> }
const BASE = './classification/v2g/';
const PIN = '82352d1364fdb2fb769437c7babf6cbbb363fd634c093c42c2546f0fed3b7361';
const DOMAINS = ['Arts & Humanities','Social & Policy','Life & Health','Agri & Ecology','Climate & Earth','Computing & Math','Engineering & Energy','Physics & Space','Chemistry & Materials'];
const int = (x: unknown, min: number, max: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max;
const provider = (id: string) => id.startsWith('cordis:') ? 'CORDIS' : id.startsWith('exporter:') ? 'NIH' : id.startsWith('gtr:') ? 'UKRI' : '';
async function hash(bytes: Uint8Array) {
  if (!globalThis.crypto?.subtle) throw new Error('Classification SHA-256 unavailable');
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)), b=>b.toString(16).padStart(2,'0')).join('');
}
async function verify(bytes: Uint8Array, size: number, digest: string) {
  if(bytes.length!==size || await hash(bytes)!==digest) throw new Error('Phase 2G shard integrity failure');
}
export function validatePhase2gJoin(index: Phase2gIndex, prior: Phase2cdIndex) {
  let n=0;
  for(const id of prior.rows.keys()) {
    const residual = !selectPhase2cd(prior,{id,provider:provider(id)},'exploratory');
    if (residual) n++;
    if(residual !== index.rows.has(id)) throw new Error('Phase 2G residual join mismatch');
  }
  if(n!==74700 || index.rows.size!==n) throw new Error('Phase 2G residual coverage mismatch');
}
let pending: Promise<Phase2gIndex> | null = null;
export async function loadPhase2g(prior: Phase2cdIndex): Promise<Phase2gIndex> {
  if (!pending) pending = (async () => {
    const res=await fetch(BASE+'manifest.json',{cache:'no-cache'});
    if(!res.ok) throw new Error('Phase 2G manifest unavailable');
    const raw=new Uint8Array(await res.arrayBuffer());
    if(await hash(raw)!==PIN) throw new Error('Unexpected Phase 2G manifest');
    const m=JSON.parse(new TextDecoder().decode(raw)) as Manifest;
    if(m.version!=='ASEH-Phase2G-0.7.0' || m.records!==74700 || JSON.stringify(m.domains)!==JSON.stringify(DOMAINS)) throw new Error('Unsupported Phase 2G manifest');
    // Re-read and authenticate the exact prior manifest, not merely the version.
    const pre=await fetch('./classification/v2cd/manifest.json',{cache:'no-cache'});
    if(!pre.ok || await hash(new Uint8Array(await pre.arrayBuffer()))!==m.priorManifestSha256) throw new Error('Phase 2G prior snapshot mismatch');
    const rows=new Map<string,Row>(); const counts=[0,0,0];
    for(let i=0;i<m.files.length;i+=4) {
      const parts=await Promise.all(m.files.slice(i,i+4).map(async f=>{
        if(!/^part-\d+\.json\.gz$/.test(f.path)) throw new Error('Invalid Phase 2G path');
        const response=await fetch(BASE+f.path);
        if(!response.ok) throw new Error('Phase 2G shard unavailable');
        let bytes=new Uint8Array(await response.arrayBuffer());
        if(bytes[0]===0x1f && bytes[1]===0x8b) {
          await verify(bytes,f.bytes,f.sha256);
          bytes=new Uint8Array(await new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
        }
        await verify(bytes,f.decodedBytes,f.decodedSha256);
        const part=JSON.parse(new TextDecoder().decode(bytes)) as Row[];
        if(!Array.isArray(part)||part.length!==f.count || part.some(r=>!Array.isArray(r)||r.length!==6||typeof r[0]!=='string'||!provider(r[0])||
          !int(r[1],0,2)||!int(r[2],-1,8)||!int(r[3],0,511)||!int(r[4],0,2)||!int(r[5],0,1)||
          (r[1]===0?(r[2]!==-1||r[3]!==0): (r[2]<0||!!(r[3]&(1<<r[2])))) || (r[1]!==1&&(r[4]!==0||r[5]!==0)) ||
          (r[1]===1&&provider(r[0])!=='CORDIS') || (r[5]===1&&!r[3]))) throw new Error('Invalid Phase 2G rows');
        return part;
      }));
      for(const part of parts) for(const row of part) {
        if(rows.has(row[0])) throw new Error('Duplicate Phase 2G project');
        rows.set(row[0],row); counts[row[1]]++;
      }
    }
    if(rows.size!==m.records || counts.join(',')!=='22779,7983,43938') throw new Error('Phase 2G counts mismatch');
    return {manifest:m,rows};
  })().catch(e=>{pending=null;throw e;});
  const index=await pending;
  validatePhase2gJoin(index,prior);
  return index;
}
export function selectPhase2g(index: Phase2gIndex, project: Pick<AsehProject,'id'|'provider'>, mode: ClassificationMode): Phase2bDecision | null {
  const r=index.rows.get(project.id);
  if(!r || mode==='conservative' || (project.provider || '').toUpperCase()!==provider(project.id)) return null;
  const [,status,primary,mask,flag,tie]=r;
  if(status===0 || (status===2 && mode!=='exploratory')) return null;
  const source=status===1;
  const secondaryDomains: NonNullable<Phase2bDecision['secondaryDomains']>=[];
  for(let i=0;i<DOMAINS.length;i++) if(mask&(1<<i))
    secondaryDomains.push({domain:DOMAINS[i],provenance:source?'source-reported':'provisional'});
  return {domain:DOMAINS[primary],subdiscipline:null,basis:source?'provider_crosswalk':'tentative',confidence:null,
    subdisciplineConfidence:null,subdisciplineTentative:false,engine:'phase2g',secondaryDomains,
    evidence:source?{kind:'provider_taxonomy',providerValidationFlag:flag===2?'true':flag===1?'false':'unknown',primaryTie:!!tie}:{kind:'provisional_evidence'}};
}
export function applyPhase2g(dataset: AsehDataset, prior: Phase2cdIndex, index: Phase2gIndex, mode: ClassificationMode): AsehDataset {
  const projects=dataset.projects.map(p=>{
    // Never replace a prior decision, even if a future input were misjoined.
    const phase2b=selectPhase2cd(prior,p,mode) || selectPhase2g(index,p,mode);
    const _search=phase2b?[p._search,phase2b.domain,phase2b.subdiscipline,...(phase2b.secondaryDomains||[]).map(s=>s.domain)].filter(Boolean).join(' ').toLowerCase():p._search;
    return {...p,phase2b,_search};
  });
  return {...dataset,projects,projectById:new Map(projects.map(p=>[p.id,p]))};
}
