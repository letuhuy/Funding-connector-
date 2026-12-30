"""ASEH Phase 2G — evidence-grounded multi-label candidate sidecar.
Source crosswalks, model agreement and provider context are distinct; no UI promotion.
"""
import argparse, collections as co, hashlib, io, json, re, sqlite3, time, zipfile, csv
from pathlib import Path
import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.pipeline import FeatureUnion
from sklearn.svm import LinearSVC
from sklearn.metrics import f1_score, precision_score, recall_score
V='ASEH-Phase2G-0.7.0'
D=['Arts & Humanities','Social & Policy','Life & Health','Agri & Ecology','Climate & Earth','Computing & Math','Engineering & Energy','Physics & Space','Chemistry & Materials']
SAFE={'provider_crosswalk','source_relationship_crosswalk','inferred'}
SEED=42
def sha(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def digest(b):return hashlib.sha256(b).hexdigest()
def norm(v):return re.sub(r'[^\w]+',' ',str(v or '').lower()).strip()
def clean(v):
    s=str(v or '').strip();return '' if s.lower() in {'na','n/a','null','none','nan'} else s
def con(p):return sqlite3.connect(Path(p).resolve().as_uri()+'?mode=ro',uri=True)
def hashnum(s):return int(hashlib.sha256(s.encode()).hexdigest()[:12],16)
def gate_residual(r):
    return r['phase2c_classification_status'] not in SAFE and (r['phase2c_domain_confidence'] or 0)<.6 and not r['phase2d_candidate_fill']
def loadzip(p,member):
    with zipfile.ZipFile(p) as z:
        m=json.loads(z.read('manifest.json'));b=z.read(member)
        assert digest(b)==m['files'][member]['sha256'],member
        return pq.read_table(io.BytesIO(b))
def unpack_f(p,out):
    with zipfile.ZipFile(p) as z:
        m=json.loads(z.read('manifest.json'))
        for n in ('coverage.parquet','evidence.parquet','resources.parquet','publication_links.parquet','publication_metadata.parquet','report.json'):
            b=z.read(n);assert digest(b)==m['files'][n]['sha256'],n;(out/n).write_bytes(b)
    return json.loads((out/'report.json').read_text())
# Exact hierarchical parent mapping, never infer from a taxonomy leaf keyword alone.
def euro_map(path):
    p=[norm(x) for x in path.split('/') if x.strip()]
    if not p:return None
    r=p[0];s=p[1] if len(p)>1 else ''
    if r=='humanities':return D[0]
    if r=='social sciences':return D[1]
    if r=='medical and health sciences':return D[2]
    if r=='agricultural sciences':return D[3]
    if r=='engineering and technology':
        if s=='materials engineering':return D[8]
        return D[6]
    if r!='natural sciences':return None
    if s=='biological sciences':
        if any(x in {'ecology','biodiversity','ecology and biodiversity','ecosystem ecology'} for x in p[2:]):return D[3]
        return D[2]
    return {'physical sciences':D[7],'chemical sciences':D[8],'computer and information sciences':D[5],
            'mathematics':D[5],'earth and related environmental sciences':D[4]}.get(s)
# Exact, reviewed mapping rules for named RCDC categories; broad/funding mechanism categories intentionally unmapped.
RCDC={}
def add(d,s):
    for x in s.split('|'):RCDC[norm(x)]=D[d]
add(2,"Clinical Research|Neurosciences|Brain Disorders|Cancer|Genetics|Pediatric|Rare Diseases|Infectious Diseases|Neurodegenerative|Biomedical Imaging|Health Services|Cardiovascular|Lung|Human Genome|Dementia|Digestive Diseases|HIV/AIDS|Alzheimer's Disease|Alzheimer's Disease including Alzheimer's Disease Related Dementias (AD/ADRD)|Women's Health|Women's Health Research|Patient Safety|Orphan Drug|Emerging Infectious Diseases|Precision Medicine|Heart Disease|Hematology|Mental Illness|Eye Disease and Disorders of Vision|Obesity|Cerebrovascular|Immunization|Immunotherapy|Vaccine Related|Cancer Genomics|Kidney Disease|Diabetes|Primary Health Care|Chronic Pain|Stem Cell Research|Autoimmune Disease|Liver Disease|Stroke|Maternal Health|Depression|Serious Mental Illness|Transplantation|Urologic Diseases|Regenerative Medicine|Breast Cancer|Pediatric Cancer|Microbiome|Coronaviruses|Lung Cancer|Hypertension|Radiation Oncology|Vector-Borne Diseases|Tuberculosis|Brain Cancer|Arthritis|Antimicrobial Resistance|Pancreatic Cancer|Anxiety Disorders|Sexually Transmitted Infections|Gene Therapy|Epilepsy|Asthma|Hearing Loss|Autism|Hepatitis|Prostate Cancer|Sepsis|Infertility|Cervical Cancer|Colorectal Cancer|Schizophrenia")
add(1,"Behavioral and Social Science|Basic Behavioral and Social Science")
add(5,"Networking and Information Technology R&D (NITRD)|Machine Learning and Artificial Intelligence|Data Science")
# Terms are noisy/automatically mined, only exact scientific terms used as contextual corroboration.
TERMS={}
def terms(d,s):
    for x in s.split('|'):TERMS[norm(x)]=D[d]
terms(0,'Archaeology|History|Philosophy|Literature|Linguistics')
terms(1,'Anthropology|Sociology|Economics|Political Science|Education Research|Social Science|Social Sciences')
terms(2,'Molecular Biology|Cell Biology|Genetics|Immunology|Neuroscience|Neurosciences|Oncology|Epidemiology|Microbiology|Clinical Trials|Biochemistry|Genomics|Medicine')
terms(3,'Ecology|Biodiversity|Agriculture|Plant Biology|Crop Science|Animal Science')
terms(4,'Climatology|Climate Change|Geology|Geoscience|Oceanography|Atmospheric Science')
terms(5,'Computer Science|Machine Learning|Artificial Intelligence|Data Science|Bioinformatics|Mathematics|Biostatistics|Computational Biology')
terms(6,'Electrical Engineering|Mechanical Engineering|Civil Engineering|Biomedical Engineering|Engineering|Robotics')
terms(7,'Quantum Mechanics|Particle Physics|Astronomy|Astrophysics|Nuclear Physics')
terms(8,'Chemistry|Materials Science|Organic Chemistry|Inorganic Chemistry|Polymer Chemistry')
def wilson(s,n):
    if not n:return 0.
    p=s/n;z=1.96;return float((p+z*z/(2*n)-z*np.sqrt(p*(1-p)/n+z*z/(4*n*n)))/(1+z*z/n))
def fields_of(r,field):
    return r.get(field,[])
def load_data(a,work):
    f=unpack_f(a.phase2f,work)
    d=loadzip(a.phase2d,'multidisciplinary.parquet').to_pylist()
    ids={r['project_id']:r for r in d if gate_residual(r)}
    anchors={r['project_id']:r['observed_domains'] for r in d if r['provider']=='UKRI' and r['observed_domains'] and r['project_id'] not in ids}
    assert len(d)==404583 and len(ids)==74700
    del d
    cov={r['project_id']:r['provider'] for r in pq.read_table(work/'coverage.parquet',columns=['project_id','provider']).to_pylist()}
    assert set(cov)==set(ids) and all(cov[p]==r['provider'] for p,r in ids.items())
    expected=set(f['input_config']['snapshot_sha256']);baseh=sha(a.baseline);assert baseh in expected
    data={}
    with con(a.baseline) as db:
        for pid,provider,title,summary in db.execute('select p.id,s.provider,e.name,p.summary from projects p join entities e on p.id=e.id join sources s on p.source_id=s.id'):
            if pid in anchors or pid in ids:data[pid]={'provider':provider,'title':clean(title),'summary':clean(summary)}
    if a.evidence_db:
        ep=Path(a.evidence_db)
        local_manifest=json.loads((ep.parent/'manifest.json').read_text())
        assert sha(ep)==local_manifest['files'][ep.name]['sha256']
        with con(ep) as db:
            cfg=json.loads(db.execute("select value from config where key='run'").fetchone()[0]);assert cfg==f['input_config']
            for pid,p,t,s in db.execute('select project_id,provider,title,existing_summary from targets'):
                assert pid in ids and ids[pid]['provider']==p
                data[pid]={'provider':p,'title':clean(t),'summary':clean(s)}
    else:
        if not a.international:raise ValueError('Need international SQLite or Phase 2F checkpoint database')
        assert {baseh,sha(a.international)}==expected
        with con(a.international) as db:
            for pid,p,t,s in db.execute('select p.id,s.provider,e.name,p.summary from projects p join entities e on p.id=e.id join sources s on p.source_id=s.id'):
                if pid in ids:
                    old=data.get(pid,{})
                    data[pid]={'provider':p,'title':clean(t),'summary':clean(s) or old.get('summary','')}
    assert set(ids)<=set(data)
    assert set(anchors)<=set(data)
    # Official downloads only. Suppress conflicted abstract/objective variants, and retain source evidence provenance.
    resources={r['resource_id']:r for r in pq.read_table(work/'resources.parquet').to_pylist()}
    official={k for k,r in resources.items() if r['status']=='complete' and r['access_mode'] in ('official_download','cached_official_download')}
    ev=co.defaultdict(lambda:co.defaultdict(set))
    for batch in pq.ParquetFile(work/'evidence.parquet').iter_batches(batch_size=4096,columns=['project_id','field','value','resource_id']):
        for r in batch.to_pylist():
            if r['resource_id'] in official and r['field'] in ('abstract','objective','euroscivoc','taxonomy_human_validated_flag','project_terms','spending_categories'):
                ev[r['project_id']][r['field']].add(r['value'])
    audit=co.Counter();tags={};flags={};rcdc={};term={};taxonomy_codes={}
    for pid in ids:
        rec=data[pid];e=ev[pid];texts=e['abstract']|e['objective']
        if not rec['summary'] and len(texts)==1:rec['summary']=next(iter(texts));rec['text_origin']='recovered_provider_text'
        elif rec['summary']:rec['text_origin']='existing_snapshot'
        else:rec['text_origin']='missing_or_conflicting'
        audit['text_'+rec['text_origin']]+=1
        tt=co.Counter();codes=[]
        for v in sorted(e['euroscivoc']):
            q=json.loads(v);dom=euro_map(q['path'])
            codes.append({'code':q['code'],'path':q['path'],'domain':dom})
            if dom:tt[dom]+=1
            else:audit['unmapped_taxonomy_rows']+=1
        if tt:tags[pid]=tt
        taxonomy_codes[pid]=codes
        raw=e['taxonomy_human_validated_flag']
        vals={x.lower() for x in raw if x.lower() in ('true','false')}
        flags[pid]=next(iter(vals)) if len(vals)==1 and len(raw)==1 else 'unknown'
        if raw and flags[pid]=='unknown':audit['invalid_or_conflicting_human_validation_flag']+=1
        if flags[pid]=='true' and tt:audit['taxonomy_human_validated_flag_true_with_mapping']+=1
        cats={norm(x) for v in e['spending_categories'] for x in v.split(';')}
        ts={norm(x) for v in e['project_terms'] for x in v.split(';')}
        rcdc[pid]={RCDC[x] for x in cats if x in RCDC}
        term[pid]={TERMS[x] for x in ts if x in TERMS}
    # Publication title evidence: distinct exact IDs, choose hash-ranked up to 4 available unconflicted titles.
    pt={};conflict=set()
    for batch in pq.ParquetFile(work/'publication_metadata.parquet').iter_batches(batch_size=16384):
        for r in batch.to_pylist():
            if r['resource_id'] not in official:continue
            p,t=r['publication_id'],clean(r['title'])
            if not t:continue
            if p in pt and norm(pt[p])!=norm(t):conflict.add(p)
            else:pt[p]=t
    for p in conflict:pt.pop(p,None)
    ranking={p:hashnum(p) for p in pt};best={};pubscope={}
    for batch in pq.ParquetFile(work/'publication_links.parquet').iter_batches(batch_size=32768):
        for r in batch.to_pylist():
            p,q=r['project_id'],r['publication_id']
            if q not in pt or r['resource_id'] not in official:continue
            b=best.setdefault(p,[])
            if q in b:continue
            if len(b)<4:b.append(q)
            elif ranking[q]<max(ranking[x] for x in b):b.remove(max(b,key=ranking.get));b.append(q)
            pubscope[p]=r['scope']
    pubs={p:sorted(q,key=ranking.get) for p,q in best.items()}
    return data,ids,anchors,tags,flags,rcdc,term,taxonomy_codes,pubs,pt,pubscope,dict(audit),f
def split(data,anchors,tags):
    # Holdout by normalized project title, with cross-provider groups kept together.
    all_labels=dict(anchors);all_labels.update({p:list(t) for p,t in tags.items()})
    groups=co.defaultdict(list)
    for p,ds in all_labels.items():
        if data[p]['title'] and ds:groups[norm(data[p]['title'])].append(p)
    splits=[[],[],[]];y={};excluded=0
    for g,ps in sorted(groups.items()):
        # Exclude contradictory same-provider label sets; one exemplar per provider/title.
        by=co.defaultdict(list)
        for p in ps:by[data[p]['provider']].append(p)
        idx=0 if hashnum('42:'+g)%100<65 else 1 if hashnum('42:'+g)%100<83 else 2
        for prov,pp in by.items():
            if len({tuple(sorted(all_labels[p])) for p in pp})>1:excluded+=len(pp);continue
            p=min(pp,key=lambda p:(not data[p]['summary'],p));splits[idx].append(p);y[p]=all_labels[p]
    return splits,y,excluded
def matrix(ids,y):
    return np.array([[int(d in y[p]) for d in D] for p in ids],dtype=np.int8)
def vec():
    return FeatureUnion([('word',TfidfVectorizer(ngram_range=(1,2),min_df=2,max_features=70000,dtype=np.float32,sublinear_tf=True)),('char',TfidfVectorizer(analyzer='char_wb',ngram_range=(3,5),min_df=3,max_features=40000,dtype=np.float32,sublinear_tf=True))],transformer_weights={'word':1.,'char':.55})
def threshold(v,y):
    # Calibration partition only: fixed precision lower-bound and minimum support.
    for t in sorted(set(np.quantile(v,np.linspace(0,1,101)).tolist()+[0.])):
        mask=v>=t;n=int(mask.sum());s=int(y[mask].sum())
        if n>=25 and wilson(s,n)>=.75:return float(t)
    return None
def bench(ys,sc,ths):
    b=np.array([[ths[j] is not None and row[j]>=ths[j] for j in range(len(D))] for row in sc],dtype=bool)
    a=b.any(axis=1);tp=int((ys & b).sum());n=int(b.sum())
    per={}
    for j,d in enumerate(D):
        k=int(b[:,j].sum());s=int((ys[:,j]&b[:,j]).sum());per[d]={'emitted':k,'agreement':s/k if k else None,'wilson95_lower':wilson(s,k),'source_positive':int(ys[:,j].sum())}
    single=ys.sum(1)==1
    top=np.argmax(sc,axis=1)
    return {'n':len(ys),'top1_agreement_single_label':float((ys[np.arange(len(ys)),top][single]).mean()) if single.any() else None,
            'top1_any_source_label_agreement':float(ys[np.arange(len(ys)),top].mean()),'macro_f1':float(f1_score(ys,b,average='macro',zero_division=0)),
            'projects_emitted':int(a.sum()),'label_agreement':tp/n if n else None,'labels_emitted':n,'label_recall':tp/int(ys.sum()) if ys.sum() else None,'per_domain':per}
class Route:
    def __init__(self,route,model=None,revision='main'):
        self.route=route;self.vector=vec();self.model=model;self.revision=revision
    def docs(self,ids,data):
        return [data[p]['title'] if self.route=='title' else data[p]['title']+' '+data[p]['summary'][:6000] for p in ids]
    def embed(self,docs):
        import torch
        chunks=[]
        with torch.inference_mode():
            for i in range(0,len(docs),64):
                t=self.tok(docs[i:i+64],padding=True,truncation=True,max_length=256,return_tensors='pt').to('cuda')
                h=self.enc(**t).last_hidden_state;m=t['attention_mask'].unsqueeze(-1)
                chunks.append(torch.nn.functional.normalize((h*m).sum(1)/m.sum(1).clamp(min=1),dim=1).cpu().numpy())
        return np.concatenate(chunks)
    def fit(self,ids,data,y):
        docs=self.docs(ids,data)
        if self.model:
            import torch
            from huggingface_hub import snapshot_download
            from transformers import AutoTokenizer,AutoModel
            if not torch.cuda.is_available():raise RuntimeError('Scientific transformer route requires GPU')
            p=snapshot_download(self.model,revision=self.revision);self.resolved_revision=Path(p).name
            self.tok=AutoTokenizer.from_pretrained(p,trust_remote_code=False);self.enc=AutoModel.from_pretrained(p,trust_remote_code=False).to('cuda').eval()
            x=self.embed(docs)
        else:x=self.vector.fit_transform(docs)
        ys=matrix(ids,y);self.clfs=[]
        for j in range(len(D)):
            if len(set(ys[:,j]))!=2:raise ValueError('missing training class '+D[j])
            self.clfs.append(LinearSVC(C=.8,class_weight='balanced',random_state=SEED).fit(x,ys[:,j]))
    def scores(self,docs):
        if not docs:return np.empty((0,len(D)),dtype=np.float32)
        result=[]
        for i in range(0,len(docs),1024):
            chunk=docs[i:i+1024];x=self.embed(chunk) if self.model else self.vector.transform(chunk)
            result.append(np.stack([c.decision_function(x) for c in self.clfs],axis=1).astype(np.float32))
            if len(docs)>8192 and i%16384==0:print('Scoring',self.route,i+len(chunk),'of',len(docs),flush=True)
        return np.concatenate(result)
def run(a):
    t0=time.monotonic();a.out.mkdir(parents=True,exist_ok=False);work=a.out/'_work';work.mkdir()
    data,ids,anchors,tags,flags,rcdc,term,codes,pubs,pt,pubscope,audit,f=load_data(a,work)
    print('Input audit',audit,'source taxonomy mapped',len(tags),'publication title evidence',len(pubs),flush=True)
    splits,y,excluded=split(data,anchors,tags)
    routes={};thresholds={};metrics={};pred={};pubpred={}
    # Compare title-only and combined text on the identical summary-bearing heldout groups.
    for route in ('title','full'):
        tr,cal,te=[[p for p in s if route=='title' or data[p]['summary']] for s in splits]
        model=Route(route,a.model,a.revision);model.fit(tr,data,y);routes[route]=model
        s_cal=model.scores(model.docs(cal,data));s_test=model.scores(model.docs(te,data));yc=matrix(cal,y);yt=matrix(te,y)
        thresholds[route]={};metrics[route]={}
        for prov in ('UKRI','CORDIS'):
            ci=np.array([data[p]['provider']==prov for p in cal]);ti=np.array([data[p]['provider']==prov for p in te]);th=[threshold(s_cal[ci,j],yc[ci,j]) for j in range(len(D))]
            thresholds[route][prov]=th;metrics[route][prov]=bench(yt[ti],s_test[ti],th)
            if route=='title':
                same=np.array([bool(data[p]['summary']) and data[p]['provider']==prov for p in te])
                metrics[route][prov]['same_full_text_cohort']=bench(yt[same],s_test[same],th)
        print('Holdout',route,{p:{k:v for k,v in m.items() if k in ('n','top1_agreement_single_label','label_agreement','projects_emitted','labels_emitted','macro_f1')} for p,m in metrics[route].items()},flush=True)
        targets=[p for p in sorted(ids) if bool(data[p]['summary'])==(route=='full') and data[p]['title']]
        ss=model.scores(model.docs(targets,data));pred.update(zip(targets,ss))
        if route=='title':
            # Pub-title route is not calibrated: corroboration only, never a standalone gate.
            allpubs=sorted({q for qq in pubs.values() for q in qq})
            if not a.model:  # Optional GPU transformer avoids a costly all-publication corpus; no claims of PubMed inference then.
                sp=model.scores([pt[q] for q in allpubs]);pubpred={q:(int(v.argmax()),float(v.max())) for q,v in zip(allpubs,sp)}
    out=[];counts=co.defaultdict(co.Counter);review=[]
    for p,r in sorted(ids.items()):
        provider=r['provider'];x=data[p];c=counts[provider];c['total']+=1
        rt='full' if x['summary'] else 'title'
        h=thresholds[rt];sc=pred.get(p)
        if provider=='NIH':
            # No NIH independently labelled set. Both proxy thresholds must exist; use stricter margin and RCDC agreement.
            th=[max(u,v) if u is not None and v is not None else None for u,v in zip(h['UKRI'],h['CORDIS'])]
        else:th=h[provider]
        raw=[] if sc is None else [D[j] for j in sorted(range(len(D)),key=lambda j:(-float(sc[j]),j)) if th[j] is not None and sc[j]>=th[j]]
        votes=co.Counter(D[pubpred[q][0]] for q in pubs.get(p,[]) if q in pubpred and pubpred[q][1]>0)
        pub_support={k for k,v in votes.items() if v>=2}
        source=sorted(tags.get(p,{}),key=lambda d:(-tags[p][d],D.index(d)))
        # Source taxonomy paths are provider labels, not manual validation unless exact flag is true (flag scope unspecified).
        tie=bool(len(source)>1 and tags[p][source[0]]==tags[p][source[1]])
        # NIH candidate requires category plus model agreement; mined terms and publications recorded separately.
        allowed=[d for d in raw if provider!='NIH' or d in rcdc[p]]
        # Avoid promoting administrative-only awards via title patterns.
        administrative=bool(re.search(r'\b(conference grant|administrative supplement|administrative core|training grant|research training program|travel grant|science festival|support to the vice|coordination support action)\b',x['title'],re.I))
        if administrative:allowed=[]
        primary=source[0] if source else (allowed[0] if allowed else None)
        status='source_taxonomy_crosswalk' if source else ('provisional_evidence_candidate' if allowed else 'abstained')
        # No extra inferred labels on source-labelled projects unless corroborated; kept as candidate, never source.
        secondary=[] if source else [d for d in allowed if d!=primary and (d in pub_support or (provider=='NIH' and d in term[p]))]
        # Additional model candidates are retained separately even when not corroborated.
        selected=source+([primary] if primary and not source else [])+secondary
        c['source_taxonomy']+=bool(source);c['source_multidisciplinary']+=len(source)>1;c['source_primary_tie']+=tie
        c['source_flag_true']+=bool(source and flags[p]=='true');c['provisional']+=status=='provisional_evidence_candidate';c['abstained']+=status=='abstained'
        c['multidisciplinary_candidate']+=len(selected)>1;c['pub_title_available']+=p in pubs;c['category_context']+=bool(rcdc[p]);c['model_gate_any']+=bool(raw) and not bool(source)
        c['prior_phase2d_below_gate']+=bool(r['inferred_domain_candidates'])
        if primary and primary in pub_support:c['primary_pub_corroborated']+=1
        if primary and primary in term[p]:c['primary_terms_corroborated']+=1
        model_rows=[] if sc is None or source else [{'domain':d,'margin':round(float(sc[j]),5),'proxy_gate_passed':d in raw,'category_agrees':d in rcdc[p],'publication_title_agrees':d in pub_support,'terms_agree':d in term[p]} for j,d in enumerate(D)]
        out.append({'project_id':p,'provider':provider,'classification_status':status,'primary_domain':primary,'source_domains':source,'source_primary_tie':tie,'provider_validation_flag':flags[p],
          'source_taxonomy_codes':codes[p],'candidate_secondary_domains':secondary,'model_scores':model_rows,'category_context_domains':sorted(rcdc[p]),'mined_terms_context_domains':sorted(term[p]),
          'publication_title_domains':sorted(pub_support),'publication_evidence_scope':pubscope.get(p),'publication_ids_sample':pubs.get(p,[]),'text_origin':x['text_origin'],'route':rt,'administrative_review_hint':administrative,'model_version':V})
    tab=pa.Table.from_pylist(out);pq.write_table(tab,a.out/'reclassification.parquet',compression='zstd')
    # No raw abstract/name/title in public artifacts; review sheet has source IDs and candidates, can be adjudicated at source.
    groups=co.defaultdict(list)
    for r in out:groups[(r['provider'],r['classification_status'],r['primary_domain'])].append(r)
    with (a.out/'review.csv').open('w',newline='') as ff:
        w=csv.writer(ff);w.writerow(['project_id','provider','status','proposed_primary','source_domains','secondary_candidates','independent_reviewer_domains','review_notes'])
        for vals in groups.values():
            for r in sorted(vals,key=lambda x:hashnum(x['project_id']))[:12]:w.writerow([r['project_id'],r['provider'],r['classification_status'],r['primary_domain'],';'.join(r['source_domains']),';'.join(r['candidate_secondary_domains']),'',''])
    counts={k:dict(v) for k,v in counts.items()};assert sum(v['total'] for v in counts.values())==74700
    assert sum(v['source_taxonomy']+v['provisional']+v['abstained'] for v in counts.values())==74700
    report={'version':V,'source_sha256':{'phase2d':sha(a.phase2d),'phase2f_private':sha(a.phase2f),'baseline':sha(a.baseline)},'input_audit':audit,'counts':counts,'benchmark':metrics,'thresholds':{k:{p:dict(zip(D,t)) for p,t in v.items()} for k,v in thresholds.items()},
       'splits':list(map(len,splits)),'conflicting_title_rows_excluded':excluded,'total_projects':404583,'phase2d_exploratory':329883,'residual_total':74700,
       'model':a.model or 'word+character TF-IDF class-balanced one-vs-rest LinearSVC','resolved_model_revisions':{k:getattr(v,'resolved_revision',None) for k,v in routes.items()},
       'publication_title_inference':'not run for transformer' if a.model else 'title model, at least two of up to four exact-linked publication titles agree; not calibrated for publication text',
       'limitations':['Mapped provider taxonomy agreement, not independent scientific accuracy. Source labels may be incomplete and automatically generated; unlisted domains are proxy negatives.','NIH has no independent discipline holdout; candidates require stricter proxy gate plus exact RCDC category agreement. No confidence probability claimed.','EuroSciVoc flag scope unspecified; only literal true/false accepted; primary is highest distinct taxonomy-path count, stable tie-break, not measured importance.','Publication evidence is same-project CORDIS DOI or NIH grant-series, not NIHs exact fiscal-year output; publication titles are corroboration only.','Research terms/categories are provider context, not independent evidence. Model scores are excluded from taxonomy-anchored rows (which may have been used for training); extra inferred secondaries are not asserted on those rows. No candidate published or source records changed.'],'seconds':time.monotonic()-t0}
    report['source_domain_counts']=dict(co.Counter(d for r in out for d in r['source_domains']))
    distrib=co.defaultdict(co.Counter)
    for r in out:distrib[r['provider']][r['classification_status']+' | '+str(r['primary_domain'])]+=1
    report['primary_distribution']={p:dict(c) for p,c in distrib.items()}
    report['checks']={'exact_residual_id_set':set(ids)=={r['project_id'] for r in out},'unique_project_ids':len(out)==len({r['project_id'] for r in out}),'valid_primary_status':all((r['primary_domain'] is None)==(r['classification_status']=='abstained') for r in out),'source_anchor_scores_excluded':all(not r['model_scores'] and not r['candidate_secondary_domains'] for r in out if r['source_domains']),'nih_candidate_category_agreement':all(r['primary_domain'] in r['category_context_domains'] for r in out if r['provider']=='NIH' and r['primary_domain']),'baseline_sha256_unchanged':sha(a.baseline)==report['source_sha256']['baseline']}
    assert all(report['checks'].values())
    import shutil
    shutil.rmtree(work)
    (a.out/'report.json').write_text(json.dumps(report,indent=2)+'\n')
    (a.out/'crosswalk.json').write_text(json.dumps({'domains':D,'rcdc':RCDC,'terms':TERMS,'euroscivoc_mapping':'exact parent hierarchy; see phase2g.py'},indent=2)+'\n')
    (a.out/'manifest.json').write_text(json.dumps({'version':V,'files':{p.name:{'bytes':p.stat().st_size,'sha256':sha(p)} for p in a.out.iterdir()}},indent=2)+'\n')
    print(json.dumps(counts,indent=2),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--baseline',required=True,type=Path);p.add_argument('--international',type=Path);p.add_argument('--evidence-db',type=Path);p.add_argument('--phase2d',required=True,type=Path);p.add_argument('--phase2f',required=True,type=Path);p.add_argument('--out',required=True,type=Path);p.add_argument('--model');p.add_argument('--revision',default='main');run(p.parse_args())
