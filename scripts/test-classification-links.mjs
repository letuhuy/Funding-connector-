import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith('.') && !specifier.endsWith('.ts')) return next(specifier + '.ts', context);
      throw error;
    }
  },
});

const { loadAsehDataset } = await import('../src/data/asehLoader.ts');
const { buildUniverseLayout, buildPublicationObservedEdges } = await import('../src/data/universeLayout.ts');
const {
  aggregateEntityDisciplineProfile,
  validateClassificationSidecar,
  probeClassificationSidecars,
  selectStratifiedIndices,
} = await import('../src/data/classificationEngine.ts');
const { DISCIPLINE_BY_ID, getHighContrastEdgeColor } = await import('../src/data/disciplines.ts');

globalThis.fetch = async (url) => {
  if (!url.startsWith('./')) throw Error('Unexpected external request: ' + url);
  try {
    return new Response(await readFile(new URL('../public/' + url.slice(2), import.meta.url)));
  } catch {
    return new Response(null, { status: 404 });
  }
};

// 1. Honest sidecar probe (no Phase 2C/2D files exist in baseline repo)
const status = await probeClassificationSidecars('./classification/');
assert.equal(status.activeEngine, 'phase2b');
assert.equal(status.phase2cStatus, 'not_supplied');
assert.equal(status.phase2dStatus, 'not_supplied');

// 2. Sidecar validation rejects malformed payloads & accepts valid Phase 2C schema
assert.equal(validateClassificationSidecar(null), null);
assert.equal(validateClassificationSidecar({ phase: 'phase2b', version: 'x', records: {} }), null);
assert.equal(
  validateClassificationSidecar({
    phase: 'phase2c',
    version: '2c.0',
    records: { p1: { primaryId: 'invalid_disc', provenance: 'ai-inferred' } },
  }),
  null
);
const valid2c = validateClassificationSidecar({
  phase: 'phase2c',
  version: '2c.1-test',
  records: {
    p1: {
      primaryId: 'life_sciences',
      provenance: 'source-reported',
      secondaryIds: [{ id: 'social_policy', weight: 0.35, provenance: 'provisional' }],
    },
  },
});
assert.ok(valid2c && valid2c.phase === 'phase2c' && valid2c.records.p1.primaryId === 'life_sciences');

// 3. Proportional entity profile aggregation (10 biology + 5 anthropology + 5 genetics, no double-counting)
const projectCls = new Map();
const bioIds = Array.from({ length: 10 }, (_, i) => `bio-${i}`);
const anthroIds = Array.from({ length: 5 }, (_, i) => `anthro-${i}`);
const genIds = Array.from({ length: 5 }, (_, i) => `gen-${i}`);
const mkCls = (id, prov = 'source-reported') => ({
  primaryId: id,
  primaryColor: DISCIPLINE_BY_ID.get(id).color,
  subShade: DISCIPLINE_BY_ID.get(id).color,
  basis: prov === 'source-reported' ? 'observed' : 'inferred',
  provenance: prov,
  engine: 'phase2b',
  mix: [{ id, label: DISCIPLINE_BY_ID.get(id).shortLabel, color: DISCIPLINE_BY_ID.get(id).color, weight: 1, basis: prov === 'source-reported' ? 'observed' : 'inferred', provenance: prov }],
  isMultidisciplinary: false,
});
bioIds.forEach((id) => projectCls.set(id, mkCls('life_sciences')));
anthroIds.forEach((id) => projectCls.set(id, mkCls('social_policy', 'ai-inferred')));
genIds.forEach((id) => projectCls.set(id, mkCls('life_sciences')));

// Intentionally duplicate bio-0 to verify NO double-counting
const profile = aggregateEntityDisciplineProfile(
  'sci-test',
  [...bioIds, 'bio-0', ...anthroIds, ...genIds],
  projectCls,
  [],
  'Test Researcher',
  'phase2b_inferred',
  true
);
assert.equal(profile.connectedProjectCount, 20, 'Duplicate project IDs must not double-count');
assert.equal(profile.sourceReportedCount, 15);
assert.equal(profile.inferredOrProvisionalCount, 5);
const lifeShare = profile.classification.mix.find((m) => m.id === 'life_sciences');
const socShare = profile.classification.mix.find((m) => m.id === 'social_policy');
assert.ok(lifeShare && Math.abs(lifeShare.weight - 0.75) < 1e-6, '15/20 life sciences');
assert.ok(socShare && Math.abs(socShare.weight - 0.25) < 1e-6, '5/20 social policy');
assert.match(profile.profileNote, /not a verified professional title/i);

// 4. Stratified sampling guarantees representation of small disciplines & priority links
const strataItems = [
  ...Array.from({ length: 100 }, (_, i) => ({
    key: `big-${i}`,
    disciplineId: 'life_sciences',
    relationType: 'funder_project',
    funderId: 'NIH',
    classificationStatus: 'source-reported',
    priority: i === 50,
  })),
  {
    key: 'tiny-0',
    disciplineId: 'arts_humanities',
    relationType: 'funder_project',
    funderId: 'NEH',
    classificationStatus: 'source-reported',
    priority: false,
  },
  {
    key: 'rare-0',
    disciplineId: 'math_computing',
    relationType: 'scientist_project',
    funderId: 'NSF',
    classificationStatus: 'ai-inferred',
    priority: false,
  },
];
const picked = selectStratifiedIndices(strataItems, 12, (x) => x);
assert.equal(picked.length, 12);
assert.ok(picked.includes(50), 'Priority link must be included');
assert.ok(picked.includes(100), 'Tiny discipline must be represented');
assert.ok(picked.includes(101), 'Rare discipline must be represented');

