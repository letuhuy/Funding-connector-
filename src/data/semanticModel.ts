// Local inference for the pinned MIT-licensed Potion 8M Model2Vec static model.
export const SEMANTIC_MODEL = 'minishlab/potion-base-8M';
export const SEMANTIC_REVISION = 'bf8b056651a2c21b8d2565580b8569da283cab23';
export const SEMANTIC_THRESHOLD = 0.42;
export type SemanticDocument = { id: string; kind: 'project' | 'opportunity'; text: string };
export type SemanticHit = { id: string; similarity: number };
type Asset = { bytes: number; sha256: string };
export type ModelManifest = {
  version: number; model: string; revision: string; dimensions: number; rows: number;
  prefix: string; maxWordChars: number; maxTokens: number; unk: number; special: number[];
  normalizer: { clean_text: boolean; handle_chinese_chars: boolean; strip_accents: boolean | null; lowercase: boolean };
  files: Record<string, Asset>;
};

export async function loadSemanticModel(base: string) {
  const res = await fetch(new URL('manifest.json',base));
  if (!res.ok) throw new Error('Semantic model is not packaged with this build');
  const m = await res.json() as ModelManifest;
  if (m.version !== 1 || m.model !== SEMANTIC_MODEL || m.revision !== SEMANTIC_REVISION || m.dimensions !== 256 || m.rows <= 0 || m.rows > 50000) throw new Error('Unsupported semantic model');
  const read = async (name: string) => {
    const r = await fetch(new URL(name,base));
    if (!r.ok) throw new Error('Model asset unavailable: '+name);
    const bytes = await r.arrayBuffer();
    if (bytes.byteLength !== m.files[name]?.bytes) throw new Error('Model asset size mismatch');
    if (globalThis.crypto?.subtle) {
      const hash = await crypto.subtle.digest('SHA-256',bytes);
      const hex = Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
      if (hex !== m.files[name].sha256) throw new Error('Model checksum mismatch');
    }
    return bytes;
  };
  const [v,w,s] = await Promise.all([read('vocab.json'),read('weights.bin'),read('scales.bin')]);
  const vocab = new Map<string,number>(Object.entries(JSON.parse(new TextDecoder().decode(v))));
  const weights = new Int8Array(w);
  const scales = new Float32Array(s);
  if (weights.length !== m.rows*m.dimensions || scales.length !== m.rows || vocab.size !== m.rows || [...vocab.values()].some(x=>!Number.isInteger(x)||x<0||x>=m.rows)) throw new Error('Model shape mismatch');
  return new StaticSemanticModel(m,vocab,weights,scales);
}

export class StaticSemanticModel {
  private special: Set<number>;
  private tokenCache = new Map<string,number[]>();
  public manifest: ModelManifest;
  private vocab: Map<string,number>;
  private weights: Int8Array;
  private scales: Float32Array;
  constructor(manifest: ModelManifest, vocab: Map<string,number>, weights: Int8Array, scales: Float32Array) {
    this.manifest=manifest;this.vocab=vocab;this.weights=weights;this.scales=scales;
    this.special = new Set([...manifest.special,manifest.unk]);
  }
  tokenize(text: string): number[] {
    const m = this.manifest;
    let value = text;
    if (m.normalizer.clean_text) value=value.replace(/[\u0000\uFFFD]|[\p{Cc}\p{Cf}]/gu,c=>/\s/.test(c)?' ':'').replace(/\s/gu,' ');
    if (m.normalizer.handle_chinese_chars) value=value.replace(/[\p{Script=Han}]/gu,' $& ');
    if (m.normalizer.lowercase) value=value.toLowerCase();
    if (m.normalizer.strip_accents ?? m.normalizer.lowercase) value=value.normalize('NFD').replace(/\p{Mn}/gu,'');
    // BertPreTokenizer: split whitespace and isolate punctuation (ASCII + Unicode).
    const words=value.replace(/[\p{P}\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/gu,' $& ').trim().split(/\s+/u);
    const result:number[]=[];
    for(const word of words) {
      if (!word) continue;
      let ids=this.tokenCache.get(word);
      if (!ids) {
        ids=[];
        const chars=Array.from(word);
        if(chars.length<=m.maxWordChars) {
          for(let start=0;start<chars.length;) {
            let end=chars.length, id:number|undefined;
            for(;end>start;end--) {
              id=this.vocab.get((start===0?'':m.prefix)+chars.slice(start,end).join(''));
              if(id!==undefined) break;
            }
            if(id===undefined){ids=[];break;}
            if(!this.special.has(id)) ids.push(id);
            start=end;
          }
        }
        if(this.tokenCache.size>30000)this.tokenCache.clear();
        this.tokenCache.set(word,ids);
      }
      for(const id of ids){result.push(id);if(result.length>=m.maxTokens)return result;}
    }
    return result;
  }
  embed(text:string):Float32Array {
    const ids=this.tokenize(text), d=this.manifest.dimensions, out=new Float32Array(d);
    for(const id of ids) {
      const off=id*d, scale=this.scales[id];
      for(let j=0;j<d;j++)out[j]+=this.weights[off+j]*scale;
    }
    let sum=0;
    for(let j=0;j<d;j++)sum+=out[j]*out[j];
    if(sum>0){const norm=Math.sqrt(sum);for(let j=0;j<d;j++)out[j]/=norm;}
    return out;
  }
}
export function cosine(a:Float32Array,b:Float32Array):number {
  let s=0;for(let i=0;i<a.length;i++)s+=a[i]*b[i];return s;
}
export function rankSemanticCorpus(query:Float32Array, vectors:Float32Array, docs:Pick<SemanticDocument,'id'|'kind'>[], d:number, threshold=SEMANTIC_THRESHOLD): SemanticHit[] {
  if(!query.some(x=>x!==0))return [];
  const projects:SemanticHit[]=[], calls:SemanticHit[]=[];
  for(let i=0;i<docs.length;i++){
    let score=0;for(let j=0;j<d;j++)score+=query[j]*vectors[i*d+j];
    if(score>=threshold)(docs[i].kind==='project'?projects:calls).push({id:docs[i].id,similarity:Math.min(1,score)});
  }
  // Explicitly bounded semantic suggestions, not a cap on keyword matches.
  return [...projects.sort((a,b)=>b.similarity-a.similarity).slice(0,150),...calls.sort((a,b)=>b.similarity-a.similarity).slice(0,60)];
}
