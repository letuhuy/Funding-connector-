# ASEH Phase 2B classification layer

Derived from the 2026-12-29 combined baseline + international expansion classification run (404,583 unique projects after retaining the baseline copy of 200 duplicate IDs).

The app serves a compact static sidecar with 200,518 eligible exact project IDs across 34 gzip shards (2,405,518 compressed bytes). The manifest carries the input SQLite SHA-256 fingerprints, per-shard checksums and label dictionaries. No project, relationship, provider discipline, source category, funding value, or original archive is overwritten. Projects not represented in the sidecar retain any recognizable observed labels; automatic title-only keyword fallback is not used for project classification while Phase 2B is active. Other entity types continue using their existing classifications. If the static sidecar fails to load, the original view remains available with an explicit warning and retry.

## Modes
- Conservative (default): provider/relationship crosswalks plus validation-supported accepted predictions. 45,267 Sidecar assignments across the full input, including 32,451 metadata crosswalks and 12,816 supported model assignments.
- Balanced: conservative plus candidates with mapped-label score >= .70. 162,864 sidecar assignments across the full input, including provisional cross-provider predictions.
- Exploratory: conservative plus candidates with score >= .60. 200,518 sidecar assignments.
- These counts include existing mapped disciplines and candidates from unmapped provider categories; they are not numbers of previously unclassified projects or necessarily loaded/rendered records. The control displays the current loaded-project count. International generalization is unvalidated and clearly distinguished even for high scores.

Scores are agreement estimates calibrated against mapped provider labels, not scientific truth or grant probability. Preserve the source label and code in the inspector. Fine labels are only shown when accepted or meeting the selected exploratory threshold; nonaccepted fine labels are marked candidates. The original nine Phase 2B domain names are retained; the existing visual taxonomy now includes Chemistry & Materials, and Life & Health maps to the broad Life & Health cluster or Medicine & Health when its fine label is medical.

Search adds only the currently active derived labels to the keyword index and linked-project evidence. The pre-existing optional on-device semantic search indexes original project text (no new paid AI). Classification settings persist locally.

## Validation
Run Node 24: `node --test tests/phase2b.test.mjs`. The test verifies the actual shipped gzip data and hashes, threshold monotonicity, provisional labels, immutable provider data, updated search fields and graph classification. `npm run lint` and `npm run build` also pass with dependencies installed using npm legacy-peer-deps (existing Vite/esbuild peer conflict); deployment uses the repository's existing Bun workflow. No dependency changes were made.
