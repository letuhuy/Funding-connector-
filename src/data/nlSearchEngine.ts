import type { AsehDataset } from '../types/commons';
import type { UniverseLayout, UniverseNodeKind, UniverseNodeRecord } from './universeLayout';
import { DISCIPLINES, classifyProjectDiscipline, projectDisciplineBasis, type DisciplineId } from './disciplines';
import { computeDeadlineInfo } from './matchingEngine';

export interface ParsedNlConstraints {
  rawQuery: string;
  entityKinds: UniverseNodeKind[];
  disciplines: DisciplineId[];
  geoTerms: string[];
  geoLabel: string | null;
  minAmount: number | null;
  maxAmount: number | null;
  currencyHint: string | null;
  maxDeadlineDays: number | null;
  careerStages: string[];
  requirePhilanthropic: boolean;
  requireUnconventional: boolean;
  requireInterdisciplinary: boolean;
  themeTerms: string[];
  expandedTerms: string[];
}

export interface SearchFilterOverrides {
  entityKinds?: UniverseNodeKind[];
  disciplines?: DisciplineId[];
  geoLabel?: string | null;
  minAmount?: number | null;
  maxDeadlineDays?: number | null;
  requireEarlyCareer?: boolean;
  requirePhilanthropic?: boolean;
}

export interface NlSearchResult {
  query: string;
  parsed: ParsedNlConstraints;
  activeLabel: string[];
  directMatchIds: Set<string>;
  contextualIds: Set<string>;
  scoreById: Map<string, number>;
  reasonById: Map<string, string>;
  needsVerificationIds: Set<string>;
  researchEvidenceById: Map<string, { projectId: string; title: string }>;
  matchCount: number;
  matchCounts: Partial<Record<UniverseNodeKind, number>>;
  contextCount: number;
  centroid: { x: number; y: number; z: number } | null;
  engineLabel: string;
}

export const SUGGESTED_NL_QUERIES: string[] = [
  'Find funding opportunities for evolutionary medicine',
  'Identify scientists working on similar research questions',
  'Find international collaborations in computational biology',
  'Find scientists investigating unconventional approaches to cancer research',
  'Identify interdisciplinary projects addressing climate adaptation',
  'Show research organizations working on neglected scientific problems',
  'Find grants exceeding $100,000 that close within the next 90 days',
  'Show European research organizations working on climate adaptation',
  'Identify organizations conducting research related to the origins of idiopathic scoliosis',
];

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'about', 'find', 'show', 'give',
  'list', 'identify', 'search', 'look', 'looking', 'working', 'related', 'suitable', 'using',
  'next', 'within', 'more', 'than', 'over', 'under', 'less', 'between', 'above', 'below',
  'exceeding', 'close', 'closing', 'open', 'current', 'available', 'research', 'scientific',
  'science', 'support', 'supporting', 'conducting', 'origins', 'intersection', 'field', 'fields',
  'area', 'areas', 'project', 'projects', 'grant', 'grants', 'funding', 'opportunity',
  'opportunities', 'agency', 'agencies', 'foundation', 'foundations', 'organization',
  'organizations', 'university', 'universities', 'scientist', 'scientists', 'researcher',
  'researchers', 'awards', 'award', 'studies', 'study', 'funders', 'funder', 'institutions', 'institution', 'organisations', 'organisation', 'investigators', 'investigator', 'call', 'calls', 'program', 'programs', 'philanthropic', 'european', 'canada',
  'canadian', 'american', 'british', 'uk', 'us', 'usa', 'days', 'months', 'years', 'usd', 'eur',
  'gbp', 'are', 'who', 'where', 'what', 'which', 'how', 'can', 'their', 'they',
]);

