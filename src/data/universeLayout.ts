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
import {
  DISCIPLINES,
  DISCIPLINE_BY_ID,
  classifyDisciplines,
  type DisciplineClassification,
  type DisciplineId,
} from './disciplines';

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
  id: DisciplineId;
  label: string;
  shortLabel: string;
  center: Vec3;
  radius: number;
  color: string;
  projectCount: number;
}

export interface UniverseSubcluster {
  id: string;
  clusterId: DisciplineId;
  label: string;
  pos: Vec3;
  radius: number;
  color: string;
  projectCount: number;
}

export interface UniverseDisplayStats {
  loadedProjects: number;
  displayedProjects: number;
  loadedFunders: number;
  displayedFunders: number;
  loadedOrgs: number;
  displayedOrgs: number;
  loadedScientists: number;
  displayedScientists: number;
  loadedOpportunities: number;
  displayedOpportunities: number;
  renderedEdges: number;
  clusteredMode: boolean;
}

export interface UniverseLayoutOptions {
  maxRenderedProjects?: number;
  maxRenderedOrgs?: number;
  maxFundingEdges?: number;
  priorityIds?: ReadonlySet<string>;
}

export interface UniverseNodeRecord {
  id: string;
  kind: UniverseNodeKind;
  label: string;
  subtitle: string;
  pos: Vec3;
  size: number;
  clusterId: DisciplineId;
  discipline: string;
  classification: DisciplineClassification;
  amount: number | null;
  currency: string | null;
  searchText: string;
  entity: SelectedEntity;
}

export interface MultidisciplinarySegment {
  pos: Vec3;
  radius: number;
  color: string;
  startAngle: number;
  arcLength: number;
  parentKind: UniverseNodeKind;
  parentId: string;
  disciplineId: DisciplineId;
}

export interface UniverseLayout {
  clusters: UniverseCluster[];
  subclusters: UniverseSubcluster[];
  displayStats: UniverseDisplayStats;
  funders: UniverseNodeRecord[];
  projects: UniverseNodeRecord[];
  scientists: UniverseNodeRecord[];
  institutions: UniverseNodeRecord[];
  opportunities: UniverseNodeRecord[];
  multiSegments: MultidisciplinarySegment[];
  edges: {
    funding: Array<{ from: Vec3; to: Vec3; funderId: string; projectId: string; strength: number; color: string }>;
    scientist: Array<{ from: Vec3; to: Vec3; scientistId: string; projectId: string; color: string }>;
    institution: Array<{ from: Vec3; to: Vec3; orgId: string; projectId: string; color: string }>;
    opportunity: Array<{ from: Vec3; to: Vec3; funderId: string; oppId: string; color: string }>;
  };
  projectPosById: Map<string, Vec3>;
  funderPosByName: Map<string, Vec3>;
  nodeCountByKind: Record<'funder' | 'project' | 'scientist' | 'institution' | 'opportunity', number>;
  disciplineCounts: Record<DisciplineId, number>;
  classificationStats: {
    observedProjects: number;
    inferredProjects: number;
    missingProjects: number;
    multidisciplinaryNodes: number;
  };
}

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

function logSize(amount: number | null, minR: number, maxR: number, fallbackR: number): number {
  if (!amount || !Number.isFinite(amount) || amount <= 0) return fallbackR;
  const clamped = Math.max(10_000, Math.min(25_000_000, amount));
  const t = (Math.log10(clamped) - 4) / (7.4 - 4);
  return minR + t * (maxR - minR);
}

const DEFAULT_MAX_PROJECTS = 6500;
const DEFAULT_MAX_ORGS = 3500;
const DEFAULT_MAX_FUNDING_EDGES = 4500;
const CLUSTERED_MODE_THRESHOLD = 4500;

