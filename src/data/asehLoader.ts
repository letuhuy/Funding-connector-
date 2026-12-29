import type {
  AsehDataset,
  AsehOpportunity,
  AsehProject,
  CoverageMetadata,
  ExpansionBatch,
  ExpansionManifest,
  FunderEntity,
  OrganizationEntity,
  ScientistEntity,
} from '../types/commons';

let cachedDataset: AsehDataset | null = null;
let loadPromise: Promise<AsehDataset> | null = null;
let cachedBatch: string | null = null;
let pendingBatch: string | null = null;
let cachedBaselinePromise: Promise<{ rawBase: any; expansion: ExpansionManifest }> | null = null;

export async function inflateGzip(bytes: Uint8Array): Promise<string> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser does not support gzip decompression streams.');
  }
  // Stream input and output concurrently to avoid backpressure deadlocks.
  return new Response(
    new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'))
  ).text();
}

export async function verifyExpansionBytes(
  bytes: Uint8Array,
  batch: ExpansionBatch
): Promise<{ compressed: boolean }> {
  // Some static servers label .gz responses Content-Encoding: gzip; fetch then
  // returns the already-decoded JSON. Validate the correct representation.
  const compressed = bytes[0] === 0x1f && bytes[1] === 0x8b;
  const expectedBytes = compressed ? batch.bytes : batch.decodedBytes;
  const expectedHash = compressed ? batch.sha256 : batch.decodedSha256;
  if (bytes.length !== expectedBytes) throw new Error('Expansion batch size mismatch.');
  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
    const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (hex !== expectedHash) throw new Error('Expansion batch checksum mismatch.');
  }
  return { compressed };
}

export function mergeProjects(base: any[], expanded: any[]): any[] {
  const projects = new Map(
    base.map((p) => [
      p.id,
      {
        ...p,
        ...(p.provider === 'NIH' || p.provider === 'CORDIS'
          ? { sourceCategory: p.sourceCategory || p.discipline, discipline: 'Unclassified' }
          : {}),
        measure:
          p.measure ||
          ({
            UKRI: 'grant_total',
            NIH: 'FY2025_total_cost',
            CORDIS: 'maximum_EC_contribution',
            NSF: 'obligated',
          } as Record<string, string>)[p.provider],
      },
    ])
  );
  const refs = (a: any[] = [], b: any[] = []) => {
    const byId = new Map(a.map((x) => [x.id || x.name, x]));
    for (const x of b) byId.set(x.id || x.name, { ...byId.get(x.id || x.name), ...x });
    return [...byId.values()];
  };
  for (const p of expanded) {
    const old = projects.get(p.id);
    projects.set(
      p.id,
      old
        ? {
            ...old,
            ...p,
            summary: old.summary || p.summary,
            funders: refs(old.funders, p.funders),
            people: refs(old.people, p.people),
            orgs: refs(old.orgs, p.orgs),
            topics: [...new Set([...(old.topics || []), ...(p.topics || [])])],
          }
        : p
    );
  }
  return [...projects.values()];
}

function buildSearchText(parts: Array<string | undefined | null>): string {
  return parts.filter(Boolean).join(' ').toLowerCase();
}

export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

