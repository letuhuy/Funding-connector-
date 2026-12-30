import type { AsehProject } from '../types/commons';
import { phase2bBasisLabel } from './phase2b.ts';

export type DisciplineId =
  | 'life_sciences'
  | 'medicine_health'
  | 'physics_astronomy'
  | 'computing_math'
  | 'engineering_tech'
  | 'climate_earth'
  | 'agriculture_ecology'
  | 'social_policy'
  | 'arts_humanities'
  | 'chemistry_materials'
  | 'unclassified';

export interface DisciplineDef {
  id: DisciplineId;
  label: string;
  shortLabel: string;
  color: string;
  shades: [string, string, string]; // light, base, deep for subdiscipline nuance
  match: RegExp;
  angle: number;
  elev: number;
  radius: number;
}

export const DISCIPLINES: DisciplineDef[] = [
  {
    id: 'life_sciences',
    label: 'Life sciences and broad life & health',
    shortLabel: 'Life & Health',
    color: '#10B981',
    shades: ['#34D399', '#10B981', '#059669'],
    match: /biolog|biomolecul|biochem|genom|gene|molecular|microb|cell\b|evolution|zoolog|botan|bioeng|biotech|protein|rna|dna|life science|neurosc/i,
    angle: 0.0,
    elev: 0.16,
    radius: 56,
  },
  {
    id: 'medicine_health',
    label: 'Medicine and health',
    shortLabel: 'Medicine & Health',
    color: '#F26B5B',
    shades: ['#F88E82', '#F26B5B', '#D94D3D'],
    match: /medic|health|clinic|disease|cancer|oncolog|immun|vaccin|infect|pandemic|epidemiol|pharma|therap|patient|mental health|psychiatr|cardio|hospital|surgery|biomed|aging|wellbeing|dental|nursing|public health/i,
    angle: 0.68,
    elev: -0.14,
    radius: 58,
  },
  {
    id: 'physics_astronomy',
    label: 'Physics and astronomy',
    shortLabel: 'Physics & Astronomy',
    color: '#2E7CF6',
    shades: ['#60A5FA', '#2E7CF6', '#1D5ED6'],
    match: /physic|astronom|astrophys|planet|space|orbit|telescope|optic|photon|nuclear|particle|quantum|cosmolog|plasma|laser|fusion|solar|gravit|magnet|condensed matter/i,
    angle: 1.38,
    elev: 0.28,
    radius: 55,
  },
  {
    id: 'computing_math',
    label: 'Computing and mathematics',
    shortLabel: 'Computing & Math',
    color: '#8B5CF6',
    shades: ['#A78BFA', '#8B5CF6', '#7C3AED'],
    match: /comput|info\.|commun\.|artificial intelligen|\bai\b|machine learning|deep learning|software|algorithm|data science|math|statist|cyber|cryptograph|network|neural|nlp|informat|logic/i,
    angle: 2.08,
    elev: -0.1,
    radius: 54,
  },
  {
    id: 'engineering_tech',
    label: 'Engineering and technology',
    shortLabel: 'Engineering & Tech',
    color: '#F59E0B',
    shades: ['#FBBF24', '#F59E0B', '#D97706'],
    match: /engineer|technolog|energy|batter|grid|power|civil|mechanical|electric|electron|robot|autonom|manufact|material|polymer|nano|catalyst|aviation|aerospace|transport|semiconductor|telecom|sensor|construct|built env/i,
    angle: 2.78,
    elev: 0.2,
    radius: 57,
  },
  {
    id: 'climate_earth',
    label: 'Climate and earth sciences',
    shortLabel: 'Climate & Earth',
    color: '#14B8A6',
    shades: ['#2DD4BF', '#14B8A6', '#0D9488'],
    match: /climate|atmospher|earth|ocean|marine|coastal|water|hydrolog|geolog|geophys|glacier|arctic|weather|meteorolog|carbon|emission|flood|drought|seism|volcan|noaa/i,
    angle: 3.48,
    elev: -0.22,
    radius: 56,
  },
  {
    id: 'agriculture_ecology',
    label: 'Agriculture and ecology',
    shortLabel: 'Agri & Ecology',
    color: '#84A93C',
    shades: ['#A3C65D', '#84A93C', '#658826'],
    match: /agricult|agri-|ecology|ecological|ecosystem|biodivers|wildlife|forest|crop|soil|farm|livestock|animal science|fisheries|habitat|vegetation|food|nutrition|wetland|conserv|botany|pollination/i,
    angle: 4.18,
    elev: 0.14,
    radius: 55,
  },
  {
    id: 'social_policy',
    label: 'Social sciences and public policy',
    shortLabel: 'Social & Policy',
    color: '#D97852',
    shades: ['#E6997A', '#D97852', '#B85D3B'],
    match: /social|policy|econom|govern|law|legal|educat|urban|housing|psycholog|sociolog|anthrop|politic|demograph|labor|inequal|business|management|geograph|development|justice|migration|finance/i,
    angle: 4.86,
    elev: -0.18,
    radius: 56,
  },
  {
    id: 'arts_humanities',
    label: 'Arts and humanities',
    shortLabel: 'Arts & Humanities',
    color: '#D946EF',
    shades: ['#E879F9', '#D946EF', '#B928CF'],
    match: /art\b|arts\b|humanit|history|historical|arch(?:ae|e|ea)ol|heritage|cultur|literat|philos|linguist|language|music|film|design|museum|theolog|religion|media studies|creative|classic|theatre|visual/i,
    angle: 5.5,
    elev: 0.24,
    radius: 54,
  },
  {
    id: 'chemistry_materials',
    label: 'Chemistry and materials science',
    shortLabel: 'Chemistry & Materials',
    color: '#C4A0F1',
    shades: ['#DFC5FF', '#C4A0F1', '#A17DD2'],
    match: /chemistr|catalysis|chemical synthesis|materials science/i,
    angle: 5.82,
    elev: 0.40,
    radius: 65,
  },
  {
    id: 'unclassified',
    label: 'Unclassified',
    shortLabel: 'Unclassified',
    color: '#7A8696',
    shades: ['#94A3B8', '#7A8696', '#586474'],
    match: /.*/,
    angle: 6.02,
    elev: -0.4,
    radius: 72,
  },
];