const classificationCache = new Map<string, DisciplineClassification>();
function getCachedProjectClassification(p: AsehProject): DisciplineClassification {
  const cached = classificationCache.get(p.id);
  if (cached) return cached;
  const observedLabels = [p.discipline || '', ...(p.topics || [])];
  const result = classifyDisciplines(observedLabels, p.title, p.id);
  if (classificationCache.size > 360_000) classificationCache.clear();
  classificationCache.set(p.id, result);
  return result;
}

function deriveSubclusterBucket(p: AsehProject): string {
  const rawCat = (p.sourceCategory || '').trim();
  if (rawCat) {
    // Keep real short prefix/family from sourceCategory (e.g., ERC-2021-STG -> ERC, HSR-2 -> HSR)
    const token = rawCat.split(/[\s\-/:]+/)[0];
    if (token && token.length >= 2 && token.length <= 16) return token.toUpperCase();
  }
  if (p.provider && p.provider.trim()) {
    const prov = p.provider.trim();
    const year = p.year && /^\d{4}$/.test(p.year.trim()) ? p.year.trim() : '';
    return year ? `${prov} · ${year}` : prov;
  }
  return 'Unclassified';
}

const layoutCacheByDataset = new WeakMap<AsehDataset, Map<string, UniverseLayout>>();

function makeOptionsKey(opts?: UniverseLayoutOptions): string {
  const mp = opts?.maxRenderedProjects ?? DEFAULT_MAX_PROJECTS;
  const mo = opts?.maxRenderedOrgs ?? DEFAULT_MAX_ORGS;
  const me = opts?.maxFundingEdges ?? DEFAULT_MAX_FUNDING_EDGES;
  let prioSig = '0';
  if (opts?.priorityIds && opts.priorityIds.size > 0) {
    let h = opts.priorityIds.size;
    let c = 0;
    for (const id of opts.priorityIds) {
      h = Math.imul(h ^ hashString(id), 16777619) >>> 0;
      if (++c >= 64) break;
    }
    prioSig = `${opts.priorityIds.size}:${h}`;
  }
  return `${mp}|${mo}|${me}|${prioSig}`;
}