export async function loadBaselineAndManifest(
  onProgress?: (progress: number, label: string) => void
): Promise<{ rawBase: any; expansion: ExpansionManifest }> {
  if (cachedBaselinePromise) return cachedBaselinePromise;

  cachedBaselinePromise = (async () => {
    try {
      onProgress?.(5, 'Reading dataset manifest…');
      const manifestRes = await fetch('./data-parts/manifest.json');
      if (!manifestRes.ok) {
        throw new Error(`Could not load dataset manifest (HTTP ${manifestRes.status})`);
      }
      const manifest: { parts: string[]; format?: string } = await manifestRes.json();
      const parts = manifest.parts;

      let completed = 0;
      const buffers = await Promise.all(
        parts.map(async (partName) => {
          const res = await fetch(`./data-parts/${partName}`);
          if (!res.ok) {
            throw new Error(`Failed to fetch ${partName} (HTTP ${res.status})`);
          }
          const buf = await res.arrayBuffer();
          completed += 1;
          onProgress?.(
            10 + Math.round((completed / parts.length) * 65),
            `Downloading ASEH snapshot (${completed}/${parts.length})…`
          );
          return new Uint8Array(buf);
        })
      );

      onProgress?.(80, 'Decompressing research ecosystem…');
      const totalBytes = buffers.reduce((sum, b) => sum + b.byteLength, 0);
      const merged = new Uint8Array(totalBytes);
      let offset = 0;
      for (const b of buffers) {
        merged.set(b, offset);
        offset += b.byteLength;
      }

      if (manifest.format !== 'gzip') throw new Error('Unexpected baseline format.');
      const rawBase = JSON.parse(await inflateGzip(merged));
      onProgress?.(82, 'Reading international expansion…');
      const expansionRes = await fetch('./expansion/manifest.json');
      if (!expansionRes.ok) throw new Error(`Expansion manifest unavailable (HTTP ${expansionRes.status})`);
      const expansion: ExpansionManifest = await expansionRes.json();
      return { rawBase, expansion };
    } catch (err) {
      cachedBaselinePromise = null;
      throw err;
    }
  })();

  return cachedBaselinePromise;
}

