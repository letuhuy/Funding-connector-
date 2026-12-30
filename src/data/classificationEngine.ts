import type { AsehProject } from '../types/commons';
import {
  DISCIPLINES,
  DISCIPLINE_BY_ID,
  classifyDisciplines,
  classifyProjectDiscipline,
  type DisciplineClassification,
  type DisciplineId,
  type DisciplineProvenance,
  type DisciplineShare,
} from './disciplines';

export type RelationshipProvenance = 'observed' | 'inferred';

export type ClassificationMode = 'phase2b_inferred' | 'source_only';

export type ClassificationEngineId = 'phase2b' | 'phase2c' | 'phase2d' | 'phase2g';

export interface ClassificationSidecarRecord {
  primaryId: DisciplineId;
  secondaryIds?: Array<{ id: DisciplineId; weight: number; provenance: 'source-reported' | 'provisional' }>;
  provenance: DisciplineProvenance;
  confidence?: number;
}

export interface ClassificationSidecarManifest {
  phase: 'phase2c' | 'phase2d';
  version: string;
  generatedAt?: string;
  records: Record<string, ClassificationSidecarRecord>;
}

export interface ClassificationEngineStatus {
  activeEngine: ClassificationEngineId;
  activeVersionLabel: string;
  phase2bStatus: 'active' | 'fallback';
  phase2cStatus: 'loaded' | 'not_supplied' | 'invalid';
  phase2dStatus: 'loaded' | 'not_supplied' | 'invalid';
  sidecarDetail: string;
  loadedSidecarRecords: number;
  phase2gStatus?: 'loaded' | 'invalid' | 'not_supplied';
}

const VALID_DISCIPLINE_IDS = new Set<string>(DISCIPLINES.map((d) => d.id));
const VALID_PROVENANCE = new Set<string>(['source-reported', 'ai-inferred', 'provisional', 'unclassified']);

const BUILTIN_PHASE2B_STATUS: ClassificationEngineStatus = {
  activeEngine: 'phase2b',
  activeVersionLabel: 'ASEH Phase 2B',
  phase2bStatus: 'active',
  phase2cStatus: 'not_supplied',
  phase2dStatus: 'not_supplied',
  sidecarDetail: 'No Phase 2C or Phase 2D classification sidecar files supplied; using ASEH Phase 2B.',
  loadedSidecarRecords: 0,
};

let activeSidecar: ClassificationSidecarManifest | null = null;
let engineStatus: ClassificationEngineStatus = { ...BUILTIN_PHASE2B_STATUS };

export function getClassificationEngineStatus(): ClassificationEngineStatus {
  return engineStatus;
}

export function getActiveSidecar(): ClassificationSidecarManifest | null {
  return activeSidecar;
}

export function clearClassificationSidecar(): void {
  activeSidecar = null;
  engineStatus = { ...BUILTIN_PHASE2B_STATUS };
}

// The compact checked Phase 2C/D index is applied to the derived project view,
 // not installed as an unconditional sidecar that could bypass confidence settings.
export function setPackagedClassificationStatus(records: number, gStatus: 'loaded' | 'invalid' | 'not_supplied' = 'not_supplied'): void {
  clearClassificationSidecar();
  if (records > 0) engineStatus = {
    activeEngine: gStatus === 'loaded' ? 'phase2g' : 'phase2d', activeVersionLabel: gStatus === 'loaded' ? 'ASEH Phase 2H · C/D/G' : 'ASEH Phase 2C + 2D CPU (0.4.0)',
    phase2gStatus: gStatus,
    phase2bStatus: 'fallback', phase2cStatus: 'loaded', phase2dStatus: 'loaded',
    loadedSidecarRecords: records,
    sidecarDetail: gStatus === 'loaded' ? 'Verified Phase 2C/D + exact 74,700 residual Phase 2G records. Provider taxonomy in Balanced; evidence candidates in Exploratory only. No expert validation or probabilities.' : 'Verified Phase 2C/D. Phase 2G not active; prior classifications retained.',
  };
}

/**
 * Strictly validates an optional precomputed Phase 2C or Phase 2D classification sidecar payload.
 * Never fabricates missing entries or accepts malformed discipline identifiers.
 */
