import type {
  AsehDataset,
  AsehOpportunity,
  AsehProject,
  FunderEntity,
  OrganizationEntity,
  ScientistEntity,
} from '../types/commons';

let cachedDataset: AsehDataset | null = null;
let loadPromise: Promise<AsehDataset> | null = null;

function buildSearchText(parts: Array<string | undefined | null>): string {
  return parts.filter(Boolean).join(' ').toLowerCase();
}

export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

export async function loadAsehDataset(
  onProgress?: (progress: number, label: string) => void
): Promise<AsehDataset> {
  if (cachedDataset) return cachedDataset;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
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

      let rawJson: string;
      if (typeof DecompressionStream !== 'undefined' && manifest.format === 'gzip') {
        const ds = new DecompressionStream('gzip');
        const writer = ds.writable.getWriter();
        writer.write(merged);
        writer.close();
        rawJson = await new Response(ds.readable).text();
      } else {
        throw new Error('Browser does not support gzip decompression streams.');
      }

      onProgress?.(90, 'Indexing projects, opportunities, and relationships…');
      const raw = JSON.parse(rawJson);

      const projects: AsehProject[] = (raw.projects || []).map((p: any) => {
        const funders = (p.funders || []).map((f: any) => ({ ...f, name: normalizeName(f.name || '') })).filter((f: any) => f.name);
        const people = (p.people || []).map((x: any) => ({ ...x, name: normalizeName(x.name || '') })).filter((x: any) => x.name);
        const orgs = (p.orgs || []).map((o: any) => ({ ...o, name: normalizeName(o.name || '') })).filter((o: any) => o.name);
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
            p.provider,
            ...funders.map((f: any) => f.name),
            ...orgs.map((o: any) => o.name),
            ...people.map((x: any) => x.name),
            ...topics,
          ]),
        };
      });

      const opportunities: AsehOpportunity[] = (raw.opportunities || []).map((o: any) => {
        const funders = (o.funders || []).map((f: any) => ({ ...f, name: normalizeName(f.name || '') })).filter((f: any) => f.name);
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
      const scientistMap = new Map<string, ScientistEntity & { _orgSet: Set<string>; _funderSet: Set<string>; _discSet: Set<string>; _topicSet: Set<string> }>();
      const orgMap = new Map<string, OrganizationEntity & { _sciSet: Set<string>; _funderSet: Set<string>; _discSet: Set<string> }>();
      const funderMap = new Map<string, FunderEntity & { _discSet: Set<string>; _topicSet: Set<string>; _provSet: Set<string> }>();

      const getOrCreateFunder = (name: string, idHint?: string, url?: string, role: 'historical_funder' | 'opportunity_agency' = 'historical_funder') => {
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

      // Seed snapshot funders with exact full snapshot counts
      for (const f of raw.funders || []) {
        const entry = getOrCreateFunder(f.name, `snapshot:funder:${f.name.toLowerCase().replace(/\s+/g, '-')}`, '', 'historical_funder');
        entry.snapshotProjectCount = f.count;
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
        const aTotal = (a.opportunityIds.length * 100) + (a.snapshotProjectCount || a.loadedProjectIds.length);
        const bTotal = (b.opportunityIds.length * 100) + (b.snapshotProjectCount || b.loadedProjectIds.length);
        return bTotal - aTotal;
      });

      const dataset: AsehDataset = {
        snapshot: raw.snapshot || '2026-12-23',
        stats: raw.stats,
        sources: raw.sources || [],
        disciplines: raw.disciplines || [],
        funders: raw.funders || [],
        years: raw.years || [],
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

      cachedDataset = dataset;
      onProgress?.(100, 'Ready');
      return dataset;
    } catch (err) {
      loadPromise = null;
      throw err;
    }
  })();

  return loadPromise;
}