export function buildDatasetObject(
  rawBase: any,
  expansion: ExpansionManifest,
  expandedProjects: any[],
  activeBatch: string,
  coverage?: CoverageMetadata
): AsehDataset {
  const mergedProjects = mergeProjects(rawBase.projects || [], expandedProjects);

  const projects: AsehProject[] = mergedProjects.map((p: any) => {
    const funders = (p.funders || [])
      .map((f: any) => ({ ...f, name: normalizeName(f.name || '') }))
      .filter((f: any) => f.name);
    const people = (p.people || [])
      .map((x: any) => ({ ...x, name: normalizeName(x.name || '') }))
      .filter((x: any) => x.name);
    const orgs = (p.orgs || [])
      .map((o: any) => ({ ...o, name: normalizeName(o.name || '') }))
      .filter((o: any) => o.name);
    const topics = Array.isArray(p.topics) ? p.topics : [];
    return {
      ...p,
      funders,
      people,
      orgs,
      topics,
      kind: 'project' as const,
      _search: buildSearchText([
        p.title,
        p.summary,
        p.discipline,
        p.sourceCategory,
        p.provider,
        ...funders.map((f: any) => f.name),
        ...orgs.map((o: any) => o.name),
        ...people.map((x: any) => x.name),
        ...topics,
      ]),
    };
  });

  const opportunities: AsehOpportunity[] = (rawBase.opportunities || []).map((o: any) => {
    const funders = (o.funders || [])
      .map((f: any) => ({ ...f, name: normalizeName(f.name || '') }))
      .filter((f: any) => f.name);
    return {
      ...o,
      funders,
      kind: 'opportunity' as const,
      _search: buildSearchText([
        o.title,
        o.summary,
        o.provider,
        o.eligibility,
        o.status,
        ...funders.map((f: any) => f.name),
      ]),
    };
  });

  const projectById = new Map<string, AsehProject>();
  const scientistMap = new Map<
    string,
    ScientistEntity & { _orgSet: Set<string>; _funderSet: Set<string>; _discSet: Set<string>; _topicSet: Set<string> }
  >();
  const orgMap = new Map<
    string,
    OrganizationEntity & { _sciSet: Set<string>; _funderSet: Set<string>; _discSet: Set<string> }
  >();
  const funderMap = new Map<
    string,
    FunderEntity & { _discSet: Set<string>; _topicSet: Set<string>; _provSet: Set<string> }
  >();

  const getOrCreateFunder = (
    name: string,
    idHint?: string,
    url?: string,
    role: 'historical_funder' | 'opportunity_agency' = 'historical_funder'
  ) => {
    const key = normalizeName(name).toLowerCase();
    let entry = funderMap.get(key);
    if (!entry) {
      entry = {
        id: idHint || `funder:${key.replace(/[^a-z0-9]+/g, '-')}`,
        name: normalizeName(name),
        url: url || '',
        loadedProjectIds: [],
        opportunityIds: [],
        disciplines: [],
        topics: [],
        providers: [],
        role,
        kind: 'funder',
        _search: '',
        _discSet: new Set(),
        _topicSet: new Set(),
        _provSet: new Set(),
      };
      funderMap.set(key, entry);
    } else if (entry.role !== role) {
      entry.role = 'both';
    }
    if (!entry.url && url) entry.url = url;
    return entry;
  };

  for (const f of rawBase.funders || []) {
    const entry = getOrCreateFunder(
      f.name,
      `snapshot:funder:${f.name.toLowerCase().replace(/\s+/g, '-')}`,
      '',
      'historical_funder'
    );
    if (f.name !== 'European Union') entry.snapshotProjectCount = f.count;
  }

  for (const p of projects) {
    projectById.set(p.id, p);

    for (const f of p.funders || []) {
      const entry = getOrCreateFunder(f.name, f.id, f.url, 'historical_funder');
      entry.loadedProjectIds.push(p.id);
      if (p.discipline && p.discipline !== 'Unclassified' && p.discipline !== 'Unknown') entry._discSet.add(p.discipline);
      for (const t of p.topics || []) entry._topicSet.add(t);
      if (p.provider) entry._provSet.add(p.provider);
    }

    for (const person of p.people || []) {
      const pKey = person.id || `${p.provider || 'src'}:person:${person.name.toLowerCase()}`;
      let sEntry = scientistMap.get(pKey);
      if (!sEntry) {
        sEntry = {
          id: pKey,
          name: person.name,
          url: person.url,
          provider: p.provider,
          projectIds: [],
          orgs: [],
          funders: [],
          disciplines: [],
          topics: [],
          kind: 'scientist',
          sourceType: 'public_record',
          _search: '',
          _orgSet: new Set(),
          _funderSet: new Set(),
          _discSet: new Set(),
          _topicSet: new Set(),
        };
        scientistMap.set(pKey, sEntry);
      }
      sEntry.projectIds.push(p.id);
      for (const o of p.orgs || []) sEntry._orgSet.add(o.name);
      for (const f of p.funders || []) sEntry._funderSet.add(f.name);
      if (p.discipline && p.discipline !== 'Unclassified' && p.discipline !== 'Unknown') sEntry._discSet.add(p.discipline);
      for (const t of p.topics || []) sEntry._topicSet.add(t);
    }

    for (const org of p.orgs || []) {
      const oKey = org.id || `org:${org.name.toLowerCase()}`;
      let oEntry = orgMap.get(oKey);
      if (!oEntry) {
        oEntry = {
          id: oKey,
          name: org.name,
          url: org.url,
          projectIds: [],
          scientistIds: [],
          funders: [],
          disciplines: [],
          kind: 'organization',
          _search: '',
          _sciSet: new Set(),
          _funderSet: new Set(),
          _discSet: new Set(),
        };
        orgMap.set(oKey, oEntry);
      }
      oEntry.projectIds.push(p.id);
      for (const person of p.people || []) {
        oEntry._sciSet.add(person.id || `${p.provider || 'src'}:person:${person.name.toLowerCase()}`);
      }
      for (const f of p.funders || []) oEntry._funderSet.add(f.name);
      if (p.discipline && p.discipline !== 'Unclassified' && p.discipline !== 'Unknown') oEntry._discSet.add(p.discipline);
    }
  }

  const opportunityById = new Map<string, AsehOpportunity>();
  for (const o of opportunities) {
    opportunityById.set(o.id, o);
    const list = o.funders && o.funders.length ? o.funders : [{ name: o.provider || 'Unattributed agency', url: '' }];
    for (const f of list) {
      const entry = getOrCreateFunder(f.name, f.id, f.url, 'opportunity_agency');
      entry.opportunityIds.push(o.id);
      if (o.provider) entry._provSet.add(o.provider);
    }
  }

  const scientistById = new Map<string, ScientistEntity>();
  const scientists: ScientistEntity[] = [];
  for (const s of scientistMap.values()) {
    const clean: ScientistEntity = {
      id: s.id,
      name: s.name,
      url: s.url,
      provider: s.provider,
      projectIds: s.projectIds,
      orgs: [...s._orgSet],
      funders: [...s._funderSet],
      disciplines: [...s._discSet],
      topics: [...s._topicSet],
      kind: 'scientist',
      sourceType: 'public_record',
      _search: buildSearchText([s.name, s.provider, ...s._orgSet, ...s._funderSet, ...s._discSet, ...s._topicSet]),
    };
    scientists.push(clean);
    scientistById.set(clean.id, clean);
  }
  scientists.sort((a, b) => b.projectIds.length - a.projectIds.length || a.name.localeCompare(b.name));

  const organizationById = new Map<string, OrganizationEntity>();
  const organizations: OrganizationEntity[] = [];
  for (const o of orgMap.values()) {
    const clean: OrganizationEntity = {
      id: o.id,
      name: o.name,
      url: o.url,
      projectIds: o.projectIds,
      scientistIds: [...o._sciSet],
      funders: [...o._funderSet],
      disciplines: [...o._discSet],
      kind: 'organization',
      _search: buildSearchText([o.name, ...o._funderSet, ...o._discSet]),
    };
    organizations.push(clean);
    organizationById.set(clean.id, clean);
  }
  organizations.sort((a, b) => b.projectIds.length - a.projectIds.length || a.name.localeCompare(b.name));

  const funderById = new Map<string, FunderEntity>();
  const funderDirectory: FunderEntity[] = [];
  for (const f of funderMap.values()) {
    const clean: FunderEntity = {
      id: f.id,
      name: f.name,
      url: f.url,
      snapshotProjectCount: f.snapshotProjectCount,
      loadedProjectIds: f.loadedProjectIds,
      opportunityIds: f.opportunityIds,
      disciplines: [...f._discSet],
      topics: [...f._topicSet],
      providers: [...f._provSet],
      role: f.role,
      kind: 'funder',
      _search: buildSearchText([f.name, ...f._discSet, ...f._topicSet, ...f._provSet]),
    };
    funderDirectory.push(clean);
    funderById.set(clean.id, clean);
  }
  funderDirectory.sort((a, b) => {
    const aTotal = a.opportunityIds.length * 100 + (a.snapshotProjectCount || a.loadedProjectIds.length);
    const bTotal = b.opportunityIds.length * 100 + (b.snapshotProjectCount || b.loadedProjectIds.length);
    return bTotal - aTotal;
  });

  return {
    snapshot: rawBase.snapshot || '2026-12-23',
    expansion,
    activeBatch,
    coverage,
    stats: rawBase.stats,
    sources: [...(rawBase.sources || []), ...expansion.sources],
    disciplines: rawBase.disciplines || [],
    funders: rawBase.funders || [],
    years: rawBase.years || [],
    projects,
    opportunities,
    scientists,
    organizations,
    funderDirectory,
    projectById,
    opportunityById,
    scientistById,
    organizationById,
    funderById,
  };
}

