# ASEH Phase 2H — Evidence-Grounded Scientific Universe Integration

Phase 2G CPU results are distributed as a precomputed, hashed, classification-only sidecar at `public/classification/v2g/`. No new harvesting, hosted model, inference API, or database mutation is needed. The original project IDs, source labels, source relationships, financial values and existing C/D classifications remain unchanged.

| Mode | Previous C/D | Integrated C/D/G | Residual |
| --- | ---: | ---: | ---: |
| Conservative | 50,912 | 50,912 (12.6%) | 353,671 |
| Balanced | 203,627 | 211,610 (52.3%) | 192,973 |
| Exploratory | 329,883 | 381,804 (94.4%) | 22,779 |

Counts apply to the 404,583-project snapshot and count explicit sidecar decisions, not all possible provider labels or current rendered nodes. The coverage slider and layer filters may yield different loaded/visible counts. Existing stored mode and graph presentation settings are preserved; select Exploratory to see the broadest coverage. Subdued / Show all / Hide projects remains presentation-only.

- Balanced adds 7,983 CORDIS EuroSciVoc crosswalks, including 4,973 multidiscipline rows and 2,034 primary ties. The provider validation flag (514 true, scope unspecified) is not independent expert verification. Source taxonomy can be text-mined. Tied primary labels are deterministic display choices.
- Exploratory adds 43,938 provisional evidence candidates (+370 additional multidiscipline candidates). UKRI/CORDIS: agreement with held-out source labels, not independently adjudicated accuracy. NIH transfer has no independent discipline labels; proxy gates and category corroboration are not clinical or scientific expert validation.
- 22,779 abstentions stay unresolved. No division of funding by secondary domain or probability of funding inferred. Phase 2G display shares are equal normalized visual weights only, never model margins or dollar shares.
- Existing classification provenance machinery distinguishes provider taxonomy (source-reported mapping) and provisional evidence candidates. Details explicitly identify Phase 2G, source validation flag/tie and evidence type. Source relationships remain solid observed links even when endpoints have inferred labels; provisional discipline bridges are dashed. Project text search and graph both consume the mode-specific derived view.
- A manifest pin, decoded/compressed SHA-256, strict row validation, and exact comparison with all prior residual IDs gate activation. If the Phase 2G load fails, Phase 2C/D remains active with an explicit fallback indicator and Retry. Existing Phase 2B fallback remains.
- Public release includes IDs, classification status, domain codes, secondary-domain bitmask, provider flag and tie only. Private evidence, abstracts, publication identifiers, people, and model margins are not released.

## Reproduce
`python scripts/package-phase2g.py ASEH_Phase2G_Classification_Results.zip ASEH_Phase2D_CPU_Classification_Results.zip public/classification/v2cd public/classification/v2g` (PyArrow needed for packaging only).
The loader pins the exact resulting manifest; repackage and update the pin only after reviewing new results.
Run `node tests/phase2g.test.mjs`, `node tests/phase2cd.test.mjs`, and `node tests/graph-presentation.test.mjs` with Node 24.
The Phase 2H local test exhaustively checks 404,583 IDs and all modes plus provider mismatch, exact residual join, secondary provenance, abstention, and source immutability.
