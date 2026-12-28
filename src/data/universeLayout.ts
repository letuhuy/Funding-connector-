import type {
  AsehDataset,
  AsehOpportunity,
  AsehProject,
  FunderEntity,
  OrganizationEntity,
  ScientistEntity,
  ScientificQuestion,
  SelectedEntity,
} from '../types/commons';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type UniverseNodeKind =
  | 'funder'
  | 'project'
  | 'scientist'
  | 'institution'
  | 'opportunity'
  | 'question'
  | 'publication';

export interface UniverseCluster {
  id: string;
  label: string;
  center: Vec3;
  radius: number;
  color: string;
  projectCount: number;
  sectorIndex: number;
}

export interface UniverseNodeRecord {
  id: string;
  kind: UniverseNodeKind;
  label: string;
  subtitle: string;
  pos: Vec3;
  size: number;
  clusterId: string;
  discipline: string;
  amount: number | null;
  currency: string | null;
  searchText: string;
  entity: SelectedEntity;
}

export interface UniverseEdgeRecord {
  sourceIdx: number;
  targetIdx: number;
  kind: 'funding' | 'scientist' | 'institution' | 'opportunity' | 'question';
  amount: number | null;
  currency: string | null;
}

export interface UniverseLayout {
  clusters: UniverseCluster[];
  funders: UniverseNodeRecord[];
  projects: UniverseNodeRecord[];
  scientists: UniverseNodeRecord[];
  institutions: UniverseNodeRecord[];
  opportunities: UniverseNodeRecord[];
  edges: {
    funding: Array<{ from: Vec3; to: Vec3; funderId: string; projectId: string; strength: number }>;
    scientist: Array<{ from: Vec3; to: Vec3; scientistId: string; projectId: string }>;
    institution: Array<{ from: Vec3; to: Vec3; orgId: string; projectId: string }>;
    opportunity: Array<{ from: Vec3; to: Vec3; funderId: string; oppId: string }>;
  };
  projectPosById: Map<string, Vec3>;
  funderPosByName: Map<string, Vec3>;
  nodeCountByKind: Record<'funder' | 'project' | 'scientist' | 'institution' | 'opportunity', number>;
}

/** Deterministic PRNG (mulberry32) so positions never jitter across sessions */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

interface MacroSector {
  id: string;
  label: string;
  match: RegExp;
  angle: number;
  elev: number;
  radius: number;
  color: string;
}

const MACRO_SECTORS: MacroSector[] = [
  {
    id: 'climate-earth',
    label: 'Climate & Earth Systems',
    match: /climate|atmospher|earth|ocean|marine|water|hydrolog|geolog|glacier|environ|agricult|agri-|soil|forest|ecology|weather/i,
    angle: 0.15,
    elev: 0.18,
    radius: 56,
    color: '#4DA3F0',
  },
  {
    id: 'life-health',
    label: 'Biomedicine & Life Sciences',
    match: /bio|health|med|clinic|disease|cancer|genom|gene|molecular|animal|microb|neuro|immun|cell|psych|mental|pharma|epidemiol/i,
    angle: 1.25,
    elev: -0.14,
    radius: 58,
    color: '#57B8FF',
  },
  {
    id: 'computing-ai',
    label: 'Computing, AI & Mathematics',
    match: /comput|info\.|commun|artificial|machine learning|software|robot|data|math|statist|algorithm|cyber|network|quantum/i,
    angle: 2.38,
    elev: 0.24,
    radius: 54,
    color: '#6CA6FF',
  },
  {
    id: 'energy-eng',
    label: 'Energy, Engineering & Materials',
    match: /energy|renew|battery|power|electric|civil|mechanical|aero|aviation|material|polymer|nano|chem|catalyst|manufact|transport/i,
    angle: 3.45,
    elev: -0.2,
    radius: 56,
    color: '#4A9AE6',
  },
  {
    id: 'physics-space',
    label: 'Physics & Space Sciences',
    match: /astro|space|planet|optic|photon|physics|nuclear|particle|telescope|solar|satellite/i,
    angle: 4.5,
    elev: 0.28,
    radius: 52,
    color: '#73B3F7',
  },
  {
    id: 'social-humanities',
    label: 'Social Sciences & Humanities',
    match: /hist|archaeol|econom|policy|govern|law|educat|urban|social|cultur|art|litera|philos|linguist|anthrop|museum|music|geograph/i,
    angle: 5.38,
    elev: -0.12,
    radius: 54,
    color: '#5A9BE0',
  },
  {
    id: 'unclassified',
    label: 'Unclassified (Source Missing)',
    match: /.*/,
    angle: 5.95,
    elev: -0.36,
    radius: 68,
    color: '#4F6C8F',
  },
];

