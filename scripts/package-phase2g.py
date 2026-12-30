"""Build the public, non-sensitive Phase 2G classification-only sidecar.
Usage: python scripts/package-phase2g.py RESULTS.zip PHASE2D.zip public/classification/v2cd public/classification/v2g
"""
import argparse
from collections import Counter
import gzip
import hashlib
import io
import json
from pathlib import Path
import zipfile
import pyarrow.parquet as pq

def digest(b):
    return hashlib.sha256(b).hexdigest()

def dump(x):
    return json.dumps(x, ensure_ascii=False, separators=(',', ':')).encode()

def main():
    p = argparse.ArgumentParser()
    p.add_argument('results', type=Path)
    p.add_argument('phase2d', type=Path)
    p.add_argument('prior', type=Path)
    p.add_argument('out', type=Path)
    a = p.parse_args()
    with zipfile.ZipFile(a.results) as z:
        m = json.loads(z.read('manifest.json'))
        for name, f in m['files'].items():
            data = z.read(name)
            assert len(data) == f['bytes'] and digest(data) == f['sha256'], name
        report = json.loads(z.read('report.json'))
        rows = pq.read_table(io.BytesIO(z.read('reclassification.parquet'))).to_pylist()
    assert m['version'] == 'ASEH-Phase2G-0.7.0'
    prior_raw = (a.prior / 'manifest.json').read_bytes()
    prior = json.loads(prior_raw)
    assert digest(a.phase2d.read_bytes()) == report['source_sha256']['phase2d']
    with zipfile.ZipFile(a.phase2d) as z:
        assert digest(z.read('multidisciplinary.parquet')) == prior['sourceParquetSha256']['phase2d']
    assert report['source_sha256']['baseline'] in prior['inputSqliteSha256']
    domains = prior['domains']
    residual, all_ids = set(), set()
    for f in prior['files']:
        data = (a.prior / f['path']).read_bytes()
        assert digest(data) == f['sha256']
        raw = gzip.decompress(data)
        assert digest(raw) == f['decodedSha256']
        for r in json.loads(raw):
            assert r[0] not in all_ids
            all_ids.add(r[0])
            if not (r[3] < 3 or r[4] >= 60000 or r[8] == 1):
                residual.add(r[0])
    assert len(all_ids) == 404583 and len(rows) == len(residual) == 74700
    assert {r['project_id'] for r in rows} == residual
    counts = Counter()
    packed = []
    statuses = {'abstained': 0, 'source_taxonomy_crosswalk': 1, 'provisional_evidence_candidate': 2}
    for r in sorted(rows, key=lambda r: r['project_id']):
        pid, status = r['project_id'], statuses[r['classification_status']]
        assert {'exporter':'NIH','gtr':'UKRI','cordis':'CORDIS'}[pid.split(':', 1)[0]] == r['provider']
        primary = domains.index(r['primary_domain']) if status else -1
        secondary = r['source_domains'] if status == 1 else r['candidate_secondary_domains'] if status == 2 else []
        if status == 1:
            assert r['primary_domain'] in secondary and not r['model_scores']
        mask = sum(1 << domains.index(x) for x in set(secondary) if x != r['primary_domain'])
        flag = {'unknown': 0, 'false': 1, 'true': 2}[r['provider_validation_flag']] if status == 1 else 0
        tie = int(bool(r['source_primary_tie'])) if status == 1 else 0
        assert not tie or mask
        packed.append([pid, status, primary, mask, flag, tie])
        counts[status] += 1
    assert counts == {0: 22779, 1: 7983, 2: 43938}
    a.out.mkdir(parents=True, exist_ok=True)
    files = []
    for i in range(0, len(packed), 5000):
        part = packed[i:i+5000]
        raw = dump(part)
        data = gzip.compress(raw, compresslevel=9, mtime=0)
        name = f'part-{i//5000:02}.json.gz'
        (a.out / name).write_bytes(data)
        files.append(dict(path=name, count=len(part), bytes=len(data), sha256=digest(data),
                          decodedBytes=len(raw), decodedSha256=digest(raw)))
    manifest = dict(version=m['version'], records=len(packed), domains=domains,
                    priorManifestSha256=digest(prior_raw), sourceParquetSha256=m['files']['reclassification.parquet']['sha256'],
                    coverage=dict(conservative=50912, balanced=211610, exploratory=381804),
                    counts=dict(abstained=counts[0], sourceTaxonomy=counts[1], provisional=counts[2]),
                    files=files)
    raw = dump(manifest)+b'\n'
    (a.out/'manifest.json').write_bytes(raw)
    print('Manifest SHA256:', digest(raw), 'Bytes:', sum(f['bytes'] for f in files), 'Counts:', counts)

if __name__ == '__main__':
    main()
