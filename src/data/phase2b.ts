import type { AsehDataset, AsehProject } from '../types/commons';

export type ClassificationMode = 'conservative' | 'balanced' | 'exploratory';
export type Phase2bBasis = 'provider_crosswalk' | 'source_relationship_crosswalk' | 'inferred' | 'tentative' | 'transfer';
export interface Phase2bDecision {
  domain: string;
  subdiscipline: string | null;
  basis: Phase2bBasis;
  confidence: number | null;
  subdisciplineConfidence: number | null;
  subdisciplineTentative: boolean;
  engine?: 'phase2c' | 'phase2d' | 'phase2g';
  evidence?: {kind: 'provider_taxonomy'; providerValidationFlag: 'true' | 'false' | 'unknown'; primaryTie: boolean} | {kind: 'provisional_evidence'};
  secondaryDomains?: Array<{ domain: string; provenance: 'source-reported' | 'provisional'; score?: number }>;
}
type Row = [string, number, number, number, number, number, number];
interface FileEntry { path: string; provider: string; count: number; bytes: number; sha256: string; decodedBytes: number; decodedSha256: string }
interface Manifest { version: string; inputSqliteSha256: string[]; domains: string[]; subdisciplines: string[]; files: FileEntry[]; records: number; minCandidateConfidence: number }
export interface Phase2bIndex { manifest: Manifest; rows: Map<string, Row> }

export const CLASSIFICATION_MODES = [
  { value: 'conservative', label: 'Conservative', description: 'Source crosswalks and validation-supported predictions only.' },
  { value: 'balanced', label: 'Balanced', description: 'Also show tentative candidates scoring ≥ 70%, including provisional provider transfers.' },
  { value: 'exploratory', label: 'Exploratory', description: 'Also show tentative candidates scoring ≥ 60%; more coverage, less certainty.' },
] as const;

export function isClassificationMode(value: unknown): value is ClassificationMode {
  return CLASSIFICATION_MODES.some(m => m.value === value);
}

function score(n: number): number | null { return n < 0 ? null : n / 100000; }

export function selectPhase2b(index: Phase2bIndex, project: Pick<AsehProject, 'id' | 'provider'>, mode: ClassificationMode): Phase2bDecision | null {
  const row = index.rows.get(project.id);
  if (!row) return null;
  const [, domain, fine, status, raw, fineRaw, acceptedFine] = row;
  const observed = status === 0 || status === 1;
  const threshold = mode === 'balanced' ? 70000 : 60000;
  if (!observed && (mode === 'conservative' ? status !== 2 : (status !== 2 && raw < threshold))) return null;
  const basis: Phase2bBasis = status === 0 ? 'provider_crosswalk' : status === 1 ? 'source_relationship_crosswalk'
    : status === 2 ? 'inferred' : (status === 3 || project.provider !== 'UKRI') ? 'transfer' : 'tentative';
  const includeFine = fine >= 0 && (observed || (mode === 'conservative' ? !!acceptedFine : !!acceptedFine || fineRaw >= threshold));
  return { domain: index.manifest.domains[domain], subdiscipline: includeFine ? index.manifest.subdisciplines[fine] : null,
    basis, confidence: observed ? null : score(raw), subdisciplineConfidence: includeFine && !observed ? score(fineRaw) : null,
    subdisciplineTentative: includeFine && !observed && (!acceptedFine || basis === 'tentative' || basis === 'transfer') };
}

export function phase2bBasisLabel(decision: Phase2bDecision): string {
  if (decision.evidence?.kind === 'provider_taxonomy') return 'Provider taxonomy mapped (Phase 2G)';
  if (decision.evidence?.kind === 'provisional_evidence') return 'Provisional evidence candidate (Phase 2G)';
  switch (decision.basis) {
    case 'provider_crosswalk': return 'Provider label mapped';
    case 'source_relationship_crosswalk': return 'Source topic mapped';
    case 'inferred': return 'Model inferred';
    case 'tentative': return 'Tentative model candidate';
    case 'transfer': return 'Provisional cross-provider candidate';
  }
}

export function applyPhase2b(dataset: AsehDataset, index: Phase2bIndex, mode: ClassificationMode): AsehDataset {
  // Derived view only: never mutate the source project, topic, funding, or provider fields.
  const projects = dataset.projects.map(p => {
    const phase2b = selectPhase2b(index, p, mode);
    const _search = phase2b ? [p._search, phase2b.domain, phase2b.subdiscipline].filter(Boolean).join(' ').toLowerCase() : p._search;
    return { ...p, phase2b, _search };
  });
  return { ...dataset, projects, projectById: new Map(projects.map(p => [p.id, p])) };
}

let pending: Promise<Phase2bIndex> | null = null;

async function hash(bytes: Uint8Array): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

async function loadFile(file: FileEntry, manifest: Manifest): Promise<Row[]> {
  const res = await fetch('./classification/' + file.path);
  if (!res.ok) throw new Error('Classification file unavailable: ' + file.path);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const compressed = bytes[0] === 0x1f && bytes[1] === 0x8b;
  const expectedHash = compressed ? file.sha256 : file.decodedSha256;
  const actualHash = await hash(bytes);
  if (bytes.length !== (compressed ? file.bytes : file.decodedBytes) || (actualHash && actualHash !== expectedHash)) throw new Error('Classification integrity check failed');
  const text = compressed
    ? await new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
    : new TextDecoder().decode(bytes);
  const rows = JSON.parse(text) as Row[];
  if (!Array.isArray(rows) || rows.length !== file.count || rows.some(r => !Array.isArray(r) || r.length !== 7 ||
      typeof r[0] !== 'string' || !Number.isInteger(r[1]) || r[1] < 0 || r[1] >= manifest.domains.length ||
      !Number.isInteger(r[2]) || r[2] < -1 || r[2] >= manifest.subdisciplines.length ||
      !Number.isInteger(r[3]) || r[3] < 0 || r[3] > 4 ||
      !Number.isInteger(r[4]) || r[4] < -1 || r[4] > 100000 ||
      !Number.isInteger(r[5]) || r[5] < -1 || r[5] > 100000 || (r[6] !== 0 && r[6] !== 1))) throw new Error('Invalid classification rows');
  return rows;
}

export function loadPhase2b(): Promise<Phase2bIndex> {
  if (pending) return pending;
  pending = (async () => {
    const res = await fetch('./classification/manifest.json');
    if (!res.ok) throw new Error('Classification manifest unavailable');
    const manifest = await res.json() as Manifest;
    if (manifest.version !== 'ASEH-Phase2B-0.2.2' || !Array.isArray(manifest.files) || !Array.isArray(manifest.domains) ||
      !Array.isArray(manifest.subdisciplines) || manifest.minCandidateConfidence !== 0.6) throw new Error('Unsupported classification manifest');
    const rows = new Map<string, Row>();
    for (let i = 0; i < manifest.files.length; i += 5) {
      const parts = await Promise.all(manifest.files.slice(i, i+5).map(file => loadFile(file, manifest)));
      for (const part of parts) for (const row of part) {
        if (rows.has(row[0])) throw new Error('Duplicate classification project ID');
        rows.set(row[0], row);
      }
    }
    if (rows.size !== manifest.records) throw new Error('Classification record count mismatch');
    return { manifest, rows };
  })().catch(err => { pending = null; throw err; });
  return pending;
}

