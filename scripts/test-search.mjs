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
