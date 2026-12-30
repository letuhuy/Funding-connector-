# ASEH Phase 2F — Scientific Metadata Recovery and Evidence Enrichment

Version 0.6.0 targets the exact Phase 2E residual set (74,700 projects) from the
two immutable ASEH SQLite snapshots. It does not change the snapshots or
promote any new classifications.

## Run
CPU only. Dependencies: Python 3.11+ and PyArrow. Use the standalone notebook
in Kaggle, or invoke:
```sh
python phase2f.py --snapshot international.sqlite --snapshot baseline.sqlite \
  --phase2e ASEH_Phase2E_Residual_Classification_Results.zip \
  --out enrichment --cache cache --network \
  --publication-year 2023 --publication-year 2024 --publication-year 2025 --publication-year 2026
```
Input SHA-256 values are checked against the Phase 2E report; the input order
must be international then baseline, or a new output directory must be used
for a changed configuration. Rerunning on the same output and config resumes
completed resources, with failed resources retried when network is enabled.
Omit --network for a cache-only run, or supply named ZIPs with --local-archives
(unverified supplied archives are counted separately). Cache integrity is
checked by ZIP SHA-256; source fetch is streamed, limited by the configured
per-invocation archive budget, and transactional per resource.
Cached archives may be used by multiple resource passes; do not sum their
sizes without deduplicating by SHA-256.

## Evidence scope
NIH: exact APPLICATION_ID for abstract and grant metadata; full award number
conflicts are rejected; grant-series publication attribution uses the explicit
CORE_PROJECT_NUM from the project file and the publication link-table
PROJECT_NUMBER. This does NOT establish attribution to a particular annual
application, PI authorship, or verified PI specialization. NIH project terms
are text-mined by NIH, and spending categories and study sections are not
expert-verified discipline labels.
CORDIS: exact numeric project ID for project objective, programme and topics;
EuroSciVoc code, path and title, with any provider validation flag stored
separately; consortium organization identifiers and roles; publication
associations with DOI only. Provider labels are not independently validated.
UKRI: existing text and source relationships are inventoried, not reharvested.
Cleaned placeholder summaries such as 'NA' count as missing.
No new scientist identity resolution, guessed grants, or synthetic labels.

## Outputs
The local working sidecar is enrichment.sqlite (resume checkpoint).
Compact Parquet sidecar: coverage, evidence, resources, grant_core,
publication_links, publication_metadata, existing_links, origins.
Join project records by exact project_id. Join evidence to resources by
resource_id; grant_core traces the explicit core identifiers used in NIH
publication associations. Existing links and origins preserve snapshot hashes.
Check report.json for actual resources, coverage and failures. The manifest
contains SHA-256 and byte lengths. Do not infer a missing publication from
a failed or unrequested year. Published association counts are distinct by
project and publication, not raw evidence-row counts.

## Terms and distribution
NIH ExPORTER documentation: https://report.nih.gov/faqs and
https://www.report.nih.gov/exporter-data-dictionary
CORDIS: https://cordis.europa.eu/projects and https://cordis.europa.eu/about/legal-notice
UKRI OGL terms are retained from source snapshots.
The raw text and investigator identifiers are intended for private analysis;
do not publish full abstracts or redistribute raw source archives without
reviewing source rights. No contact emails or paid API calls.

No Phase 2F evidence is automatically deployed as a discipline label in
Analogue Commons. A subsequent classification stage must evaluate recovered
evidence with provider-specific validation and abstention.
