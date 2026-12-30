"""ASEH Phase 2F: read-only residual recovery using exact provider identifiers.
No model predictions, paid APIs, person-name matching, or changes to the input DBs.
"""
import argparse, codecs, collections, csv, datetime as dt, hashlib, io, json, os, re, sqlite3, time, urllib.request, urllib.parse, zipfile
from pathlib import Path
import pyarrow.parquet as pq
import pyarrow as pa

VERSION='0.6.0'
NIH='https://reporter.nih.gov/exporter'
CORDIS='https://cordis.europa.eu/data/'
TERMS={'NIH':'https://report.nih.gov/faqs','CORDIS':'https://cordis.europa.eu/about/legal-notice','UKRI':'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/'}
csv.field_size_limit(32*1024*1024)
def sha(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def now():return dt.datetime.now(dt.timezone.utc).isoformat()
def clean(v):
    v=str(v or '').strip()
    return '' if v.casefold() in {'nan','null','none','n/a','na'} else v
def key(v):return re.sub(r'[^a-z0-9]+','',v.casefold())
def j(v):return json.dumps(v,ensure_ascii=False,sort_keys=True)
def ident(v):
    v=clean(v)
    return v if re.fullmatch(r'[0-9]+',v) else ''
def read_only(p):return sqlite3.connect(Path(p).resolve().as_uri()+'?mode=ro',uri=True)
def input_rows(paths, residual):
    rows={}; origins=[]; links=set(); snapshots=[]
    # International snapshot first: its year is fiscal for NIH, unlike baseline's start year.
    for path in paths:
        digest=sha(path);snapshots.append(digest)
        with read_only(path) as c:
            for r in c.execute("""select p.id,s.provider,e.name,p.summary,p.reference,p.year,p.discipline,e.url,s.url,s.sha256,s.retrieved,s.license,s.terms
             from projects p join entities e on e.id=p.id join sources s on s.id=p.source_id"""):
                pid,prov,title,summ,ref,year,disc,url,source_url,source_sha,retrieved,license,terms=r
                if pid not in residual:continue
                if prov!=residual[pid]:raise ValueError('provider mismatch '+pid)
                origins.append((pid,digest,source_url,source_sha,retrieved,license,terms))
                old=rows.get(pid)
                if old and old[1]!=prov:raise ValueError('provider conflict '+pid)
                # First snapshot supplies metadata, but a later snapshot can supply existing summary.
                if not old:rows[pid]=(pid,prov,clean(title),clean(summ),clean(ref),clean(year),clean(disc),clean(url),digest)
                elif not old[3] and clean(summ):
                    rows[pid]=(*old[:3],clean(summ),*old[4:8],digest)
            for pid,pred,obj,name,url in c.execute("""select r.subject_id,r.predicate,r.object_id,e.name,e.url from relationships r
             left join entities e on e.id=r.object_id where r.verification='source' and r.predicate in
             ('lead_person','lead_organization','recipient','coordinator','participant_organization','reported_output','subject','subjects','topic','topics','funded_by','administered_by')"""):
                if pid in residual:links.add((pid,pred,obj,clean(name),clean(url),digest))
    if set(rows)!=set(residual):raise ValueError('missing selected IDs: '+str(len(set(residual)-set(rows))))
    return rows,origins,links,snapshots

SCHEMA="""
create table if not exists config (key text primary key,value text);
create table if not exists targets(project_id text primary key,provider text,title text,existing_summary text,reference text,year text,source_label text,project_url text,snapshot_sha256 text);
create table if not exists origins(project_id text,snapshot_sha256 text,source_url text,source_sha256 text,retrieved text,license text,terms text);
create table if not exists existing_links(project_id text,predicate text,object_id text,label text,url text,snapshot_sha256 text,primary key(project_id,predicate,object_id,snapshot_sha256));
create table if not exists resources(resource_id text primary key,provider text,kind text,url text,sha256 text,bytes integer,retrieved_at text,access_mode text,terms_url text,status text,detail text);
create table if not exists evidence(project_id text,field text,value text,scope text,method text,resource_id text,member text,record_key text,primary key(project_id,field,value,resource_id,member,record_key));
create table if not exists publication_links(project_id text,publication_id text,scope text,match_key text,resource_id text,member text,primary key(project_id,publication_id,scope,resource_id,member));
create table if not exists publication_metadata(publication_id text,title text,resource_id text,member text,primary key(publication_id,title,resource_id,member));
create table if not exists grant_core(project_id text,core text,resource_id text,member text,primary key(project_id,core,resource_id,member));
create table if not exists resource_matches(resource_id text,project_id text,primary key(resource_id,project_id));
"""
def setup(db, rows, origins, links, config):
    db.executescript(SCHEMA)
    value=j(config);old=db.execute("select value from config where key='run'").fetchone()
    if old:
        if old[0]!=value:raise ValueError('Resume input/config changed: use a new output directory')
        return
    with db:
        db.execute("insert into config values('run',?)",(value,))
        db.executemany('insert into targets values(?,?,?,?,?,?,?,?,?)',rows.values())
        db.executemany('insert into origins values(?,?,?,?,?,?,?)',origins)
        db.executemany('insert or ignore into existing_links values(?,?,?,?,?,?)',links)
def plan(db,pubs):
    p=[]
    fy=set()
    for url, in db.execute("select distinct source_url from origins join targets using(project_id) where provider='NIH'"):
        m=re.search(r'(?:/download/|KeyId=)(20\d\d)(?:\b|$)',url or '')
        if m:fy.add(int(m.group(1)))
    if db.execute("select count(*) from targets where provider='NIH'").fetchone()[0] and not fy:raise ValueError('NIH fiscal-year provenance missing')
    for y in sorted(fy):
        for kind,path in [('nih_abstract','abstracts'),('nih_project','projects')]:
            p.append((f'{kind}_{y}','NIH',kind,f'{NIH}/{path}/download/{y}'))
    for f,n in [('h2020','h2020'),('horizon','HORIZON')]:
        p.append((f'cordis_{f}','CORDIS','cordis_project',f'{CORDIS}cordis-{n}projects-csv.zip'))
        p.append((f'cordis_{f}_taxonomy','CORDIS','cordis_taxonomy',f'{CORDIS}cordis-{n}projects-csv.zip'))
        p.append((f'cordis_{f}_organizations','CORDIS','cordis_organizations',f'{CORDIS}cordis-{n}projects-csv.zip'))
        p.append((f'cordis_{f}_publications','CORDIS','cordis_publications',f'{CORDIS}cordis-{n}projectPublications-csv.zip'))
    for y in sorted(set(pubs)):
        p.append((f'nih_links_{y}','NIH','nih_links',f'{NIH}/linktables/download/{y}'))
        p.append((f'nih_publications_{y}','NIH','nih_publications',f'{NIH}/publications/download/{y}'))
    # parse all link tables before publication files, because same PMID may be in a different year.
    return sorted(p,key=lambda r: (['nih_abstract','cordis_project','cordis_taxonomy','cordis_organizations','nih_project','nih_links','nih_publications','cordis_publications'].index(r[2]),r[0]))
def acquire(resource,cache,local,network,max_bytes):
    rid,_,kind,url=resource
    if kind in ('cordis_taxonomy','cordis_organizations'):rid=rid.rsplit('_',1)[0]
    supplied=local/(rid+'.zip') if local else None
    if supplied and supplied.exists():
        if supplied.stat().st_size>max_bytes:raise ValueError('supplied archive exceeds budget')
        return supplied,'supplied_unverified',None
    f=cache/(rid+'.zip');meta=cache/(rid+'.json')
    if f.exists() and meta.exists():
        m=json.loads(meta.read_text())
        if f.stat().st_size>max_bytes:raise ValueError('cached archive exceeds budget')
        if m['url']==url and m['sha256']==sha(f):return f,'cached_official_download',m['retrieved_at']
        raise ValueError('cache hash/URL mismatch: move invalid cache aside')
    if not network:return None,'not_requested',None
    part=cache/(rid+'.part')
    for attempt in range(3):
        try:
            req=urllib.request.Request(url,headers={'User-Agent':'ASEH-Metadata-Recovery/0.6 (public research metadata)'})
            with urllib.request.urlopen(req,timeout=90) as resp,part.open('wb') as out:
                host=urllib.parse.urlparse(resp.geturl()).hostname or ''
                # NIH/EC redirects may use third-party object hosting; record final URL but only HTTPS.
                if urllib.parse.urlparse(resp.geturl()).scheme!='https':raise ValueError('non-HTTPS redirect')
                total=0
                while chunk:=resp.read(1024*1024):
                    total+=len(chunk)
                    if total>max_bytes:raise ValueError('archive exceeds download budget')
                    out.write(chunk)
                final=urllib.parse.urlunsplit(urllib.parse.urlsplit(resp.geturl())._replace(query='',fragment=''))
            if not zipfile.is_zipfile(part):raise ValueError('response is not a ZIP archive')
            m={'url':url,'final_url':final,'sha256':sha(part),'retrieved_at':now()}
            os.replace(part,f);tmp=meta.with_suffix('.tmp');tmp.write_text(j(m));os.replace(tmp,meta)
            return f,'official_download',m['retrieved_at']
        except Exception:
            part.unlink(missing_ok=True)
            if attempt==2:raise
            time.sleep(3*(attempt+1))
def table_rows(path,required,preferred=()):
    """Select matching CSV schema, reject ambiguous members; supports BOM and Latin-1."""
    with zipfile.ZipFile(path) as z:
        matches=[]
        for info in z.infolist():
            if not info.filename.lower().endswith('.csv') or info.file_size>8*1024**3:continue
            with z.open(info) as f:
                sample=f.read(65536)
            try:codecs.getincrementaldecoder('utf-8-sig')().decode(sample,final=False);enc='utf-8-sig'
            except UnicodeDecodeError:enc='cp1252'
            # CORDIS semicolon and NIH comma; only use header to choose delimiter.
            head=sample.decode(enc,errors='replace').splitlines()[0] if sample else ''
            for sep in (',',';','\t'):
                hdr=next(csv.reader([head],delimiter=sep),[])
                keys={key(h) for h in hdr}
                if all(any(a in keys for a in group) for group in required):
                    matches.append((info,enc,sep,sum(a in keys for a in preferred)));break
        if not matches:raise ValueError('no CSV member matches required schema '+str(required))
        best=max(r[3] for r in matches);matches=[r for r in matches if r[3]==best]
        if len(matches)!=1:raise ValueError('ambiguous CSV members '+str([r[0].filename for r in matches]))
        info,enc,sep,_=matches[0]
        with z.open(info) as raw,io.TextIOWrapper(raw,encoding=enc,errors='strict',newline='') as f:
            reader=csv.DictReader(f,delimiter=sep)
            for row in reader:
                yield info.filename,{key(k):clean(v) for k,v in row.items() if k is not None}
def get(row,*names):
    return next((row[n] for n in names if row.get(n)), '')
def parse(db,resource,path):
    rid,provider,kind,url=resource
    spec={
     'nih_abstract':([('applicationid',),('abstracttext',)],()),
     'nih_project':([('applicationid',),('coreprojectnum',)],('projecttitle','projectterms','fullprojectnum')),
     'cordis_project':([('id','projectid','projectnumber'),('objective',)],('title','acronym','frameworkprogramme')),
     'cordis_taxonomy':([('projectid',),('euroscivoccode',),('euroscivocpath',)],('euroscivoctitle',)),
     'cordis_organizations':([('projectid',),('organisationid','organizationid'),('role',)],('name','country')),
     'cordis_publications':([('projectid',),('doi','publicationdoi'),('title','publicationtitle')],()),
     'nih_links':([('pmid',),('projectnumber','coreprojectnum')],()),
     'nih_publications':([('pmid',),('pubtitle','title')],()),
    }[kind]
    ids={p[0] for p in db.execute('select project_id from targets where provider=?',(provider,))}
    refs=dict(db.execute('select project_id,reference from targets where provider=?',(provider,)))
    coremap=collections.defaultdict(set)
    if kind=='nih_links':
        for pid,core in db.execute('select project_id,min(core) from grant_core group by project_id having count(distinct core)=1'):
            coremap[core].add(pid)
    pmids={p[0] for p in db.execute('select distinct publication_id from publication_links')} if kind=='nih_publications' else set()
    n=matched=0
    def add(pid,field,value,scope,method,member,rec):
        if value:db.execute('insert or ignore into evidence values(?,?,?,?,?,?,?,?)',(pid,field,value,scope,method,rid,member,rec))
    def match(pid):db.execute('insert or ignore into resource_matches values(?,?)',(rid,pid))
    for member,row in table_rows(path,*spec):
        n+=1
        if kind=='nih_publications':
            pub='pmid:'+ident(get(row,'pmid'));title=get(row,'pubtitle','title')
            if pub in pmids and title:
                db.execute('insert or ignore into publication_metadata values(?,?,?,?)',(pub,title,rid,member));matched+=1
            continue
        if kind=='nih_links':
            core=get(row,'projectnumber','coreprojectnum').upper();pmid=ident(get(row,'pmid'))
            if pmid and core in coremap:
                matched+=1
                for pid in sorted(coremap[core]):
                    match(pid);db.execute('insert or ignore into publication_links values(?,?,?,?,?,?)',(pid,'pmid:'+pmid,'grant_series_not_fiscal_year',core,rid,member))
            continue
        rec=ident(get(row,'projectid','id','projectnumber')) if kind.startswith('cordis_') else ident(get(row,'applicationid'))
        pid=('cordis:' if kind.startswith('cordis_') else 'exporter:')+rec
        if not rec or pid not in ids:continue
        # For NIH project administrative context, reject conflicting full award IDs if supplied by both.
        if kind=='nih_project' and refs[pid] and get(row,'fullprojectnum') and refs[pid].upper()!=get(row,'fullprojectnum').upper():
            continue
        match(pid);matched+=1
        if kind=='nih_abstract':
            add(pid,'abstract',get(row,'abstracttext'),'application','provider_text',member,rec)
        elif kind=='nih_project':
            core=get(row,'coreprojectnum').upper()
            if core:db.execute('insert or ignore into grant_core values(?,?,?,?)',(pid,core,rid,member))
            for field,aliases,method in [
                ('project_terms',('projectterms','prefterms'),'provider_text_mined_terms'),
                ('spending_categories',('nihspendingcats','nihspendingcategories','spendingcategoriesdesc'),'provider_categorization_not_discipline'),
                ('review_panel',('studysectionname',),'administrative_scope'),
                ('pi_ids',('piids','piid','piidsplural'),'provider_reported_identifiers'),
                ('pi_names',('pinames','piname','pinamesplural'),'provider_reported_names_unpaired'),
                ('organization_name',('orgname','organizationname'),'provider_reported_organization'),
            ]:add(pid,field,get(row,*aliases),'application',method,member,rec)
        elif kind=='cordis_taxonomy':
            val={'code':get(row,'euroscivoccode'),'path':get(row,'euroscivocpath'),'title':get(row,'euroscivoctitle')}
            if val['code'] and val['path']:add(pid,'euroscivoc',j(val),'project','provider_taxonomy_validation_unspecified',member,rec)
        elif kind=='cordis_organizations':
            oid=get(row,'organisationid','organizationid');role=get(row,'role')
            if oid and role:add(pid,'organization_role',j({'id':oid,'role':role,'name':get(row,'name'),'country':get(row,'country')}),'project','provider_reported_organization_role',member,rec)
        elif kind=='cordis_publications':
            doi=get(row,'doi','publicationdoi').lower().removeprefix('https://doi.org/').removeprefix('doi:').strip()
            if re.fullmatch(r'10\.\d{4,9}/\S+',doi):
                pub='doi:'+doi;db.execute('insert or ignore into publication_links values(?,?,?,?,?,?)',(pid,pub,'project_reported_output',rec,rid,member))
                title=get(row,'title','publicationtitle')
                if title:db.execute('insert or ignore into publication_metadata values(?,?,?,?)',(pub,title,rid,member))
        else:
            add(pid,'objective',get(row,'objective'),'project','provider_text',member,rec)
            for f,aliases in [('programme',('frameworkprogramme','programme')),('topic',('topics','topic')),('keywords',('keywords',)),('field_of_science',('fieldofscience','euroscivoc')),('taxonomy_human_validated_flag',('humanvalidated',))]:
                add(pid,f,get(row,*aliases),'project','provider_context_not_validated_discipline',member,rec)
    if kind=='cordis_taxonomy':
        # The separate project table carries a provider flag; preserve it, never imply every taxonomy code is human-reviewed.
        for member,row in table_rows(path,[('id',),('objective',)],('title','humanvalidated')):
            rec=ident(get(row,'id'));pid='cordis:'+rec
            if pid in ids:add(pid,'taxonomy_human_validated_flag',get(row,'humanvalidated'),'project','provider_flag_not_independent_validation',member,rec)
    if not n:raise ValueError('CSV contained no data rows')
    return {'rows_scanned':n,'matching_rows':matched,'matched_projects':db.execute('select count(*) from resource_matches where resource_id=?',(rid,)).fetchone()[0]}
def export(db,out,config):
    # Distinct nonempty text values: do not arbitrarily resolve conflicting releases.
    db.execute('drop view if exists coverage')
    db.execute("""create view coverage as with t as (
        select project_id,count(distinct value) as text_variants from evidence e join resources r using(resource_id)
        where e.field in ('abstract','objective') and r.access_mode in ('official_download','cached_official_download') and r.status='complete' group by project_id),
        s as (select project_id,count(distinct value) as supplied_variants from evidence e join resources r using(resource_id)
          where e.field in ('abstract','objective') and r.access_mode='supplied_unverified' and r.status='complete' group by project_id),
        x as (select project_id,count(distinct field) as context_fields from evidence where field not in ('abstract','objective') group by project_id),
        p as (select project_id,count(distinct case when scope='grant_series_not_fiscal_year' then publication_id end) as grant_series_publications,count(distinct case when scope='project_reported_output' then publication_id end) as direct_publications from publication_links group by project_id)
        select targets.project_id,provider,length(existing_summary)>0 as existing_text,coalesce(text_variants,0) as recovered_text_variants,
        coalesce(supplied_variants,0) as supplied_text_variants,coalesce(context_fields,0) as context_fields,coalesce(grant_series_publications,0) as grant_series_publications,coalesce(direct_publications,0) as direct_publications
        from targets left join t using(project_id) left join s using(project_id) left join x using(project_id) left join p using(project_id)""")
    db.commit()
    report={'version':VERSION,'created_at':now(),'input_config':config,'by_provider':{},'resources':[],'limitations':[
      'No labels are promoted. Recovered text is evidence, not disciplinary ground truth.',
      'NIH publication links are grant-series scoped, not attributed to the exact fiscal year; publication metadata availability depends on selected publication years.',
      'Supplied archives are unverified and separately counted. Provider categories and mined terms are not human-verified discipline labels.',
      'Existing UKRI project and direct source links are inventoried only; new UKRI harvesting and independent PI specialization enrichment are deferred.',
      'CORDIS publication links include only records with a valid DOI; source taxonomy codes and any provider validation flags are kept separately.',
      'Publication metadata resource matched-project counts are not applicable; matching_rows counts publication rows.',
      'Do not republish full abstract text until rights/attribution are reviewed; no email addresses collected.']}
    for r in db.execute("""select provider,count(*),sum(existing_text),sum(recovered_text_variants=1 and not existing_text),sum(recovered_text_variants>1),
     sum(supplied_text_variants>0),sum(context_fields>0),sum(grant_series_publications>0),sum(direct_publications>0) from coverage group by provider"""):
        report['by_provider'][r[0]]=dict(zip(['targets','existing_text','new_official_text_unique','conflicting_official_text','supplied_text','context_available','grant_series_publications','direct_publications'],r[1:]))
    report['fields_by_provider']={}
    for provider,field,n in db.execute('select provider,field,count(distinct project_id) from evidence join targets using(project_id) group by provider,field'):
        report['fields_by_provider'].setdefault(provider,{})[field]=n
    db.row_factory=sqlite3.Row
    report['resources']=[dict(r) for r in db.execute('select * from resources order by resource_id')]
    report['checks']={}
    for table in ('evidence','publication_links','grant_core','resource_matches'):
        n=db.execute(f'select count(*) from {table} t left join targets p on p.project_id=t.project_id where p.project_id is null').fetchone()[0]
        report['checks'][table+'_orphan_target']=n
        n=db.execute(f"select count(*) from {table} t left join resources r on r.resource_id=t.resource_id where r.resource_id is null or r.status!='complete'").fetchone()[0]
        report['checks'][table+'_missing_resource']=n
    report['checks']['publication_metadata_missing_resource']=db.execute("select count(*) from publication_metadata t left join resources r on r.resource_id=t.resource_id where r.resource_id is null or r.status!='complete'").fetchone()[0]
    if any(report['checks'].values()):raise RuntimeError('sidecar provenance check failed')
    report['publication_counts']=[dict(r) for r in db.execute('select scope,count(distinct project_id) as projects,count(distinct publication_id) as publications,count(*) as evidence_rows from publication_links group by scope')]
    for name in ('coverage','resources','evidence','publication_links','publication_metadata','grant_core','existing_links','origins'):
        cur=db.execute('select * from '+name)
        cols=[d[0] for d in cur.description]
        # All column types are explicit even for empty exports.
        integer={'bytes','existing_text','recovered_text_variants','supplied_text_variants','context_fields','grant_series_publications','direct_publications'}
        schema=pa.schema([(c,pa.int64() if c in integer else pa.string()) for c in cols])
        with pq.ParquetWriter(out/(name+'.parquet'),schema,compression='zstd') as writer:
            while batch:=cur.fetchmany(4096):writer.write_table(pa.Table.from_pylist([dict(r) for r in batch],schema=schema))
    db.row_factory=None
    (out/'report.json').write_text(json.dumps(report,indent=2)+'\n')
    return report
def run(snapshots,phase2e,out,cache,network=False,local=None,pubs=(),max_gb=3):
    out.mkdir(parents=True,exist_ok=True);cache.mkdir(parents=True,exist_ok=True)
    archive=Path(phase2e)
    with zipfile.ZipFile(archive) as z:
        manifest=json.loads(z.read('manifest.json'));raw=z.read('residual_candidates.parquet');prev=json.loads(z.read('report.json'))
    if hashlib.sha256(raw).hexdigest()!=manifest['files']['residual_candidates.parquet']['sha256']:raise ValueError('Phase 2E manifest mismatch')
    rs=pq.read_table(io.BytesIO(raw),columns=['project_id','provider']).to_pylist();residual={r['project_id']:r['provider'] for r in rs}
    if len(rs)!=len(residual) or len(residual)!=prev['residual_total']:raise ValueError('invalid residual ID set')
    rows,origins,links,hashes=input_rows(snapshots,residual)
    if sorted(hashes)!=sorted(prev['input_sha256']):raise ValueError('snapshot hash mismatch to Phase 2E')
    config={'snapshot_sha256':hashes,'phase2e_sha256':sha(archive),'residual_total':len(residual),'publication_years':sorted(set(pubs))}
    db=sqlite3.connect(out/'enrichment.sqlite')
    try:
        setup(db,rows,origins,links,config)
        bytes_budget=int(max_gb*1024**3)
        for resource in plan(db,pubs):
            rid,provider,kind,url=resource
            if db.execute("select 1 from resources where resource_id=? and status='complete'",(rid,)).fetchone():continue
            try:
                path,access,retrieved=acquire(resource,cache,local,network,bytes_budget)
                if path is None:
                    if db.execute("select 1 from resources where resource_id=? and status='failed'",(rid,)).fetchone():continue
                    with db:db.execute('insert or replace into resources values(?,?,?,?,?,?,?,?,?,?,?)',(rid,provider,kind,url,None,None,None,access,TERMS[provider],'not_requested','No archive supplied; network disabled'))
                    continue
                size=path.stat().st_size;bytes_budget-=size
                with db:
                    db.execute('delete from resource_matches where resource_id=?',(rid,))
                    details=parse(db,resource,path)
                    db.execute('insert or replace into resources values(?,?,?,?,?,?,?,?,?,?,?)',(rid,provider,kind,url,sha(path),size,retrieved,access,TERMS[provider],'complete',j(details)))
                print('Complete',rid,details,flush=True)
            except Exception as e:
                with db:db.execute('insert or replace into resources values(?,?,?,?,?,?,?,?,?,?,?)',(rid,provider,kind,url,None,None,None,'failed',TERMS[provider],'failed',str(e)[:1000]))
                print('FAILED',rid,str(e)[:200],flush=True)
        report=export(db,out,config)
        if db.execute('pragma integrity_check').fetchone()[0]!='ok':raise RuntimeError('sidecar failed integrity check')
        if hashes!=[sha(p) for p in snapshots]:raise RuntimeError('input changed')
    finally:db.close()
    names=['enrichment.sqlite','coverage.parquet','evidence.parquet','resources.parquet','publication_links.parquet','publication_metadata.parquet','grant_core.parquet','existing_links.parquet','origins.parquet','report.json']
    (out/'manifest.json').write_text(json.dumps({'version':VERSION,'files':{n:{'bytes':(out/n).stat().st_size,'sha256':sha(out/n)} for n in names}},indent=2)+'\n')
    print(json.dumps(report['by_provider'],indent=2),flush=True)
    return report
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--snapshot',action='append',required=True,type=Path);p.add_argument('--phase2e',required=True,type=Path);p.add_argument('--out',required=True,type=Path);p.add_argument('--cache',required=True,type=Path);p.add_argument('--network',action='store_true');p.add_argument('--local-archives',type=Path);p.add_argument('--publication-year',action='append',type=int,default=[]);p.add_argument('--max-gb',type=float,default=3)
    a=p.parse_args();run(a.snapshot,a.phase2e,a.out,a.cache,a.network,a.local_archives,a.publication_year,a.max_gb)
