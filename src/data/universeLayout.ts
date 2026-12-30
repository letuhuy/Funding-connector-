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
  getHighContrastEdgeColor,
  projectDisciplineBasis,
  projectDisciplineLabel,
  type DisciplineClassification,
  type DisciplineId,
  type DisciplineProvenance,
} from './disciplines';
import {
  aggregateEntityDisciplineProfile,
  classifyProject,
  getActiveSidecar,
  getClassificationEngineStatus,
  normalizeProvenance,
  selectStratifiedIndices,
  type AggregatedEntityProfile,
  type ClassificationMode,
  type RelationshipProvenance,
} from './classificationEngine';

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

export interface ObservedLinkBase {
  from: Vec3;
  to: Vec3;
  color: string;
  disciplineId: DisciplineId;
  provenance: RelationshipProvenance;
  classificationStatus: DisciplineProvenance;
  endpointIds: [string, string];
  priority?: boolean;
}

export interface FundingObservedEdge extends ObservedLinkBase {
  funderId: string;
  projectId: string;
  strength: number;
}

export interface ScientistObservedEdge extends ObservedLinkBase {
  scientistId: string;
  projectId: string;
}

export interface InstitutionObservedEdge extends ObservedLinkBase {
  orgId: string;
  projectId: string;
}

export interface OpportunityObservedEdge extends ObservedLinkBase {
  funderId: string;
  oppId: string;
}

export interface MultiBridgeLine {
  from: Vec3;
  to: Vec3;
  color: string;
  primaryDisciplineId: DisciplineId;
  secondaryDisciplineId: DisciplineId;
  provenance: 'source-reported' | 'provisional';
  projectId: string;
}

export interface UniverseDiagnostics {
  loadedProjects: number;
  displayedProjects: number;
  availableObservedLinks: {
    funderProject: number;
    scientistProject: number;
    orgProject: number;
    funderOpportunity: number;
    projectPublication: number;
    total: number;
  };
  renderedObservedLinks: {
    funderProject: number;
    scientistProject: number;
    orgProject: number;
    funderOpportunity: number;
    projectPublication: number;
    total: number;
  };
  observedByDiscipline: Record<DisciplineId, { available: number; rendered: number }>;
  classificationBreakdown: {
    sourceReported: number;
    aiInferred: number;
    provisional: number;
    unclassified: number;
  };
  connectedProjects: {
    classified: number;
    unclassified: number;
  };
  entityProfilesRecalculated: {
    funders: number;
    scientists: number;
    organizations: number;
  };
  classificationMode: ClassificationMode;
  activeEngineVersion: string;
  sidecarDetail: string;
  phase2cStatus: 'loaded' | 'not_supplied' | 'invalid';
  phase2dStatus: 'loaded' | 'not_supplied' | 'invalid';
  phase2gStatus?: 'loaded' | 'not_supplied' | 'invalid';
  multidisciplinaryMode: boolean;
  multidisciplinaryProjects: number;
}

export interface UniverseLayoutOptions {
  maxRenderedProjects?: number;
  maxRenderedOrgs?: number;
  maxFundingEdges?: number;
  maxScientistEdges?: number;
  maxInstitutionEdges?: number;
  priorityIds?: ReadonlySet<string>;
  classificationMode?: ClassificationMode;
  multidisciplinaryMode?: boolean;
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
  profileNote?: string;
  /** Optional graph-only opacity; never changes classification or source data. */
  presentationOpacity?: number;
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
  provenance: DisciplineProvenance;
}