export function validateClassificationSidecar(raw: unknown): ClassificationSidecarManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const phase = obj.phase;
  if (phase !== 'phase2c' && phase !== 'phase2d') return null;
  if (typeof obj.version !== 'string' || !obj.version.trim()) return null;
  if (!obj.records || typeof obj.records !== 'object' || Array.isArray(obj.records)) return null;

  const validated: Record<string, ClassificationSidecarRecord> = {};
  const entries = Object.entries(obj.records as Record<string, unknown>);
  for (const [projectId, val] of entries) {
    if (!val || typeof val !== 'object') continue;
    const rec = val as Record<string, unknown>;
    if (typeof rec.primaryId !== 'string' || !VALID_DISCIPLINE_IDS.has(rec.primaryId)) continue;
    if (typeof rec.provenance !== 'string' || !VALID_PROVENANCE.has(rec.provenance)) continue;

    let secondaryIds: ClassificationSidecarRecord['secondaryIds'];
    if (Array.isArray(rec.secondaryIds)) {
      const cleanSec: NonNullable<ClassificationSidecarRecord['secondaryIds']> = [];
      for (const s of rec.secondaryIds) {
        if (!s || typeof s !== 'object') continue;
        const so = s as Record<string, unknown>;
        if (typeof so.id !== 'string' || !VALID_DISCIPLINE_IDS.has(so.id) || so.id === 'unclassified') continue;
        const w = typeof so.weight === 'number' && Number.isFinite(so.weight) && so.weight > 0 ? so.weight : 0;
        if (w <= 0) continue;
        const prov = so.provenance === 'source-reported' ? 'source-reported' : 'provisional';
        cleanSec.push({ id: so.id as DisciplineId, weight: w, provenance: prov });
      }
      if (cleanSec.length > 0) secondaryIds = cleanSec;
    }

    validated[projectId] = {
      primaryId: rec.primaryId as DisciplineId,
      provenance: rec.provenance as DisciplineProvenance,
      ...(secondaryIds ? { secondaryIds } : {}),
      ...(typeof rec.confidence === 'number' && Number.isFinite(rec.confidence) ? { confidence: rec.confidence } : {}),
    };
  }

  const count = Object.keys(validated).length;
  if (count === 0) return null;
  return {
    phase,
    version: obj.version.trim(),
    generatedAt: typeof obj.generatedAt === 'string' ? obj.generatedAt : undefined,
    records: validated,
  };
}

/**
 * Checks for optional static Phase 2D then Phase 2C sidecars under ./classification/.
 * If absent or invalid, cleanly retains built-in Phase 2B without errors or fabrication.
 */
export async function probeClassificationSidecars(baseUrl = './classification/'): Promise<ClassificationEngineStatus> {
  const tryLoad = async (
    file: 'phase2d.json' | 'phase2c.json'
  ): Promise<{ manifest: ClassificationSidecarManifest | null; status: ClassificationEngineStatus['phase2cStatus'] }> => {
    try {
      const res = await fetch(`${baseUrl}${file}`);
      if (!res.ok) return { manifest: null, status: 'not_supplied' };
      const text = await res.text();
      // Guard against SPA index.html fallbacks returning 200 OK
      if (text.trimStart().startsWith('<')) return { manifest: null, status: 'not_supplied' };
      const parsed = JSON.parse(text);
      const valid = validateClassificationSidecar(parsed);
      if (!valid) return { manifest: null, status: 'invalid' };
      return { manifest: valid, status: 'loaded' };
    } catch {
      return { manifest: null, status: 'not_supplied' };
    }
  };

  const r2d = await tryLoad('phase2d.json');
  const r2c = r2d.manifest ? { manifest: null, status: 'not_supplied' as const } : await tryLoad('phase2c.json');
  const phase2dStatus = r2d.status;
  const phase2cStatus = r2c.status;

  if (r2d.manifest) {
    activeSidecar = r2d.manifest;
    engineStatus = {
      activeEngine: 'phase2d',
      activeVersionLabel: `Phase 2D · ${r2d.manifest.version}`,
      phase2bStatus: 'fallback',
      phase2cStatus,
      phase2dStatus: 'loaded',
      sidecarDetail: `Validated ${Object.keys(r2d.manifest.records).length.toLocaleString('en-US')} Phase 2D classifications.`,
      loadedSidecarRecords: Object.keys(r2d.manifest.records).length,
    };
    return engineStatus;
  }

  if (r2c.manifest) {
    activeSidecar = r2c.manifest;
    engineStatus = {
      activeEngine: 'phase2c',
      activeVersionLabel: `Phase 2C · ${r2c.manifest.version}`,
      phase2bStatus: 'fallback',
      phase2cStatus: 'loaded',
      phase2dStatus,
      sidecarDetail: `Validated ${Object.keys(r2c.manifest.records).length.toLocaleString('en-US')} Phase 2C classifications.`,
      loadedSidecarRecords: Object.keys(r2c.manifest.records).length,
    };
    return engineStatus;
  }

  activeSidecar = null;
  engineStatus = {
    ...BUILTIN_PHASE2B_STATUS,
    phase2cStatus,
    phase2dStatus,
    sidecarDetail:
      phase2cStatus === 'invalid' || phase2dStatus === 'invalid'
        ? 'Sidecar file failed validation; using built-in Phase 2B fallback.'
        : BUILTIN_PHASE2B_STATUS.sidecarDetail,
  };
  return engineStatus;
}