// Domain semantic synonym clusters for zero-cost client-side concept expansion
const CONCEPT_CLUSTERS: Record<string, string[]> = {
  // Specific related concepts; avoid general words like history, culture or excavation
  // which would also retrieve unrelated humanities and construction projects.
  anthropolog: ['anthropolog', 'ethnograph', 'ethnolog', 'human evolution', 'human origins', 'kinship systems', 'forager societies', 'hunter-gatherer', 'primatolog', 'paleoanthropolog'],
  archaeol: ['archaeol', 'prehistor', 'paleolith', 'mesolith', 'neolith', 'chalcolith', 'bronze age', 'iron age', 'ancient dna', 'archaeological excavation', 'material culture', 'lithic assemblage', 'radiocarbon dating', 'ancient pottery', 'ancient settlement'],
  evolutionary: ['evolution', 'adaptive', 'phylogen', 'natural selection', 'evolutionary', 'darwin'],
  medicine: ['medical', 'health', 'clinical', 'disease', 'biomed', 'patholog', 'patient', 'therapy'],
  behaviour: ['behavior', 'behaviour', 'behavioral', 'behavioural', 'psychology', 'cognition', 'social', 'decision'],
  behavior: ['behavior', 'behaviour', 'behavioral', 'behavioural', 'psychology', 'cognition', 'social', 'decision'],
  climate: ['climate', 'adaptation', 'resilience', 'warming', 'carbon', 'emission', 'weather', 'coastal', 'drought', 'flood'],
  adaptation: ['adaptation', 'resilience', 'mitigation', 'adaptive', 'coastal', 'vulnerability'],
  chemistry: ['chemistry', 'chemical', 'molecular', 'biochem', 'catalyst', 'synthesis', 'organic', 'polymer', 'reaction'],
  // Broad life-science discovery, with reasonably specific terms instead of
  // substrings like "gene" (general/generation) or "life" (lifetime).
  biology: ['biology', 'biological', 'cell biology', 'cellular biology', 'cellular mechanism', 'genomic', 'genome', 'genetic', 'gene expression', 'gene regulation', 'protein', 'microbiolog', 'microbial', 'organism', 'biochem', 'molecular biology', 'zoolog', 'botan', 'plant science', 'animal science', 'wildlife', 'ecolog', 'biodivers', 'evolutionary biology', 'neuroscience', 'immunolog', 'virolog', 'physiolog', 'life sciences', 'developmental biology', 'bioinformatics'],
  zoology: ['zoolog', 'animal biology', 'animal behavior', 'animal behaviour', 'animal physiology', 'animal ecology', 'wildlife', 'vertebrate', 'invertebrate', 'mammal', 'ornitholog', 'entomolog', 'primatolog', 'animal diversity'],
  ecology: ['ecolog', 'ecosystem', 'biodivers', 'species richness', 'population dynamics', 'habitat', 'conservation biology', 'food web', 'community ecology', 'wildlife'],
  microbiology: ['microbiolog', 'microbial', 'microbiome', 'bacteriolog', 'bacteria', 'microorganism', 'fungal', 'mycolog', 'virolog', 'microbial ecology'],
  botany: ['botan', 'plant biology', 'plant science', 'plant physiology', 'plant genetics', 'plant ecology', 'photosynthesis', 'plant development', 'plant pathology', 'plant diversity', 'floral'],
  genetics: ['genetic', 'genome', 'genomic', 'gene expression', 'gene regulation', 'heredity', 'genotype', 'chromosome', 'genetic variation', 'epigenet'],
  immunology: ['immunolog', 'immune response', 'immune system', 'immune cell', 'antibody', 'lymphocyte', 'immunotherap'],
  virology: ['virolog', 'virus', 'viral infection', 'viral replication', 'viral genome', 'retrovirus'],
  biochemistry: ['biochem', 'protein structure', 'enzyme', 'metabolic pathway', 'molecular biology', 'protein function'],
  paleontology: ['paleontolog', 'fossil', 'paleoecolog', 'paleobiolog', 'extinct species', 'fossil record', 'paleontological'],
  scoliosis: ['scoliosis', 'spine', 'spinal', 'vertebra', 'orthop', 'musculoskeletal', 'curvature', 'idiopathic'],
  idiopathic: ['idiopathic', 'etiology', 'pathogenesis', 'genetic', 'developmental', 'spine', 'scoliosis'],
  unconventional: ['unconventional', 'high-risk', 'novel', 'exploratory', 'breakthrough', 'frontier', 'transformative', 'speculative', 'interdisciplinary', 'basic'],
  foundation: ['foundation', 'trust', 'philanthrop', 'endowment', 'wellcome', 'gates', 'sloan', 'templeton', 'simons', 'moore'],
  early: ['early career', 'early-career', 'new investigator', 'postdoc', 'fellowship', 'junior', 'emerging', 'graduate', 'phd'],
  neuroscience: ['neuro', 'brain', 'neural', 'cognitive', 'synap', 'mental', 'psychiatr'],
  ai: ['artificial intelligence', 'machine learning', 'deep learning', 'neural network', 'algorithm', 'llm', 'data science'],
  energy: ['energy', 'battery', 'solar', 'wind', 'grid', 'renewable', 'hydrogen', 'fusion', 'thermal'],
  cancer: ['cancer', 'oncolog', 'tumor', 'tumour', 'carcinoma', 'leukemia', 'immunotherap', 'metastas'],
  neglected: ['neglected', 'underfund', 'rare disease', 'orphan', 'tropical', 'underserved', 'overlooked', 'developing', 'global health'],
  computational: ['computational', 'bioinformatics', 'algorithm', 'simulation', 'modeling', 'modelling', 'systems biology', 'machine learning', 'data'],
  collaboration: ['collaboration', 'international', 'consortium', 'partnership', 'network', 'joint', 'multi-institution', 'global'],
};

// Canonicalize common spelling variants and word families consistently in both
// the query and records. Archaeology's spelling variants and adjectival forms
// share a root, including compound words like bioarchaeology.
// Profession names are search intent, not asserted professional credentials.
const RESEARCHER_PROFESSION = /\b(?:anthropologists?|arch(?:ae|e|ea)ologists?|biologists?|microbiologists?|zoologists?|ecologists?|geologists?|paleontologists?|palaeontologists?|sociologists?|psychologists?|epidemiologists?|virologists?|immunologists?|geneticists?|physicists?|chemists?|biochemists?|economists?|historians?|mathematicians?|astronomers?|neuroscientists?|linguists?|demographers?|statisticians?|botanists?|primatologists?)\b/i;
const PROFESSION_TOPICS: [RegExp, string][] = [
  [/\bphysicists?\b/g, 'physics'], [/\b(bio)?chemists?\b/g, '$1chemistry'],
  [/\beconomists?\b/g, 'economics'], [/\bhistorians?\b/g, 'history'],
  [/\bmathematicians?\b/g, 'mathematics'], [/\bastronomers?\b/g, 'astronomy'],
  [/\bneuroscientists?\b/g, 'neuroscience'], [/\bgeneticists?\b/g, 'genetics'],
  [/\blinguists?\b/g, 'linguistics'], [/\bdemographers?\b/g, 'demography'],
  [/\bstatisticians?\b/g, 'statistics'], [/\bbotanists?\b/g, 'botany'],
];

function normalizeTopicText(value: string): string {
  let normalized = value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/arch(?:ae|e|ea)ol[a-z]*/g, 'archaeol')
    .replace(/palaeo/g, 'paleo')
    .replace(/([a-z]{2,}olog)(?:ies|y|ical|ically|ists?)\b/g, '$1')
    .replace(/tumour/g, 'tumor')
    .replace(/behaviour/g, 'behavior')
    .replace(/modelling/g, 'modeling')
    .replace(/\blife sciences?\b|\blife scientists?\b/g, 'biolog')
    .replace(/\s+/g, ' ');
  for (const [pattern, replacement] of PROFESSION_TOPICS) normalized = normalized.replace(pattern, replacement);
  return normalized;
}

