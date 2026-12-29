#!/usr/bin/env python3
"""Export all expansion projects as bounded deterministic, gzip JSON batches.

The baseline web bundle stays intact. The source SQLite remains private/local.
Usage: python scripts/export_expansion.py --archive path/to/ASEH_International_Expansion_PARTIAL.zip
"""
import argparse, collections, gzip, hashlib, json, pathlib, sqlite3, tempfile, zipfile
from itertools import groupby

ROOT = pathlib.Path(__file__).resolve().parents[1]

def export(archive, output):
    output.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(archive) as z, tempfile.TemporaryDirectory() as tmp:
        coverage = json.loads(z.read('coverage.json'))
        db = pathlib.Path(z.extract('aseh.sqlite', tmp))
        with db.open('rb') as f:
            assert hashlib.file_digest(f, 'sha256').hexdigest() == coverage['sqlite_sha256']
        c = sqlite3.connect(f'file:{db}?mode=ro', uri=True)
        c.row_factory = sqlite3.Row
        assert c.execute('pragma integrity_check').fetchone()[0] == 'ok'
        source_rows = [dict(row) for row in c.execute('select * from sources order by id')]
        assert {s['provider'] for s in source_rows} == {'NIH', 'CORDIS'}
        refs = collections.defaultdict(lambda: {'funders': [], 'orgs': []})
        for row in c.execute('''select r.subject_id, r.predicate, e.id, e.name, e.url,e.kind
          from relationships r join entities e on e.id=r.object_id
          join projects p on p.id=r.subject_id order by r.subject_id, r.predicate,e.id'''):
            key = 'funders' if row['kind']=='funder' else 'orgs' if row['kind']=='organization' else None
            if key:
                refs[row['subject_id']][key].append(dict(id=row['id'], name=row['name'], url=row['url'], relation=row['predicate']))
        entries=[]; overview=[]; counts=collections.Counter()
        def write_batch(id, label, rows, overview_flag=False):
            payload=json.dumps(rows,ensure_ascii=False,separators=(',',':')).encode()
            data=gzip.compress(payload,compresslevel=9,mtime=0)
            path=f'{id}.json.gz'; (output/path).write_bytes(data)
            entries.append(dict(id=id,label=label,path=path,count=len(rows),bytes=len(data),sha256=hashlib.sha256(data).hexdigest(),overview=overview_flag,decodedBytes=len(payload),decodedSha256=hashlib.sha256(payload).hexdigest()))
        query='''select p.*,e.name,e.url,s.provider from projects p join entities e on e.id=p.id
                  join sources s on s.id=p.source_id order by s.provider, p.year, p.id'''
        for (provider,year), group in groupby(c.execute(query),lambda r:(r['provider'],r['year'])):
            rows=[]
            for p in group:
                # NIH study sections and CORDIS call codes are not discipline labels.
                associations=refs.pop(p['id'],{'funders':[],'orgs':[]})
                # Deduplicate organization IDs that have both participant and coordinator roles,
                # retaining both role predicates.
                orgs={}
                for o in associations['orgs']:
                    if o['id'] in orgs: orgs[o['id']]['relation'] += '; '+o['relation']
                    else: orgs[o['id']]=o
                rows.append(dict(id=p['id'],title=p['name'],provider=provider,reference=p['reference'],url=p['url'],
                    discipline='Unclassified',sourceCategory=p['discipline'],sourceId=p['source_id'],measure=p['measure'],
                    status=p['lifecycle'] or p['status'],year=year,start=p['start_date'],end=p['end_date'],amount=p['value_amount'],
                    currency=p['currency'],funders=associations['funders'],orgs=list(orgs.values()),people=[],topics=[]))
            counts[provider]+=len(rows)
            # Hash-select an overview across every year, with total of ~5k records.
            n=max(1,round(5000*len(rows)/coverage['counts']['project']))
            overview.extend(sorted(rows,key=lambda p:hashlib.sha256(p['id'].encode()).digest())[:n])
            for i in range(0,len(rows),4000):
                page=i//4000+1
                write_batch(f'{provider.lower()}-{year or "unknown"}-{page:02}',f'{provider} · {year or "year unknown"} · part {page}',rows[i:i+4000])
        assert sum(counts.values())==coverage['counts']['project'] and not refs
        write_batch('overview','International overview (sample)',overview,True)
        manifest=dict(version='0.3.0-expansion-partial',retrievedAt=coverage['retrieved_at'],complete=False,counts=coverage['counts'],
            projectsByProvider=dict(counts),linksByType=coverage['links_by_type'],failures=coverage['failures'],sourceSha256=coverage['sqlite_sha256'],
            sources=source_rows,batches=entries)
        (output/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
        print('Exported',sum(counts.values()),'project records in',len(entries)-1,'batches; overview',len(overview))
        print('Compressed MB',sum(e['bytes'] for e in entries)/1e6)
        c.close()

if __name__=='__main__':
    p=argparse.ArgumentParser(); p.add_argument('--archive',required=True); p.add_argument('--output',type=pathlib.Path,default=ROOT/'public/expansion'); a=p.parse_args(); export(a.archive,a.output)