export function normalizeProvenance(
  basis: 'observed' | 'inferred' | 'missing',
  explicit?: DisciplineProvenance
): DisciplineProvenance {
  if (explicit) return explicit;
  if (basis === 'observed') return 'source-reported';
  if (basis === 'inferred') return 'ai-inferred';
  return 'unclassified';
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function buildSidecarClassification(
  rec: ClassificationSidecarRecord,
  subKey: string,
  enginePhase: 'phase2c' | 'phase2d'
): DisciplineClassification {
  const primaryDef = DISCIPLINE_BY_ID.get(rec.primaryId) || DISCIPLINE_BY_ID.get('unclassified')!;
  const basis: 'observed' | 'inferred' | 'missing' =
    rec.provenance === 'source-reported'
      ? 'observed'
      : rec.provenance === 'unclassified'
        ? 'missing'
        : 'inferred';

  const mixMap = new Map<DisciplineId, { weight: number; provenance: DisciplineProvenance; basis: 'observed' | 'inferred' }>();
  if (rec.primaryId !== 'unclassified') {
    mixMap.set(rec.primaryId, {
      weight: 1,
      provenance: rec.provenance,
      basis: rec.provenance === 'source-reported' ? 'observed' : 'inferred',
    });
  }
  if (rec.secondaryIds) {
    for (const sec of rec.secondaryIds) {
      if (!mixMap.has(sec.id)) {
        mixMap.set(sec.id, {
          weight: sec.weight,
          provenance: sec.provenance,
          basis: sec.provenance === 'source-reported' ? 'observed' : 'inferred',
        });
      }
    }
  }

  if (mixMap.size === 0) {
    const unc = DISCIPLINE_BY_ID.get('unclassified')!;
    return {
      primaryId: 'unclassified',
      primaryColor: unc.color,
      subShade: unc.color,
      basis: 'missing',
      provenance: 'unclassified',
      engine: enginePhase,
      mix: [{ id: 'unclassified', label: unc.label, color: unc.color, weight: 1, basis: 'observed', provenance: 'unclassified' }],
      isMultidisciplinary: false,
    };
  }

  const mix: DisciplineShare[] = [...mixMap.entries()]
    .map(([id, v]) => {
      const d = DISCIPLINE_BY_ID.get(id)!;
      return {
        id,
        label: d.shortLabel,
        color: d.color,
        weight: v.weight,
        basis: v.basis,
        provenance: v.provenance,
      };
    })
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 4);

  const totalW = mix.reduce((s, m) => s + m.weight, 0) || 1;
  mix.forEach((m) => { m.weight /= totalW; });

  return {
    primaryId: primaryDef.id,
    primaryColor: primaryDef.color,
    subShade: primaryDef.shades[hashStr(subKey) % 3],
    basis,
    provenance: rec.provenance,
    engine: enginePhase,
    mix,
    isMultidisciplinary: mix.length >= 2 && mix[1].weight >= 0.16,
  };
}

/**
 * Classifies a single project without mutating source metadata.
 * Respects active classification mode ('phase2b_inferred' | 'source_only') and
 * uses validated Phase 2C/2D sidecars when available.
 */