// Include all supported professions, not only the ones with a synonym cluster,
// so a field-name researcher query and its occupation form use identical evidence.
const RESEARCHER_FIELDS = new Set([
  'anthropology', 'archaeology', 'biology', 'microbiology', 'zoology', 'ecology', 'geology',
  'paleontology', 'sociology', 'psychology', 'epidemiology', 'virology', 'immunology',
  'genetics', 'physics', 'chemistry', 'biochemistry', 'economics', 'history', 'mathematics',
  'astronomy', 'neuroscience', 'linguistics', 'demography', 'statistics', 'botany', 'primatology',
  ...Object.keys(CONCEPT_CLUSTERS),
].map(normalizeTopicText));

function containsTopic(text: string, term: string): boolean {
  // Short terms (e.g. AI) must not match substrings like 'available'.
  if (term.length <= 3) return new RegExp('\\b' + term.replace(/[^a-z0-9]/g, '') + '\\b', 'i').test(text);
  return text.includes(term);
}

const GEO_LEXICON: Array<{ label: string; trigger: RegExp; matchTerms: string[] }> = [
  {
    label: 'Europe',
    trigger: /\beurope(an)?\b|\beu\b/i,
    matchTerms: ['ukri', 'epsrc', 'nerc', 'mrc', 'bbsrc', 'esrc', 'ahrc', 'stfc', 'horizon', 'erc', 'europe', 'germany', 'france', 'netherlands', 'switzerland', 'sweden', 'norway', 'denmark', 'spain', 'italy', 'belgium', 'austria', 'finland', 'oxford', 'cambridge', 'imperial', 'ucl', 'eth', 'cnrs', 'max planck', 'united kingdom', 'british', 'uk'],
  },
  {
    label: 'Canada',
    trigger: /\bcanad(a|ian)\b/i,
    matchTerms: ['canada', 'canadian', 'nserc', 'cihr', 'sshrc', 'toronto', 'mcgill', 'ubc', 'montreal', 'waterloo', 'alberta', 'ottawa', 'ontario', 'quebec'],
  },
  {
    label: 'United Kingdom',
    trigger: /\b(uk|united kingdom|britain|british)\b/i,
    matchTerms: ['ukri', 'epsrc', 'nerc', 'mrc', 'bbsrc', 'esrc', 'ahrc', 'stfc', 'wellcome', 'oxford', 'cambridge', 'imperial', 'ucl', 'edinburgh', 'manchester', 'bristol', 'united kingdom', 'uk'],
  },
  {
    label: 'United States',
    trigger: /\b(us|usa|united states|american)\b/i,
    matchTerms: ['nsf', 'nih', 'doe', 'nasa', 'noaa', 'usda', 'epa', 'darpa', 'grants.gov', 'hhs', 'cdc', 'mit', 'stanford', 'harvard', 'berkeley', 'caltech', 'united states', 'department of'],
  },
  {
    label: 'Australia',
    trigger: /\baustrali(a|an)\b/i,
    matchTerms: ['australia', 'australian', 'arc', 'nhmrc', 'csiro', 'sydney', 'melbourne', 'anu'],
  },
];

function parseAmountToken(raw: string): number | null {
  const clean = raw.replace(/[,$\s£€]/g, '').toLowerCase();
  const m = clean.match(/^(\d+(?:\.\d+)?)([kmb])?$/);
  if (!m) return null;
  const base = parseFloat(m[1]);
  if (!Number.isFinite(base)) return null;
  const mult = m[2] === 'b' ? 1e9 : m[2] === 'm' ? 1e6 : m[2] === 'k' ? 1e3 : 1;
  return base * mult;
}

export function inferRegionFromRecord(provider: string | undefined, name: string, url: string | undefined): string {
  const text = `${provider || ''} ${name} ${url || ''}`.toLowerCase();
  if (/\b(ukri|epsrc|nerc|mrc|bbsrc|esrc|ahrc|stfc|gtr\.ukri|wellcome|oxford|cambridge|imperial|edinburgh|manchester|bristol|leeds|glasgow|sheffield|nottingham|southampton|birmingham|ucl)\b/.test(text)) {
    return 'United Kingdom (inferred)';
  }
  if (/\b(nsf|nih|grants\.gov|nasa|noaa|doe|usda|epa|darpa|hhs|cdc|usaspending|stanford|harvard|mit|berkeley|caltech|chicago|columbia|yale|princeton|cornell|michigan|washington|texas|florida|california)\b/.test(text)) {
    return 'United States (inferred)';
  }
  if (/\b(canada|canadian|nserc|cihr|sshrc|mcgill|toronto|ubc|waterloo|alberta|montreal|queensu|mcmaster)\b/.test(text)) {
    return 'Canada (inferred)';
  }
  if (/\b(cordis|horizon|erc\.europa|europa\.eu|max planck|cnrs|eth zurich|tu delft|sorbonne|ku leuven|karolinska|helmholtz|fraunhofer|inria|cea)\b/.test(text)) {
    return 'Europe (inferred)';
  }
  if (/\b(australia|australian|csiro|nhmrc|arc\.gov\.au|melbourne|sydney|monash|uq\.edu\.au|unsw)\b/.test(text)) {
    return 'Australia (inferred)';
  }
  return 'Not reported';
}

