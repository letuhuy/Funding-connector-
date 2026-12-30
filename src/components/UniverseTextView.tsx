import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Box,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Network,
} from 'lucide-react';
import type { AsehDataset, SelectedEntity } from '../types/commons';
import type { UniverseLayout, UniverseNodeKind, UniverseNodeRecord } from '../data/universeLayout';
import type { DisciplineId } from '../data/disciplines';
import { DISCIPLINE_BY_ID, classifyProjectDiscipline, projectDisciplineLabel, projectDisciplineBasis } from '../data/disciplines';
import { classifyProject, type ClassificationMode } from '../data/classificationEngine';
import { inferRegionFromRecord, type NlSearchResult } from '../data/nlSearchEngine';
import { computeDeadlineInfo, formatExactMoney } from '../data/matchingEngine';
import { EntityShapeGlyph } from './EntityShapeGlyph';
import type { UniverseLayers } from './ScientificUniverse';

type TextTab = 'all' | 'funder' | 'opportunity' | 'project' | 'scientist' | 'institution';
type SortKey =
  | 'relevance'
  | 'name'
  | 'amount'
  | 'projects'
  | 'scientists'
  | 'deadline'
  | 'date'
  | 'discipline'
  | 'location';

interface UniverseTextViewProps {
  dataset: AsehDataset;
  layout: UniverseLayout;
  layers: UniverseLayers;
  filterDiscipline: DisciplineId | null;
  hiddenDisciplines: Set<DisciplineId>;
  filterKind: UniverseNodeKind | null;
  nlResult: NlSearchResult | null;
  selectedEntityId: string | null;
  onSelectEntity: (ent: SelectedEntity) => void;
  onLocateInMode: (mode: '3d' | '2d', record: UniverseNodeRecord) => void;
  classificationMode?: ClassificationMode;
  multidisciplinaryMode?: boolean;
}

const PAGE_SIZE = 25;

function safeHref(url?: string | null): string | null {
  if (!url) return null;
  return /^https?:\/\//i.test(url) ? url : null;
}

/**
 * Sum recorded amounts strictly grouped by currency so we NEVER aggregate across currencies!
 */
function summarizeFundingByCurrency(projectIds: string[], dataset: AsehDataset): { label: string; maxSingle: number | null; currency: string | null } {
  const totals = new Map<string, { currency: string; measure: string; amount: number }>();
  for (const pid of new Set(projectIds)) {
    const p = dataset.projectById.get(pid);
    if (!p || p.amount === null || p.amount === undefined || p.amount === '' || !p.currency || !p.measure) continue;
    const amount = Number(p.amount);
    if (!Number.isFinite(amount) || amount < 0) continue;
    const key = p.currency + ':' + p.measure;
    const entry = totals.get(key) || { currency: p.currency, measure: p.measure, amount: 0 };
    entry.amount += amount;
    totals.set(key, entry);
  }
  if (!totals.size) return { label: 'Not reported', maxSingle: null, currency: null };
  const groups = [...totals.values()];
  const single = groups.length === 1 ? groups[0] : null;
  return { label: groups.map(g => `${formatExactMoney(Math.round(g.amount), g.currency)} (${g.measure.replaceAll('_',' ')})`).join(' · '), maxSingle: single?.amount ?? null, currency: single?.currency ?? null };
}