function assignSector(discipline?: string, textHint?: string): MacroSector {
  const d = (discipline || '').trim();
  if (d && d !== 'Unclassified' && d !== 'Unknown') {
    for (const sec of MACRO_SECTORS) {
      if (sec.id !== 'unclassified' && sec.match.test(d)) return sec;
    }
  }
  if (textHint) {
    for (const sec of MACRO_SECTORS) {
      if (sec.id !== 'unclassified' && sec.match.test(textHint)) return sec;
    }
  }
  return MACRO_SECTORS[MACRO_SECTORS.length - 1];
}

function logSize(amount: number | null, minR: number, maxR: number, fallbackR: number): number {
  if (!amount || !Number.isFinite(amount) || amount <= 0) return fallbackR;
  const clamped = Math.max(10_000, Math.min(25_000_000, amount));
  const t = (Math.log10(clamped) - 4) / (7.4 - 4);
  return minR + t * (maxR - minR);
}

let cachedLayout: { snapshot: string; layout: UniverseLayout } | null = null;

/**
 * Computes a deterministic, GPU-friendly 3D galactic layout covering ALL loaded ASEH records:
 * - No continuous force-directed recomputation at runtime
 * - Zero fabricated nodes or edges
 * - Preserves exact documented relationships
 */
export function buildUniverseLayout(dataset: AsehDataset): UniverseLayout {
  if (cachedLayout && cachedLayout.snapshot === dataset.snapshot) {
    return cachedLayout.layout;
  }

  const clusters: UniverseCluster[] = MACRO_SECTORS.map((s, idx) => ({
    id: s.id,
    label: s.label,
    center: {
      x: Math.cos(s.angle) * s.radius,
      y: Math.sin(s.elev) * 42,
      z: Math.sin(s.angle) * s.radius,
    },
    radius: s.id === 'unclassified' ? 28 : 22,
    color: s.color,
    projectCount: 0,
    sectorIndex: idx,
  }));
  const clusterById = new Map(clusters.map((c) => [c.id, c]));

  // 1. Place Funding Organizations in an elevated golden inner-orbital crown around the universe center
  const funderPosByName = new Map<string, Vec3>();
  const funderIdByName = new Map<string, string>();
  const funders: UniverseNodeRecord[] = [];
  const totalFunders = dataset.funderDirectory.length;

  dataset.funderDirectory.forEach((f: FunderEntity, idx: number) => {
    const rng = mulberry32(hashString(f.id));
    // Primary snapshot funders (with many projects) sit closer to the galactic core; agencies slightly wider
    const isMajor = (f.snapshotProjectCount || f.loadedProjectIds.length) > 150 || f.opportunityIds.length > 15;
    const baseRadius = isMajor ? 18 + (idx % 5) * 4.5 : 32 + rng() * 26;

    // Bias funder slightly toward its dominant discipline sector if known
    let angle = (idx / Math.max(1, totalFunders)) * Math.PI * 2;
    let elev = (rng() - 0.5) * 1.1;
    if (f.disciplines.length > 0) {
      const sec = assignSector(f.disciplines[0]);
      const c = clusterById.get(sec.id);
      if (c) {
        const secAngle = Math.atan2(c.center.z, c.center.x);
        angle = secAngle + (rng() - 0.5) * 0.9;
        elev = (c.center.y / 65) + (rng() - 0.5) * 0.35;
      }
    }

    const pos: Vec3 = {
      x: Math.cos(angle) * baseRadius,
      y: elev * 22 + (f.role === 'opportunity_agency' ? 9 : -4),
      z: Math.sin(angle) * baseRadius,
    };

    const weight = f.snapshotProjectCount || f.loadedProjectIds.length + f.opportunityIds.length * 4;
    const size = Math.max(0.85, Math.min(2.65, 0.72 + Math.log10(Math.max(2, weight)) * 0.42));

    funderPosByName.set(f.name.toLowerCase(), pos);
    funderIdByName.set(f.name.toLowerCase(), f.id);

    funders.push({
      id: f.id,
      kind: 'funder',
      label: f.name,
      subtitle: `${f.opportunityIds.length} calls · ${(f.snapshotProjectCount || f.loadedProjectIds.length).toLocaleString('en-US')} grants`,
      pos,
      size,
      clusterId: f.disciplines[0] ? assignSector(f.disciplines[0]).id : 'unclassified',
      discipline: f.disciplines[0] || 'Multi-domain',
      amount: null,
      currency: null,
      searchText: f._search,
      entity: { kind: 'funder', item: f },
    });
  });

  // 2. Place ALL 6,728 stratified Research Projects inside semantic discipline constellations,
  // gently pulled toward their documented funder hub!
  const projects: UniverseNodeRecord[] = [];
  const projectPosById = new Map<string, Vec3>();
  const fundingEdges: UniverseLayout['edges']['funding'] = [];

  dataset.projects.forEach((p: AsehProject) => {
    const rng = mulberry32(hashString(p.id));
    const sec = assignSector(p.discipline, `${p.title} ${(p.topics || []).join(' ')}`);
    const cluster = clusterById.get(sec.id)!;
    cluster.projectCount += 1;

    // Sub-disc spiral inside cluster so constellations read like galaxies rather than uniform cubes
    const theta = rng() * Math.PI * 2;
    const u = Math.pow(rng(), 0.58);
    const phi = Math.acos(2 * rng() - 1);
    const r = u * cluster.radius;

    let x = cluster.center.x + Math.sin(phi) * Math.cos(theta) * r;
    let y = cluster.center.y + Math.cos(phi) * r * 0.62;
    let z = cluster.center.z + Math.sin(phi) * Math.sin(theta) * r;

    // Subtle gravitational pull toward first documented funder (preserves cluster identity while showing real links)
    const primaryFunder = p.funders?.[0];
    const fPos = primaryFunder ? funderPosByName.get(primaryFunder.name.toLowerCase()) : undefined;
    if (fPos) {
      x = x * 0.78 + fPos.x * 0.22;
      y = y * 0.78 + fPos.y * 0.22;
      z = z * 0.78 + fPos.z * 0.22;
    }

    const pos: Vec3 = { x, y, z };
    projectPosById.set(p.id, pos);

    const amtNum = p.amount !== null && p.amount !== undefined && p.amount !== '' ? Number(p.amount) : null;
    const validAmt = amtNum && Number.isFinite(amtNum) && amtNum > 0 ? amtNum : null;
    const size = logSize(validAmt, 0.24, 0.92, 0.28);

    projects.push({
      id: p.id,
      kind: 'project',
      label: p.title,
      subtitle: `${p.discipline || 'Unclassified'} · ${p.status || 'unknown'} · ${p.provider || 'Source'}`,
      pos,
      size,
      clusterId: sec.id,
      discipline: p.discipline || 'Unclassified',
      amount: validAmt,
      currency: p.currency || null,
      searchText: p._search,
      entity: { kind: 'project', item: p },
    });

    if (primaryFunder && fPos) {
      const fId = funderIdByName.get(primaryFunder.name.toLowerCase()) || primaryFunder.name;
      const strength = validAmt ? Math.min(1, Math.max(0.2, Math.log10(Math.max(10_000, validAmt)) / 7)) : 0.22;
      fundingEdges.push({
        from: fPos,
        to: pos,
        funderId: fId,
        projectId: p.id,
        strength,
      });
    }
  });

  // 3. Place ALL 3,827 source-linked Scientists at the weighted centroid of their linked projects
  const scientists: UniverseNodeRecord[] = [];
  const scientistEdges: UniverseLayout['edges']['scientist'] = [];

  dataset.scientists.forEach((s: ScientistEntity) => {
    const rng = mulberry32(hashString(s.id));
    let sx = 0, sy = 0, sz = 0, count = 0;
    let firstProjId = '';
    for (const pid of s.projectIds) {
      const pp = projectPosById.get(pid);
      if (pp) {
        if (!firstProjId) firstProjId = pid;
        sx += pp.x;
        sy += pp.y;
        sz += pp.z;
        count += 1;
      }
    }
    const base = count > 0 ? { x: sx / count, y: sy / count, z: sz / count } : { x: 0, y: 0, z: 0 };
    const jitter = 2.6 + rng() * 3.8;
    const ang = rng() * Math.PI * 2;
    const pos: Vec3 = {
      x: base.x + Math.cos(ang) * jitter,
      y: base.y + (rng() - 0.5) * 4.2,
      z: base.z + Math.sin(ang) * jitter,
    };

    const size = Math.max(0.24, Math.min(0.68, 0.22 + Math.log10(1 + s.projectIds.length) * 0.26));
    scientists.push({
      id: s.id,
      kind: 'scientist',
      label: s.name,
      subtitle: `${s.projectIds.length} sample grant${s.projectIds.length === 1 ? '' : 's'} · ${s.orgs[0] || 'Public record'}`,
      pos,
      size,
      clusterId: s.disciplines[0] ? assignSector(s.disciplines[0]).id : 'unclassified',
      discipline: s.disciplines[0] || 'Unclassified',
      amount: null,
      currency: null,
      searchText: s._search,
      entity: { kind: 'scientist', item: s },
    });

    for (const pid of s.projectIds.slice(0, 3)) {
      const pp = projectPosById.get(pid);
      if (pp) {
        scientistEdges.push({ from: pos, to: pp, scientistId: s.id, projectId: pid });
      }
    }
  });

  // 4. Place ALL 1,439 Research Institutions near their linked projects
  const institutions: UniverseNodeRecord[] = [];
  const institutionEdges: UniverseLayout['edges']['institution'] = [];

  dataset.organizations.forEach((o: OrganizationEntity) => {
    const rng = mulberry32(hashString(o.id));
    let ox = 0, oy = 0, oz = 0, count = 0;
    for (const pid of o.projectIds.slice(0, 12)) {
      const pp = projectPosById.get(pid);
      if (pp) {
        ox += pp.x;
        oy += pp.y;
        oz += pp.z;
        count += 1;
      }
    }
    const base = count > 0 ? { x: ox / count, y: oy / count, z: oz / count } : { x: 0, y: 0, z: 0 };
    const pos: Vec3 = {
      x: base.x + (rng() - 0.5) * 9,
      y: base.y + (rng() - 0.5) * 7 + 4.5,
      z: base.z + (rng() - 0.5) * 9,
    };
    const size = Math.max(0.32, Math.min(1.05, 0.28 + Math.log10(1 + o.projectIds.length) * 0.34));
    institutions.push({
      id: o.id,
      kind: 'institution',
      label: o.name,
      subtitle: `${o.projectIds.length} sample grants · ${o.scientistIds.length} researchers`,
      pos,
      size,
      clusterId: o.disciplines[0] ? assignSector(o.disciplines[0]).id : 'unclassified',
      discipline: o.disciplines[0] || 'Multi-domain',
      amount: null,
      currency: null,
      searchText: o._search,
      entity: { kind: 'organization', item: o },
    });

    for (const pid of o.projectIds.slice(0, 2)) {
      const pp = projectPosById.get(pid);
      if (pp) {
        institutionEdges.push({ from: pos, to: pp, orgId: o.id, projectId: pid });
      }
    }
  });

  // 5. Place ALL 1,172 Grants.gov Funding Opportunities orbiting their agency nodes
  const opportunities: UniverseNodeRecord[] = [];
  const opportunityEdges: UniverseLayout['edges']['opportunity'] = [];

  dataset.opportunities.forEach((opp: AsehOpportunity) => {
    const rng = mulberry32(hashString(opp.id));
    const agencyName = opp.funders?.[0]?.name || opp.provider || 'Unattributed agency';
    const fPos = funderPosByName.get(agencyName.toLowerCase());
    const sec = assignSector(undefined, `${opp.title} ${opp.summary || ''}`);
    const cluster = clusterById.get(sec.id)!;

    const anchor = fPos || {
      x: cluster.center.x * 0.6,
      y: cluster.center.y + 18,
      z: cluster.center.z * 0.6,
    };

    const r = 4 + rng() * 11;
    const ang = rng() * Math.PI * 2;
    const pos: Vec3 = {
      x: anchor.x + Math.cos(ang) * r,
      y: anchor.y + 3 + (rng() - 0.35) * 9,
      z: anchor.z + Math.sin(ang) * r,
    };

    const maxNum = opp.max !== null && opp.max !== undefined && opp.max !== '' ? Number(opp.max) : null;
    const validAmt = maxNum && Number.isFinite(maxNum) && maxNum > 0 ? maxNum : null;
    const size = logSize(validAmt, 0.3, 0.85, 0.32);

    opportunities.push({
      id: opp.id,
      kind: 'opportunity',
      label: opp.title,
      subtitle: `${agencyName} · ${opp.status?.replaceAll('_', ' ') || 'unverified'}`,
      pos,
      size,
      clusterId: sec.id,
      discipline: sec.label,
      amount: validAmt,
      currency: opp.currency || null,
      searchText: opp._search,
      entity: { kind: 'opportunity', item: opp },
    });

    if (fPos) {
      opportunityEdges.push({
        from: fPos,
        to: pos,
        funderId: funderIdByName.get(agencyName.toLowerCase()) || agencyName,
        oppId: opp.id,
      });
    }
  });

  const layout: UniverseLayout = {
    clusters,
    funders,
    projects,
    scientists,
    institutions,
    opportunities,
    edges: {
      funding: fundingEdges,
      scientist: scientistEdges,
      institution: institutionEdges,
      opportunity: opportunityEdges,
    },
    projectPosById,
    funderPosByName,
    nodeCountByKind: {
      funder: funders.length,
      project: projects.length,
      scientist: scientists.length,
      institution: institutions.length,
      opportunity: opportunities.length,
    },
  };

  cachedLayout = { snapshot: dataset.snapshot, layout };
  return layout;
}

export function buildQuestionPositions(
  questions: ScientificQuestion[],
  clusters: UniverseCluster[]
): UniverseNodeRecord[] {
  return questions.map((q, idx) => {
    const sec = assignSector(q.disciplines[0], `${q.title} ${q.keywords.join(' ')}`);
    const c = clusters.find((x) => x.id === sec.id) || clusters[0];
    const ang = (idx * 2.1) % (Math.PI * 2);
    return {
      id: q.id,
      kind: 'question',
      label: q.title,
      subtitle: `Local question · ${q.keywords.slice(0, 3).join(', ') || 'Proposal'}`,
      pos: {
        x: c.center.x * 0.72 + Math.cos(ang) * 9,
        y: c.center.y + 18 + (idx % 3) * 3.5,
        z: c.center.z * 0.72 + Math.sin(ang) * 9,
      },
      size: 1.05,
      clusterId: c.id,
      discipline: q.disciplines[0] || sec.label,
      amount: q.estimatedBudget ?? null,
      currency: q.currency ?? null,
      searchText: `${q.title} ${q.description} ${q.keywords.join(' ')}`.toLowerCase(),
      entity: { kind: 'question', item: q },
    };
  });
}
