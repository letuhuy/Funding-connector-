# ASEH international expansion (partial) — 2026-12-28 UTC

This browser-oriented export derives from ASEH v0.3.0 international expansion, with
NIH ExPORTER FY2023–2025 and EU CORDIS Horizon 2020 / Horizon Europe records.
The supplied archive passed SQLite integrity and foreign-ID checks; NSF 2023–2025 failed.
It contains 304,578 project records, 77,244 linked organization IDs, 41 agency/funder IDs,
and 879,878 source relationships. It contains no new opportunities, scientists, publications,
or abstracts. NIH records are annual award records, not necessarily distinct research projects.
CORDIS amounts are maximum EC contributions; NIH amounts are fiscal-year costs. Amounts
must not be added across currencies or measures. Review sections and call codes are retained
as source categories, not scientific disciplines. Any discipline inferred from titles is
not a provider-supplied observation. NIH administrators are not assumed to be funders.

The existing 2026-12-23 app dataset is retained. The default international overview is a
deterministic hash-based sample of 5,000 rows across provider/year strata, not an exhaustive
display or funding estimate. The dataset selector loads any of the 91 full batches, each
with up to 4,000 records, alongside the existing 6,728-project display subset and 1,172
opportunities. Matching exact project IDs are merged; no fuzzy cross-provider identity
matching. Search and saved-entity lookups operate on the loaded batch plus the baseline
display subset, not the entire expansion simultaneously. To revisit an expansion project,
select its original batch. The full older SQLite snapshot is not included in this export.

Manifest: source URLs, licenses/terms where stated, source hashes, batch SHA-256 and size,
coverage and failures. Metadata only; no raw SQLite or caches are public. Other rights
remain with their owners. EU-owned CORDIS metadata © European Union, CC BY 4.0 where
applicable; https://cordis.europa.eu/about/legal. NIH ExPORTER records:
https://reporter.nih.gov/exporter; consult the NIH data access policy linked in the manifest.
No endorsement is implied. Existing snapshot attribution is unchanged.

Regenerate with:
`python scripts/export_expansion.py --archive path/to/ASEH_International_Expansion_PARTIAL.zip`

Validate with:
`python scripts/verify_expansion.py` and `node --experimental-strip-types scripts/test-loader.mjs`