export const DISCIPLINE_BY_ID = new Map<DisciplineId, DisciplineDef>(
  DISCIPLINES.map((d) => [d.id, d])
);

export type DisciplineProvenance =
  | 'source-reported'
  | 'ai-inferred'
  | 'provisional'
  | 'unclassified';

export interface DisciplineShare {
  id: DisciplineId;
  label: string;
  color: string;
  weight: number; // 0..1 normalized
  basis: 'observed' | 'inferred';
  provenance?: DisciplineProvenance;
}

export interface DisciplineClassification {
  primaryId: DisciplineId;
  primaryColor: string;
  subShade: string;
  basis: 'observed' | 'inferred' | 'missing';
  provenance?: DisciplineProvenance;
  engine?: 'phase2b' | 'phase2c' | 'phase2d' | 'phase2g';
  mix: DisciplineShare[];
  isMultidisciplinary: boolean;
}

/**
 * Slightly lifts darker discipline hues so observed relationship lines stay legible
 * against the deep #060A13 observatory background across every scientific discipline.
 */
export function getHighContrastEdgeColor(hex: string): string {
  const map: Record<string, string> = {
    '#2E7CF6': '#5B9EFF', // Physics & Astronomy — crisp sky blue
    '#8B5CF6': '#A98BFF', // Computing & Math — luminous violet
    '#7A8696': '#98A8BD', // Unclassified — cool legible slate
    '#059669': '#34D399',
    '#1D5ED6': '#60A5FA',
    '#7C3AED': '#A78BFA',
    '#B85D3B': '#E6997A',
    '#658826': '#A3C65D',
    '#B928CF': '#E879F9',
    '#D94D3D': '#F88E82',
    '#0D9488': '#2DD4BF',
    '#D97706': '#FBBF24',
  };
  return map[hex.toUpperCase()] || hex;
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Classifies text/labels into the 10-discipline scientific taxonomy.
 * Strictly distinguishes observed source labels from keyword-inferred classifications and missing/unclassified values.
 */
export function classifyDisciplines(
  observedLabels: string[],
  fallbackText: string,
  subKey: string
): DisciplineClassification {
  const counts = new Map<DisciplineId, { count: number; basis: 'observed' | 'inferred' }>();

  const cleanObs = observedLabels
    .map((x) => (x || '').trim())
    .filter((x) => x && x.toLowerCase() !== 'unclassified' && x.toLowerCase() !== 'unknown');

  for (const label of cleanObs) {
    let matched = false;
    for (const d of DISCIPLINES) {
      if (d.id === 'unclassified') continue;
      if (d.match.test(label)) {
        const cur = counts.get(d.id) || { count: 0, basis: 'observed' };
        cur.count += 1;
        counts.set(d.id, cur);
        matched = true;
      }
    }
    if (!matched) continue;
  }

  let basis: 'observed' | 'inferred' | 'missing' = counts.size > 0 ? 'observed' : 'missing';

  // Only infer from title/summary when source discipline labels are absent or unmatched
  if (counts.size === 0 && fallbackText && fallbackText.trim().length > 6) {
    for (const d of DISCIPLINES) {
      if (d.id === 'unclassified') continue;
      if (d.match.test(fallbackText)) {
        counts.set(d.id, { count: 1, basis: 'inferred' });
      }
    }
    if (counts.size > 0) basis = 'inferred';
  }

  if (counts.size === 0) {
    const unc = DISCIPLINE_BY_ID.get('unclassified')!;
    return {
      primaryId: 'unclassified',
      primaryColor: unc.color,
      subShade: unc.color,
      basis: 'missing',
      mix: [{ id: 'unclassified', label: unc.label, color: unc.color, weight: 1, basis: 'observed' }],
      isMultidisciplinary: false,
    };
  }

  const total = [...counts.values()].reduce((s, v) => s + v.count, 0);
  const mix: DisciplineShare[] = [...counts.entries()]
    .map(([id, v]) => {
      const def = DISCIPLINE_BY_ID.get(id)!;
      return {
        id,
        label: def.shortLabel,
        color: def.color,
        weight: v.count / total,
        basis: v.basis,
      };
    })
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 4);

  // Re-normalize top 4
  const sumW = mix.reduce((s, m) => s + m.weight, 0) || 1;
  mix.forEach((m) => { m.weight /= sumW; });

  const primary = DISCIPLINE_BY_ID.get(mix[0].id)!;
  const shadeIdx = hashStr(subKey) % 3;
  return {
    primaryId: primary.id,
    primaryColor: primary.color,
    subShade: primary.shades[shadeIdx],
    basis,
    mix,
    isMultidisciplinary: mix.length >= 2 && mix[1].weight >= 0.18,
  };
}


