import type { AsehDataset, AsehProject } from '../types/commons';
import type { ClassificationMode, Phase2bDecision, Phase2bBasis } from './phase2b';

type Row = [string, number, number, number, number, number, number, number, number, [number, number][]];
interface FileEntry { path: string; count: number; bytes: number; sha256: string; decodedBytes: number; decodedSha256: string }
interface Manifest { version: string; phase2cVersion: string; records: number; domains: string[]; subdisciplines: string[]; files: FileEntry[]; coverage: Record<string,number>; inputSqliteSha256: string[] }
export interface Phase2cdIndex { manifest: Manifest; rows: Map<string, Row> }
const BASE = './classification/v2cd/';
const DOMAINS = ['Arts & Humanities','Social & Policy','Life & Health','Agri & Ecology','Climate & Earth','Computing & Math','Engineering & Energy','Physics & Space','Chemistry & Materials'];
const int = (n: unknown, lo: number, hi: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= lo && n <= hi;
const score = (n: number) => n < 0 ? null : n / 100000;
let pending: Promise<Phase2cdIndex> | null = null;
async function verify(bytes: Uint8Array, length: number, expected: string) {
  if (bytes.length !== length) throw new Error('Classification size mismatch');
  if (!globalThis.crypto?.subtle) throw new Error('Classification SHA-256 verification unavailable');
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  if (Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('') !== expected) throw new Error('Classification hash mismatch');
}
export function loadPhase2cd(): Promise<Phase2cdIndex> {
  if (pending) return pending;
  pending = (async () => {
    const response = await fetch(BASE+'manifest.json', {cache:'no-cache'});
    if (!response.ok) throw new Error('Phase 2C/D manifest unavailable');
    const m = await response.json() as Manifest;
    if (JSON.stringify(m.inputSqliteSha256) !== JSON.stringify(['8817394e4f85fe5513e6ddf479d286261213752ff6db9ad0507f4ffc6bcc93a9','f4760afdcbb1ecc07ff09dafd54b066df45a34b9292a9d3e14c4a3a649ecaaeb']) || m.version !== 'ASEH-Phase2D-0.4.0' || m.phase2cVersion !== 'ASEH-Phase2C-0.3.1' ||
       JSON.stringify(m.domains) !== JSON.stringify(DOMAINS) || !Array.isArray(m.subdisciplines) ||
       !Array.isArray(m.files) || m.records !== 404583) throw new Error('Unsupported Phase 2C/D manifest');
    const rows = new Map<string,Row>();
    for (let i=0; i<m.files.length; i+=4) {
      const parts = await Promise.all(m.files.slice(i,i+4).map(async f => {
        if (!/^part-\d+\.json\.gz$/.test(f.path)) throw new Error('Invalid classification shard path');
        const res = await fetch(BASE+f.path);
        if (!res.ok) throw new Error('Phase 2C/D shard unavailable');
        let bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes[0]===0x1f && bytes[1]===0x8b) {
          await verify(bytes,f.bytes,f.sha256);
          bytes = new Uint8Array(await new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
        }
        await verify(bytes,f.decodedBytes,f.decodedSha256);
        const part = JSON.parse(new TextDecoder().decode(bytes)) as Row[];
        if (!Array.isArray(part) || part.length!==f.count || part.some(r => !Array.isArray(r) || r.length!==10 || typeof r[0]!=='string' ||
          !int(r[1],-1,8) || !int(r[2],-1,m.subdisciplines.length-1) || !int(r[3],0,4) || !int(r[4],-1,100000) || !int(r[5],-1,100000) ||
          !int(r[6],0,1) || !int(r[7],0,511) || !int(r[8],0,1) || !Array.isArray(r[9]) || r[9].some(x=>!Array.isArray(x) || x.length!==2 || !int(x[0],0,8) || !int(x[1],60000,100000)) ||
          (r[8]===1 && (!r[9].length || r[3]<3 || r[4]>=60000)))) throw new Error('Invalid Phase 2C/D rows');
        return part;
      }));
      for (const part of parts) for (const row of part) {
        if (rows.has(row[0])) throw new Error('Duplicate project ID');
        rows.set(row[0],row);
      }
    }
    if (rows.size!==m.records) throw new Error('Phase 2C/D record count mismatch');
    return {manifest:m,rows};
  })().catch(e=>{pending=null;throw e;});
  return pending;
}

export function selectPhase2cd(index: Phase2cdIndex, project: Pick<AsehProject,'id'|'provider'>, mode: ClassificationMode): Phase2bDecision | null {
  const r=index.rows.get(project.id);
  if (!r) return null;
  const [,domain,fine,status,raw,fineRaw,acceptedFine,mask,fill,candidates]=r;
  const threshold=mode==='balanced'?70000:60000;
  const useC=status<3 || (mode!=='conservative' && raw>=threshold);
  const useD=!useC && mode==='exploratory' && fill===1;
  if (!useC && !useD) return null;
  const primary=useD?candidates[0][0]:domain;
  if (primary<0) return null;
  const observed=status<2 && !useD;
  const basis: Phase2bBasis=useD?'tentative':status===0?'provider_crosswalk':status===1?'source_relationship_crosswalk':status===2?'inferred':status===3?'transfer':'tentative';
  const includeFine=useC && fine>=0 && (observed ? !!acceptedFine : !!acceptedFine || (mode!=='conservative' && fineRaw>=threshold));
  const secondaryDomains: NonNullable<Phase2bDecision['secondaryDomains']>=[];
  for(let i=0;i<DOMAINS.length;i++) if(i!==primary && (mask & (1<<i))) secondaryDomains.push({domain:DOMAINS[i],provenance:'source-reported'});
  if(mode==='exploratory') for(const [i,s] of candidates) if(i!==primary && !secondaryDomains.some(x=>x.domain===DOMAINS[i]))
    secondaryDomains.push({domain:DOMAINS[i],provenance:'provisional',score:s/100000});
  return {domain:DOMAINS[primary],subdiscipline:includeFine?index.manifest.subdisciplines[fine]:null,basis,
    confidence:observed?null:score(useD?candidates[0][1]:raw),subdisciplineConfidence:includeFine&&!observed?score(fineRaw):null,
    subdisciplineTentative:includeFine&&!observed&&(!acceptedFine||basis==='transfer'||basis==='tentative'),
    engine:useD?'phase2d':'phase2c',secondaryDomains};
}
export function applyPhase2cd(dataset:AsehDataset,index:Phase2cdIndex,mode:ClassificationMode):AsehDataset {
  const projects=dataset.projects.map(p=>{
    const phase2b=selectPhase2cd(index,p,mode);
    const _search=phase2b?[p._search,phase2b.domain,phase2b.subdiscipline,...(phase2b.secondaryDomains||[]).map(s=>s.domain)].filter(Boolean).join(' ').toLowerCase():p._search;
    return {...p,phase2b,_search};
  });
  return {...dataset,projects,projectById:new Map(projects.map(p=>[p.id,p]))};
}