export function parseNaturalLanguageQuery(rawQuery: string, overrides?: SearchFilterOverrides): ParsedNlConstraints {
  const q = rawQuery.trim();
  const ql = normalizeTopicText(q);

  // 1. Entity types
  const entityKinds: UniverseNodeKind[] = [];
  if (/\b(opportunit|call|rfp|solicit|open grant|grants? (exceeding|over|under|clos|for|suitable))/i.test(q) || /\bfunding opportunities\b/i.test(q)) {
    entityKinds.push('opportunity');
  }
  if (/\b(foundations?|philanthrop(?:y|ic)|funders?|donors?|agency|agencies|trusts?)\b/i.test(q)) {
    entityKinds.push('funder');
  }
  if (/\b(scientists?|researchers?|investigators?|pi|scholars?|authors?|professors?|people)\b/i.test(q)) {
    entityKinds.push('scientist');
  }
  if (/\b(organi[sz]ations?|university|universities|institutes?|institutions?|colleges?|labs?|centers?|centres?)\b/i.test(q)) {
    entityKinds.push('institution');
  }
  if (/\b(projects?|awards?|funded grants?|study|studies)\b/i.test(q)) {
    entityKinds.push('project');
  }
  if (/\bgrants?\b/i.test(q) && !entityKinds.includes('opportunity') && !entityKinds.includes('project')) {
    if (/\b(clos|deadline|within|next|apply|suitable)\b/i.test(q)) entityKinds.push('opportunity');
    else entityKinds.push('opportunity', 'project');
  }

  if (!entityKinds.length && RESEARCHER_PROFESSION.test(q)) entityKinds.push('scientist');

  // 2. Disciplines (explicit taxonomy matches)
  const disciplines: DisciplineId[] = [];
  for (const d of DISCIPLINES) {
    if (d.id === 'unclassified') continue;
    if (d.match.test(ql)) disciplines.push(d.id);
  }
  if (/\bchemistr|chemical\b/i.test(q) && !disciplines.includes('life_sciences')) {
    disciplines.push('life_sciences');
  }

  // 3. Geographic constraint
  let geoTerms: string[] = [];
  let geoLabel: string | null = null;
  for (const g of GEO_LEXICON) {
    if (g.trigger.test(q)) {
      geoLabel = g.label;
      geoTerms = g.matchTerms;
      break;
    }
  }

  // 4. Funding amount constraints
  let minAmount: number | null = null;
  let maxAmount: number | null = null;
  let currencyHint: string | null = null;
  if (/£|\bgbp\b|pound/i.test(q)) currencyHint = 'GBP';
  else if (/€|\beur\b|euro/i.test(q)) currencyHint = 'EUR';
  else if (/\$|\busd\b|dollar/i.test(q)) currencyHint = 'USD';

  const gtMatch = q.match(/(?:exceeding|over|above|greater than|at least|minimum|>|>=)\s*([$£€]?\s*[\d,.]+\s*[kmb]?)/i);
  if (gtMatch) minAmount = parseAmountToken(gtMatch[1]);
  const ltMatch = q.match(/(?:under|below|less than|up to|max(?:imum)?|<|<=)\s*([$£€]?\s*[\d,.]+\s*[kmb]?)/i);
  if (ltMatch) maxAmount = parseAmountToken(ltMatch[1]);
  const betweenMatch = q.match(/between\s*([$£€]?\s*[\d,.]+\s*[kmb]?)\s*(?:and|to|-)\s*([$£€]?\s*[\d,.]+\s*[kmb]?)/i);
  if (betweenMatch) {
    minAmount = parseAmountToken(betweenMatch[1]);
    maxAmount = parseAmountToken(betweenMatch[2]);
  }

  // 5. Deadline constraint
  let maxDeadlineDays: number | null = null;
  const daysMatch = q.match(/(?:within|in|next|less than|before)\s*(?:the\s*)?(?:next\s*)?(\d+)\s*days?/i);
  if (daysMatch) maxDeadlineDays = parseInt(daysMatch[1], 10);
  const monthsMatch = q.match(/(?:within|in|next|less than)\s*(?:the\s*)?(?:next\s*)?(\d+)\s*months?/i);
  if (monthsMatch) maxDeadlineDays = parseInt(monthsMatch[1], 10) * 30;
  if (/this year/i.test(q) && maxDeadlineDays === null) maxDeadlineDays = 365;

  // 6. Eligibility & modifiers
  const careerStages: string[] = [];
  if (/early[\s-]career|new investigator|junior|postdoc|emerging/i.test(q)) careerStages.push('early_career');
  if (/mid[\s-]career/i.test(q)) careerStages.push('mid_career');
  const requirePhilanthropic = /\b(philanthrop|foundation|charit|trust|wellcome|gates|simons|sloan|moore|templeton)\b/i.test(q);
  const requireUnconventional = /\b(unconventional|high[\s-]risk|novel|frontier|exploratory|bold|transformative|speculative|neglected)\b/i.test(q);
  const requireInterdisciplinary = /\b(interdisciplinar|multidisciplinar|intersection|cross[\s-]disciplinar|between\s+\w+\s+and\s+\w+)\b/i.test(q);

  // 7. Extract theme tokens + semantic concept expansion
  const rawTokens = ql
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => (t.length >= 3 || t === 'ai') && !STOP_WORDS.has(t) && !/^\d+$/.test(t));
  const themeTerms = [...new Set(rawTokens)];

  const expandedSet = new Set<string>(themeTerms);
  for (const t of themeTerms) {
    // Compare normalized keys as well as normalized text. Inflected role
    // nouns and their discipline names must expand to the same topic set.
    for (const [key, list] of Object.entries(CONCEPT_CLUSTERS)) {
      if (normalizeTopicText(key) === t) list.forEach(s => expandedSet.add(s));
    }
  }
  if (requireUnconventional) {
    CONCEPT_CLUSTERS.unconventional.forEach((s) => expandedSet.add(s));
  }
  if (requirePhilanthropic) {
    CONCEPT_CLUSTERS.foundation.forEach((s) => expandedSet.add(s));
  }
  if (careerStages.includes('early_career')) {
    CONCEPT_CLUSTERS.early.forEach((s) => expandedSet.add(s));
  }

  // Apply explicit user filter overrides (when user removes/modifies a chip)
  const finalKinds = overrides?.entityKinds !== undefined ? overrides.entityKinds : entityKinds;
  const finalDisciplines = overrides?.disciplines !== undefined ? overrides.disciplines : disciplines;
  const finalGeoLabel = overrides?.geoLabel !== undefined ? overrides.geoLabel : geoLabel;
  const finalGeoTerms = finalGeoLabel
    ? (GEO_LEXICON.find((g) => g.label === finalGeoLabel)?.matchTerms || geoTerms)
    : [];
  const finalMinAmt = overrides?.minAmount !== undefined ? overrides.minAmount : minAmount;
  const finalMaxDays = overrides?.maxDeadlineDays !== undefined ? overrides.maxDeadlineDays : maxDeadlineDays;
  const finalPhilanthropic = overrides?.requirePhilanthropic !== undefined ? overrides.requirePhilanthropic : requirePhilanthropic;
  const finalCareer = overrides?.requireEarlyCareer !== undefined
    ? (overrides.requireEarlyCareer ? ['early_career'] : [])
    : careerStages;

  return {
    rawQuery: q,
    entityKinds: finalKinds,
    disciplines: finalDisciplines,
    geoTerms: finalGeoTerms,
    geoLabel: finalGeoLabel,
    minAmount: finalMinAmt,
    maxAmount,
    currencyHint,
    maxDeadlineDays: finalMaxDays,
    careerStages: finalCareer,
    requirePhilanthropic: finalPhilanthropic,
    requireUnconventional,
    requireInterdisciplinary,
    themeTerms,
    expandedTerms: [...new Set([...expandedSet].map(normalizeTopicText))],
  };
}