export function buildUniverseLayout(dataset: AsehDataset, options?: UniverseLayoutOptions): UniverseLayout {
  const optKey = makeOptionsKey(options);
  let byOpts = layoutCacheByDataset.get(dataset);
  if (byOpts) {
    const hit = byOpts.get(optKey);
    if (hit) return hit;
  }

  const maxRenderedProjects = Math.max(250, options?.maxRenderedProjects ?? DEFAULT_MAX_PROJECTS);
  const maxRenderedOrgs = Math.max(150, options?.maxRenderedOrgs ?? DEFAULT_MAX_ORGS);
  const maxFundingEdges = Math.max(300, options?.maxFundingEdges ?? DEFAULT_MAX_FUNDING_EDGES);
  const priorityIds = options?.priorityIds;
  const clusteredMode = dataset.projects.length > CLUSTERED_MODE_THRESHOLD;

  const clusters: UniverseCluster[] = DISCIPLINES.map((d) => ({
    id: d.id,
    label: d.label,
    shortLabel: d.shortLabel,
    center: {
      x: Math.cos(d.angle) * d.radius,
      y: Math.sin(d.elev) * 38,
      z: Math.sin(d.angle) * d.radius,
    },
    radius: d.id === 'unclassified' ? 24 : 18.5,
    color: d.color,
    projectCount: 0,
  }));
  const clusterById = new Map<DisciplineId, UniverseCluster>(clusters.map((c) => [c.id, c]));

  const disciplineCounts = Object.fromEntries(
    DISCIPLINES.map((d) => [d.id, 0])
  ) as Record<DisciplineId, number>;

  let observedProjects = 0;
  let inferredProjects = 0;
  let missingProjects = 0;
  let multidisciplinaryNodes = 0;

  const multiSegments: MultidisciplinarySegment[] = [];
  const pushMultiSegments = (node: UniverseNodeRecord, segRadius: number) => {
    if (!node.classification.isMultidisciplinary) return;
    multidisciplinaryNodes += 1;
    let cursor = 0;
    const gap = 0.08;
    for (const share of node.classification.mix) {
      const arc = Math.max(0.18, share.weight * Math.PI * 2 - gap);
      multiSegments.push({
        pos: node.pos,
        radius: segRadius,
        color: share.color,
        startAngle: cursor,
        arcLength: arc,
        parentKind: node.kind,
        parentId: node.id,
        disciplineId: share.id,
      });
      cursor += share.weight * Math.PI * 2;
    }
  };

  // 1. Funding Agencies & Foundations (Radiant multipointed starbursts colored by primary discipline + segmented mix)
  const funderPosByName = new Map<string, Vec3>();
  const funderIdByName = new Map<string, string>();
  const funders: UniverseNodeRecord[] = [];
  const totalFunders = dataset.funderDirectory.length;

  dataset.funderDirectory.forEach((f: FunderEntity, idx: number) => {
    const rng = mulberry32(hashString(f.id));
    const classification = classifyDisciplines(
      [...f.disciplines, ...f.topics.slice(0, 6)],
      f.name,
      f.id
    );

    // Weighted centroid across disciplines supported by this funder
    let cx = 0, cy = 0, cz = 0;
    for (const share of classification.mix) {
      const cl = clusterById.get(share.id);
      if (cl) {
        cx += cl.center.x * share.weight;
        cy += cl.center.y * share.weight;
        cz += cl.center.z * share.weight;
      }
    }

    const isMajor = (f.snapshotProjectCount || f.loadedProjectIds.length) > 150 || f.opportunityIds.length > 15;
    // Multidisciplinary major agencies float closer to the center bridging their clusters
    const pullFactor = classification.isMultidisciplinary ? 0.34 : 0.56;
    const angleJitter = (idx / Math.max(1, totalFunders)) * Math.PI * 2;
    const rJitter = isMajor ? 5 + (idx % 4) * 3.2 : 10 + rng() * 14;

    const pos: Vec3 = {
      x: cx * pullFactor + Math.cos(angleJitter) * rJitter * 0.65,
      y: cy * pullFactor + (f.role === 'opportunity_agency' ? 11 : -4) + (rng() - 0.5) * 6,
      z: cz * pullFactor + Math.sin(angleJitter) * rJitter * 0.65,
    };

    const weight = f.snapshotProjectCount || f.loadedProjectIds.length + f.opportunityIds.length * 4;
    const size = Math.max(0.85, Math.min(2.35, 0.78 + Math.log10(Math.max(2, weight)) * 0.36));

    funderPosByName.set(f.name.toLowerCase(), pos);
    funderIdByName.set(f.name.toLowerCase(), f.id);
    disciplineCounts[classification.primaryId] += 1;

    const nodeRec: UniverseNodeRecord = {
      id: f.id,
      kind: 'funder',
      label: f.name,
      subtitle: `${classification.mix.map((m) => m.label).slice(0, 2).join(' + ')} · ${f.opportunityIds.length} calls`,
      pos,
      size,
      clusterId: classification.primaryId,
      discipline: DISCIPLINE_BY_ID.get(classification.primaryId)!.shortLabel,
      classification,
      amount: null,
      currency: null,
      searchText: `${f._search} ${classification.mix.map((m) => m.label).join(' ')}`.toLowerCase(),
      entity: { kind: 'funder', item: f },
    };
    funders.push(nodeRec);
    pushMultiSegments(nodeRec, size * 1.48);
  });

  // 2. Research Projects — Aggregate TRUE counts across ALL loaded records, then render an adaptive stratified subset
  const projects: UniverseNodeRecord[] = [];
  const projectPosById = new Map<string, Vec3>();
  const fundingEdges: UniverseLayout['edges']['funding'] = [];

  // Track subcluster bucket counts per discipline cluster using real source metadata
  const subBucketCountsByCluster = new Map<DisciplineId, Map<string, number>>();
  const candidatesByCluster = new Map<DisciplineId, Array<{ p: AsehProject; cls: DisciplineClassification; score: number }>>();
  const priorityProjects: Array<{ p: AsehProject; cls: DisciplineClassification }> = [];

  const totalLoadedProjects = dataset.projects.length;
  const needsDisplayCap = totalLoadedProjects > maxRenderedProjects;

  for (let i = 0; i < totalLoadedProjects; i++) {
    const p = dataset.projects[i];
    const classification = getCachedProjectClassification(p);

    if (classification.basis === 'observed') observedProjects += 1;
    else if (classification.basis === 'inferred') inferredProjects += 1;
    else missingProjects += 1;

    const primaryCluster = clusterById.get(classification.primaryId)!;
    primaryCluster.projectCount += 1;
    disciplineCounts[classification.primaryId] += 1;

    // Subcluster bucket accumulation (honest sourceCategory/provider/year — never fabricated)
    let bucketMap = subBucketCountsByCluster.get(classification.primaryId);
    if (!bucketMap) {
      bucketMap = new Map<string, number>();
      subBucketCountsByCluster.set(classification.primaryId, bucketMap);
    }
    const bucket = deriveSubclusterBucket(p);
    bucketMap.set(bucket, (bucketMap.get(bucket) || 0) + 1);

    if (needsDisplayCap) {
      if (priorityIds && priorityIds.has(p.id)) {
        priorityProjects.push({ p, cls: classification });
      } else {
        let bucketArr = candidatesByCluster.get(classification.primaryId);
        if (!bucketArr) {
          bucketArr = [];
          candidatesByCluster.set(classification.primaryId, bucketArr);
        }
        // Deterministic pseudo-random score with gentle boost for linked/funded projects so cross-links stay visible
        const baseHash = hashString(p.id) / 4294967296;
        const boost = (p.people && p.people.length > 0 ? 0.35 : 0) + (p.amount ? 0.12 : 0) + (p.orgs && p.orgs.length > 0 ? 0.08 : 0);
        bucketArr.push({ p, cls: classification, score: baseHash + boost });
      }
    }
  }

  // Build materialized subcluster orbs (top 4 real buckets per discipline cluster)
  const subclusters: UniverseSubcluster[] = [];
  for (const cl of clusters) {
    if (cl.projectCount === 0) continue;
    const bucketMap = subBucketCountsByCluster.get(cl.id);
    if (!bucketMap) continue;
    const topBuckets = [...bucketMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    const orbitR = Math.max(7.5, cl.radius * 0.56);
    topBuckets.forEach(([label, count], idx) => {
      const ang = (idx / Math.max(1, topBuckets.length)) * Math.PI * 2 + hashString(cl.id) * 0.001;
      const elevOffset = (idx % 2 === 0 ? 1 : -1) * 3.8;
      subclusters.push({
        id: `sub:${cl.id}:${label}`,
        clusterId: cl.id,
        label,
        pos: {
          x: cl.center.x + Math.cos(ang) * orbitR,
          y: cl.center.y + elevOffset,
          z: cl.center.z + Math.sin(ang) * orbitR,
        },
        radius: Math.max(1.25, Math.min(4.8, 0.95 + Math.log10(1 + count) * 0.85)),
        color: cl.color,
        projectCount: count,
      });
    });
  }

  // Determine exact rendered project list (all loaded if <= cap, else priority + proportional stratified sample)
  let renderedProjectsSource: Array<{ p: AsehProject; cls: DisciplineClassification }>;
  if (!needsDisplayCap) {
    renderedProjectsSource = dataset.projects.map((p) => ({ p, cls: getCachedProjectClassification(p) }));
  } else {
    renderedProjectsSource = [];
    const seen = new Set<string>();
    const prioCap = Math.min(priorityProjects.length, maxRenderedProjects);
    for (let i = 0; i < prioCap; i++) {
      renderedProjectsSource.push(priorityProjects[i]);
      seen.add(priorityProjects[i].p.id);
    }
    const remaining = Math.max(0, maxRenderedProjects - renderedProjectsSource.length);
    if (remaining > 0) {
      const nonEmptyClusters = clusters.filter((c) => (candidatesByCluster.get(c.id)?.length || 0) > 0);
      const totalCand = nonEmptyClusters.reduce((acc, c) => acc + (candidatesByCluster.get(c.id)?.length || 0), 0);
      let assigned = 0;
      const quotas = nonEmptyClusters.map((c) => {
        const len = candidatesByCluster.get(c.id)!.length;
        const raw = (remaining * len) / Math.max(1, totalCand);
        const minShare = Math.min(len, Math.max(8, Math.floor(remaining * 0.015)));
        const q = Math.min(len, Math.max(minShare, Math.floor(raw)));
        assigned += q;
        return { id: c.id, len, quota: q };
      });
      // Trim proportionally if minimum shares pushed total above remaining
      if (assigned > remaining) {
        let excess = assigned - remaining;
        quotas.sort((a, b) => b.quota - a.quota);
        while (excess > 0) {
          let trimmed = false;
          for (const item of quotas) {
            if (item.quota > 4 && excess > 0) {
              item.quota -= 1;
              excess -= 1;
              trimmed = true;
            }
          }
          if (!trimmed) break;
        }
      }
      for (const item of quotas) {
        const arr = candidatesByCluster.get(item.id)!;
        arr.sort((a, b) => b.score - a.score);
        const take = Math.min(arr.length, item.quota);
        for (let i = 0; i < take; i++) {
          if (seen.has(arr[i].p.id)) continue;
          seen.add(arr[i].p.id);
          renderedProjectsSource.push({ p: arr[i].p, cls: arr[i].cls });
        }
      }
    }
  }

  for (let i = 0; i < renderedProjectsSource.length; i++) {
    const { p, cls: classification } = renderedProjectsSource[i];
    const rng = mulberry32(hashString(p.id));
    const primaryCluster = clusterById.get(classification.primaryId)!;

    // Weighted centroid between relevant clusters (interdisciplinary projects naturally sit in the bridge zone!)
    let bx = 0, by = 0, bz = 0;
    for (const share of classification.mix) {
      const cl = clusterById.get(share.id);
      if (cl) {
        bx += cl.center.x * share.weight;
        by += cl.center.y * share.weight;
        bz += cl.center.z * share.weight;
      }
    }

    const theta = rng() * Math.PI * 2;
    const u = Math.pow(rng(), 0.62);
    const phi = Math.acos(2 * rng() - 1);
    const spread = classification.isMultidisciplinary ? 11.5 : primaryCluster.radius;
    const r = u * spread;

    let x = bx + Math.sin(phi) * Math.cos(theta) * r;
    let y = by + Math.cos(phi) * r * 0.62;
    let z = bz + Math.sin(phi) * Math.sin(theta) * r;

    // Subtle thematic pull toward documented primary funder
    const primaryFunder = p.funders?.[0];
    const fPos = primaryFunder ? funderPosByName.get(primaryFunder.name.toLowerCase()) : undefined;
    if (fPos) {
      x = x * 0.84 + fPos.x * 0.16;
      y = y * 0.84 + fPos.y * 0.16;
      z = z * 0.84 + fPos.z * 0.16;
    }

    const pos: Vec3 = { x, y, z };
    projectPosById.set(p.id, pos);

    const amtNum = p.amount !== null && p.amount !== undefined && p.amount !== '' ? Number(p.amount) : null;
    const validAmt = amtNum && Number.isFinite(amtNum) && amtNum > 0 ? amtNum : null;
    const size = logSize(validAmt, 0.28, 0.9, 0.31);

    const projNode: UniverseNodeRecord = {
      id: p.id,
      kind: 'project',
      label: p.title,
      subtitle: `${DISCIPLINE_BY_ID.get(classification.primaryId)!.shortLabel} (${classification.basis}) · ${p.status || 'unknown'}`,
      pos,
      size,
      clusterId: classification.primaryId,
      discipline: p.discipline || DISCIPLINE_BY_ID.get(classification.primaryId)!.shortLabel,
      classification,
      amount: validAmt,
      currency: p.currency || null,
      searchText: `${p._search} ${classification.mix.map((m) => m.label).join(' ')}`.toLowerCase(),
      entity: { kind: 'project', item: p },
    };
    projects.push(projNode);
    if (validAmt && validAmt > 400_000 && multiSegments.length < 2400) {
      pushMultiSegments(projNode, size * 1.45);
    }

    if (primaryFunder && fPos && fundingEdges.length < maxFundingEdges) {
      const fId = funderIdByName.get(primaryFunder.name.toLowerCase()) || primaryFunder.name;
      const strength = validAmt ? Math.min(1, Math.max(0.22, Math.log10(Math.max(10_000, validAmt)) / 7)) : 0.25;
      fundingEdges.push({
        from: fPos,
        to: pos,
        funderId: fId,
        projectId: p.id,
        strength,
        color: classification.primaryColor,
      });
    }
  }

  // 3. Scientists (Stylized 3D human sculptures positioned at the centroid of their actual projects)
  const scientists: UniverseNodeRecord[] = [];
  const scientistEdges: UniverseLayout['edges']['scientist'] = [];

  dataset.scientists.forEach((s: ScientistEntity) => {
    const rng = mulberry32(hashString(s.id));
    const classification = classifyDisciplines([...s.disciplines, ...s.topics], s.name, s.id);

    let sx = 0, sy = 0, sz = 0, count = 0;
    for (const pid of s.projectIds) {
      const pp = projectPosById.get(pid);
      if (pp) {
        sx += pp.x;
        sy += pp.y;
        sz += pp.z;
        count += 1;
      }
    }
    const base = count > 0 ? { x: sx / count, y: sy / count, z: sz / count } : clusterById.get(classification.primaryId)!.center;
    const jitter = 2.4 + rng() * 3.6;
    const ang = rng() * Math.PI * 2;
    const pos: Vec3 = {
      x: base.x + Math.cos(ang) * jitter,
      y: base.y + (rng() - 0.5) * 3.4,
      z: base.z + Math.sin(ang) * jitter,
    };

    const size = Math.max(0.36, Math.min(0.86, 0.34 + Math.log10(1 + s.projectIds.length) * 0.28));
    disciplineCounts[classification.primaryId] += 1;

    const sNode: UniverseNodeRecord = {
      id: s.id,
      kind: 'scientist',
      label: s.name,
      subtitle: `${DISCIPLINE_BY_ID.get(classification.primaryId)!.shortLabel} · ${s.projectIds.length} grant${s.projectIds.length === 1 ? '' : 's'}`,
      pos,
      size,
      clusterId: classification.primaryId,
      discipline: DISCIPLINE_BY_ID.get(classification.primaryId)!.shortLabel,
      classification,
      amount: null,
      currency: null,
      searchText: `${s._search} ${classification.mix.map((m) => m.label).join(' ')}`.toLowerCase(),
      entity: { kind: 'scientist', item: s },
    };
    scientists.push(sNode);

    for (const pid of s.projectIds.slice(0, 3)) {
      const pp = projectPosById.get(pid);
      if (pp && scientistEdges.length < 3000) {
        scientistEdges.push({ from: pos, to: pp, scientistId: s.id, projectId: pid, color: classification.primaryColor });
      }
    }
  });

  // 4. Research Organizations & Universities (Cubes positioned near linked projects; capped cleanly at high coverage)
  const institutions: UniverseNodeRecord[] = [];
  const institutionEdges: UniverseLayout['edges']['institution'] = [];
  const renderedOrgsSource =
    dataset.organizations.length > maxRenderedOrgs
      ? [
          ...dataset.organizations.filter((o) => priorityIds && priorityIds.has(o.id)),
          ...[...dataset.organizations]
            .filter((o) => !(priorityIds && priorityIds.has(o.id)))
            .sort((a, b) => b.projectIds.length - a.projectIds.length)
            .slice(0, Math.max(0, maxRenderedOrgs - (priorityIds ? priorityIds.size : 0))),
        ].slice(0, maxRenderedOrgs)
      : dataset.organizations;

  renderedOrgsSource.forEach((o: OrganizationEntity) => {
    const rng = mulberry32(hashString(o.id));
    const classification = classifyDisciplines(o.disciplines, o.name, o.id);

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
    const base = count > 0 ? { x: ox / count, y: oy / count, z: oz / count } : clusterById.get(classification.primaryId)!.center;
    const pos: Vec3 = {
      x: base.x + (rng() - 0.5) * 8,
      y: base.y + (rng() - 0.5) * 6 + 5.2,
      z: base.z + (rng() - 0.5) * 8,
    };
    const size = Math.max(0.4, Math.min(1.15, 0.36 + Math.log10(1 + o.projectIds.length) * 0.36));
    disciplineCounts[classification.primaryId] += 1;

    const oNode: UniverseNodeRecord = {
      id: o.id,
      kind: 'institution',
      label: o.name,
      subtitle: `${DISCIPLINE_BY_ID.get(classification.primaryId)!.shortLabel} · ${o.projectIds.length} grants`,
      pos,
      size,
      clusterId: classification.primaryId,
      discipline: DISCIPLINE_BY_ID.get(classification.primaryId)!.shortLabel,
      classification,
      amount: null,
      currency: null,
      searchText: `${o._search} ${classification.mix.map((m) => m.label).join(' ')}`.toLowerCase(),
      entity: { kind: 'organization', item: o },
    };
    institutions.push(oNode);
    if (o.projectIds.length >= 6 && multiSegments.length < 2800) {
      pushMultiSegments(oNode, size * 1.45);
    }

    for (const pid of o.projectIds.slice(0, 2)) {
      const pp = projectPosById.get(pid);
      if (pp && institutionEdges.length < 2600) {
        institutionEdges.push({ from: pos, to: pp, orgId: o.id, projectId: pid, color: classification.primaryColor });
      }
    }
  });

  // 5. Open Funding Opportunities (Luminous Rings orbiting their agency + discipline cluster)
  const opportunities: UniverseNodeRecord[] = [];
  const opportunityEdges: UniverseLayout['edges']['opportunity'] = [];

  dataset.opportunities.forEach((opp: AsehOpportunity) => {
    const rng = mulberry32(hashString(opp.id));
    const agencyName = opp.funders?.[0]?.name || opp.provider || 'Unattributed agency';
    const classification = classifyDisciplines([], `${opp.title} ${opp.summary || ''}`, opp.id);
    const fPos = funderPosByName.get(agencyName.toLowerCase());
    const cl = clusterById.get(classification.primaryId)!;

    const anchor = fPos
      ? {
          x: fPos.x * 0.55 + cl.center.x * 0.45,
          y: fPos.y * 0.5 + cl.center.y * 0.5 + 8,
          z: fPos.z * 0.55 + cl.center.z * 0.45,
        }
      : { x: cl.center.x * 0.72, y: cl.center.y + 14, z: cl.center.z * 0.72 };

    const r = 3 + rng() * 9.5;
    const ang = rng() * Math.PI * 2;
    const pos: Vec3 = {
      x: anchor.x + Math.cos(ang) * r,
      y: anchor.y + (rng() - 0.35) * 8,
      z: anchor.z + Math.sin(ang) * r,
    };

    const maxNum = opp.max !== null && opp.max !== undefined && opp.max !== '' ? Number(opp.max) : null;
    const validAmt = maxNum && Number.isFinite(maxNum) && maxNum > 0 ? maxNum : null;
    const size = logSize(validAmt, 0.34, 0.9, 0.36);
    disciplineCounts[classification.primaryId] += 1;

    opportunities.push({
      id: opp.id,
      kind: 'opportunity',
      label: opp.title,
      subtitle: `${agencyName} · ${DISCIPLINE_BY_ID.get(classification.primaryId)!.shortLabel} (${classification.basis})`,
      pos,
      size,
      clusterId: classification.primaryId,
      discipline: DISCIPLINE_BY_ID.get(classification.primaryId)!.shortLabel,
      classification,
      amount: validAmt,
      currency: opp.currency || null,
      searchText: `${opp._search} ${classification.mix.map((m) => m.label).join(' ')}`.toLowerCase(),
      entity: { kind: 'opportunity', item: opp },
    });

    if (fPos) {
      opportunityEdges.push({
        from: fPos,
        to: pos,
        funderId: funderIdByName.get(agencyName.toLowerCase()) || agencyName,
        oppId: opp.id,
        color: classification.primaryColor,
      });
    }
  });

  const renderedEdges =
    fundingEdges.length + scientistEdges.length + institutionEdges.length + opportunityEdges.length;

  const layout: UniverseLayout = {
    clusters,
    subclusters,
    displayStats: {
      loadedProjects: totalLoadedProjects,
      displayedProjects: projects.length,
      loadedFunders: dataset.funderDirectory.length,
      displayedFunders: funders.length,
      loadedOrgs: dataset.organizations.length,
      displayedOrgs: institutions.length,
      loadedScientists: dataset.scientists.length,
      displayedScientists: scientists.length,
      loadedOpportunities: dataset.opportunities.length,
      displayedOpportunities: opportunities.length,
      renderedEdges,
      clusteredMode,
    },
    funders,
    projects,
    scientists,
    institutions,
    opportunities,
    multiSegments,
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
      project: totalLoadedProjects,
      scientist: scientists.length,
      institution: dataset.organizations.length,
      opportunity: opportunities.length,
    },
    disciplineCounts,
    classificationStats: {
      observedProjects,
      inferredProjects,
      missingProjects,
      multidisciplinaryNodes,
    },
  };

  if (!byOpts) {
    byOpts = new Map<string, UniverseLayout>();
    layoutCacheByDataset.set(dataset, byOpts);
  }
  if (byOpts.size > 4) byOpts.clear();
  byOpts.set(optKey, layout);
  return layout;
}

export function buildQuestionPositions(
  questions: ScientificQuestion[],
  clusters: UniverseCluster[]
): UniverseNodeRecord[] {
  return questions.map((q, idx) => {
    const classification = classifyDisciplines(q.disciplines, `${q.title} ${q.keywords.join(' ')}`, q.id);
    const c = clusters.find((x) => x.id === classification.primaryId) || clusters[0];
    const ang = (idx * 2.1) % (Math.PI * 2);
    return {
      id: q.id,
      kind: 'question',
      label: q.title,
      subtitle: `Local proposal · ${DISCIPLINE_BY_ID.get(classification.primaryId)!.shortLabel}`,
      pos: {
        x: c.center.x * 0.72 + Math.cos(ang) * 8,
        y: c.center.y + 18 + (idx % 3) * 3.5,
        z: c.center.z * 0.72 + Math.sin(ang) * 8,
      },
      size: 1.0,
      clusterId: c.id,
      discipline: c.shortLabel,
      classification,
      amount: q.estimatedBudget ?? null,
      currency: q.currency ?? null,
      searchText: `${q.title} ${q.description} ${q.keywords.join(' ')}`.toLowerCase(),
      entity: { kind: 'question', item: q },
    };
  });
}
