"""ASEH 2E read-only residual audit + candidate benchmark. No external requests by default."""
import argparse, collections, csv, gzip, hashlib, json, re, sqlite3, time, zipfile
from pathlib import Path
import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
from scipy.special import softmax
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.pipeline import FeatureUnion
from sklearn.svm import LinearSVC
from sklearn.naive_bayes import ComplementNB
from sklearn.isotonic import IsotonicRegression
from sklearn.metrics import accuracy_score,f1_score
D=['Arts & Humanities','Social & Policy','Life & Health','Agri & Ecology','Climate & Earth','Computing & Math','Engineering & Energy','Physics & Space','Chemistry & Materials']
SAFE={'provider_crosswalk','source_relationship_crosswalk','inferred'}
def sha(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def norm(s):return re.sub(r'[^\w]+',' ',str(s or '').lower()).strip()
def wilson(s,n):
    if not n:return 0.
    p=s/n;z=1.96;return float((p+z*z/(2*n)-z*np.sqrt(p*(1-p)/n+z*z/(4*n*n)))/(1+z*z/n))
def report_metric(y,prob):
    pred=prob.argmax(1);return dict(n=len(y),accuracy=float(accuracy_score(y,pred)),macro_f1=float(f1_score(y,pred,average='macro',zero_division=0)))
def predict(clf,x):
    v=clf.decision_function(x) if hasattr(clf,'decision_function') else clf.predict_log_proba(x)
    pp=softmax(v,axis=1);p=np.zeros((len(pp),len(D)),np.float32)
    p[:,clf.classes_]=pp;return p
def vectorizer():
    return FeatureUnion([('words',TfidfVectorizer(ngram_range=(1,2),min_df=2,max_features=65000,dtype=np.float32,sublinear_tf=True)),('chars',TfidfVectorizer(analyzer='char_wb',ngram_range=(3,5),min_df=3,max_features=45000,dtype=np.float32,sublinear_tf=True))],transformer_weights={'words':1,'chars':.6})
def administrative_hint(title):
    # Review candidate, not an asserted research/non-research label.
    return bool(re.search(r'\b(researchers?[’\x27]? night|travel grant|conference grant|conference support|support to the vice|administrative supplement|administrative core|coordination support action|research training program|training grant|dissemination and communication|science festival)\b',title,re.I))
def panel_hint(provider,label):
    # NIH review-panel scope, distinct from project subject or source discipline.
    if provider!='NIH':return None
    t=re.sub(r'\[[^\]]*\]','',label or '').lower()
    if 'special emphasis panel' in t:return None
    if re.search(r'clinical|disease|cancer|neuro|immun|health|pathol|pharma|cardio|infection|psychiatr|microbiol|molecular|cell biolog|genetic|biochem|drug|aging|epilep|oncolog|toxicolog|metabol|physiolog',t):return 'Life & Health'
    if re.search(r'biostatistic|computational modeling|informatics',t):return 'Computing & Math'
    return None
def run(snapshots,archive,out,model=None,revision='main'):
    t0=time.monotonic();out.mkdir(parents=True,exist_ok=False)
    paths=list(map(Path,snapshots));hashes=[sha(p) for p in paths]
    with zipfile.ZipFile(archive) as z:
        m=json.loads(z.read('manifest.json'));rep=json.loads(z.read('classification_report.json'));b=z.read('multidisciplinary.parquet')
    assert hashlib.sha256(b).hexdigest()==m['files']['multidisciplinary.parquet']['sha256']
    assert sorted(hashes)==sorted(rep['input_sha256'].values())
    import io
    d=pq.read_table(io.BytesIO(b),columns=['project_id','provider','phase2c_classification_status','phase2c_domain_confidence','observed_domains','phase2d_candidate_fill','inferred_domain_candidates']).to_pylist()
    residual={r['project_id']:r for r in d if r['phase2c_classification_status'] not in SAFE and (r['phase2c_domain_confidence'] or 0)<.6 and not r['phase2d_candidate_fill']}
    anchors={r['project_id']:D.index(r['observed_domains'][0]) for r in d if len(r['observed_domains'])==1}
    allids={r['project_id'] for r in d};assert len(allids)==len(d)==404583 and len(residual)==74700
    del d
    rows={};seen=set();links=collections.defaultdict(set)
    for path in paths:
        with sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True) as con:
            for pid,provider,title,summary,label,year in con.execute("select p.id,s.provider,e.name,p.summary,p.discipline,p.year from projects p join entities e on e.id=p.id join sources s on s.id=p.source_id order by p.id"):
                if pid not in allids or pid in seen:continue
                seen.add(pid)
                if pid in residual or pid in anchors:rows[pid]=(provider,str(title or '').strip(),str(summary or '').strip(),str(label or ''),year)
            for pid,rel in con.execute("select subject_id,predicate from relationships where verification='source' and predicate in ('lead_person','lead_organization','recipient','coordinator','participant_organization','reported_output','subject','subjects','topic','topics','funded_by','administered_by')"):
                if pid in residual:links[pid].add(rel)
    assert seen==allids
    audit=collections.defaultdict(collections.Counter)
    groups=collections.defaultdict(list)
    for pid,r in rows.items():
        provider,title,summary,label,year=r
        if pid in residual:
            c=audit[provider];c['residual']+=1;c['missing_summary']+=int(not summary);c['missing_title']+=int(not title);c['short_title_lt5_words']+=int(len(title.split())<5)
            c['has_phase2d_candidate_below_gate']+=int(bool(residual[pid]['inferred_domain_candidates']));c['has_observed_domain']+=int(bool(residual[pid]['observed_domains']))
            c['administrative_title_hint']+=int(administrative_hint(title));c['review_panel_scope_hint']+=int(panel_hint(provider,label) is not None)
            c['scientist_link']+=int('lead_person' in links[pid]);c['publication_link']+=int('reported_output' in links[pid]);c['organization_link']+=int(bool(links[pid]&{'lead_organization','recipient','coordinator','participant_organization'}));c['funder_link']+=int(bool(links[pid]&{'funded_by','administered_by'}))
        if pid in anchors and title and provider=='UKRI':groups[norm(title)].append(pid)
    print('Residual audit',dict(audit),flush=True)
    # Separate groups by normalized title; conflicts excluded. Selection, calibration and test independent.
    splits=[[],[],[],[]];conflicts=0
    for g,ids in sorted(groups.items()):
        if len({anchors[p] for p in ids})!=1:conflicts+=len(ids);continue
        p=min(ids,key=lambda p:(not bool(rows[p][2]),p))
        h=int(hashlib.sha256(('42:'+g).encode()).hexdigest()[:12],16)%100
        splits[0 if h<60 else 1 if h<75 else 2 if h<90 else 3].append(p)
    tr,sel,cal,te=splits;print('Split sizes',list(map(len,splits)),flush=True)
    metrics={};result={};review=[];resolved_revisions={}
    for route in ('title_only','title_summary'):
        # Summary route evaluated only on records with abstracts, same split membership.
        subsets=[s if route=='title_only' else [p for p in s if rows[p][2]] for s in splits]
        tr,sel,cal,te=subsets
        def docs(ids):return [rows[p][1] if route=='title_only' else (rows[p][1]+' '+rows[p][2][:6000]) for p in ids]
        y=lambda ids:np.array([anchors[p] for p in ids])
        vec=vectorizer();X=vec.fit_transform(docs(tr));ys=y(tr)
        print('Training',route,X.shape,flush=True)
        models={'svm':LinearSVC(C=.8,random_state=42).fit(X,ys),'complement_nb':ComplementNB(alpha=.3).fit(X,ys)}
        def raw(ids):
            x=vec.transform(docs(ids));s=predict(models['svm'],x);n=predict(models['complement_nb'],x)
            return {'svm':s,'complement_nb':n,'ensemble':.75*s+.25*n}
        if model:
            # Opt-in hosted GPU; encode only labelled splits and residuals, not all 404k.
            from huggingface_hub import snapshot_download
            from transformers import AutoTokenizer,AutoModel
            import torch
            if not torch.cuda.is_available():raise RuntimeError('Optional transformer requires a GPU runtime')
            from sklearn.linear_model import LogisticRegression
            modelpath=snapshot_download(model,revision=revision);resolved_revisions[route]=Path(modelpath).name;tok=AutoTokenizer.from_pretrained(modelpath,trust_remote_code=False);enc=AutoModel.from_pretrained(modelpath,trust_remote_code=False).to('cuda').eval()
            def embed(ids):
                chunks=[]
                with torch.inference_mode():
                    for i in range(0,len(ids),64):
                        x=tok(docs(ids[i:i+64]),padding=True,truncation=True,max_length=256,return_tensors='pt').to('cuda')
                        h=enc(**x).last_hidden_state;mask=x['attention_mask'].unsqueeze(-1)
                        chunks.append(torch.nn.functional.normalize((h*mask).sum(1)/mask.sum(1).clamp(min=1),dim=1).cpu().numpy())
                return np.concatenate(chunks)
            em=LogisticRegression(max_iter=300).fit(embed(tr),ys)
            old_raw=raw
            def raw(ids):
                p=old_raw(ids);v=np.zeros_like(p['svm']);v[:,em.classes_]=em.predict_proba(embed(ids))
                p['scientific_embedding']=v;p['embedding_hybrid']=.5*p['ensemble']+.5*v;return p
        rs=raw(sel);selection={k:report_metric(y(sel),p) for k,p in rs.items()};best=max(selection,key=lambda k:selection[k]['macro_f1'])
        cp=raw(cal)[best];pred=cp.argmax(1);correct=pred==y(cal)
        # Per-route calibration of top-label agreement. Per-class thresholds use calibration data only.
        iso=IsotonicRegression(out_of_bounds='clip',y_min=0,y_max=1).fit(cp.max(1),correct)
        cs=iso.predict(cp.max(1));thresholds={}
        for j in range(len(D)):
            thresholds[j]=next((x for x in [.60,.65,.70,.75,.80,.85,.90,.95] if (mask:=(pred==j)&(cs>=x)).sum()>=30 and wilson(int(correct[mask].sum()),int(mask.sum()))>=.75),None)
        tp=raw(te)[best];ti=tp.argmax(1);ts=iso.predict(tp.max(1));ok=ti==y(te);accepted=np.array([thresholds[int(j)] is not None and s>=thresholds[int(j)] for j,s in zip(ti,ts)])
        test=report_metric(y(te),tp);test.update(accepted=int(accepted.sum()),accepted_precision=float(ok[accepted].mean()) if accepted.any() else None,accepted_wilson95_lower=wilson(int(ok[accepted].sum()),int(accepted.sum())),per_class={})
        for j in range(len(D)):
            mask=accepted&(ti==j);nn=int(mask.sum());test['per_class'][D[j]]={'accepted':nn,'agreement':float(ok[mask].mean()) if nn else None,'wilson95_lower':wilson(int(ok[mask].sum()),nn)}
        metrics[route]={'selected':best,'selection':selection,'test':test,'thresholds':{D[j]:v for j,v in thresholds.items()}}
        print('Test',route,best,test['accuracy'],test['accepted'],test['accepted_precision'],flush=True)
        ids=[p for p in residual if rows[p][1] and (bool(rows[p][2])==(route=='title_summary'))]
        for i in range(0,len(ids),1024):
            batch=ids[i:i+1024];pp=raw(batch)[best];ix=pp.argmax(1);scores=iso.predict(pp.max(1))
            for pid,j,sc in zip(batch,ix,scores):
                provider,title,summary,label,year=rows[pid];prior=residual[pid];hint=panel_hint(provider,label);admin=administrative_hint(title)
                eligible=thresholds[int(j)] is not None and sc>=thresholds[int(j)]
                # Thresholds are set on calibration only; final test never controls candidate eligibility.
                gate=eligible and not admin
                result[pid]={'project_id':pid,'provider':provider,'primary_candidate':D[j],'proxy_score':float(sc),'model':best,'route':route,
                    'label_gate_passed':bool(gate),'panel_scope_hint':hint,'panel_agrees':hint==D[j] if hint else None,'administrative_review_hint':admin,
                    'observed_domains':prior['observed_domains'],'disposition':'provisional_review_candidate' if gate else 'abstained','validation_scope':'UKRI single mapped-domain grouped-title proxy; international transfer unvalidated'}
            if i%8192==0:print('Residual inference',route,i,len(ids),flush=True)
    for pid in residual.keys()-result.keys():
        result[pid]={'project_id':pid,'provider':rows[pid][0],'primary_candidate':None,'proxy_score':None,'model':None,'route':'no_title','label_gate_passed':False,'panel_scope_hint':None,'panel_agrees':None,'administrative_review_hint':False,'observed_domains':residual[pid]['observed_domains'],'disposition':'abstained','validation_scope':'No usable title'}
    counts=collections.defaultdict(collections.Counter)
    for r in result.values():
        c=counts[r['provider']];c['total']+=1;c['provisional_review_candidate']+=int(r['label_gate_passed']);c['panel_agreement_on_gate']+=int(r['label_gate_passed'] and r['panel_agrees'] is True)
    assert len(result)==74700
    assert hashes==[sha(p) for p in paths]
    pq.write_table(pa.Table.from_pylist(list(result.values())),out/'residual_candidates.parquet',compression='zstd')
    audit_out={'version':'ASEH-Phase2E-0.5.0','input_sha256':hashes,'phase2d_parquet_sha256':m['files']['multidisciplinary.parquet']['sha256'],'residual_total':len(result),'audit_by_provider':dict(audit),'candidate_counts':dict(counts),'benchmark':metrics,'title_group_conflicts_excluded':conflicts,'transformer':{'requested':model,'revision_requested':revision,'resolved_revisions':resolved_revisions,'status':'run' if model else 'not_run'},'seconds':time.monotonic()-t0,'limitations':['No candidate promoted to an observed or validated classification.','All held-out labels are UKRI single observed mapped domains, not expert judgments; the residual target is not independently labelled.','NIH panel scope is administrative context, not project subject; only report agreement.','Administrative title hints are review flags only.','No actual abstracts retrieved, no external sources modified.']}
    (out/'report.json').write_text(json.dumps(audit_out,indent=2)+'\n')
    # Stratified review, no raw text or identity fields in public repository.
    by=collections.defaultdict(list)
    for r in result.values():by[(r['provider'],r['disposition'],r['primary_candidate'])].append(r)
    for vals in by.values():review.extend(sorted(vals,key=lambda r:hashlib.sha256(r['project_id'].encode()).digest())[:8])
    with (out/'review.csv').open('w',newline='') as f:
        w=csv.writer(f);w.writerow(['project_id','provider','title','candidate','score','disposition','reviewed_domain','review_notes'])
        for r in review:w.writerow([r['project_id'],r['provider'],rows[r['project_id']][1],r['primary_candidate'],r['proxy_score'],r['disposition'],'',''])
    (out/'manifest.json').write_text(json.dumps({'version':audit_out['version'],'files':{p.name:{'bytes':p.stat().st_size,'sha256':sha(p)} for p in out.iterdir()}},indent=2)+'\n')
    print('Complete',dict(counts),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--snapshot',action='append',required=True);p.add_argument('--phase2d',required=True);p.add_argument('--out',type=Path,required=True);p.add_argument('--model');p.add_argument('--revision',default='main');a=p.parse_args();run(a.snapshot,a.phase2d,a.out,a.model,a.revision)