export async function loadAsehDataset(
  onProgress?: (progress: number, label: string) => void,
  batchId = 'overview'
): Promise<AsehDataset> {
  if (cachedDataset && cachedBatch === batchId) return cachedDataset;
  if (loadPromise && pendingBatch === batchId) return loadPromise;
  pendingBatch = batchId;

  loadPromise = (async () => {
    try {
      const { rawBase, expansion } = await loadBaselineAndManifest(onProgress);
      const batch = expansion.batches.find((b) => b.id === batchId);
      if (!batch) throw new Error('Unknown expansion batch.');
      const batchRes = await fetch(`./expansion/${batch.path}`);
      if (!batchRes.ok) throw new Error(`Expansion batch unavailable (HTTP ${batchRes.status})`);
      const bytes = new Uint8Array(await batchRes.arrayBuffer());
      const { compressed } = await verifyExpansionBytes(bytes, batch);
      const expanded = JSON.parse(compressed ? await inflateGzip(bytes) : new TextDecoder().decode(bytes));
      if (!Array.isArray(expanded) || expanded.length !== batch.count) {
        throw new Error('Expansion batch count mismatch.');
      }
      onProgress?.(90, 'Indexing projects, opportunities, and relationships…');

      const dataset = buildDatasetObject(rawBase, expansion, expanded, batchId);
      cachedDataset = dataset;
      cachedBatch = batchId;
      loadPromise = null;
      pendingBatch = null;
      onProgress?.(100, 'Ready');
      return dataset;
    } catch (err) {
      loadPromise = null;
      pendingBatch = null;
      throw err;
    }
  })();

  return loadPromise;
}