export interface UniverseLayout {
  clusters: UniverseCluster[];
  subclusters: UniverseSubcluster[];
  displayStats: UniverseDisplayStats;
  diagnostics: UniverseDiagnostics;
  funders: UniverseNodeRecord[];
  projects: UniverseNodeRecord[];
  scientists: UniverseNodeRecord[];
  institutions: UniverseNodeRecord[];
  opportunities: UniverseNodeRecord[];
  multiSegments: MultidisciplinarySegment[];
  multiBridgeLines: MultiBridgeLine[];
  edges: {
    funding: FundingObservedEdge[];
    scientist: ScientistObservedEdge[];
    institution: InstitutionObservedEdge[];
    opportunity: OpportunityObservedEdge[];
  };
  projectPosById: Map<string, Vec3>;
  projectClassificationById: Map<string, DisciplineClassification>;
  entityProfileById: Map<string, AggregatedEntityProfile>;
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
const DEFAULT_MAX_SCIENTIST_EDGES = 3600;
const DEFAULT_MAX_INSTITUTION_EDGES = 3200;
const CLUSTERED_MODE_THRESHOLD = 4500;

function deriveSubclusterBucket(p: AsehProject): string {
  if (p.phase2b?.subdiscipline) return p.phase2b.subdiscipline;
  const rawCat = (p.sourceCategory || '').trim();
  if (rawCat) {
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
  const mf = opts?.maxFundingEdges ?? DEFAULT_MAX_FUNDING_EDGES;
  const ms = opts?.maxScientistEdges ?? DEFAULT_MAX_SCIENTIST_EDGES;
  const mi = opts?.maxInstitutionEdges ?? DEFAULT_MAX_INSTITUTION_EDGES;
  const cm = opts?.classificationMode ?? 'phase2b_inferred';
  const mm = opts?.multidisciplinaryMode ? '1' : '0';
  const sc = getActiveSidecar();
  const scKey = sc ? `${sc.phase}:${sc.version}` : 'builtin';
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
  return `${mp}|${mo}|${mf}|${ms}|${mi}|${cm}|${mm}|${scKey}|${prioSig}`;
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
  const maxScientistEdges = Math.max(300, options?.maxScientistEdges ?? DEFAULT_MAX_SCIENTIST_EDGES);
  const maxInstitutionEdges = Math.max(300, options?.maxInstitutionEdges ?? DEFAULT_MAX_INSTITUTION_EDGES);
  const priorityIds = options?.priorityIds;
  const classificationMode: ClassificationMode = options?.classificationMode ?? 'phase2b_inferred';
  const multidisciplinaryMode = !!options?.multidisciplinaryMode;
  const clusteredMode = dataset.projects.length > CLUSTERED_MODE_THRESHOLD;
  const engineStatus = getClassificationEngineStatus();
  const activeSidecar = getActiveSidecar();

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

  const observedByDiscipline = Object.fromEntries(
    DISCIPLINES.map((d) => [d.id, { available: 0, rendered: 0 }])
  ) as Record<DisciplineId, { available: number; rendered: number }>;

  let observedProjects = 0;
  let inferredProjects = 0;
  let missingProjects = 0;
  let multidisciplinaryNodes = 0;
  let multidisciplinaryProjects = 0;
  let sourceReportedCount = 0;
  let aiInferredCount = 0;
  let provisionalCount = 0;
  let unclassifiedCount = 0;

  let availFunderProjLinks = 0;
  let availScientistProjLinks = 0;
  let availOrgProjLinks = 0;
  let availPubLinks = 0;
  let connectedClassifiedProjects = 0;
  let connectedUnclassifiedProjects = 0;

  const projectClassificationById = new Map<string, DisciplineClassification>();
  const entityProfileById = new Map<string, AggregatedEntityProfile>();

  const multiSegments: MultidisciplinarySegment[] = [];
  const multiBridgeLines: MultiBridgeLine[] = [];

  const pushMultiSegments = (node: UniverseNodeRecord, segRadius: number, force = false) => {
    if (!node.classification.isMultidisciplinary) return;
    multidisciplinaryNodes += 1;
    if (!force && multiSegments.length >= 3400) return;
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
        provenance: share.provenance || normalizeProvenance(share.basis),
      });
      cursor += share.weight * Math.PI * 2;
    }
  };

  // ---------------------------------------------------------------------------
  // PASS 1: Classify ALL loaded projects (preserving Phase 2B decisions, never mutating source metadata)
  // ---------------------------------------------------------------------------
  const subBucketCountsByCluster = new Map<DisciplineId, Map<string, number>>();
  const candidatesByCluster = new Map<DisciplineId, Array<{ p: AsehProject; cls: DisciplineClassification; score: number }>>();
  const priorityProjects: Array<{ p: AsehProject; cls: DisciplineClassification }> = [];

  const totalLoadedProjects = dataset.projects.length;
  const needsDisplayCap = totalLoadedProjects > maxRenderedProjects;

  for (let i = 0; i < totalLoadedProjects; i++) {
    const p = dataset.projects[i];
    const classification = classifyProject(p, classificationMode, activeSidecar);
    projectClassificationById.set(p.id, classification);

    if (classification.basis === 'observed') observedProjects += 1;
    else if (classification.basis === 'inferred') inferredProjects += 1;
    else missingProjects += 1;

    const prov = classification.provenance || normalizeProvenance(classification.basis);
    if (prov === 'source-reported') sourceReportedCount += 1;
    else if (prov === 'provisional') provisionalCount += 1;
    else if (prov === 'ai-inferred') aiInferredCount += 1;
    else unclassifiedCount += 1;

    if (classification.isMultidisciplinary) multidisciplinaryProjects += 1;

    const hasLink = (p.funders?.length || 0) > 0 || (p.people?.length || 0) > 0 || (p.orgs?.length || 0) > 0;
    if (hasLink) {
      if (classification.primaryId === 'unclassified') connectedUnclassifiedProjects += 1;
      else connectedClassifiedProjects += 1;
    }

    const fCount = p.funders?.length ? 1 : 0;
    const sCount = p.people?.length || 0;
    const oCount = p.orgs?.length || 0;
    const pubCount = 0;
    availFunderProjLinks += fCount;
    availScientistProjLinks += sCount;
    availOrgProjLinks += oCount;
    availPubLinks += pubCount;
    observedByDiscipline[classification.primaryId].available += fCount + sCount + oCount + pubCount;

    const primaryCluster = clusterById.get(classification.primaryId)!;
    primaryCluster.projectCount += 1;
    disciplineCounts[classification.primaryId] += 1;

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
        const baseHash = hashString(p.id) / 4294967296;
        const boost = (sCount > 0 ? 0.32 : 0) + (p.amount ? 0.12 : 0) + (oCount > 0 ? 0.08 : 0);
        bucketArr.push({ p, cls: classification, score: baseHash + boost });
      }
    }
  }

  // Materialize subcluster orbs (top 4 real buckets per discipline cluster)
  const subclusters: UniverseSubcluster[] = [];
  for (const cl of clusters) {
    if (cl.projectCount === 0) continue;
    const bucketMap = subBucketCountsByCluster.get(cl.id);
    if (!bucketMap) continue;
    const topBuckets = [...bucketMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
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

  // ---------------------------------------------------------------------------
  // PASS 2: Recalculate proportional disciplinary profiles for Funders, Scientists, Orgs
  // ---------------------------------------------------------------------------
  const funderPosByName = new Map<string, Vec3>();
  const funderIdByName = new Map<string, string>();
  const funders: UniverseNodeRecord[] = [];
  const totalFunders = dataset.funderDirectory.length;

  dataset.funderDirectory.forEach((f: FunderEntity, idx: number) => {
    const rng = mulberry32(hashString(f.id));
    const profile = aggregateEntityDisciplineProfile(
      f.id,
      f.loadedProjectIds,
      projectClassificationById,
      [...f.disciplines, ...f.topics.slice(0, 6)],
      f.name,
      classificationMode,
      false
    );
    entityProfileById.set(f.id, profile);
    const classification = profile.classification;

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
    const pullFactor = classification.isMultidisciplinary ? (multidisciplinaryMode ? 0.28 : 0.34) : 0.56;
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
      profileNote: profile.profileNote,
      amount: null,
      currency: null,
      searchText: `${f._search} ${classification.mix.map((m) => m.label).join(' ')}`.toLowerCase(),
      entity: { kind: 'funder', item: f },
    };
    funders.push(nodeRec);
    pushMultiSegments(nodeRec, size * 1.48, true);
  });

  // ---------------------------------------------------------------------------
  // PASS 3: Place rendered projects (stratified across disciplines + priority IDs)
  // ---------------------------------------------------------------------------
  const projects: UniverseNodeRecord[] = [];
  const projectPosById = new Map<string, Vec3>();

  let renderedProjectsSource: Array<{ p: AsehProject; cls: DisciplineClassification }>;
  if (!needsDisplayCap) {
    renderedProjectsSource = dataset.projects.map((p) => ({
      p,
      cls: projectClassificationById.get(p.id)!,
    }));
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

  const candidateFundingEdges: FundingObservedEdge[] = [];

  for (let i = 0; i < renderedProjectsSource.length; i++) {
    const { p, cls: classification } = renderedProjectsSource[i];
    const rng = mulberry32(hashString(p.id));
    const primaryCluster = clusterById.get(classification.primaryId)!;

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
    const spread = classification.isMultidisciplinary ? (multidisciplinaryMode ? 9.5 : 11.5) : primaryCluster.radius;
    const r = u * spread;

    let x = bx + Math.sin(phi) * Math.cos(theta) * r;
    let y = by + Math.cos(phi) * r * 0.62;
    let z = bz + Math.sin(phi) * Math.sin(theta) * r;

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
    const discLabel = projectDisciplineLabel(p, classification);
    const discBasis = projectDisciplineBasis(p, classification);

    const projNode: UniverseNodeRecord = {
      id: p.id,
      kind: 'project',
      label: p.title,
      subtitle: `${discLabel} · ${discBasis} · ${p.status || 'unknown'}`,
      pos,
      size,
      clusterId: classification.primaryId,
      discipline: discLabel,
      classification,
      amount: validAmt,
      currency: p.currency || null,
      searchText: `${p._search} ${classification.mix.map((m) => m.label).join(' ')}`.toLowerCase(),
      entity: { kind: 'project', item: p },
    };
    projects.push(projNode);
    if ((multidisciplinaryMode || (validAmt && validAmt > 400_000)) && classification.isMultidisciplinary) {
      pushMultiSegments(projNode, size * 1.45, multidisciplinaryMode && multiSegments.length < 4800);
    }

    if (multidisciplinaryMode && classification.isMultidisciplinary && multiBridgeLines.length < 900) {
      const secondary = classification.mix[1];
      const secCluster = secondary ? clusterById.get(secondary.id) : undefined;
      if (secCluster && secondary.weight >= 0.18) {
        const prov =
          secondary.provenance === 'source-reported' || secondary.basis === 'observed'
            ? 'source-reported'
            : 'provisional';
        multiBridgeLines.push({
          from: pos,
          to: secCluster.center,
          color: getHighContrastEdgeColor(secondary.color),
          primaryDisciplineId: classification.primaryId,
          secondaryDisciplineId: secondary.id,
          provenance: prov,
          projectId: p.id,
        });
      }
    }

    if (primaryFunder && fPos) {
      const fId = funderIdByName.get(primaryFunder.name.toLowerCase()) || primaryFunder.name;
      const strength = validAmt ? Math.min(1, Math.max(0.24, Math.log10(Math.max(10_000, validAmt)) / 7)) : 0.28;
      const isPrio = !!(priorityIds && (priorityIds.has(p.id) || priorityIds.has(fId)));
      candidateFundingEdges.push({
        from: fPos,
        to: pos,
        funderId: fId,
        projectId: p.id,
        strength,
        color: getHighContrastEdgeColor(classification.primaryColor),
        disciplineId: classification.primaryId,
        provenance: 'observed',
        classificationStatus: classification.provenance || normalizeProvenance(classification.basis),
        endpointIds: [fId, p.id],
        priority: isPrio,
      });
    }
  }

  // Scientists (recalculated proportional research profile from linked projects)
  const scientists: UniverseNodeRecord[] = [];
  const candidateScientistEdges: ScientistObservedEdge[] = [];

  dataset.scientists.forEach((s: ScientistEntity) => {
    const rng = mulberry32(hashString(s.id));
    const profile = aggregateEntityDisciplineProfile(
      s.id,
      s.projectIds,
      projectClassificationById,
      [...s.disciplines, ...s.topics],
      s.name,
      classificationMode,
      true
    );
    entityProfileById.set(s.id, profile);
    const classification = profile.classification;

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
      profileNote: profile.profileNote,
      amount: null,
      currency: null,
      searchText: `${s._search} ${classification.mix.map((m) => m.label).join(' ')}`.toLowerCase(),
      entity: { kind: 'scientist', item: s },
    };
    scientists.push(sNode);
    if (multidisciplinaryMode && s.projectIds.length >= 2) {
      pushMultiSegments(sNode, size * 1.4, multiSegments.length < 5200);
    }

    for (const pid of s.projectIds.slice(0, 4)) {
      const pp = projectPosById.get(pid);
      if (!pp) continue;
      const pCls = projectClassificationById.get(pid) || classification;
      const pObj = dataset.projectById.get(pid);
      const isPrio = !!(priorityIds && (priorityIds.has(s.id) || priorityIds.has(pid)));
      candidateScientistEdges.push({
        from: pos,
        to: pp,
        scientistId: s.id,
        projectId: pid,
        color: getHighContrastEdgeColor(pCls.primaryColor),
        disciplineId: pCls.primaryId,
        provenance: 'observed',
        classificationStatus: pCls.provenance || normalizeProvenance(pCls.basis),
        endpointIds: [s.id, pid],
        priority: isPrio,
      });
      void pObj;
    }
  });

  // Organizations & Universities (recalculated proportional profile from linked projects)
  const institutions: UniverseNodeRecord[] = [];
  const candidateInstitutionEdges: InstitutionObservedEdge[] = [];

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
    const profile = aggregateEntityDisciplineProfile(
      o.id,
      o.projectIds,
      projectClassificationById,
      o.disciplines,
      o.name,
      classificationMode,
      false
    );
    entityProfileById.set(o.id, profile);
    const classification = profile.classification;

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
      profileNote: profile.profileNote,
      amount: null,
      currency: null,
      searchText: `${o._search} ${classification.mix.map((m) => m.label).join(' ')}`.toLowerCase(),
      entity: { kind: 'organization', item: o },
    };
    institutions.push(oNode);
    if (o.projectIds.length >= 4 || (multidisciplinaryMode && classification.isMultidisciplinary)) {
      pushMultiSegments(oNode, size * 1.45, multidisciplinaryMode && multiSegments.length < 5600);
    }

    for (const pid of o.projectIds.slice(0, 3)) {
      const pp = projectPosById.get(pid);
      if (!pp) continue;
      const pCls = projectClassificationById.get(pid) || classification;
      const isPrio = !!(priorityIds && (priorityIds.has(o.id) || priorityIds.has(pid)));
      candidateInstitutionEdges.push({
        from: pos,
        to: pp,
        orgId: o.id,
        projectId: pid,
        color: getHighContrastEdgeColor(pCls.primaryColor),
        disciplineId: pCls.primaryId,
        provenance: 'observed',
        classificationStatus: pCls.provenance || normalizeProvenance(pCls.basis),
        endpointIds: [o.id, pid],
        priority: isPrio,
      });
    }
  });

  // Open Funding Opportunities (Rings orbiting their agency + discipline cluster)
  const opportunities: UniverseNodeRecord[] = [];
  const opportunityEdges: OpportunityObservedEdge[] = [];

  dataset.opportunities.forEach((opp: AsehOpportunity) => {
    const rng = mulberry32(hashString(opp.id));
    const agencyName = opp.funders?.[0]?.name || opp.provider || 'Unattributed agency';
    const rawCls =
      classificationMode === 'source_only'
        ? classifyDisciplines([], '', opp.id)
        : classifyDisciplines([], `${opp.title} ${opp.summary || ''}`, opp.id);
    const classification: DisciplineClassification = {
      ...rawCls,
      provenance: normalizeProvenance(rawCls.basis),
      engine: activeSidecar?.phase || 'phase2b',
    };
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
      const fId = funderIdByName.get(agencyName.toLowerCase()) || agencyName;
      const isPrio = !!(priorityIds && (priorityIds.has(opp.id) || priorityIds.has(fId)));
      opportunityEdges.push({
        from: fPos,
        to: pos,
        funderId: fId,
        oppId: opp.id,
        color: getHighContrastEdgeColor(classification.primaryColor),
        disciplineId: classification.primaryId,
        provenance: 'observed',
        classificationStatus: classification.provenance || normalizeProvenance(classification.basis),
        endpointIds: [fId, opp.id],
        priority: isPrio,
      });
      observedByDiscipline[classification.primaryId].available += 1;
    }
  });

  // ---------------------------------------------------------------------------
  // PASS 4: Deterministic stratified sampling across ALL observed link layers
  // ---------------------------------------------------------------------------
  const pickedFundingIdx = selectStratifiedIndices(candidateFundingEdges, maxFundingEdges, (e) => ({
    key: `fp:${e.funderId}:${e.projectId}`,
    disciplineId: e.disciplineId,
    relationType: 'funder_project',
    funderId: e.funderId,
    classificationStatus: e.classificationStatus,
    priority: Boolean(e.priority),
  }));
  const fundingEdges = pickedFundingIdx.map((i) => candidateFundingEdges[i]);

  const pickedScientistIdx = selectStratifiedIndices(candidateScientistEdges, maxScientistEdges, (e) => {
    const p = dataset.projectById.get(e.projectId);
    return {
      key: `sp:${e.scientistId}:${e.projectId}`,
      disciplineId: e.disciplineId,
      relationType: 'scientist_project',
      funderId: p?.funders?.[0]?.name || p?.provider || 'unknown',
      classificationStatus: e.classificationStatus,
      priority: Boolean(e.priority),
    };
  });
  const scientistEdges = pickedScientistIdx.map((i) => candidateScientistEdges[i]);

  const pickedOrgIdx = selectStratifiedIndices(candidateInstitutionEdges, maxInstitutionEdges, (e) => {
    const p = dataset.projectById.get(e.projectId);
    return {
      key: `op:${e.orgId}:${e.projectId}`,
      disciplineId: e.disciplineId,
      relationType: 'org_project',
      funderId: p?.funders?.[0]?.name || p?.provider || 'unknown',
      classificationStatus: e.classificationStatus,
      priority: Boolean(e.priority),
    };
  });
  const institutionEdges = pickedOrgIdx.map((i) => candidateInstitutionEdges[i]);

  for (const e of fundingEdges) observedByDiscipline[e.disciplineId].rendered += 1;
  for (const e of scientistEdges) observedByDiscipline[e.disciplineId].rendered += 1;
  for (const e of institutionEdges) observedByDiscipline[e.disciplineId].rendered += 1;
  for (const e of opportunityEdges) observedByDiscipline[e.disciplineId].rendered += 1;

  const renderedEdges =
    fundingEdges.length + scientistEdges.length + institutionEdges.length + opportunityEdges.length;
  const availableTotal =
    availFunderProjLinks + availScientistProjLinks + availOrgProjLinks + opportunityEdges.length + availPubLinks;

  const hasPhase2bLoaded = dataset.projects.some((p) => p.phase2b !== undefined);
  const activeEngineVersion =
    engineStatus.activeEngine !== 'phase2b' || activeSidecar ? engineStatus.activeVersionLabel : hasPhase2bLoaded ? 'ASEH Phase 2B (0.2.2)' : engineStatus.activeVersionLabel;

  const diagnostics: UniverseDiagnostics = {
    loadedProjects: totalLoadedProjects,
    displayedProjects: projects.length,
    availableObservedLinks: {
      funderProject: availFunderProjLinks,
      scientistProject: availScientistProjLinks,
      orgProject: availOrgProjLinks,
      funderOpportunity: opportunityEdges.length,
      projectPublication: availPubLinks,
      total: availableTotal,
    },
    renderedObservedLinks: {
      funderProject: fundingEdges.length,
      scientistProject: scientistEdges.length,
      orgProject: institutionEdges.length,
      funderOpportunity: opportunityEdges.length,
      projectPublication: 0,
      total: renderedEdges,
    },
    observedByDiscipline,
    classificationBreakdown: {
      sourceReported: sourceReportedCount,
      aiInferred: aiInferredCount,
      provisional: provisionalCount,
      unclassified: unclassifiedCount,
    },
    connectedProjects: {
      classified: connectedClassifiedProjects,
      unclassified: connectedUnclassifiedProjects,
    },
    entityProfilesRecalculated: {
      funders: funders.length,
      scientists: scientists.length,
      organizations: institutions.length,
    },
    classificationMode,
    activeEngineVersion,
    sidecarDetail: hasPhase2bLoaded && !activeSidecar && engineStatus.activeEngine === 'phase2b'
      ? 'ASEH Phase 2B shards verified & active. No Phase 2C/2D sidecars supplied.'
      : engineStatus.sidecarDetail,
    phase2cStatus: engineStatus.phase2cStatus,
    phase2dStatus: engineStatus.phase2dStatus,
    phase2gStatus: engineStatus.phase2gStatus,
    multidisciplinaryMode,
    multidisciplinaryProjects,
  };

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
    diagnostics,
    funders,
    projects,
    scientists,
    institutions,
    opportunities,
    multiSegments,
    multiBridgeLines,
    edges: {
      funding: fundingEdges,
      scientist: scientistEdges,
      institution: institutionEdges,
      opportunity: opportunityEdges,
    },
    projectPosById,
    projectClassificationById,
    entityProfileById,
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
  if (byOpts.size > 6) byOpts.clear();
  byOpts.set(optKey, layout);
  return layout;
}