export function classifyProject(
  p: AsehProject,
  mode: ClassificationMode = 'phase2b_inferred',
  sidecar: ClassificationSidecarManifest | null = activeSidecar
): DisciplineClassification {
  if (sidecar && sidecar.records[p.id]) {
    const rec = sidecar.records[p.id];
    if (mode === 'source_only' && rec.provenance !== 'source-reported') {
      const unc = DISCIPLINE_BY_ID.get('unclassified')!;
      return {
        primaryId: 'unclassified',
        primaryColor: unc.color,
        subShade: unc.color,
        basis: 'missing',
        provenance: 'unclassified',
        engine: sidecar.phase,
        mix: [{ id: 'unclassified', label: unc.label, color: unc.color, weight: 1, basis: 'observed', provenance: 'unclassified' }],
        isMultidisciplinary: false,
      };
    }
    return buildSidecarClassification(rec, p.id, sidecar.phase);
  }

  // Prefer real sharded Phase 2B decision when loaded on the project
  if (p.phase2b !== undefined) {
    if (p.phase2b) {
      const b = p.phase2b.basis;
      const provenance: DisciplineProvenance =
        b === 'provider_crosswalk' || b === 'source_relationship_crosswalk'
          ? 'source-reported'
          : b === 'transfer' || b === 'tentative'
            ? 'provisional'
            : 'ai-inferred';
      const cls = classifyProjectDiscipline(p);
      if (mode === 'source_only' && provenance !== 'source-reported') {
        const observed = cls.mix.filter(m=>m.provenance === 'source-reported').map(m=>({...m}));
        if (observed.length) {
          const total = observed.reduce((n,m)=>n+m.weight,0);
          observed.forEach(m=>{m.weight/=total;});
          const def = DISCIPLINE_BY_ID.get(observed[0].id)!;
          return {...cls,primaryId:def.id,primaryColor:def.color,subShade:def.shades[0],basis:'observed',
            provenance:'source-reported',mix:observed,isMultidisciplinary:observed.length>1};
        }
        const unc = DISCIPLINE_BY_ID.get('unclassified')!;
        return {primaryId:'unclassified',primaryColor:unc.color,subShade:unc.color,basis:'missing',
          provenance:'unclassified',engine:p.phase2b.engine || 'phase2b',
          mix:[{id:'unclassified',label:unc.label,color:unc.color,weight:1,basis:'observed',provenance:'unclassified'}],isMultidisciplinary:false};
      }
      const mix = (mode === 'source_only' ? cls.mix.filter(m=>m.provenance === 'source-reported') : cls.mix)
        .map(m=>({ ...m, provenance:m.provenance || provenance }));
      const total = mix.reduce((n,m)=>n+m.weight,0) || 1;
      mix.forEach(m=>{m.weight/=total;});
      return { ...cls, provenance, engine:p.phase2b.engine || 'phase2b', mix, isMultidisciplinary:mix.length>1 };
    }
    // Explicitly null phase2b => honor source labels only without keyword guessing
    const cls = classifyProjectDiscipline(p);
    const provenance = normalizeProvenance(cls.basis);
    return {
      ...cls,
      provenance,
      engine: 'phase2b',
      mix: cls.mix.map((m) => ({ ...m, provenance })),
    };
  }

  const observedLabels = [p.discipline || '', ...(p.topics || [])];
  if (mode === 'source_only') {
    const cls = classifyDisciplines(observedLabels, '', p.id);
    return {
      ...cls,
      provenance: normalizeProvenance(cls.basis),
      engine: 'phase2b',
    };
  }

  const cls = classifyDisciplines(observedLabels, p.title, p.id);
  return {
    ...cls,
    provenance: normalizeProvenance(cls.basis),
    engine: 'phase2b',
  };
}

export interface AggregatedEntityProfile {
  classification: DisciplineClassification;
  connectedProjectCount: number;
  classifiedProjectCount: number;
  unclassifiedProjectCount: number;
  sourceReportedCount: number;
  inferredOrProvisionalCount: number;
  /** Clearly labels derived profiles so they are never confused with verified professional titles */
  profileNote: string;
}

/**
 * Recalculates a connected entity's (funder, scientist, organization, university, foundation)
 * proportional disciplinary profile strictly from its connected projects' classifications.
 *
 * Example: 10 biology + 5 anthropology (social_policy) + 5 genetics (life_sciences) projects
 * yields exact proportional weights across the represented disciplines without overwriting
 * original source metadata or double-counting projects.
 */
