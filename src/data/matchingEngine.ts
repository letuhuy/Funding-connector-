import type {
  AsehOpportunity,
  AsehProject,
  DeadlineInfo,
  EligibilityStatus,
  FunderEntity,
  FunderProfile,
  MatchBreakdown,
  MatchWeights,
  ScientistEntity,
  ScientistProfile,
  ScientificQuestion,
} from '../types/commons';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'will',
  'have', 'has', 'had', 'not', 'but', 'into', 'over', 'more', 'other', 'such', 'their',
  'which', 'about', 'through', 'between', 'research', 'program', 'project', 'study',
  'support', 'grant', 'grants', 'funding', 'award', 'awards', 'fiscal', 'year', 'fy',
  'new', 'development', 'science', 'scientific', 'data', 'based', 'using', 'including',
  'under', 'within', 'also', 'can', 'may', 'all', 'any', 'both', 'each', 'its', 'our',
  'who', 'how', 'use', 'used', 'work', 'works', 'high', 'national', 'federal', 'united',
  'states', 'university', 'institute', 'center', 'office', 'division', 'department',
  'applications', 'application', 'eligible', 'applicants', 'opportunity', 'notice',
  'activities', 'services', 'system', 'systems', 'model', 'models', 'related', 'public',
  'provide', 'supports', 'supported', 'projects', 'programs', 'proposed', 'aims',
]);

// Deterministic synonym & domain expansion map for local semantic matching (no paid API)
const CONCEPT_GROUPS: string[][] = [
  ['climate', 'carbon', 'warming', 'emissions', 'atmosphere', 'atmospheric', 'weather', 'drought', 'flood', 'adaptation', 'resilience', 'greenhouse', 'meteorology', 'noaa'],
  ['ocean', 'marine', 'coastal', 'arctic', 'glacier', 'hydrology', 'water', 'watershed', 'aquatic', 'fisheries', 'sea', 'estuary', 'coral'],
  ['biodiversity', 'ecology', 'ecological', 'ecosystem', 'conservation', 'wildlife', 'species', 'forest', 'forestry', 'habitat', 'vegetation', 'soil', 'wetland'],
  ['energy', 'renewable', 'solar', 'wind', 'battery', 'batteries', 'grid', 'hydrogen', 'fusion', 'thermal', 'storage', 'power', 'decarbonization', 'photovoltaic'],
  ['ai', 'artificial intelligence', 'machine learning', 'deep learning', 'neural', 'nlp', 'algorithm', 'algorithms', 'computational', 'foundation model', 'robotics', 'autonomous', 'computer vision'],
  ['health', 'biomedical', 'clinical', 'disease', 'epidemiology', 'medicine', 'medical', 'therapy', 'patient', 'public health', 'mortality', 'diagnostics', 'nih'],
  ['mental health', 'psychology', 'psychiatry', 'behavioral', 'cognitive', 'depression', 'anxiety', 'wellbeing', 'addiction', 'neuroscience', 'brain'],
  ['genomics', 'genetics', 'gene', 'molecular', 'protein', 'crispr', 'sequencing', 'rna', 'dna', 'cell', 'cellular', 'bioinformatics', 'biomolecules', 'microbiome'],
  ['cancer', 'oncology', 'tumor', 'immunology', 'vaccine', 'infectious', 'pandemic', 'pathogen', 'virology', 'antibiotic', 'antimicrobial'],
  ['agriculture', 'food', 'crop', 'crops', 'nutrition', 'soil', 'farming', 'livestock', 'pest', 'agritech', 'drought', 'sustainability', 'rural'],
  ['materials', 'polymer', 'nanomaterial', 'semiconductor', 'quantum', 'catalyst', 'catalysis', 'superconductor', 'optics', 'photonics', 'metallurgy', 'graphene'],
  ['space', 'astronomy', 'astrophysics', 'satellite', 'planetary', 'nasa', 'aerospace', 'orbit', 'telescope', 'lunar', 'solar', 'aviation'],
  ['economics', 'economic', 'policy', 'governance', 'social', 'inequality', 'education', 'urban', 'cities', 'housing', 'transportation', 'mobility', 'labor'],
  ['cybersecurity', 'privacy', 'encryption', 'security', 'network', 'networks', 'software', 'distributed', 'computing', 'cloud', 'quantum'],
  ['chemistry', 'chemical', 'synthesis', 'spectroscopy', 'environmental chemistry', 'toxicology', 'pollution', 'remediation', 'plastics', 'microplastics'],
  ['history', 'archaeology', 'heritage', 'culture', 'cultural', 'humanities', 'literature', 'linguistics', 'philosophy', 'museum', 'anthropology'],
];

