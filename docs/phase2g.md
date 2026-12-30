# ASEH Phase 2G — Evidence-Grounded Multidisciplinary Reclassification
Version 0.7.0. Exact Phase 2D residual cohort only (74,700 IDs). Inputs: the
Phase 2D CPU classification results ZIP, the Phase 2F private evidence ZIP,
the exact UKRI-containing baseline SQLite, and either Phase 2F's local
checkpoint SQLite or the exact international SQLite. No paid APIs or data
harvesting. No source edits or live classification publication.

## Method
- EuroSciVoc paths map to existing ASEH broad domains via explicit parent
  rules; unmapped paths remain visible. Preserve every mapped domain and
  full code/path. Primary is based on distinct mapped-path counts, with
  deterministic ties flagged. Provider taxonomy may be text-generated;
  only exact Boolean validation flags retained, and flag scope is unspecified.
- NIH RCDC categories and mined project terms are explicit mapped context,
  not observed disciplines or independent labels. RCDC coverage is limited
  to a curated exact-category crosswalk; ambiguous funding categories omitted.
- UKRI source-tag anchors (excluding residual targets) and CORDIS taxonomy
  anchors train nine one-vs-rest LinearSVC models with word/character TF-IDF.
  Normalized-title groups are deduplicated and assigned jointly across
  providers; conflicting same-provider groups excluded. Fixed train,
  calibration and test split. Separate provider/class calibration thresholds
  require at least 25 emitted labels and a Wilson lower agreement bound >=.75
  on calibration; test agreement, recall, macro F1 and per-domain coverage
  are reported. Source tag absence is a proxy negative, not verified absence.
  Title-only and combined text evaluated on the same text-bearing test cohort.
- NIH has no independent labelled holdout; model requires both proxy
  thresholds and exact RCDC category agreement. Results are provisional, not
  probabilities. Administrative title hints block model promotion only.
- Publications: deduplicate exact provider publication IDs; select up to four
  available unconflicted titles using stable SHA ranking; at least two
  title-model votes required for corroboration. Not a validated publication
  classifier. NIH links are grant-series scope, not fiscal-year application
  attribution. Context and text may be correlated, not independent evidence.
- Source taxonomy records have no inferred primary override or additional
  predicted secondaries (source anchor rows may be used for training).
  Source primary ties are not measured research importance. Other secondary
  candidates require corroboration; no model-induced source labels.
- CPU default. Optional GPU scientific transformer route uses mean-pooled
  SciBERT embeddings and the same OVR calibration logic. Records resolved
  model revision; publication title inference skipped for this optional route.
  GPU route not locally run. No claim of independent expert accuracy.

## Run
```bash
python phase2g.py --baseline baseline.sqlite --international international.sqlite \
  --phase2d ASEH_Phase2D_CPU_Classification_Results.zip \
  --phase2f ASEH_Phase2F_Private_Evidence.zip --out phase2g-results
```
Or replace --international with --evidence-db pointing to the Phase 2F
checkpoint SQLite (with its verified manifest). Dependencies: NumPy, SciPy,
scikit-learn, PyArrow. For GPU, additionally torch, transformers, huggingface_hub;
add --model allenai/scibert_scivocab_uncased. Use a new output directory.

Outputs: reclassification.parquet (one exact residual ID per row),
report.json, crosswalk.json, review.csv, manifest.json. Primary source/model
status, taxonomy paths, raw model margins (not probabilities), source context
and candidate secondary domains are separate. No raw abstracts, PI names or
contact fields in outputs. Review IDs at original provider sources. No
existing labels overwritten. Source taxonomy offers a possible source-only
integration; model candidates require explicit review or exploratory display.
