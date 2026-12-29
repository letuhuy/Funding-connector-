import { loadSemanticModel, rankSemanticCorpus, type SemanticDocument, type StaticSemanticModel } from './semanticModel';

type Request = { id: number; query: string; base: string; docs?: SemanticDocument[] };
let modelPromise: Promise<StaticSemanticModel> | null=null;
let indexPromise: Promise<{docs:Pick<SemanticDocument,'id'|'kind'>[];vectors:Float32Array;d:number}> | null=null;
let newest=0;
let pendingDocs:SemanticDocument[]|undefined;
self.onmessage=async (event:MessageEvent<Request>)=>{
  const req=event.data;
  newest=req.id;
  if(req.docs)pendingDocs=req.docs;
  try{
    if(!modelPromise){self.postMessage({id:req.id,status:'loading'});modelPromise=loadSemanticModel(req.base);}
    const model=await modelPromise;
    if(!indexPromise){
      const source=pendingDocs;
      if(!source)throw Error('No corpus supplied');
      indexPromise=(async()=>{
        const d=model.manifest.dimensions, vectors=new Float32Array(source.length*d);
        for(let i=0;i<source.length;i++){
          vectors.set(model.embed(source[i].text),i*d);
          if(i%500===0){self.postMessage({id:newest,status:'indexing',progress:Math.round(100*i/source.length)});await new Promise(r=>setTimeout(r,0));}
        }
        pendingDocs=undefined;
        return {docs:source.map(({id,kind})=>({id,kind})),vectors,d};
      })();
    }
    const index=await indexPromise;
    if(req.id!==newest)return;
    const hits=rankSemanticCorpus(model.embed(req.query),index.vectors,index.docs,index.d);
    self.postMessage({id:req.id,status:'ready',hits});
  }catch(error){modelPromise=null;indexPromise=null;self.postMessage({id:req.id,status:'error',error:String(error)});}
};