/** Exact Phase 2B domain-to-graph crosswalk; do not re-run title keyword inference on model output. */
export function classifyProjectDiscipline(p: AsehProject): DisciplineClassification {
  if (p.phase2b === undefined) return classifyDisciplines([p.discipline || '', ...(p.topics || [])], p.title, p.id);
  if (!p.phase2b) return classifyDisciplines([p.discipline || '', ...(p.topics || [])], '', p.id);
  const d = p.phase2b;
  const mapping: Record<string, DisciplineId> = {
    'Arts & Humanities': 'arts_humanities', 'Social & Policy': 'social_policy',
    'Life & Health': d.subdiscipline === 'Medicine & Health' ? 'medicine_health' : 'life_sciences',
    'Agri & Ecology': 'agriculture_ecology', 'Climate & Earth': 'climate_earth',
    'Computing & Math': 'computing_math', 'Engineering & Energy': 'engineering_tech',
    'Physics & Space': 'physics_astronomy', 'Chemistry & Materials': 'chemistry_materials',
  };
  const id = mapping[d.domain] || 'unclassified';
  const def = DISCIPLINE_BY_ID.get(id)!;
  const basis = d.basis === 'provider_crosswalk' || d.basis === 'source_relationship_crosswalk' ? 'observed' : 'inferred';
  const provenance: DisciplineProvenance = basis === 'observed' ? 'source-reported' : d.basis === 'tentative' || d.basis === 'transfer' ? 'provisional' : 'ai-inferred';
  const mix: DisciplineShare[] = [{ id, label: d.domain, color: def.color, weight: 1, basis, provenance }];
  for (const sec of d.secondaryDomains || []) {
    const sid = sec.domain === 'Life & Health' ? 'life_sciences' : mapping[sec.domain];
    if (!sid || sid === 'unclassified' || mix.some(m => m.id === sid) || sec.domain === d.domain) continue;
    const sd = DISCIPLINE_BY_ID.get(sid)!;
    mix.push({ id: sid, label: sec.domain, color: sd.color, weight: d.engine === 'phase2g' || sec.provenance === 'source-reported' ? 1 : (sec.score || 0.6),
      basis: sec.provenance === 'source-reported' ? 'observed' : 'inferred', provenance: sec.provenance });
  }
  const total = mix.reduce((n,m)=>n+m.weight,0);
  mix.forEach(m=>{m.weight/=total;});
  return { primaryId: id, primaryColor: def.color, subShade: def.shades[hashStr(d.subdiscipline || p.id) % 3], basis,
    provenance, engine:d.engine || 'phase2b', mix, isMultidisciplinary: mix.length>1 };
}
export function projectDisciplineLabel(p: AsehProject, cls = classifyProjectDiscipline(p)): string {
  if (cls.basis === 'missing') return 'Unclassified';
  if (p.phase2b && cls.primaryId !== classifyProjectDiscipline(p).primaryId) return DISCIPLINE_BY_ID.get(cls.primaryId)!.shortLabel;
  return p.phase2b ? [p.phase2b.domain, p.phase2b.subdiscipline && p.phase2b.subdiscipline + (p.phase2b.subdisciplineTentative ? ' (candidate)' : '')].filter(Boolean).join(' · ')
    : p.phase2b === undefined ? (p.discipline || DISCIPLINE_BY_ID.get(cls.primaryId)!.shortLabel)
    : DISCIPLINE_BY_ID.get(cls.primaryId)!.shortLabel;
}
export function projectDisciplineBasis(p: AsehProject, cls = classifyProjectDiscipline(p)): string {
  if (cls.basis === 'missing') return 'Unclassified';
  if (cls.basis === 'observed' && p.phase2b && p.phase2b.basis !== 'provider_crosswalk' && p.phase2b.basis !== 'source_relationship_crosswalk') return 'Source topic mapped';
  return p.phase2b ? phase2bBasisLabel(p.phase2b) : cls.basis === 'observed' ? 'Observed source labels' : cls.basis === 'inferred' ? 'Inferred from title/text' : 'Unclassified';
}