function getEntityGeoText(rec: UniverseNodeRecord): string {
  if (rec.entity.kind === 'opportunity') {
    const o = rec.entity.item;
    return `${o.provider || ''} ${o.title} ${o.eligibility || ''} ${o.funders?.map((f) => f.name).join(' ') || ''}`.toLowerCase();
  }
  if (rec.entity.kind === 'project') {
    const p = rec.entity.item;
    return `${p.provider || ''} ${p.url || ''} ${p.orgs?.map((x) => x.name).join(' ') || ''} ${p.funders?.map((f) => f.name).join(' ') || ''}`.toLowerCase();
  }
  if (rec.entity.kind === 'funder') {
    const f = rec.entity.item;
    return `${f.name} ${f.providers.join(' ')} ${f.url || ''}`.toLowerCase();
  }
  if (rec.entity.kind === 'organization') {
    const o = rec.entity.item;
    return `${o.name} ${o.url || ''} ${o.funders.join(' ')}`.toLowerCase();
  }
  if (rec.entity.kind === 'scientist') {
    const s = rec.entity.item;
    return `${s.provider || ''} ${s.orgs.join(' ')} ${s.funders.join(' ')} ${s.url || ''}`.toLowerCase();
  }
  return rec.searchText;
}

export function runUniverseNlSearch(
  rawQuery: string,
  layout: UniverseLayout,
  dataset: AsehDataset,
  overrides?: SearchFilterOverrides,
  semanticScores?: ReadonlyMap<string,number>
): NlSearchResult | null {
  const trimmed = rawQuery.trim();
  if (!trimmed) return null;

  const parsed = parseNaturalLanguageQuery(trimmed, overrides);
  const researcherTopicIntent = parsed.entityKinds.includes('scientist') && (
    RESEARCHER_PROFESSION.test(trimmed) || parsed.themeTerms.some(t => RESEARCHER_FIELDS.has(t)) || parsed.disciplines.length > 0
  );

  const directMatchIds = new Set<string>();
  const contextualIds = new Set<string>();
  const scoreById = new Map<string, number>();
  const reasonById = new Map<string, string>();
  const needsVerificationIds = new Set<string>();
  const researchEvidenceById = new Map<string, { projectId: string; title: string }>();

  const pool: UniverseNodeRecord[] = [
    ...layout.funders,
    ...layout.opportunities,
    ...layout.projects,
    ...layout.scientists,
    ...layout.institutions,
  ];

  const topicTexts = pool.map(r => normalizeTopicText(r.searchText));
  const queryTopic = normalizeTopicText(trimmed);
  // Document frequency approximation across theme tokens for BM25-like weighting
  const df = new Map<string, number>();
  for (const term of parsed.expandedTerms) {
    df.set(term, 0);
  }
  if (parsed.expandedTerms.length > 0) {
    for (const txt of topicTexts) {
      for (const term of parsed.themeTerms) {
        if (containsTopic(txt, term)) df.set(term, (df.get(term) || 0) + 1);
      }
    }
  }
  const N = pool.length || 1;

  // Researchers' provider records may omit their discipline. Evaluate their actual
  // linked project titles, summaries, and reported topics, not just their names
  // or institutions. Use complete projectIds rather than the graph's sampled edges.
  const linkedEvidence = new Map<string, { projectId: string; title: string; exact: string[]; related: string[]; strength: number; semantic?: number }>();
  if (parsed.themeTerms.length && (!parsed.entityKinds.length || parsed.entityKinds.includes('scientist'))) {
    const relatedTerms = parsed.expandedTerms.filter(t => !parsed.themeTerms.includes(t));
    for (const p of dataset.projects) {
      const text = normalizeTopicText([p.title, p.summary, p.discipline, p.phase2b?.domain, p.phase2b?.subdiscipline, ...(p.topics || [])].filter(Boolean).join(' '));
      const exact = parsed.themeTerms.filter(t => containsTopic(text, t));
      const related = relatedTerms.filter(t => containsTopic(text, t));
      const semantic = semanticScores?.get(p.id);
      if (exact.length || related.length || semantic !== undefined) linkedEvidence.set(p.id, {
        projectId: p.id, title: p.title, exact, related, semantic, strength: exact.length * 4 + Math.min(3, related.length) + (semantic ?? 0)*3,
      });
    }
  }

  for (const [index, rec] of pool.entries()) {
    // Hard entity kind filter when explicitly requested
    if (parsed.entityKinds.length > 0 && !parsed.entityKinds.includes(rec.kind)) continue;

    // Hard philanthropic filter
    if (parsed.requirePhilanthropic && rec.kind === 'funder') {
      const isPhil = /foundation|trust|wellcome|gates|simons|sloan|moore|templeton|charity|endowment|fund\b|institute|society/i.test(rec.label);
      if (!isPhil) continue;
    }

    // Hard amount constraint (never treat missing as 0 -> mark needs verification or exclude when strict)
    if (parsed.minAmount !== null) {
      if (rec.amount === null || rec.amount < parsed.minAmount) continue;
    }
    if (parsed.maxAmount !== null) {
      if (rec.amount === null || rec.amount > parsed.maxAmount) continue;
    }

    // Hard deadline constraint for opportunities
    if (parsed.maxDeadlineDays !== null && rec.kind === 'opportunity' && rec.entity.kind === 'opportunity') {
      const dl = computeDeadlineInfo(rec.entity.item.deadline, rec.entity.item.deadlineKind, rec.entity.item.status);
      if (dl.daysRemaining === null || dl.daysRemaining < 0 || dl.daysRemaining > parsed.maxDeadlineDays) {
        continue;
      }
    } else if (parsed.maxDeadlineDays !== null && rec.kind !== 'opportunity') {
      continue;
    }

    // Geo filter
    let geoMatched = parsed.geoTerms.length === 0;
    if (!geoMatched) {
      const geoTxt = getEntityGeoText(rec);
      geoMatched = parsed.geoTerms.some((gt) => geoTxt.includes(gt));
      if (!geoMatched) continue;
    }

    // Interdisciplinary filter
    if (parsed.requireInterdisciplinary && parsed.disciplines.length >= 2) {
      const hitDiscs = parsed.disciplines.filter((d) =>
        rec.classification.mix.some((m) => m.id === d) || rec.searchText.includes(d.split('_')[0])
      );
      if (hitDiscs.length < 2 && !rec.classification.isMultidisciplinary) continue;
    }

    // Semantic / BM25 scoring
    let score = 0;
    const matchedReasons: string[] = [];
    const txt = topicTexts[index];

    // Direct query phrase boost
    if (containsTopic(txt, queryTopic)) {
      score += 30;
      matchedReasons.push(rec.searchText.includes(trimmed.toLowerCase()) ? 'Exact phrase match' : 'Spelling / word-family match');
    }

    // Primary theme tokens (IDF weighted)
    let exactTermHits = 0;
    const hitWords: string[] = [];
    for (const term of parsed.themeTerms) {
      if (containsTopic(txt, term)) {
        const idf = Math.log(1 + (N - (df.get(term) || 0) + 0.5) / ((df.get(term) || 0) + 0.5));
        score += 12 + Math.min(20, idf * 4.5);
        exactTermHits += 1;
        if (hitWords.length < 3) hitWords.push(term);
      }
    }
    if (hitWords.length > 0) matchedReasons.push(`Matches: ${hitWords.join(', ')}`);

    // Semantic expanded concepts
    const relatedHits: string[] = [];
    let conceptHits = 0;
    for (const term of parsed.expandedTerms) {
      if (parsed.themeTerms.includes(term)) continue;
      if (containsTopic(txt, term)) {
        score += 6;
        conceptHits += 1;
        if (relatedHits.length < 4) relatedHits.push(term);
      }
    }
    if (conceptHits > 0) matchedReasons.push(`Related concepts: ${relatedHits.join(', ')}`);

    // Search linked research for individuals even when provider discipline labels
    // are missing. Preserve explicit evidence and label the association honestly.
    let projectEvidence: { projectId: string; title: string; exact: string[]; related: string[]; strength: number; semantic?: number } | undefined;
    if (rec.entity.kind === 'scientist') {
      for (const id of rec.entity.item.projectIds) {
        const candidate = linkedEvidence.get(id);
        if (candidate && (!projectEvidence || candidate.strength > projectEvidence.strength)) projectEvidence = candidate;
      }
      if (projectEvidence) {
        score += projectEvidence.exact.length ? 25 : 10;
        const terms = [...projectEvidence.exact, ...projectEvidence.related].slice(0, 4).join(', ');
        matchedReasons.push(`Linked research: ${projectEvidence.title} · ${terms ? 'Evidence terms: '+terms : 'AI semantic association'} · Research association; professional title not verified`);
      } else if (researcherTopicIntent && parsed.themeTerms.length) {
        // Do not label a person a domain expert just because their employer has
        // a relevant word in its name.
        continue;
      }
    }

    // Model scores supplement lexical evidence; structured filters above remain
    // mandatory. For people, associations come only from real linked projects.
    let semanticSimilarity: number | undefined = semanticScores?.get(rec.id) ?? projectEvidence?.semantic;
    if (rec.entity.kind === 'organization' || rec.entity.kind === 'funder') {
      const ids = rec.entity.kind === 'organization' ? rec.entity.item.projectIds :
        [...rec.entity.item.loadedProjectIds, ...rec.entity.item.opportunityIds];
      for (const id of ids) {
        const similarity = semanticScores?.get(id);
        if (similarity !== undefined && (semanticSimilarity === undefined || similarity > semanticSimilarity)) {
          semanticSimilarity = similarity;
        }
      }
    }
    if (semanticSimilarity !== undefined) {
      score += 32 * semanticSimilarity;
      matchedReasons.push(`AI semantic similarity: ${semanticSimilarity.toFixed(2)} (candidate, not a probability)`);
    }

    // Discipline boost
    if (parsed.disciplines.length > 0) {
      const discHit = parsed.disciplines.filter(
        (d) => rec.classification.primaryId === d || rec.classification.mix.some((m) => m.id === d && m.weight >= 0.16)
      );
      if (discHit.length > 0) {
        score += 18 * discHit.length;
        if (rec.entity.kind === 'project' && rec.entity.item.phase2b) matchedReasons.push(projectDisciplineBasis(rec.entity.item, rec.classification));
      } // Discipline classification is a ranking signal, not an exclusion for relevant text.
    }

    // Require textual relevance when user provided specific thematic terms
    const hasHardOnly =
      parsed.themeTerms.length === 0 &&
      (parsed.minAmount !== null || parsed.maxDeadlineDays !== null || parsed.geoLabel !== null || parsed.entityKinds.length > 0 || parsed.disciplines.length > 0);

    if (!hasHardOnly && parsed.themeTerms.length > 0 && exactTermHits === 0 && conceptHits === 0 && !projectEvidence && semanticSimilarity === undefined) {
      continue;
    }

    // Eligibility verification flag for career-stage / geo opportunity queries
    if (rec.kind === 'opportunity' && rec.entity.kind === 'opportunity') {
      const elig = (rec.entity.item.eligibility || '').trim();
      if (!elig || parsed.careerStages.length > 0) {
        const confirmedEarly = parsed.careerStages.includes('early_career') && /early|postdoc|new investigator|fellow|junior/i.test(elig);
        if (!confirmedEarly) needsVerificationIds.add(rec.id);
      }
    }

    if (geoMatched && parsed.geoLabel) matchedReasons.push(`Region: ${parsed.geoLabel}`);
    if (parsed.minAmount !== null && rec.amount !== null) matchedReasons.push('Meets funding threshold');
    if (parsed.maxDeadlineDays !== null && rec.kind === 'opportunity') matchedReasons.push(`Closes ≤ ${parsed.maxDeadlineDays}d`);

    const finalScore = Math.min(100, Math.round(score > 0 ? Math.min(99, 24 + score) : 65));
    directMatchIds.add(rec.id);
    if (projectEvidence) researchEvidenceById.set(rec.id, { projectId: projectEvidence.projectId, title: projectEvidence.title });
    scoreById.set(rec.id, finalScore);
    reasonById.set(rec.id, matchedReasons.join(' · ') || 'Matches structured filter');
  }

  // Fast overflow pass: when the visual layout caps rendered projects/orgs at high coverage,
  // still evaluate ALL remaining loaded dataset.projects so search covers 100% of loaded records.
  const canSearchOverflowProjects =
    dataset.projects.length > layout.projects.length &&
    (parsed.entityKinds.length === 0 || parsed.entityKinds.includes('project')) &&
    parsed.maxDeadlineDays === null &&
    !parsed.requirePhilanthropic;

  const extraProjectMatchIds = new Set<string>();
  if (canSearchOverflowProjects) {
    const inPool = new Set<string>();
    for (const r of layout.projects) inPool.add(r.id);

    const hasTheme = parsed.themeTerms.length > 0;
    const hasHardOnly =
      !hasTheme &&
      (parsed.minAmount !== null ||
        parsed.maxAmount !== null ||
        parsed.geoLabel !== null ||
        parsed.entityKinds.length > 0 ||
        parsed.disciplines.length > 0);
    const relatedTerms = parsed.expandedTerms.filter((t) => !parsed.themeTerms.includes(t));

    for (let i = 0; i < dataset.projects.length; i++) {
      const p = dataset.projects[i];
      if (inPool.has(p.id)) continue;

      const amtNum = p.amount !== null && p.amount !== undefined && p.amount !== '' ? Number(p.amount) : null;
      const validAmt = amtNum && Number.isFinite(amtNum) && amtNum > 0 ? amtNum : null;
      if (parsed.minAmount !== null && (validAmt === null || validAmt < parsed.minAmount)) continue;
      if (parsed.maxAmount !== null && (validAmt === null || validAmt > parsed.maxAmount)) continue;

      if (parsed.geoTerms.length > 0) {
        const geoTxt = `${p.provider || ''} ${p.url || ''} ${p.orgs?.map((x) => x.name).join(' ') || ''} ${p.funders?.map((f) => f.name).join(' ') || ''}`.toLowerCase();
        if (!parsed.geoTerms.some((gt) => geoTxt.includes(gt))) continue;
      }

      const cls = parsed.disciplines.length ? classifyProjectDiscipline(p) : null;
      const discHit = cls ? parsed.disciplines.some(d => cls.primaryId === d || cls.mix.some(m => m.id === d && m.weight >= 0.16)) : false;
      const semSim = semanticScores?.get(p.id);
      const rawLower = (p._search || p.title || '').toLowerCase();
      // Fast bailout before full normalization when neither semantic hit nor any expanded term could match
      let maybeHit = semSim !== undefined || hasHardOnly || discHit;
      if (!maybeHit && hasTheme) {
        for (let t = 0; t < parsed.themeTerms.length; t++) {
          const tok = parsed.themeTerms[t];
          if (rawLower.includes(tok.slice(0, Math.min(tok.length, 4)))) { maybeHit = true; break; }
        }
        if (!maybeHit) {
          for (let t = 0; t < relatedTerms.length; t++) {
            const tok = relatedTerms[t];
            if (rawLower.includes(tok.slice(0, Math.min(tok.length, 4)))) { maybeHit = true; break; }
          }
        }
      }
      if (!maybeHit) continue;

      const txt = normalizeTopicText(rawLower);
      let score = 0;
      const matchedReasons: string[] = [];
      let exactTermHits = 0;
      let conceptHits = 0;

      if (hasTheme && containsTopic(txt, queryTopic)) {
        score += 30;
        matchedReasons.push('Exact / spelling match');
      }
      for (const term of parsed.themeTerms) {
        if (containsTopic(txt, term)) {
          const idf = Math.log(1 + (N - (df.get(term) || 0) + 0.5) / ((df.get(term) || 0) + 0.5));
          score += 12 + Math.min(20, idf * 4.5);
          exactTermHits += 1;
        }
      }
      if (exactTermHits > 0) matchedReasons.push(`Matches: ${parsed.themeTerms.filter((t) => containsTopic(txt, t)).slice(0, 3).join(', ')}`);
      for (const term of relatedTerms) {
        if (containsTopic(txt, term)) {
          score += 6;
          conceptHits += 1;
        }
      }
      if (semSim !== undefined) {
        score += 32 * semSim;
        matchedReasons.push(`AI semantic similarity: ${semSim.toFixed(2)}`);
      }
      if (discHit) {
        score += 18;
        if (p.phase2b) matchedReasons.push(projectDisciplineBasis(p, cls!));
      }
      if (!hasHardOnly && hasTheme && exactTermHits === 0 && conceptHits === 0 && semSim === undefined && !discHit) continue;

      const finalScore = Math.min(100, Math.round(score > 0 ? Math.min(99, 24 + score) : 65));
      directMatchIds.add(p.id);
      extraProjectMatchIds.add(p.id);
      scoreById.set(p.id, finalScore);
      reasonById.set(p.id, matchedReasons.join(' · ') || 'Matches loaded project archive filter');
    }
  }

  // Keep all direct matches available to both the graph and paginated text view.
  const rankedIds = [...directMatchIds].sort((a, b) => (scoreById.get(b) || 0) - (scoreById.get(a) || 0));
  const keptDirect = directMatchIds;
  const matchCounts: Partial<Record<UniverseNodeKind, number>> = {};
  for (const r of pool) {
    if (keptDirect.has(r.id)) matchCounts[r.kind] = (matchCounts[r.kind] || 0) + 1;
  }
  if (extraProjectMatchIds.size > 0) {
    matchCounts.project = (matchCounts.project || 0) + extraProjectMatchIds.size;
  }

  // Build contextual neighbors (e.g., funders of matched calls, scientists/orgs linked to matched projects)
  for (const e of layout.edges.funding) {
    if (keptDirect.has(e.projectId) && !keptDirect.has(e.funderId)) contextualIds.add(e.funderId);
    if (keptDirect.has(e.funderId) && !keptDirect.has(e.projectId)) contextualIds.add(e.projectId);
  }
  for (const e of layout.edges.opportunity) {
    if (keptDirect.has(e.oppId) && !keptDirect.has(e.funderId)) contextualIds.add(e.funderId);
  }
  for (const e of layout.edges.scientist) {
    if (keptDirect.has(e.projectId) && !keptDirect.has(e.scientistId)) contextualIds.add(e.scientistId);
    if (keptDirect.has(e.scientistId) && !keptDirect.has(e.projectId)) contextualIds.add(e.projectId);
  }
  for (const e of layout.edges.institution) {
    if (keptDirect.has(e.projectId) && !keptDirect.has(e.orgId)) contextualIds.add(e.orgId);
  }

  // Compute centroid of top 35 matches for animated 3D/2D camera fly-to
  const posById = new Map<string, { x: number; y: number; z: number }>();
  for (const r of pool) posById.set(r.id, r.pos);
  let cx = 0, cy = 0, cz = 0, cnt = 0;
  for (const id of rankedIds.slice(0, 35)) {
    const p = posById.get(id);
    if (p) { cx += p.x; cy += p.y; cz += p.z; cnt++; }
  }

  // Build concise human-readable filter summary
  const activeLabel: string[] = [];
  if (parsed.entityKinds.length > 0) activeLabel.push(`Type: ${parsed.entityKinds.join(', ')}`);
  if (parsed.disciplines.length > 0) activeLabel.push(`Disciplines: ${parsed.disciplines.length}`);
  if (parsed.geoLabel) activeLabel.push(`Region: ${parsed.geoLabel}`);
  if (parsed.minAmount !== null) activeLabel.push(`≥ ${parsed.currencyHint || '$'}${parsed.minAmount.toLocaleString('en-US')}`);
  if (parsed.maxDeadlineDays !== null) activeLabel.push(`Closes ≤ ${parsed.maxDeadlineDays}d`);
  if (parsed.careerStages.includes('early_career')) activeLabel.push('Early-career (verify)');
  if (parsed.requirePhilanthropic) activeLabel.push('Philanthropic focus');

  return {
    query: trimmed,
    parsed,
    activeLabel,
    directMatchIds: keptDirect,
    contextualIds,
    scoreById,
    reasonById,
    needsVerificationIds,
    researchEvidenceById,
    matchCount: directMatchIds.size,
    matchCounts,
    contextCount: contextualIds.size,
    centroid: cnt > 0 ? { x: cx / cnt, y: cy / cnt, z: cz / cnt } : null,
    engineLabel: semanticScores ? 'Hybrid keyword + Potion 8M semantic search (on device)' : 'On-device keyword and related-concept search ($0 / private)',
  };
}

