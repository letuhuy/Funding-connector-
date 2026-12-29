#!/usr/bin/env python3
"""Verify all static shards (no network required)."""
import collections,gzip,hashlib,json,pathlib
p=pathlib.Path(__file__).resolve().parents[1]/'public'/'expansion'
m=json.loads((p/'manifest.json').read_text()); ids=set(); counts=collections.Counter(); overview=set(); orgs=set(); funders=set()
for b in m['batches']:
    data=(p/b['path']).read_bytes()
    assert len(data)==b['bytes'] and hashlib.sha256(data).hexdigest()==b['sha256']
    decoded=gzip.decompress(data)
    assert len(decoded)==b['decodedBytes'] and hashlib.sha256(decoded).hexdigest()==b['decodedSha256']
    rows=json.loads(decoded); assert len(rows)==b['count']
    if b['overview']:
        overview={r['id'] for r in rows}
        assert len(overview)==len(rows)
        continue
    for r in rows:
        assert r['id'] not in ids and r['title'] and r['sourceId'] and r['measure']
        assert r['discipline']=='Unclassified'
        assert not r['people']
        assert all(f['relation'] in ('funded_by','administered_by') for f in r['funders'])
        assert (r['amount'] is None)==(r['currency'] is None)
        ids.add(r['id']); counts[r['provider']]+=1
        orgs.update(o['id'] for o in r['orgs']); funders.update(f['id'] for f in r['funders'])
assert len(ids)==m['counts']['project'] and dict(counts)==m['projectsByProvider']
assert overview<=ids
print('Verified',len(ids),'unique expansion projects;',dict(counts),'overview',len(overview),'linked organizations',len(orgs),'agencies',len(funders))