export function aggregateEntityDisciplineProfile(
  entityId: string,
  connectedProjectIds: string[],
  projectClassificationById: Map<string, DisciplineClassification>,
  fallbackLabels: string[],
  fallbackName: string,
  mode: ClassificationMode,
  isPerson = false
): AggregatedEntityProfile {
  const uniqueIds = new Set(connectedProjectIds);
  const weightByDisc = new Map<DisciplineId, number>();
  const sourceWeightByDisc = new Map<DisciplineId, number>();
  const inferredWeightByDisc = new Map<DisciplineId, number>();

  let connectedCount = 0;
  let classifiedCount = 0;
  let unclassifiedCount = 0;
  let sourceReportedCount = 0;
  let inferredOrProvisionalCount = 0;

  for (const pid of uniqueIds) {
    const pCls = projectClassificationById.get(pid);
    if (!pCls) continue;
    connectedCount += 1;

    if (pCls.primaryId === 'unclassified' || pCls.basis === 'missing') {
      unclassifiedCount += 1;
      continue;
    }

    classifiedCount += 1;
    if (pCls.provenance === 'source-reported' || pCls.basis === 'observed') {
      sourceReportedCount += 1;
    } else {
      inferredOrProvisionalCount += 1;
    }

    // Weight each project exactly 1.0 total (preventing double-counting!) across its normalized mix
    for (const share of pCls.mix) {
      if (share.id === 'unclassified' || share.weight <= 0) continue;
      weightByDisc.set(share.id, (weightByDisc.get(share.id) || 0) + share.weight);
      if (share.provenance === 'source-reported' || share.basis === 'observed') {
        sourceWeightByDisc.set(share.id, (sourceWeightByDisc.get(share.id) || 0) + share.weight);
      } else {
        inferredWeightByDisc.set(share.id, (inferredWeightByDisc.get(share.id) || 0) + share.weight);
      }
    }
  }

  const profileNote = isPerson
    ? 'Derived research-profile from linked projects (not a verified professional title).'
    : 'Proportional profile aggregated from connected projects (source metadata preserved).';

  // If connected projects yielded classified evidence, use exact proportional mix
  if (weightByDisc.size > 0) {
    const totalW = [...weightByDisc.values()].reduce((a, b) => a + b, 0) || 1;
    const mix: DisciplineShare[] = [...weightByDisc.entries()]
      .map(([id, w]) => {
        const def = DISCIPLINE_BY_ID.get(id)!;
        const srcW = sourceWeightByDisc.get(id) || 0;
        const infW = inferredWeightByDisc.get(id) || 0;
        const isMostlySource = srcW >= infW;
        return {
          id,
          label: def.shortLabel,
          color: def.color,
          weight: w / totalW,
          basis: isMostlySource ? ('observed' as const) : ('inferred' as const),
          provenance: isMostlySource ? ('source-reported' as const) : ('ai-inferred' as const),
        };
      })
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 5);

    const sumTop = mix.reduce((s, m) => s + m.weight, 0) || 1;
    mix.forEach((m) => { m.weight /= sumTop; });

    const primaryDef = DISCIPLINE_BY_ID.get(mix[0].id)!;
    const overallBasis: 'observed' | 'inferred' | 'missing' =
      sourceReportedCount > 0 && sourceReportedCount >= inferredOrProvisionalCount ? 'observed' : 'inferred';
    const overallProv: DisciplineProvenance =
      sourceReportedCount > 0 && sourceReportedCount >= inferredOrProvisionalCount
        ? 'source-reported'
        : 'ai-inferred';

    return {
      classification: {
        primaryId: primaryDef.id,
        primaryColor: primaryDef.color,
        subShade: primaryDef.shades[hashStr(entityId) % 3],
        basis: overallBasis,
        provenance: overallProv,
        engine: engineStatus.activeEngine,
        mix,
        isMultidisciplinary: mix.length >= 2 && mix[1].weight >= 0.14,
      },
      connectedProjectCount: connectedCount,
      classifiedProjectCount: classifiedCount,
      unclassifiedProjectCount: unclassifiedCount,
      sourceReportedCount,
      inferredOrProvisionalCount,
      profileNote,
    };
  }

  // Fallback for opportunity-only funders or entities without loaded classified projects
  if (connectedCount === 0 && fallbackLabels.length > 0) {
    const fb =
      mode === 'source_only'
        ? classifyDisciplines(fallbackLabels, '', entityId)
        : classifyDisciplines(fallbackLabels, fallbackName, entityId);
    return {
      classification: {
        ...fb,
        provenance: normalizeProvenance(fb.basis),
        engine: engineStatus.activeEngine,
      },
      connectedProjectCount: 0,
      classifiedProjectCount: 0,
      unclassifiedProjectCount: 0,
      sourceReportedCount: 0,
      inferredOrProvisionalCount: 0,
      profileNote: fallbackLabels.length > 0
        ? 'From source labels (no classified connected projects in current coverage).'
        : profileNote,
    };
  }

  // All connected projects are unclassified under current classification mode
  const unc = DISCIPLINE_BY_ID.get('unclassified')!;
  return {
    classification: {
      primaryId: 'unclassified',
      primaryColor: unc.color,
      subShade: unc.color,
      basis: 'missing',
      provenance: 'unclassified',
      engine: engineStatus.activeEngine,
      mix: [{ id: 'unclassified', label: unc.label, color: unc.color, weight: 1, basis: 'observed', provenance: 'unclassified' }],
      isMultidisciplinary: false,
    },
    connectedProjectCount: connectedCount,
    classifiedProjectCount: 0,
    unclassifiedProjectCount: unclassifiedCount,
    sourceReportedCount: 0,
    inferredOrProvisionalCount: 0,
    profileNote,
  };
}

