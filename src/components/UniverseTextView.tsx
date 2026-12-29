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

  // Build normalized rows sharing exact same filters & NL search results as 2D/3D Universe
  const allRows = useMemo(() => {
    const pool: UniverseNodeRecord[] = [];
    if (nlResult || layers.funders) pool.push(...layout.funders);
    if (nlResult || layers.opportunities) pool.push(...layout.opportunities);
    if (nlResult || layers.projects) pool.push(...layout.projects);
    if (nlResult || layers.scientists) pool.push(...layout.scientists);
    if (nlResult || layers.institutions) pool.push(...layout.institutions);

    return pool
      .filter((r) => {
        if (hiddenDisciplines.has(r.classification.primaryId)) return false;
        if (filterKind && r.kind !== filterKind) return false;
        if (
          filterDiscipline &&
          r.classification.primaryId !== filterDiscipline &&
          !r.classification.mix.some((m) => m.id === filterDiscipline && m.weight >= 0.16)
        ) {
          return false;
        }
        if (nlResult && !nlResult.directMatchIds.has(r.id)) return false;
        return true;
      })
      .map((r) => {
        let projectCount: number | null = null;
        let scientistCount: number | null = null;
        let oppCount: number | null = null;
        let fundingLabel = 'Not reported';
        let sortAmount: number | null = r.amount;
        let deadlineDays: number | null = null;
        let deadlineLabel = '—';
        let dateStr: string | null = null;
        let location = 'Not reported';
        let subMeta = '';
        let url: string | null = null;
        let eligibilityText = '';

        if (r.entity.kind === 'funder') {
          const f = r.entity.item;
          projectCount = f.snapshotProjectCount ?? f.loadedProjectIds.length;
          oppCount = f.opportunityIds.length;
          const sum = summarizeFundingByCurrency(f.loadedProjectIds, dataset);
          fundingLabel = sum.label;
          sortAmount = sum.maxSingle;
          location = inferRegionFromRecord(f.providers.join(' '), f.name, f.url);
          subMeta = `${f.role.replace('_', ' ')} · ${f.loadedProjectIds.length} in sample`;
          url = safeHref(f.url);
        } else if (r.entity.kind === 'opportunity') {
          const op = r.entity.item;
          const dl = computeDeadlineInfo(op.deadline, op.deadlineKind, op.status);
          deadlineDays = dl.daysRemaining;
          deadlineLabel = dl.daysRemaining !== null ? `${dl.displayDate} (${dl.shortLabel})` : dl.displayDate;
          fundingLabel = op.max ? formatExactMoney(op.max, op.currency) : 'Not reported';
          sortAmount = r.amount;
          location = inferRegionFromRecord(op.provider, op.title, op.url);
          subMeta = op.funders?.map((x) => x.name).join(', ') || op.provider || 'Unattributed agency';
          url = safeHref(op.url);
          eligibilityText = (op.eligibility || '').trim();
        } else if (r.entity.kind === 'project') {
          const p = r.entity.item;
          fundingLabel = formatExactMoney(p.amount, p.currency) + (p.measure ? ` (${p.measure.replaceAll("_"," ")})` : "");
          sortAmount = r.amount;
          dateStr = p.start || p.year || null;
          scientistCount = p.people?.length ?? null;
          location = inferRegionFromRecord(p.provider, p.orgs?.map((o) => o.name).join(' ') || p.title, p.url);
          subMeta = `${p.funders?.map((x) => x.name + (x.relation === 'administered_by' ? ' (administrator)' : '')).join(', ') || 'Unattributed'} · ${p.status || 'status unknown'}`;
          url = safeHref(p.url);
        } else if (r.entity.kind === 'scientist') {
          const s = r.entity.item;
          projectCount = s.projectIds.length;
          const sum = summarizeFundingByCurrency(s.projectIds, dataset);
          fundingLabel = sum.label;
          sortAmount = sum.maxSingle;
          location = inferRegionFromRecord(s.provider, s.orgs.join(' '), s.url);
          subMeta = s.orgs.slice(0, 2).join(', ') || 'Affiliation not reported';
          url = safeHref(s.url);
        } else if (r.entity.kind === 'organization') {
          const o = r.entity.item;
          projectCount = o.projectIds.length;
          scientistCount = o.scientistIds.length;
          const sum = summarizeFundingByCurrency(o.projectIds, dataset);
          fundingLabel = sum.label;
          sortAmount = sum.maxSingle;
          location = inferRegionFromRecord('', o.name, o.url);
          subMeta = o.funders.slice(0, 2).join(', ') || 'ASEH recorded org';
          url = safeHref(o.url);
        }

        return {
          record: r,
          relevance: nlResult?.scoreById.get(r.id) ?? null,
          reason: nlResult?.reasonById.get(r.id) ?? null,
          needsVerification: nlResult?.needsVerificationIds.has(r.id) ?? false,
          projectCount,
          scientistCount,
          oppCount,
          fundingLabel,
          sortAmount,
          deadlineDays,
          deadlineLabel,
          dateStr,
          location,
          subMeta,
          url,
          eligibilityText,
        };
      });
  }, [dataset, layout, layers, hiddenDisciplines, filterKind, filterDiscipline, nlResult]);

  // Tab counts
  const tabCounts = useMemo(() => {
    const c = { all: allRows.length, funder: 0, opportunity: 0, project: 0, scientist: 0, institution: 0 };
    for (const row of allRows) {
      if (row.record.kind === 'funder') c.funder++;
      else if (row.record.kind === 'opportunity') c.opportunity++;
      else if (row.record.kind === 'project') c.project++;
      else if (row.record.kind === 'scientist') c.scientist++;
      else if (row.record.kind === 'institution') c.institution++;
    }
    return c;
  }, [allRows]);

  const effectiveSortKey: SortKey = sortKey;

  const filteredAndSorted = useMemo(() => {
    const list = tab === 'all' ? allRows : allRows.filter((x) => x.record.kind === tab);
    const mult = sortDir === 'asc' ? 1 : -1;

    const cmpNullableNum = (a: number | null, b: number | null) => {
      if (a === null && b === null) return 0;
      if (a === null) return 1; // ALWAYS keep missing values at bottom!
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
          return a.record.label.localeCompare(b.record.label) * mult;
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
          return a.record.discipline.localeCompare(b.record.discipline) * mult;
        case 'location':
          return cmpNullableStr(a.location, b.location);
        default:
          return 0;
      }
    });
  }, [allRows, tab, effectiveSortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = filteredAndSorted.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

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
                            {row.record.classification.basis === 'observed'
                              ? 'Observed'
                              : row.record.classification.basis === 'inferred'
                                ? 'Inferred'
                                : 'Unclassified'}
                          </div>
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
          {filteredAndSorted.length.toLocaleString('en-US')} · Counts reflect ASEH sample, not full org size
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