export const UniverseTextView: React.FC<UniverseTextViewProps> = ({
  dataset,
  layout,
  layers,
  filterDiscipline,
  hiddenDisciplines,
  filterKind,
  nlResult,
  selectedEntityId,
  onSelectEntity,
  onLocateInMode,
  classificationMode = 'phase2b_inferred',
  multidisciplinaryMode = false,
}) => {
  const [tab, setTab] = useState<TextTab>('all');
  const [sortKey, setSortKey] = useState<SortKey>(nlResult ? 'relevance' : 'amount');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(0);

  // Text search should lead with relevance regardless of the prior browse sort.
  useEffect(() => {
    if (nlResult?.query) {
      setSortKey('relevance');
      setSortDir('desc');
      setTab('all');
      setPage(0);
    }
  }, [nlResult?.query]);

  // Build lightweight sortable entries across ALL loaded records (including overflow dataset.projects
  // beyond the 3D/2D visual rendering cap) — heavy formatting happens lazily ONLY for the 25 visible rows!
  type LightRow = {
    id: string;
    kind: UniverseNodeKind;
    name: string;
    disciplineLabel: string;
    primaryColor: string;
    classificationBasis: 'observed' | 'inferred' | 'missing';
    relevance: number | null;
    reason: string | null;
    needsVerification: boolean;
    sortAmount: number | null;
    projectCount: number | null;
    scientistCount: number | null;
    oppCount: number | null;
    deadlineDays: number | null;
    dateStr: string | null;
    locationHint: string;
    nodeRecord: UniverseNodeRecord | null;
    entity: SelectedEntity;
  };

  const allRows = useMemo<LightRow[]>(() => {
    const out: LightRow[] = [];
    const seenProjectIds = new Set<string>();

    const matchesFilters = (
      id: string,
      kind: UniverseNodeKind,
      primaryId: DisciplineId,
      mixHasFilter: boolean
    ) => {
      if (hiddenDisciplines.has(primaryId)) return false;
      if (filterKind && kind !== filterKind) return false;
      if (filterDiscipline && primaryId !== filterDiscipline && !mixHasFilter) return false;
      if (nlResult && !nlResult.directMatchIds.has(id)) return false;
      return true;
    };

    const pushNodeRecord = (r: UniverseNodeRecord) => {
      if (r.kind === 'project') seenProjectIds.add(r.id);
      const mixHit = filterDiscipline ? r.classification.mix.some((m) => m.id === filterDiscipline && m.weight >= 0.16) : true;
      if (!matchesFilters(r.id, r.kind, r.classification.primaryId, mixHit)) return;

      let projectCount: number | null = null;
      let scientistCount: number | null = null;
      let oppCount: number | null = null;
      let deadlineDays: number | null = null;
      let dateStr: string | null = null;
      let locationHint = '';

      if (r.entity.kind === 'funder') {
        projectCount = r.entity.item.snapshotProjectCount ?? r.entity.item.loadedProjectIds.length;
        oppCount = r.entity.item.opportunityIds.length;
        locationHint = r.entity.item.providers.join(' ');
      } else if (r.entity.kind === 'opportunity') {
        const dl = computeDeadlineInfo(r.entity.item.deadline, r.entity.item.deadlineKind, r.entity.item.status);
        deadlineDays = dl.daysRemaining;
        locationHint = r.entity.item.provider || '';
      } else if (r.entity.kind === 'project') {
        dateStr = r.entity.item.start || r.entity.item.year || null;
        scientistCount = r.entity.item.people?.length ?? null;
        locationHint = r.entity.item.provider || '';
      } else if (r.entity.kind === 'scientist') {
        projectCount = r.entity.item.projectIds.length;
        locationHint = r.entity.item.provider || '';
      } else if (r.entity.kind === 'organization') {
        projectCount = r.entity.item.projectIds.length;
        scientistCount = r.entity.item.scientistIds.length;
        locationHint = r.entity.item.name;
      }

      out.push({
        id: r.id,
        kind: r.kind,
        name: r.label,
        disciplineLabel: r.discipline,
        primaryColor: r.classification.primaryColor,
        classificationBasis: r.classification.basis,
        relevance: nlResult?.scoreById.get(r.id) ?? null,
        reason: nlResult?.reasonById.get(r.id) ?? null,
        needsVerification: nlResult?.needsVerificationIds.has(r.id) ?? false,
        sortAmount: r.amount,
        projectCount,
        scientistCount,
        oppCount,
        deadlineDays,
        dateStr,
        locationHint,
        nodeRecord: r,
        entity: r.entity,
      });
    };

    if (nlResult || layers.funders) layout.funders.forEach(pushNodeRecord);
    if (nlResult || layers.opportunities) layout.opportunities.forEach(pushNodeRecord);
    if (nlResult || layers.projects) layout.projects.forEach(pushNodeRecord);
    if (nlResult || layers.scientists) layout.scientists.forEach(pushNodeRecord);
    if (nlResult || layers.institutions) layout.institutions.forEach(pushNodeRecord);

    // Overflow loaded projects beyond 3D/2D render cap — keeps Text View honest across 100k–304k loaded records!
    if ((nlResult || layers.projects) && dataset.projects.length > layout.projects.length) {
      for (let i = 0; i < dataset.projects.length; i++) {
        const p = dataset.projects[i];
        if (seenProjectIds.has(p.id)) continue;
        if (nlResult && !nlResult.directMatchIds.has(p.id)) continue;
        if (filterKind && filterKind !== 'project') continue;

        const cls =
          layout.projectClassificationById.get(p.id) ||
          (classificationMode === 'source_only' ? classifyProject(p, 'source_only') : classifyProjectDiscipline(p));
        const primaryId = cls.primaryId;
        const primaryColor = cls.primaryColor;
        const basis = cls.basis;
        const mixHit = filterDiscipline ? cls.mix.some((m) => m.id === filterDiscipline && m.weight >= 0.16) : true;
        if (!matchesFilters(p.id, 'project', primaryId, mixHit)) continue;

        const amtNum = p.amount !== null && p.amount !== undefined && p.amount !== '' ? Number(p.amount) : null;
        const validAmt = amtNum && Number.isFinite(amtNum) && amtNum > 0 ? amtNum : null;

        out.push({
          id: p.id,
          kind: 'project',
          name: p.title,
          disciplineLabel: projectDisciplineLabel(p, cls),
          primaryColor,
          classificationBasis: basis,
          relevance: nlResult?.scoreById.get(p.id) ?? null,
          reason: nlResult?.reasonById.get(p.id) ?? null,
          needsVerification: false,
          sortAmount: validAmt,
          projectCount: null,
          scientistCount: p.people?.length ?? null,
          oppCount: null,
          deadlineDays: null,
          dateStr: p.start || p.year || null,
          locationHint: p.provider || '',
          nodeRecord: null,
          entity: { kind: 'project', item: p },
        });
      }
    }

    return out;
  }, [dataset, layout, layers, hiddenDisciplines, filterKind, filterDiscipline, nlResult, classificationMode]);

  // Tab counts
  const tabCounts = useMemo(() => {
    const c = { all: allRows.length, funder: 0, opportunity: 0, project: 0, scientist: 0, institution: 0 };
    for (const row of allRows) {
      if (row.kind === 'funder') c.funder++;
      else if (row.kind === 'opportunity') c.opportunity++;
      else if (row.kind === 'project') c.project++;
      else if (row.kind === 'scientist') c.scientist++;
      else if (row.kind === 'institution') c.institution++;
    }
    return c;
  }, [allRows]);

  const effectiveSortKey: SortKey = sortKey;

  const filteredAndSorted = useMemo(() => {
    const list = tab === 'all' ? allRows : allRows.filter((x) => x.kind === tab);
    const mult = sortDir === 'asc' ? 1 : -1;

    const cmpNullableNum = (a: number | null, b: number | null) => {
      if (a === null && b === null) return 0;
      if (a === null) return 1;
      if (b === null) return -1;
      return (a - b) * mult;
    };

    const cmpNullableStr = (a: string | null, b: string | null) => {
      const am = !a || a === 'Not reported';
      const bm = !b || b === 'Not reported';
      if (am && bm) return 0;
      if (am) return 1;
      if (bm) return -1;
      return a.localeCompare(b) * mult;
    };

    return [...list].sort((a, b) => {
      switch (effectiveSortKey) {
        case 'relevance':
          return cmpNullableNum(a.relevance, b.relevance);
        case 'name':
          return a.name.localeCompare(b.name) * mult;
        case 'amount':
          return cmpNullableNum(a.sortAmount, b.sortAmount);
        case 'projects':
          return cmpNullableNum(a.projectCount, b.projectCount);
        case 'scientists':
          return cmpNullableNum(a.scientistCount, b.scientistCount);
        case 'deadline':
          return cmpNullableNum(a.deadlineDays, b.deadlineDays);
        case 'date':
          return cmpNullableStr(a.dateStr, b.dateStr);
        case 'discipline':
          return a.disciplineLabel.localeCompare(b.disciplineLabel) * mult;
        case 'location':
          return cmpNullableStr(a.locationHint || 'Not reported', b.locationHint || 'Not reported') * mult;
        default:
          return 0;
      }
    });
  }, [allRows, tab, effectiveSortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);

  // Lazy rich formatting ONLY for the 25 rows currently on screen
  const pageRows = useMemo(() => {
    return filteredAndSorted.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE).map((r) => {
      let fundingLabel = 'Not reported';
      let deadlineLabel = '—';
      let location = 'Not reported';
      let subMeta = '';
      let url: string | null = null;
      let record = r.nodeRecord;

      if (r.entity.kind === 'funder') {
        const f = r.entity.item;
        fundingLabel = summarizeFundingByCurrency(f.loadedProjectIds, dataset).label;
        location = inferRegionFromRecord(f.providers.join(' '), f.name, f.url);
        subMeta = `${f.role.replace('_', ' ')} · ${f.loadedProjectIds.length} loaded`;
        url = safeHref(f.url);
      } else if (r.entity.kind === 'opportunity') {
        const op = r.entity.item;
        const dl = computeDeadlineInfo(op.deadline, op.deadlineKind, op.status);
        deadlineLabel = dl.daysRemaining !== null ? `${dl.displayDate} (${dl.shortLabel})` : dl.displayDate;
        fundingLabel = op.max ? formatExactMoney(op.max, op.currency) : 'Not reported';
        location = inferRegionFromRecord(op.provider, op.title, op.url);
        subMeta = op.funders?.map((x) => x.name).join(', ') || op.provider || 'Unattributed agency';
        url = safeHref(op.url);
      } else if (r.entity.kind === 'project') {
        const p = r.entity.item;
        const cls = record ? record.classification : classifyProjectDiscipline(p);
        fundingLabel = formatExactMoney(p.amount, p.currency) + (p.measure ? ` (${p.measure.replaceAll('_', ' ')})` : '');
        location = inferRegionFromRecord(p.provider, p.orgs?.map((o) => o.name).join(' ') || p.title, p.url);
        subMeta = `${p.funders?.map((x) => x.name + (x.relation === 'administered_by' ? ' (administrator)' : '')).join(', ') || 'Unattributed'} · ${p.status || 'status unknown'}`;
        url = safeHref(p.url);
        if (!record) {
          const cl = layout.clusters.find((c) => c.id === cls.primaryId) || layout.clusters[0];
          record = {
            id: p.id,
            kind: 'project',
            label: p.title,
            subtitle: `${projectDisciplineLabel(p, cls)} · ${projectDisciplineBasis(p, cls)} · ${p.status || 'unknown'}`,
            pos: cl.center,
            size: 0.35,
            clusterId: cls.primaryId,
            discipline: projectDisciplineLabel(p, cls),
            classification: cls,
            amount: r.sortAmount,
            currency: p.currency || null,
            searchText: p._search,
            entity: { kind: 'project', item: p },
          };
        }
      } else if (r.entity.kind === 'scientist') {
        const s = r.entity.item;
        fundingLabel = summarizeFundingByCurrency(s.projectIds, dataset).label;
        location = inferRegionFromRecord(s.provider, s.orgs.join(' '), s.url);
        subMeta = s.orgs.slice(0, 2).join(', ') || 'Affiliation not reported';
        url = safeHref(s.url);
      } else if (r.entity.kind === 'organization') {
        const o = r.entity.item;
        fundingLabel = summarizeFundingByCurrency(o.projectIds, dataset).label;
        location = inferRegionFromRecord('', o.name, o.url);
        subMeta = o.funders.slice(0, 2).join(', ') || 'ASEH recorded org';
        url = safeHref(o.url);
      }

      return {
        record: record!,
        relevance: r.relevance,
        reason: r.reason,
        needsVerification: r.needsVerification,
        projectCount: r.projectCount,
        scientistCount: r.scientistCount,
        oppCount: r.oppCount,
        fundingLabel,
        deadlineLabel,
        dateStr: r.dateStr,
        location,
        subMeta,
        url,
      };
    });
  }, [filteredAndSorted, safePage, dataset, layout.clusters, classificationMode]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir(key === 'name' || key === 'discipline' || key === 'location' || key === 'deadline' ? 'asc' : 'desc');
    }
    setPage(0);
  };

  const SortIcon: React.FC<{ k: SortKey }> = ({ k }) => {
    if (effectiveSortKey !== k) return <ArrowUpDown className="w-3 h-3 opacity-35" />;
    return sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-[#10B981]" /> : <ArrowDown className="w-3 h-3 text-[#10B981]" />;
  };

  const tabDefs: Array<{ id: TextTab; label: string }> = [
    { id: 'all', label: `All (${tabCounts.all.toLocaleString('en-US')})` },
    { id: 'funder', label: `Funders (${tabCounts.funder.toLocaleString('en-US')})` },
    { id: 'opportunity', label: `Opportunities (${tabCounts.opportunity.toLocaleString('en-US')})` },
    { id: 'project', label: `Projects (${tabCounts.project.toLocaleString('en-US')})` },
    { id: 'scientist', label: `Scientists (${tabCounts.scientist.toLocaleString('en-US')})` },
    { id: 'institution', label: `Orgs (${tabCounts.institution.toLocaleString('en-US')})` },
  ];

  return (
    <div className="w-full h-full bg-[#060A13] text-[#E7ECF2] flex flex-col pt-[76px] pb-[155px] px-3 sm:px-6 overflow-hidden">
      {/* Sub-header tabs & sort bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 pb-3 border-b border-[#1B2639] pr-0 lg:pr-[240px]">
        <div className="flex items-center gap-1 overflow-x-auto commons-scroll pb-0.5">
          {tabDefs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => { setTab(t.id); setPage(0); }}
              className={`px-2.5 py-1.5 rounded text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                tab === t.id
                  ? 'bg-[#172842] text-white border border-[#3B5275]'
                  : 'text-[#8EA2BF] hover:text-white border border-transparent hover:bg-[#0F1929]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-[10.5px] font-mono text-[#8EA2BF]">
          <span>Sort:</span>
          <select
            aria-label="Sort results"
            value={effectiveSortKey}
            onChange={(e) => handleSort(e.target.value as SortKey)}
            className="bg-[#0B1220] border border-[#243248] rounded px-2 py-1 text-[#E2E8F0] outline-none"
          >
            {nlResult && <option value="relevance">Relevance</option>}
            <option value="amount">Recorded funding</option>
            <option value="name">Alphabetical</option>
            <option value="projects">ASEH projects</option>
            <option value="scientists">Connected scientists</option>
            <option value="deadline">Deadline / time left</option>
            <option value="date">Start / year</option>
            <option value="discipline">Discipline</option>
            <option value="location">Location (inferred)</option>
          </select>
          <button
            type="button"
            onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
            className="px-2 py-1 rounded border border-[#243248] bg-[#0B1220] hover:bg-[#142034] text-[#CBD5E1]"
          >
            {sortDir === 'asc' ? 'Asc ↑' : 'Desc ↓'}
          </button>
        </div>
      </div>

      {/* Scrollable Table (Desktop) / Card List (Mobile) */}
      <div className="flex-1 overflow-y-auto commons-scroll mt-2">
        {pageRows.length === 0 ? (
          <div className="py-16 text-center text-sm text-[#7A8EA8]">
            No records match your active search, layer, or discipline filters.
          </div>
        ) : (
          <>
            {/* Desktop structured table */}
            <div className="hidden md:block">
              <table className="w-full text-left border-collapse text-[12px]">
                <thead className="sticky top-0 bg-[#080E1B] z-10 border-b border-[#1E2B3E] text-[10px] font-mono uppercase tracking-wider text-[#7A8EA8]">
                  <tr>
                    <th className="py-2 pr-3 font-medium">
                      <button type="button" onClick={() => handleSort('name')} className="inline-flex items-center gap-1 hover:text-white">
                        Entity <SortIcon k="name" />
                      </button>
                    </th>
                    <th className="py-2 px-3 font-medium">
                      <button type="button" onClick={() => handleSort('discipline')} className="inline-flex items-center gap-1 hover:text-white">
                        Discipline <SortIcon k="discipline" />
                      </button>
                    </th>
                    <th className="py-2 px-3 font-medium">
                      <button type="button" onClick={() => handleSort('amount')} className="inline-flex items-center gap-1 hover:text-white">
                        Funding (by currency) <SortIcon k="amount" />
                      </button>
                    </th>
                    <th className="py-2 px-3 font-medium">
                      <button type="button" onClick={() => handleSort('projects')} className="inline-flex items-center gap-1 hover:text-white">
                        ASEH Records <SortIcon k="projects" />
                      </button>
                    </th>
                    <th className="py-2 px-3 font-medium">
                      <button type="button" onClick={() => handleSort(tab === 'opportunity' ? 'deadline' : 'location')} className="inline-flex items-center gap-1 hover:text-white">
                        {tab === 'opportunity' ? 'Deadline' : 'Region / Date'} <SortIcon k={tab === 'opportunity' ? 'deadline' : 'location'} />
                      </button>
                    </th>
                    {nlResult && (
                      <th className="py-2 px-3 font-medium">
                        <button type="button" onClick={() => handleSort('relevance')} className="inline-flex items-center gap-1 hover:text-white">
                          Relevance <SortIcon k="relevance" />
                        </button>
                      </th>
                    )}
                    <th className="py-2 pl-2 text-right font-medium">Locate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#131C2D]">
                  {pageRows.map((row) => {
                    const isSel = selectedEntityId === row.record.id;
                    return (
                      <tr
                        key={`${row.record.kind}:${row.record.id}`}
                        onClick={() => onSelectEntity(row.record.entity)}
                        className={`cursor-pointer transition-colors ${
                          isSel ? 'bg-[#162742]' : 'hover:bg-[#0D1525]'
                        }`}
                      >
                        <td className="py-2.5 pr-3 max-w-[340px]">
                          <div className="flex items-start gap-2">
                            <span className="mt-0.5 shrink-0">
                              <EntityShapeGlyph kind={row.record.kind} color={row.record.classification.primaryColor} size={14} />
                            </span>
                            <div className="min-w-0">
                              <div className="font-medium text-[#F1F5F9] leading-snug line-clamp-1">
                                {row.record.label}
                              </div>
                              <div className="text-[10.5px] text-[#7E96B8] line-clamp-1">
                                {row.subMeta}
                              </div>
                              {nlResult?.researchEvidenceById.get(row.record.id) && (
                                <div className="text-[10.5px] text-[#9BB0CB] mt-1">
                                  Linked research: {nlResult.researchEvidenceById.get(row.record.id)!.title}
                                  <div className="text-[9.5px] text-[#7A8EA8]">Professional title unverified</div>
                                </div>
                              )}
                              {row.needsVerification && (
                                <div className="inline-flex items-center gap-1 text-[9.5px] font-mono text-[#FCD34D] mt-0.5">
                                  <AlertTriangle className="w-3 h-3" /> Verify eligibility with source
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: row.record.classification.primaryColor }} />
                            <span className="text-[11px] text-[#CBD5E1]">{row.record.discipline}</span>
                          </div>
                          <div className="text-[9.5px] font-mono text-[#6E829E]">
                            {row.record.entity.kind === 'project'
                              ? projectDisciplineBasis(row.record.entity.item, row.record.classification)
                              : row.record.classification.provenance === 'source-reported'
                                ? 'Source-reported'
                                : row.record.classification.provenance === 'provisional'
                                  ? 'Provisional'
                                  : row.record.classification.provenance === 'ai-inferred'
                                    ? 'AI-inferred'
                                    : row.record.classification.basis === 'observed'
                                      ? 'Observed'
                                      : row.record.classification.basis === 'inferred'
                                        ? 'Inferred'
                                        : 'Unclassified'}
                            {row.record.kind === 'scientist' && ' · Research profile'}
                          </div>
                          {multidisciplinaryMode && row.record.classification.isMultidisciplinary && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {row.record.classification.mix.slice(0, 3).map((m) => (
                                <span
                                  key={m.id}
                                  className="inline-flex items-center gap-1 px-1 py-0.5 rounded bg-[#0F1929] border border-[#243248] text-[9px] font-mono text-[#CBD5E1]"
                                >
                                  <span className="w-1.5 h-1.5 rounded-sm" style={{ backgroundColor: m.color }} />
                                  {m.label} {Math.round(m.weight * 100)}%{row.record.entity.kind === 'project' && row.record.entity.item.phase2b?.engine === 'phase2g' ? (m.provenance === 'provisional' ? ' · provisional' : ' · taxonomy') : ''}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] tabular-nums whitespace-nowrap text-[#E2E8F0]">
                          {row.fundingLabel}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[10.5px] tabular-nums text-[#9EB2CE] whitespace-nowrap">
                          {row.projectCount !== null && <div>{row.projectCount.toLocaleString('en-US')} projects</div>}
                          {row.oppCount !== null && <div>{row.oppCount.toLocaleString('en-US')} calls</div>}
                          {row.scientistCount !== null && <div>{row.scientistCount.toLocaleString('en-US')} scientists</div>}
                          {row.projectCount === null && row.oppCount === null && row.scientistCount === null && '—'}
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-[#9EB2CE] max-w-[190px]">
                          {row.record.kind === 'opportunity' ? (
                            <span className="font-mono tabular-nums">{row.deadlineLabel}</span>
                          ) : (
                            <>
                              <div>{row.location}</div>
                              {row.dateStr && <div className="font-mono text-[10px] text-[#6E829E]">{row.dateStr}</div>}
                            </>
                          )}
                        </td>
                        {nlResult && (
                          <td className="py-2.5 px-3 font-mono tabular-nums text-[11px]">
                            <span className="text-[#86EFAC] font-semibold">{row.relevance ?? '—'}</span>
                            <div className="text-[9.5px] text-[#7A8EA8] line-clamp-1 max-w-[150px]" title={row.reason || ''}>
                              {row.reason || ''}
                            </div>
                          </td>
                        )}
                        <td className="py-2.5 pl-2 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onLocateInMode('3d', row.record)}
                              title="Locate in 3D Universe"
                              className="p-1.5 rounded border border-[#243248] text-[#9EB2CE] hover:text-white hover:bg-[#162742]"
                            >
                              <Box className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onLocateInMode('2d', row.record)}
                              title="Locate in 2D Universe"
                              className="p-1.5 rounded border border-[#243248] text-[#9EB2CE] hover:text-white hover:bg-[#162742]"
                            >
                              <Network className="w-3.5 h-3.5" />
                            </button>
                            {row.url && (
                              <a
                                href={row.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Open official source link"
                                className="p-1.5 rounded border border-[#243248] text-[#60A5FA] hover:bg-[#162742]"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile card list */}
            <div className="md:hidden space-y-2">
              {pageRows.map((row) => (
                <div
                  key={`m:${row.record.kind}:${row.record.id}`}
                  onClick={() => onSelectEntity(row.record.entity)}
                  className="rounded-lg bg-[#0B1220] border border-[#1E2B3E] p-3 space-y-2"
                >
                  <div className="flex items-start gap-2">
                    <EntityShapeGlyph kind={row.record.kind} color={row.record.classification.primaryColor} size={14} />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-[#F1F5F9] leading-snug">{row.record.label}</div>
                      <div className="text-[10.5px] text-[#7E96B8] mt-0.5">{row.subMeta}</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] font-mono text-[#9EB2CE]">
                    <span>{row.record.discipline}</span>
                    {row.record.entity.kind === 'project' && <span>· {projectDisciplineBasis(row.record.entity.item, row.record.classification)}</span>}
                    <span>· {row.fundingLabel}</span>
                    {row.record.kind === 'opportunity' && <span>· {row.deadlineLabel}</span>}
                    {row.relevance !== null && <span className="text-[#86EFAC]">· Rel {row.relevance}</span>}
                  </div>
                  <div className="flex items-center gap-1.5 pt-1" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => onLocateInMode('2d', row.record)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] rounded border border-[#29384F] text-[#CBD5E1]"
                    >
                      <Network className="w-3 h-3" /> Locate 2D
                    </button>
                    <button
                      type="button"
                      onClick={() => onLocateInMode('3d', row.record)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] rounded border border-[#29384F] text-[#CBD5E1]"
                    >
                      <Box className="w-3 h-3" /> Locate 3D
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Pagination & Scientific Integrity Notice */}
      <div className="pt-2.5 mt-1 border-t border-[#1B2639] flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono text-[#7A8EA8]">
        <div>
          Showing {(safePage * PAGE_SIZE + (pageRows.length ? 1 : 0)).toLocaleString('en-US')}–
          {(safePage * PAGE_SIZE + pageRows.length).toLocaleString('en-US')} of{' '}
          {filteredAndSorted.length.toLocaleString('en-US')}
          {dataset.coverage && (
            <>
              {' '}· Loaded {dataset.coverage.selectedInternational.toLocaleString('en-US')} /{' '}
              {dataset.coverage.availableInternational.toLocaleString('en-US')} international (+baseline) ·{' '}
              {dataset.coverage.isFullArchive ? 'Full archive loaded' : 'Search covers loaded subset'}
            </>
          )}
          {!dataset.coverage && ' · Counts reflect loaded records, not full org size'}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={safePage === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="p-1 rounded border border-[#243248] disabled:opacity-35 hover:bg-[#142034]"
            aria-label="Previous page"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="tabular-nums text-[#CBD5E1]">
            Page {safePage + 1} / {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages - 1}
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            className="p-1 rounded border border-[#243248] disabled:opacity-35 hover:bg-[#142034]"
            aria-label="Next page"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};