export interface DiagnosticLinkInput {
  key: string;
  relationType: 'funder_project' | 'scientist_project' | 'org_project' | 'funder_opportunity' | 'project_publication';
  disciplineId: DisciplineId;
  classificationStatus: DisciplineProvenance;
  funderId: string;
  priority: boolean;
}

/**
 * Deterministic stratified link sampling across:
 *   (discipline, relationship type, funder, classification status)
 * Guarantees minimum visibility for smaller disciplines where feasible,
 * prioritizes selected/search-matching edges first, and NEVER modifies underlying data counts.
 */
export function selectStratifiedIndices<T>(
  items: T[],
  cap: number,
  getMeta: (item: T) => DiagnosticLinkInput
): number[] {
  if (items.length <= cap) {
    return items.map((_, i) => i);
  }
  const safeCap = Math.max(0, cap);
  const selected = new Set<number>();
  const priorityIdxs: number[] = [];
  const strata = new Map<string, Array<{ idx: number; h: number }>>();
  const byDisc = new Map<DisciplineId, number[]>();

  for (let i = 0; i < items.length; i++) {
    const m = getMeta(items[i]);
    if (m.priority) {
      priorityIdxs.push(i);
      continue;
    }
    const key = `${m.disciplineId}|${m.relationType}|${m.funderId.slice(0, 18)}|${m.classificationStatus}`;
    let bucket = strata.get(key);
    if (!bucket) {
      bucket = [];
      strata.set(key, bucket);
    }
    bucket.push({ idx: i, h: hashStr(m.key) });

    let dArr = byDisc.get(m.disciplineId);
    if (!dArr) {
      dArr = [];
      byDisc.set(m.disciplineId, dArr);
    }
    dArr.push(i);
  }

  // 1. Always prioritize selected node / search-matched links first
  priorityIdxs.sort((a, b) => hashStr(getMeta(items[a]).key) - hashStr(getMeta(items[b]).key));
  for (const idx of priorityIdxs) {
    if (selected.size >= safeCap) break;
    selected.add(idx);
  }
  if (selected.size >= safeCap) return [...selected];

  // 2. Guarantee baseline visibility for smaller disciplines where feasible
  const discEntries = [...byDisc.entries()].sort((a, b) => a[1].length - b[1].length);
  const perDiscFloor = Math.min(28, Math.max(4, Math.floor((safeCap - selected.size) / Math.max(1, discEntries.length * 4))));
  for (const [, arr] of discEntries) {
    arr.sort((a, b) => hashStr(getMeta(items[a]).key) - hashStr(getMeta(items[b]).key));
    let taken = 0;
    for (const idx of arr) {
      if (selected.size >= safeCap || taken >= perDiscFloor) break;
      if (!selected.has(idx)) {
        selected.add(idx);
        taken += 1;
      }
    }
  }
  if (selected.size >= safeCap) return [...selected];

  // 3. Fractional rank fill across all strata for proportional coverage across discipline/type/funder/status
  const ranked: Array<{ idx: number; rank: number; tie: number }> = [];
  for (const [sKey, bucket] of strata.entries()) {
    bucket.sort((a, b) => a.h - b.h);
    const len = bucket.length;
    const tie = hashStr(sKey) / 0xffffffff;
    for (let j = 0; j < len; j++) {
      if (selected.has(bucket[j].idx)) continue;
      ranked.push({
        idx: bucket[j].idx,
        rank: (j + 0.35 + (bucket[j].h % 997) / 10000) / len,
        tie,
      });
    }
  }
  ranked.sort((a, b) => a.rank - b.rank || a.tie - b.tie);
  for (let i = 0; i < ranked.length && selected.size < safeCap; i++) {
    selected.add(ranked[i].idx);
  }

  return [...selected];
}