export function buildPublicationObservedEdges(
  publicationNodes: UniverseNodeRecord[],
  layout: UniverseLayout
): ObservedLinkBase[] {
  const out: ObservedLinkBase[] = [];
  for (const pub of publicationNodes) {
    if (pub.entity.kind !== 'publication') continue;
    const ids = pub.entity.item.linkedProjectIds;
    if (!ids || ids.length === 0) continue;
    for (const pid of ids) {
      const pp = layout.projectPosById.get(pid);
      if (!pp) continue;
      const pCls = layout.projectClassificationById.get(pid);
      const discId = pCls?.primaryId || pub.classification.primaryId;
      const color = getHighContrastEdgeColor(pCls?.primaryColor || pub.classification.primaryColor);
      out.push({
        from: pp,
        to: pub.pos,
        color,
        disciplineId: discId,
        provenance: 'observed',
        classificationStatus: pCls?.provenance || normalizeProvenance(pCls?.basis || 'missing'),
        endpointIds: [pid, pub.id],
      });
    }
  }
  return out;
}

export function buildQuestionPositions(
  questions: ScientificQuestion[],
  clusters: UniverseCluster[]
): UniverseNodeRecord[] {
  return questions.map((q, idx) => {
    const raw = classifyDisciplines(q.disciplines, `${q.title} ${q.keywords.join(' ')}`, q.id);
    const classification: DisciplineClassification = {
      ...raw,
      provenance: normalizeProvenance(raw.basis),
      engine: getActiveSidecar()?.phase || 'phase2b',
    };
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


