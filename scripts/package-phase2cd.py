"""Convert the exact CPU Phase 2C/D result ZIPs into versioned gzip web shards."""
import argparse, collections, gzip, hashlib, json, zipfile
from pathlib import Path
import pyarrow.parquet as pq
def digest(b): return hashlib.sha256(b).hexdigest()
def read(path, member):
    with zipfile.ZipFile(path) as z:
        m=json.loads(z.read('manifest.json'))
        b=z.read(member)
        assert digest(b)==m['files'][member]['sha256']
        import io
        return m,pq.read_table(io.BytesIO(b)).to_pylist(),json.loads(z.read('classification_report.json'))
def dump(x): return json.dumps(x,ensure_ascii=False,separators=(',',':')).encode()
def main():
    p=argparse.ArgumentParser();p.add_argument('phase2c');p.add_argument('phase2d');p.add_argument('out',type=Path);a=p.parse_args()
    mc,c,rc=read(a.phase2c,'classification.parquet');md,d,rd=read(a.phase2d,'multidisciplinary.parquet')
    assert rd['phase2c_sha256']==mc['files']['classification.parquet']['sha256']
    assert sorted(mc['inputs'].values())==sorted(rd['input_sha256'].values())
    lookup={r['project_id']:r for r in d}
    assert len(c)==len(d)==len(lookup)==len({r['project_id'] for r in c})==404583
    assert set(lookup)=={r['project_id'] for r in c}
    domains=['Arts & Humanities','Social & Policy','Life & Health','Agri & Ecology','Climate & Earth','Computing & Math','Engineering & Energy','Physics & Space','Chemistry & Materials']
    fines=sorted({f for r in c for f in (r['subdiscipline'],r['proposed_subdiscipline']) if f} | {f for r in d for f in r['observed_subdisciplines']})
    safe={'provider_crosswalk':0,'source_relationship_crosswalk':1,'inferred':2}
    def ix(v,ls): return ls.index(v) if v is not None else -1
    # Integer quantization exactly matches source's five-decimal scores.
    def score(v): return round(v*100000) if v is not None else -1
    counts=collections.Counter(); rows=[]
    for r in sorted(c,key=lambda r:r['project_id']):
        q=lookup[r['project_id']]
        assert q['provider']==r['provider'] and q['phase2c_classification_status']==r['classification_status'] and q['phase2c_domain']==r['domain']
        s=safe.get(r['classification_status'],3 if r['provider']!='UKRI' else 4)
        sc=score(r['domain_confidence']); con=s<3
        bal=con or sc>=70000; exp=con or sc>=60000
        dom=r['domain'] if con else (r['proposed_domain'] or r['domain'])
        fine=r['subdiscipline'] or r['proposed_subdiscipline']
        obs=sum(1<<domains.index(x) for x in set(q['observed_domains']))
        candidates=[[domains.index(x['domain']),score(x['score'])] for x in q['inferred_domain_candidates'] if x['score']>=.6]
        fill=bool(q['phase2d_candidate_fill'])
        assert not fill or (not exp and candidates)
        counts.update({'conservative':int(con),'balanced':int(bal),'phase2cExploratory':int(exp),'exploratory':int(exp or fill),'newFill':int(fill)})
        # No title, summary, or personal data. D candidates remain separate from observed domains.
        rows.append([r['project_id'],ix(dom,domains),ix(fine,fines),s,sc,score(r['subdiscipline_confidence']),int(bool(r['subdiscipline'])),obs,int(fill),candidates])
    assert dict(counts)=={'conservative':50912,'balanced':203627,'phase2cExploratory':272517,'exploratory':329883,'newFill':57366}
    a.out.mkdir(parents=True,exist_ok=True);files=[]
    for i in range(0,len(rows),20000):
        part=rows[i:i+20000]; raw=dump(part); zipped=gzip.compress(raw,compresslevel=9,mtime=0);name=f'part-{i//20000:02}.json.gz';(a.out/name).write_bytes(zipped)
        files.append(dict(path=name,count=len(part),bytes=len(zipped),sha256=digest(zipped),decodedBytes=len(raw),decodedSha256=digest(raw)))
    manifest=dict(version=md['version'],phase2cVersion=mc['version'],inputSqliteSha256=sorted(mc['inputs'].values()),records=len(rows),domains=domains,subdisciplines=fines,coverage=dict(counts),files=files,sourceParquetSha256={'phase2c':mc['files']['classification.parquet']['sha256'],'phase2d':md['files']['multidisciplinary.parquet']['sha256']},validation='Mapped UKRI provider/tag agreement only; cross-provider transfer and Phase 2D candidate fills provisional; expert review pending.')
    (a.out/'manifest.json').write_bytes(dump(manifest)+b'\n')
    print(manifest['coverage'],sum(x['bytes'] for x in files),len(files),max(x['bytes'] for x in files))
if __name__=='__main__': main()