const TOKEN_TO_GROUP = new Map<string, number[]>();
CONCEPT_GROUPS.forEach((group, idx) => {
  for (const term of group) {
    const clean = term.toLowerCase();
    const arr = TOKEN_TO_GROUP.get(clean) || [];
    arr.push(idx);
    TOKEN_TO_GROUP.set(clean, arr);
  }
});

export function tokenizeText(text: string): string[] {
  if (!text) return [];
  const raw = text.toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) || [];
  return raw.filter((t) => !STOP_WORDS.has(t));
}

export function extractKeywordsFromText(text: string, limit = 14): string[] {
  const tokens = tokenizeText(text);
  const counts = new Map<string, number>();
  for (const t of tokens) {
    counts.set(t, (counts.get(t) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, limit)
    .map(([k]) => k);
}

function getConceptSet(tokens: string[], fullTextLower: string): Set<number> {
  const concepts = new Set<number>();
  for (const t of tokens) {
    const groups = TOKEN_TO_GROUP.get(t);
    if (groups) groups.forEach((g) => concepts.add(g));
  }
  for (const [phrase, groups] of TOKEN_TO_GROUP.entries()) {
    if (phrase.includes(' ') && fullTextLower.includes(phrase)) {
      groups.forEach((g) => concepts.add(g));
    }
  }
  return concepts;
}

/**
 * Compatibility color mapping (strictly continuous green -> yellow -> orange -> red, gray for insufficient info)
 */
export function getCompatibilityStyle(score: number | null): {
  band: MatchBreakdown['band'];
  label: string;
  color: string;
  darkColor: string;
} {
  if (score === null || Number.isNaN(score)) {
    return {
      band: 'insufficient',
      label: 'Insufficient info',
      color: '#64748B',
      darkColor: '#7A8CA3',
    };
  }
  const s = Math.max(0, Math.min(100, score));
  if (s >= 78) {
    return {
      band: 'very_strong',
      label: 'Very strong match',
      color: '#14532D',
      darkColor: '#22C55E',
    };
  }
  if (s >= 60) {
    return {
      band: 'strong',
      label: 'Strong match',
      color: '#4D7C0F',
      darkColor: '#84CC16',
    };
  }
  if (s >= 42) {
    return {
      band: 'moderate',
      label: 'Moderate match',
      color: '#CA8A04',
      darkColor: '#EAB308',
    };
  }
  if (s >= 25) {
    return {
      band: 'weak',
      label: 'Weak match',
      color: '#EA580C',
      darkColor: '#FB923C',
    };
  }
  return {
    band: 'very_weak',
    label: 'Very weak match',
    color: '#B91C1C',
    darkColor: '#F87171',
  };
}

/**
 * Continuous RGB interpolation across red -> orange -> yellow -> light green -> dark green
 */
export function interpolateCompatibilityColor(score: number | null, isDark: boolean): string {
  if (score === null || Number.isNaN(score)) {
    return isDark ? '#64748B' : '#7C8794';
  }
  const s = Math.max(0, Math.min(100, score)) / 100;
  const stops: Array<[number, [number, number, number]]> = isDark
    ? [
        [0.0, [248, 113, 113]], // red
        [0.25, [251, 146, 60]], // orange
        [0.5, [250, 204, 21]],  // yellow
        [0.75, [132, 204, 22]], // light green
        [1.0, [22, 163, 74]],   // dark/rich green
      ]
    : [
        [0.0, [185, 28, 28]],   // red
        [0.25, [234, 88, 12]],  // orange
        [0.5, [202, 138, 4]],   // yellow/ochre
        [0.75, [101, 163, 13]], // light green
        [1.0, [20, 83, 45]],    // dark green
      ];

  let lo = stops[0];
  let hi = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i++) {
    if (s >= stops[i][0] && s <= stops[i + 1][0]) {
      lo = stops[i];
      hi = stops[i + 1];
      break;
    }
  }
  const span = hi[0] - lo[0] || 1;
  const t = (s - lo[0]) / span;
  const r = Math.round(lo[1][0] + (hi[1][0] - lo[1][0]) * t);
  const g = Math.round(lo[1][1] + (hi[1][1] - lo[1][1]) * t);
  const b = Math.round(lo[1][2] + (hi[1][2] - lo[1][2]) * t);
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Reference date uses real current date unless far from snapshot; keep it transparent and exact.
 */
export function getReferenceDate(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function computeDeadlineInfo(
  deadline: string | null | undefined,
  deadlineKind: string | undefined,
  status: string | undefined,
  refDate: Date = getReferenceDate()
): DeadlineInfo {
  if (deadlineKind === 'rolling') {
    return {
      kind: 'rolling',
      daysRemaining: null,
      displayDate: 'Rolling intake',
      shortLabel: 'Rolling',
      exactLabel: 'Rolling deadline (verify cycle dates with funder)',
    };
  }
  if (!deadline) {
    return {
      kind: 'missing',
      daysRemaining: null,
      displayDate: 'Not reported',
      shortLabel: 'Unknown',
      exactLabel: 'Deadline not reported in source snapshot',
    };
  }
  const parsed = new Date(`${deadline.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return {
      kind: 'missing',
      daysRemaining: null,
      displayDate: 'Invalid date',
      shortLabel: 'Unknown',
      exactLabel: 'Unparseable deadline date',
    };
  }
  const days = Math.round((parsed.getTime() - refDate.getTime()) / 86400000);
  const formatted = parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const isEstimated = deadlineKind === 'estimated' || status === 'forecast';

  if (days < 0) {
    return {
      kind: 'expired',
      daysRemaining: days,
      displayDate: formatted,
      shortLabel: `${Math.abs(days)}d ago`,
      exactLabel: `Closed ${Math.abs(days)} days ago (${formatted})`,
    };
  }

  const friendlySpan =
    days === 0
      ? 'Today'
      : days === 1
        ? '1d left'
        : days < 60
          ? `${days}d`
          : days < 365
            ? `${Math.round(days / 30.4)}mo (${days}d)`
            : days > 3650
              ? `>10y (${formatted.slice(-4)})`
              : `${(days / 365).toFixed(1)}y`;

  return {
    kind: isEstimated ? 'estimated' : 'dated',
    daysRemaining: days,
    displayDate: isEstimated ? `Est. ${formatted}` : formatted,
    shortLabel: isEstimated ? `Est. ${days < 60 ? `${days}d` : friendlySpan.replace(/ \(.+\)/, '')}` : friendlySpan.replace(/ \(.+\)/, ''),
    exactLabel: isEstimated
      ? `Forecast deadline · ~${days.toLocaleString('en-US')} days (${formatted})`
      : days === 0
        ? `Due today (${formatted})`
        : `${days.toLocaleString('en-US')} days remaining (${formatted})`,
  };
}

export function formatMoney(amount: string | number | null | undefined, currency: string | null | undefined): string {
  if (amount === null || amount === undefined || amount === '') return 'Not reported';
  const n = Number(amount);
  if (!Number.isFinite(n)) return 'Not reported';
  if (n === 0) return 'Not specified (0 reported)';
  const curr = currency ? `${currency} ` : '';
  if (n >= 1_000_000_000) return `${curr}${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${curr}${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${curr}${Math.round(n / 1_000).toLocaleString('en-US')}k`;
  return `${curr}${Math.round(n).toLocaleString('en-US')}`;
}

export function formatExactMoney(amount: string | number | null | undefined, currency: string | null | undefined): string {
  if (amount === null || amount === undefined || amount === '') return 'Not reported';
  const n = Number(amount);
  if (!Number.isFinite(n) || n === 0) return n === 0 ? 'Not specified (source lists 0)' : 'Not reported';
  return `${currency ? `${currency} ` : ''}${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

function checkEligibility(
  text: string | null | undefined,
  profile: ScientistProfile
): { status: EligibilityStatus; note: string; score: number } {
  if (!text || text.trim().length < 8) {
    return {
      status: 'unknown',
      note: 'Eligibility text not provided in source snapshot. Verify directly with funder.',
      score: 50,
    };
  }
  const lower = text.toLowerCase();
  const isAcademic = /institution|higher education|universit|research|nonprofit|non-profit|unrestricted|any entity/i.test(lower);
  const onlyGovTribal =
    /(state governments|tribal governments|city or township|county governments|native american tribal)/.test(lower) &&
    !/(higher education|nonprofits|universities|unrestricted|private institutions|public and state controlled institutions)/.test(lower);

  const foreignEligible = !/(u\.s\. only|us citizens only|foreign entities are not eligible|domestic only)/i.test(lower);
  const userOutsideUS =
    profile.location.length > 0 &&
    !/(united states|usa|\bus\b|california|massachusetts|new york|boston|stanford|berkeley|mit|washington|texas|seattle|chicago|michigan|pennsylvania|harvard|princeton|columbia)/i.test(
      profile.location
    );

  if (onlyGovTribal && profile.institution && !/(government|tribe|municipal|county|state agency)/i.test(profile.institution)) {
    return {
      status: 'constrained',
      note: 'Source eligibility appears restricted to government, municipal, or tribal entities rather than academic institutions.',
      score: 12,
    };
  }

  if (!foreignEligible && userOutsideUS) {
    return {
      status: 'constrained',
      note: 'Notice indicates domestic / U.S. eligibility restriction relative to your listed location.',
      score: 20,
    };
  }

  if (isAcademic) {
    return {
      status: 'eligible',
      note: 'Appears open to higher education, nonprofit, or research institutions (verify exact call rules).',
      score: 88,
    };
  }

  return {
    status: 'unknown',
    note: 'Eligibility requires manual verification against the official solicitation.',
    score: 55,
  };
}

function evaluateFundingFit(
  minAmt: number | null,
  maxAmt: number | null,
  oppCurrency: string | null | undefined,
  desiredMin: number | null,
  desiredMax: number | null,
  desiredCurrency: string
): { score: number | null; note: string } {
  const effectiveAmt = maxAmt && maxAmt > 0 ? maxAmt : minAmt && minAmt > 0 ? minAmt : null;
  if (!effectiveAmt) {
    return { score: null, note: 'Award amount not reported in source data.' };
  }
  if (!desiredMin && !desiredMax) {
    return { score: 65, note: 'No target funding range set in your profile.' };
  }
  if (oppCurrency && desiredCurrency && oppCurrency !== desiredCurrency) {
    return {
      score: null,
      note: `Different currencies (${oppCurrency} vs ${desiredCurrency}) — no automatic conversion applied.`,
    };
  }
  const lo = desiredMin ?? 0;
  const hi = desiredMax ?? lo * 4;
  const oppLo = minAmt && minAmt > 0 ? minAmt : effectiveAmt * 0.25;
  const oppHi = maxAmt && maxAmt > 0 ? maxAmt : effectiveAmt;

  if (oppHi >= lo && oppLo <= hi) {
    return {
      score: 92,
      note: `Award ceiling (${formatMoney(oppHi, oppCurrency)}) overlaps your target range.`,
    };
  }
  if (oppHi < lo) {
    const ratio = oppHi / Math.max(lo, 1);
    return {
      score: Math.round(Math.max(15, ratio * 75)),
      note: `Maximum award (${formatMoney(oppHi, oppCurrency)}) is below your minimum target (${formatMoney(lo, desiredCurrency)}).`,
    };
  }
  // oppLo > hi (large institutional program)
  const ratio = hi / Math.max(oppLo, 1);
  return {
    score: Math.round(Math.max(30, 45 + ratio * 40)),
    note: `Large program scale (${formatMoney(oppHi, oppCurrency)}) exceeds your individual target; may fit consortium or multi-year scope.`,
  };
}

function normalizedWeightedAverage(items: Array<{ value: number | null; weight: number }>): number | null {
  let num = 0;
  let den = 0;
  for (const item of items) {
    if (item.value !== null && item.weight > 0) {
      num += item.value * item.weight;
      den += item.weight;
    }
  }
  if (den === 0) return null;
  return Math.round(num / den);
}

export function matchScientistToOpportunity(
  profile: ScientistProfile,
  opp: AsehOpportunity,
  weights: MatchWeights
): MatchBreakdown {
  const oppText = `${opp.title || ''} ${opp.summary || ''} ${(opp.funders || []).map((f) => f.name).join(' ')}`;
  const oppLower = oppText.toLowerCase();
  const hasRichText = (opp.summary || '').trim().length >= 30 || (opp.title || '').trim().length >= 20;

  const profileTerms = [
    ...profile.disciplines,
    ...profile.topics,
    ...profile.questions,
    profile.priorWork,
  ]
    .filter(Boolean)
    .join(' ');
  const profileTokens = [...new Set(tokenizeText(profileTerms))];
  const methodTokens = [...new Set(tokenizeText(profile.methods.join(' ')))];
  const communityTokens = [...new Set(tokenizeText(profile.communities.join(' ')))];

  const oppTokens = tokenizeText(oppText);
  const oppTokenSet = new Set(oppTokens);

  if (profileTokens.length === 0 || !hasRichText) {
    const st = getCompatibilityStyle(null);
    return {
      score: null,
      ...st,
      matchedTerms: [],
      semanticScore: null,
      disciplineScore: null,
      methodScore: null,
      fundingFitScore: null,
      eligibilityStatus: 'unknown',
      eligibilityNote: 'Insufficient text in profile or solicitation to compute compatibility.',
      communityScore: null,
      reasons: ['Insufficient information available to score this opportunity.'],
      warnings: ['Add disciplines, topics, or methods in your profile for stronger matching.'],
    };
  }

  // Exact keyword overlap
  const matchedTerms: string[] = [];
  for (const t of profileTokens) {
    if (oppTokenSet.has(t) || (t.length >= 5 && oppLower.includes(t))) {
      matchedTerms.push(t);
    }
  }

  // Concept group semantic overlap
  const profConcepts = getConceptSet(profileTokens, profileTerms.toLowerCase());
  const oppConcepts = getConceptSet(oppTokens, oppLower);
  const sharedConcepts = [...profConcepts].filter((c) => oppConcepts.has(c));

  const kwRatio = Math.min(1, matchedTerms.length / Math.max(3, Math.min(8, profileTokens.length * 0.4)));
  const conceptRatio = profConcepts.size > 0 ? sharedConcepts.length / Math.min(profConcepts.size, 4) : 0;
  const semanticScore = Math.round(Math.min(100, kwRatio * 62 + Math.min(1, conceptRatio) * 44));

  // Discipline alignment
  const discTokens = [...new Set(tokenizeText(profile.disciplines.join(' ')))];
  let discHits = 0;
  for (const dt of discTokens) {
    if (oppLower.includes(dt)) discHits++;
  }
  const discConcepts = getConceptSet(discTokens, profile.disciplines.join(' ').toLowerCase());
  const discConceptHits = [...discConcepts].filter((c) => oppConcepts.has(c)).length;
  const disciplineScore =
    discTokens.length > 0
      ? Math.round(Math.min(100, (discHits / Math.max(1, Math.min(4, discTokens.length))) * 68 + discConceptHits * 24))
      : null;

  // Methods alignment
  let methodHits = 0;
  const matchedMethods: string[] = [];
  for (const mt of methodTokens) {
    if (oppTokenSet.has(mt) || (mt.length >= 5 && oppLower.includes(mt))) {
      methodHits++;
      matchedMethods.push(mt);
    }
  }
  const methodScore =
    methodTokens.length > 0
      ? Math.round(Math.min(100, (methodHits / Math.max(1, Math.min(3, methodTokens.length))) * 88))
      : null;

  // Funding fit (distinguish missing from zero!)
  const maxAmt = opp.max !== null && opp.max !== undefined && opp.max !== '' ? Number(opp.max) : null;
  const minAmt = opp.min !== null && opp.min !== undefined && opp.min !== '' ? Number(opp.min) : null;
  const fundFit = evaluateFundingFit(
    minAmt && Number.isFinite(minAmt) && minAmt > 0 ? minAmt : null,
    maxAmt && Number.isFinite(maxAmt) && maxAmt > 0 ? maxAmt : null,
    opp.currency,
    profile.desiredFundingMin,
    profile.desiredFundingMax,
    profile.desiredCurrency
  );

  // Eligibility check (hard constraint awareness)
  const elig = checkEligibility(opp.eligibility, profile);

  // Community / agency alignment
  let commHits = 0;
  for (const ct of communityTokens) {
    if (oppLower.includes(ct)) commHits++;
  }
  const communityScore =
    communityTokens.length > 0
      ? Math.round(Math.min(100, commHits > 0 ? 58 + commHits * 18 : sharedConcepts.length > 0 ? 45 : 22))
      : null;

  let totalScore = normalizedWeightedAverage([
    { value: semanticScore, weight: weights.semantic },
    { value: disciplineScore, weight: weights.discipline },
    { value: methodScore, weight: weights.methods },
    { value: fundFit.score, weight: weights.fundingFit },
    { value: elig.score, weight: weights.eligibility * 0.65 },
    { value: communityScore, weight: weights.community * 0.5 },
  ]);

  // Apply hard-constraint cap if clearly restricted to incompatible entity types
  const warnings: string[] = [];
  if (elig.status === 'constrained' && totalScore !== null) {
    totalScore = Math.min(totalScore, 34);
    warnings.push(elig.note);
  } else if (elig.status === 'unknown') {
    warnings.push('Eligibility is unverified in the snapshot — confirm directly with the agency.');
  }
  if (!opp.max || Number(opp.max) === 0) {
    warnings.push('Award amount is not reported in the source record (not treated as zero).');
  }
  if (!opp.deadline) {
    warnings.push('Application deadline is missing from the source snapshot.');
  }

  const style = getCompatibilityStyle(totalScore);
  const reasons: string[] = [];
  if (matchedTerms.length > 0) {
    reasons.push(`Direct topic overlap: ${matchedTerms.slice(0, 6).join(', ')}.`);
  }
  if (sharedConcepts.length > 0) {
    const labels = sharedConcepts.slice(0, 3).map((idx) => CONCEPT_GROUPS[idx][0]);
    reasons.push(`Shared research domain clusters: ${labels.join(', ')}.`);
  }
  if (matchedMethods.length > 0) {
    reasons.push(`Methodological overlap: ${matchedMethods.slice(0, 4).join(', ')}.`);
  }
  if (fundFit.score !== null) {
    reasons.push(fundFit.note);
  }
  if (elig.status === 'eligible') {
    reasons.push('Eligibility text includes academic/research organizations.');
  }
  if (reasons.length === 0) {
    reasons.push('Low lexical and domain overlap with your current profile keywords.');
  }

  return {
    score: totalScore,
    ...style,
    matchedTerms: matchedTerms.slice(0, 10),
    semanticScore,
    disciplineScore,
    methodScore,
    fundingFitScore: fundFit.score,
    eligibilityStatus: elig.status,
    eligibilityNote: elig.note,
    communityScore,
    reasons,
    warnings,
  };
}

export function matchScientistToProject(
  profile: ScientistProfile,
  project: AsehProject
): MatchBreakdown {
  const text = `${project.title} ${project.summary || ''} ${project.discipline || ''} ${(project.topics || []).join(' ')}`;
  const lower = text.toLowerCase();
  const profileText = [...profile.disciplines, ...profile.topics, ...profile.methods, ...profile.questions].join(' ');
  const profileTokens = [...new Set(tokenizeText(profileText))];
  const projTokens = tokenizeText(text);
  const projSet = new Set(projTokens);

  if (profileTokens.length === 0) {
    return {
      score: null,
      ...getCompatibilityStyle(null),
      matchedTerms: [],
      semanticScore: null,
      disciplineScore: null,
      methodScore: null,
      fundingFitScore: null,
      eligibilityStatus: 'unknown',
      eligibilityNote: 'Observed historical or active research record.',
      communityScore: null,
      reasons: ['Add topics to your profile to measure alignment with projects.'],
      warnings: [],
    };
  }

  const matched = profileTokens.filter((t) => projSet.has(t) || (t.length >= 5 && lower.includes(t)));
  const profConcepts = getConceptSet(profileTokens, profileText.toLowerCase());
  const projConcepts = getConceptSet(projTokens, lower);
  const sharedConcepts = [...profConcepts].filter((c) => projConcepts.has(c));

  const kwScore = Math.min(100, (matched.length / Math.max(2, Math.min(6, profileTokens.length * 0.35))) * 70);
  const concScore = profConcepts.size > 0 ? Math.min(100, (sharedConcepts.length / Math.min(profConcepts.size, 3)) * 80) : 0;
  const score = Math.round(Math.min(100, kwScore * 0.65 + concScore * 0.35));

  return {
    score,
    ...getCompatibilityStyle(score),
    matchedTerms: matched.slice(0, 8),
    semanticScore: score,
    disciplineScore: project.discipline && profile.disciplines.some((d) => lower.includes(d.toLowerCase().split(' ')[0])) ? 82 : null,
    methodScore: null,
    fundingFitScore: null,
    eligibilityStatus: 'unknown',
    eligibilityNote: 'Observed grant award — not an open application call.',
    communityScore: null,
    reasons: [
      matched.length ? `Overlapping terms: ${matched.slice(0, 5).join(', ')}.` : 'Limited direct keyword overlap.',
      project.status === 'active'
        ? 'Currently active research project in the ASEH snapshot.'
        : 'Historical completed project offering evidence and potential collaborator context.',
    ],
    warnings: ['Source record does not indicate whether this team is actively seeking collaborators or funding.'],
  };
}

export function matchScientistToScientist(
  profile: ScientistProfile,
  scientist: ScientistEntity
): MatchBreakdown {
  const text = `${scientist.disciplines.join(' ')} ${scientist.topics.join(' ')} ${scientist.orgs.join(' ')} ${scientist.funders.join(' ')}`;
  const lower = text.toLowerCase();
  const profileText = [...profile.disciplines, ...profile.topics, ...profile.methods].join(' ');
  const profileTokens = [...new Set(tokenizeText(profileText))];
  const sciTokens = tokenizeText(text);
  const sciSet = new Set(sciTokens);

  const matched = profileTokens.filter((t) => sciSet.has(t) || (t.length >= 5 && lower.includes(t)));
  const profConcepts = getConceptSet(profileTokens, profileText.toLowerCase());
  const sciConcepts = getConceptSet(sciTokens, lower);
  const shared = [...profConcepts].filter((c) => sciConcepts.has(c));

  if (profileTokens.length === 0 || text.trim().length < 5) {
    return {
      score: null,
      ...getCompatibilityStyle(null),
      matchedTerms: [],
      semanticScore: null,
      disciplineScore: null,
      methodScore: null,
      fundingFitScore: null,
      eligibilityStatus: 'unknown',
      eligibilityNote: 'Public source record only — consent to contact not verified.',
      communityScore: null,
      reasons: ['Insufficient topic metadata for this scientist record.'],
      warnings: ['Researcher derived from public grant records; not a registered platform account.'],
    };
  }

  const score = Math.round(
    Math.min(
      100,
      Math.min(1, matched.length / 4) * 65 + Math.min(1, shared.length / Math.max(1, Math.min(3, profConcepts.size))) * 35
    )
  );
  return {
    score,
    ...getCompatibilityStyle(score),
    matchedTerms: matched.slice(0, 8),
    semanticScore: score,
    disciplineScore: null,
    methodScore: null,
    fundingFitScore: null,
    eligibilityStatus: 'unknown',
    eligibilityNote: 'Publicly linked researcher identity (not a registered user account).',
    communityScore: null,
    reasons: [
      matched.length ? `Shared research topics: ${matched.slice(0, 5).join(', ')}.` : 'Adjacent domain overlap.',
      `Linked to ${scientist.projectIds.length} grant project${scientist.projectIds.length === 1 ? '' : 's'} in the ASEH browse sample.`,
    ],
    warnings: ['Identity is source-specific and not cross-provider disambiguated.'],
  };
}

export function matchFunderToProject(
  profile: FunderProfile,
  project: AsehProject,
  weights: MatchWeights
): MatchBreakdown {
  const projText = `${project.title} ${project.summary || ''} ${project.discipline || ''} ${(project.topics || []).join(' ')}`;
  const projLower = projText.toLowerCase();
  const funderText = [...profile.disciplines, ...profile.topics, profile.mission, ...profile.societalOutcomes].join(' ');
  const funderTokens = [...new Set(tokenizeText(funderText))];
  const projTokens = tokenizeText(projText);
  const projSet = new Set(projTokens);

  if (funderTokens.length === 0 || projText.trim().length < 20) {
    return {
      score: null,
      ...getCompatibilityStyle(null),
      matchedTerms: [],
      semanticScore: null,
      disciplineScore: null,
      methodScore: null,
      fundingFitScore: null,
      eligibilityStatus: 'unknown',
      eligibilityNote: 'Insufficient mission or project description for alignment scoring.',
      communityScore: null,
      reasons: ['Add mission priorities in your funder profile to compute alignment.'],
      warnings: [],
    };
  }

  const matched = funderTokens.filter((t) => projSet.has(t) || (t.length >= 5 && projLower.includes(t)));
  const funderConcepts = getConceptSet(funderTokens, funderText.toLowerCase());
  const projConcepts = getConceptSet(projTokens, projLower);
  const shared = [...funderConcepts].filter((c) => projConcepts.has(c));

  const semanticScore = Math.round(
    Math.min(
      100,
      Math.min(1, matched.length / Math.max(3, Math.min(7, funderTokens.length * 0.35))) * 64 +
        (funderConcepts.size > 0 ? Math.min(1, shared.length / Math.min(3, funderConcepts.size)) * 38 : 0)
    )
  );

  const discTokens = [...new Set(tokenizeText(profile.disciplines.join(' ')))];
  const discHits = discTokens.filter((t) => projLower.includes(t)).length;
  const disciplineScore = discTokens.length
    ? Math.round(Math.min(100, (discHits / Math.max(1, Math.min(3, discTokens.length))) * 80 + (shared.length > 0 ? 20 : 0)))
    : null;

  const amt = project.amount ? Number(project.amount) : null;
  const fit = evaluateFundingFit(
    null,
    amt && Number.isFinite(amt) && amt > 0 ? amt : null,
    project.currency,
    profile.budgetMin,
    profile.budgetMax,
    profile.currency
  );

  // Team vs individual indicator
  const teamCount = project.people?.length || 0;
  let teamScore: number | null = null;
  if (teamCount > 0) {
    if (profile.fundingPreference === 'collaborative_team') teamScore = teamCount >= 2 ? 90 : 58;
    else if (profile.fundingPreference === 'individual') teamScore = teamCount === 1 ? 88 : 60;
    else teamScore = 78;
  }

  // Interdisciplinary boost if multiple topics
  const interScore =
    (project.topics?.length || 0) >= 4 ? Math.min(100, 60 + profile.interdisciplinaryFocus * 0.4) : 55;

  const score = normalizedWeightedAverage([
    { value: semanticScore, weight: weights.semantic },
    { value: disciplineScore, weight: weights.discipline },
    { value: interScore, weight: weights.methods * 0.5 },
    { value: fit.score, weight: weights.fundingFit },
    { value: teamScore, weight: weights.community * 0.4 },
  ]);

  const reasons: string[] = [];
  if (matched.length) reasons.push(`Mission keyword overlap: ${matched.slice(0, 6).join(', ')}.`);
  if (shared.length) reasons.push(`Shared domain cluster: ${shared.slice(0, 3).map((i) => CONCEPT_GROUPS[i][0]).join(', ')}.`);
  if (fit.score !== null) reasons.push(fit.note);
  if (project.status === 'active') reasons.push('Active funded project (not assumed to be seeking additional grants).');

  return {
    score,
    ...getCompatibilityStyle(score),
    matchedTerms: matched.slice(0, 10),
    semanticScore,
    disciplineScore,
    methodScore: Math.round(interScore),
    fundingFitScore: fit.score,
    eligibilityStatus: 'unknown',
    eligibilityNote: 'Observed public grant record — contact/funding need is NOT verified.',
    communityScore: teamScore,
    reasons: reasons.length ? reasons : ['Low overlap with stated philanthropic priorities.'],
    warnings: [
      'Harvested projects reflect past or active grants; do not assume they are actively soliciting funding.',
    ],
  };
}

export function matchFunderToQuestion(
  profile: FunderProfile,
  q: ScientificQuestion
): MatchBreakdown {
  const qText = `${q.title} ${q.description} ${q.disciplines.join(' ')} ${q.keywords.join(' ')}`;
  const funderText = [...profile.disciplines, ...profile.topics, profile.mission, ...profile.societalOutcomes].join(' ');
  const fTokens = [...new Set(tokenizeText(funderText))];
  const qTokens = new Set(tokenizeText(qText));
  const matched = fTokens.filter((t) => qTokens.has(t) || (t.length >= 5 && qText.toLowerCase().includes(t)));
  const score = Math.round(Math.min(100, (matched.length / Math.max(2, Math.min(5, fTokens.length * 0.3))) * 88 + 10));
  return {
    score,
    ...getCompatibilityStyle(score),
    matchedTerms: matched.slice(0, 8),
    semanticScore: score,
    disciplineScore: null,
    methodScore: null,
    fundingFitScore: null,
    eligibilityStatus: 'unknown',
    eligibilityNote: 'User-proposed scientific question (local browser entry).',
    communityScore: null,
    reasons: [
      matched.length ? `Overlaps with your mission terms: ${matched.slice(0, 5).join(', ')}.` : 'Exploratory scientific question.',
    ],
    warnings: ['This is a locally created question, not a verified ASEH submission.'],
  };
}

export function matchFunderToCofunder(
  profile: FunderProfile,
  funder: FunderEntity
): MatchBreakdown {
  const text = `${funder.name} ${funder.disciplines.join(' ')} ${funder.topics.join(' ')}`;
  const funderText = [...profile.disciplines, ...profile.topics, profile.mission].join(' ');
  const fTokens = [...new Set(tokenizeText(funderText))];
  const targetTokens = new Set(tokenizeText(text));
  const matched = fTokens.filter((t) => targetTokens.has(t) || (t.length >= 5 && text.toLowerCase().includes(t)));
  const fConcepts = getConceptSet(fTokens, funderText.toLowerCase());
  const tConcepts = getConceptSet(tokenizeText(text), text.toLowerCase());
  const shared = [...fConcepts].filter((c) => tConcepts.has(c));

  if (text.trim().length < 8) {
    return {
      score: null,
      ...getCompatibilityStyle(null),
      matchedTerms: [],
      semanticScore: null,
      disciplineScore: null,
      methodScore: null,
      fundingFitScore: null,
      eligibilityStatus: 'unknown',
      eligibilityNote: 'Insufficient portfolio metadata for co-funding comparison.',
      communityScore: null,
      reasons: ['No overlapping discipline/topic metadata available.'],
      warnings: [],
    };
  }

  const score = Math.round(
    Math.min(
      100,
      Math.min(1, matched.length / 4) * 58 + (fConcepts.size ? Math.min(1, shared.length / Math.min(3, fConcepts.size)) * 42 : 0)
    )
  );
  return {
    score,
    ...getCompatibilityStyle(score),
    matchedTerms: matched.slice(0, 8),
    semanticScore: score,
    disciplineScore: null,
    methodScore: null,
    fundingFitScore: null,
    eligibilityStatus: 'unknown',
    eligibilityNote: 'Portfolio overlap inferred from public awards — not a confirmed co-funding program.',
    communityScore: null,
    reasons: [
      shared.length ? `Shared portfolio areas: ${shared.slice(0, 3).map((i) => CONCEPT_GROUPS[i][0]).join(', ')}.` : 'Potential complementary portfolio.',
    ],
    warnings: ['Observed overlap indicates shared thematic focus, not active partnership.'],
  };
}
