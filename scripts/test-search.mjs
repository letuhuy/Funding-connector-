import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
// Match Vite's extensionless local TS imports in a dependency-free Node 24 test.
registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); }
  catch (error) {
    if (specifier.startsWith('.') && !specifier.endsWith('.ts')) return next(specifier + '.ts', context);
    throw error;
  }
}});
const { loadAsehDataset } = await import('../src/data/asehLoader.ts');
const { buildUniverseLayout } = await import('../src/data/universeLayout.ts');
const { runUniverseNlSearch, parseNaturalLanguageQuery } = await import('../src/data/nlSearchEngine.ts');
globalThis.fetch = async (url) => {
  if (!url.startsWith('./')) throw Error('Unexpected external request: ' + url);
  try { return new Response(await readFile(new URL('../public/'+url.slice(2),import.meta.url))); }
  catch { return new Response(null,{status:404}); }
};
const d = await loadAsehDataset();
const layout = buildUniverseLayout(d);
const search = q => runUniverseNlSearch(q, layout, d);
const variants = ['archeology','archaeology','archaeological','archeological','archeaology'];
const first = search(variants[0]);
assert(first.matchCounts.project >= 40, 'Archaeology must recover actual project matches');
for (const q of variants.slice(1)) {
  assert.deepEqual(search(q).directMatchIds, first.directMatchIds, 'Equivalent spelling: '+q);
}
const projects = search('archaeology projects');
assert.deepEqual(projects.parsed.entityKinds, ['project']);
assert.equal(projects.matchCount, first.matchCounts.project);
assert.equal(projects.matchCount, projects.directMatchIds.size);
const neolithic = layout.projects.find(p => /Technology and Use of Neolithic Pottery/i.test(p.label));
assert(neolithic && projects.directMatchIds.has(neolithic.id));
assert(projects.reasonById.get(neolithic.id).includes('Related concepts') || projects.reasonById.get(neolithic.id).includes('Matches:'));
assert.equal(search('zzzxxyqvv').matchCount, 0);
const cancer = search('cancer');
assert(cancer.matchCount > 600);
assert.equal(cancer.matchCount, cancer.directMatchIds.size);
assert.deepEqual(parseNaturalLanguageQuery('scientists in archaeology').entityKinds, ['scientist']);
assert.deepEqual(parseNaturalLanguageQuery('organizations studying archaeology').entityKinds, ['institution']);
assert(parseNaturalLanguageQuery('AI projects').expandedTerms.includes('artificial intelligence'));
console.log('Search regression passed:', first.matchCount, 'archaeology records;', projects.matchCount, 'projects;', cancer.matchCount, 'cancer matches (untruncated)');

// Professional requests must select researchers, with concrete linked research
// rather than treating occupation as a literal title or inferring credentials.
const anthropologists = search('anthropologists');
assert.deepEqual(anthropologists.parsed.entityKinds, ['scientist']);
assert(anthropologists.matchCount >= 40);
assert.equal(anthropologists.matchCounts.scientist, anthropologists.matchCount);
assert.equal(anthropologists.researchEvidenceById.size, anthropologists.matchCount);
assert.deepEqual(search('anthropologist').directMatchIds, anthropologists.directMatchIds);
assert.deepEqual(search('anthropology scientists').directMatchIds, anthropologists.directMatchIds);
for (const [id, evidence] of anthropologists.researchEvidenceById) {
  assert(d.scientists.find(x => x.id === id).projectIds.includes(evidence.projectId));
  assert(d.projectById.has(evidence.projectId));
  assert(anthropologists.reasonById.get(id).includes('professional title not verified'));
}
for (const query of ['archaeologists','physicists','sociologists','biologists','economists']) {
  const r = search(query);
  assert.deepEqual(r.parsed.entityKinds, ['scientist'], query);
  assert(r.matchCount > 0 && r.matchCounts.scientist === r.matchCount, query);
  assert.equal(r.researchEvidenceById.size, r.matchCount, query);
}
assert.deepEqual(parseNaturalLanguageQuery('funding opportunities for anthropologists').entityKinds, ['opportunity']);
assert.deepEqual(parseNaturalLanguageQuery('archaeology projects').entityKinds, ['project']);
console.log('Researcher regression passed:', anthropologists.matchCount, 'anthropology-related researchers, with linked evidence.');

// Systematic equivalence checks for every supported profession. A nonzero-only
// assertion missed the original 2-result biology bug.
const professionFields = [
  ['anthropologists','anthropology'], ['archaeologists','archaeology'], ['biologists','biology'],
  ['microbiologists','microbiology'], ['zoologists','zoology'], ['ecologists','ecology'],
  ['geologists','geology'], ['paleontologists','paleontology'], ['palaeontologists','paleontology'],
  ['sociologists','sociology'], ['psychologists','psychology'], ['epidemiologists','epidemiology'],
  ['virologists','virology'], ['immunologists','immunology'], ['geneticists','genetics'],
  ['physicists','physics'], ['chemists','chemistry'], ['biochemists','biochemistry'],
  ['economists','economics'], ['historians','history'], ['mathematicians','mathematics'],
  ['astronomers','astronomy'], ['neuroscientists','neuroscience'], ['linguists','linguistics'],
  ['demographers','demography'], ['statisticians','statistics'], ['botanists','botany'],
  ['primatologists','primatology'],
];
for (const [role, field] of professionFields) {
  const a = parseNaturalLanguageQuery(role);
  const b = parseNaturalLanguageQuery(field + ' scientists');
  assert.deepEqual(a.entityKinds, ['scientist'], role);
  assert.deepEqual(a.themeTerms, b.themeTerms, role + ' canonical theme');
  assert.deepEqual(a.expandedTerms, b.expandedTerms, role + ' equivalent expansion');
}
const biology = search('biologists');
assert(biology.matchCount >= 300, 'Overview must recover hundreds of biology-linked researcher records');
assert.equal(biology.researchEvidenceById.size, biology.matchCount);
for (const alias of ['biologist','biology scientists','biological scientists','life scientists']) {
  assert.deepEqual(search(alias).directMatchIds, biology.directMatchIds, alias);
}
for (const [role, field, min] of [['zoologists','zoology',20],['ecologists','ecology',50],['microbiologists','microbiology',50],['botanists','botany',10],['geneticists','genetics',30]]) {
  const result = search(role);
  assert(result.matchCount >= min, role + ' must recover substantive linked research');
  assert.deepEqual(result.directMatchIds, search(field + ' scientists').directMatchIds, role);
  assert.equal(result.researchEvidenceById.size, result.matchCount);
}
console.log('Scientific profession equivalence passed:', professionFields.length, 'professions;', biology.matchCount, 'biology-linked researchers.');