// 5. Real dataset checks: observed links across ALL disciplines, zero tail starvation, profile propagation, mode switching
const d = await loadAsehDataset();
const origTitle = d.projects[0]?.title;
const origDisc = d.projects[0]?.discipline;
const origSciDiscs = d.scientists[0] ? [...d.scientists[0].disciplines] : [];

const layoutInferred = buildUniverseLayout(d, {
  classificationMode: 'phase2b_inferred',
  multidisciplinaryMode: true,
});
const layoutSourceOnly = buildUniverseLayout(d, {
  classificationMode: 'source_only',
  multidisciplinaryMode: false,
});

// Original source metadata MUST never be mutated
assert.equal(d.projects[0]?.title, origTitle);
assert.equal(d.projects[0]?.discipline, origDisc);
if (d.scientists[0]) assert.deepEqual(d.scientists[0].disciplines, origSciDiscs);

// Observed links must include BOTH classified disciplines (incl. small ones) AND unclassified
const obsByDisc = layoutInferred.diagnostics.observedByDiscipline;
const representedDiscs = Object.entries(obsByDisc).filter(([, v]) => v.rendered > 0).map(([k]) => k);
assert.ok(representedDiscs.length >= 6, `Expected observed links across >=6 disciplines, got ${representedDiscs.length}: ${representedDiscs.join(', ')}`);
for (const [discId, counts] of Object.entries(obsByDisc)) {
  if (counts.available > 0) {
    assert.ok(counts.rendered > 0, `Small/tail discipline "${discId}" was starved (0/${counts.available} rendered)`);
  }
}

// Verify observed links across relationship types
const ren = layoutInferred.diagnostics.renderedObservedLinks;
assert.ok(ren.funderProject > 0, 'Expected funder->project observed links');
assert.ok(ren.scientistProject > 0, 'Expected scientist->project observed links');
assert.ok(ren.orgProject > 0, 'Expected org->project observed links');
assert.equal(ren.projectPublication, 0, 'Must NOT fabricate project->publication links when none exist in dataset');

// Verify publication helper does not fabricate edges without linkedProjectIds
const fakePubNodes = [
  {
    id: 'pub-unlinked',
    kind: 'publication',
    label: 'Unlinked paper',
    subtitle: '',
    pos: { x: 1, y: 1, z: 1 },
    size: 0.7,
    clusterId: 'unclassified',
    discipline: 'Unclassified',
    classification: mkCls('unclassified', 'unclassified'),
    amount: null,
    currency: null,
    searchText: '',
    entity: { kind: 'publication', item: { id: 'pub-unlinked', title: 'Unlinked', authors: [], concepts: [], source: 'OpenAlex' } },
  },
];
assert.equal(buildPublicationObservedEdges(fakePubNodes, layoutInferred).length, 0);

// Verify linked scientist/org/funder edge colors match connected project discipline color
for (const e of layoutInferred.edges.scientist.slice(0, 200)) {
  const pCls = layoutInferred.projectClassificationById.get(e.projectId);
  assert.ok(pCls, 'Connected project classification must exist');
  assert.equal(e.disciplineId, pCls.primaryId, 'Scientist edge discipline must match connected project');
  assert.equal(e.color, getHighContrastEdgeColor(pCls.primaryColor), 'Scientist edge color must match connected project');
  assert.equal(e.provenance, 'observed');
}
for (const e of layoutInferred.edges.institution.slice(0, 200)) {
  const pCls = layoutInferred.projectClassificationById.get(e.projectId);
  assert.ok(pCls);
  assert.equal(e.disciplineId, pCls.primaryId, 'Org edge discipline must match connected project');
  assert.equal(e.color, getHighContrastEdgeColor(pCls.primaryColor), 'Org edge color must match connected project');
}

// Verify changing classificationMode recalculates project & connected entity classifications
const infUncl = layoutInferred.diagnostics.connectedProjects.unclassified;
const srcUncl = layoutSourceOnly.diagnostics.connectedProjects.unclassified;
assert.ok(
  srcUncl > infUncl,
  `Expected source_only to leave more projects unclassified (${srcUncl}) than phase2b_inferred (${infUncl})`
);
assert.ok(layoutInferred.diagnostics.entityProfilesRecalculated.scientists > 0);
assert.ok(layoutInferred.diagnostics.entityProfilesRecalculated.organizations > 0);
assert.ok(layoutInferred.diagnostics.entityProfilesRecalculated.funders > 0);

// Ensure profile recalculation actually propagates to connected entities in inferred vs source_only
const infClassifiedFunders = layoutInferred.funders.filter((f) => f.classification.primaryId !== 'unclassified').length;
const srcClassifiedFunders = layoutSourceOnly.funders.filter((f) => f.classification.primaryId !== 'unclassified').length;
assert.ok(
  infClassifiedFunders >= srcClassifiedFunders,
  `Expected inferred mode to classify >= funders (${infClassifiedFunders}) vs source_only (${srcClassifiedFunders})`
);

console.log('classification-links tests passed', {
  representedDisciplines: representedDiscs.length,
  renderedObservedLinks: ren,
  connectedProjects: layoutInferred.diagnostics.connectedProjects,
  sourceOnlyUnclassified: srcUncl,
  inferredUnclassified: infUncl,
  entityProfilesRecalculated: layoutInferred.diagnostics.entityProfilesRecalculated,
  activeEngine: layoutInferred.diagnostics.activeEngineVersion,
});
