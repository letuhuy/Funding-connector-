import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  Box,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  MoreHorizontal,
  Network,
  SlidersHorizontal,
} from 'lucide-react';
import type { AsehDataset, ItemActionStatus, SavedState, SelectedEntity } from '../types/commons';
import type { UniverseLayout, UniverseNodeKind, UniverseNodeRecord } from '../data/universeLayout';
import { DISCIPLINES, type DisciplineId } from '../data/disciplines';
import { classifyProjectDiscipline, projectDisciplineLabel, projectDisciplineBasis } from '../data/disciplines';
import { classifyProject, type ClassificationMode } from '../data/classificationEngine';
import { inferRegionFromRecord, type NlSearchResult } from '../data/nlSearchEngine';
import { computeDeadlineInfo, formatExactMoney } from '../data/matchingEngine';
import { EntityShapeGlyph } from './EntityShapeGlyph';
import { MobileBottomSheet } from './MobileBottomSheet';
import type { UniverseLayers } from './ScientificUniverse';

type TextTab = 'all' | 'opportunity' | 'funder' | 'project' | 'scientist' | 'institution' | 'publication' | 'question';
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
  questionNodes?: UniverseNodeRecord[];
  publicationNodes?: UniverseNodeRecord[];
  filterDiscipline: DisciplineId | null;
  hiddenDisciplines: Set<DisciplineId>;
  filterKind: UniverseNodeKind | null;
  nlResult: NlSearchResult | null;
  selectedEntityId: string | null;
  onSelectEntity: (ent: SelectedEntity) => void;
  onLocateInMode: (mode: '3d' | '2d', record: UniverseNodeRecord) => void;
  classificationMode?: ClassificationMode;
  multidisciplinaryMode?: boolean;
  savedState?: SavedState;
  onSetStatus?: (id: string, status: ItemActionStatus | null) => void;
  onToggleLayer?: (k: keyof UniverseLayers) => void;
  onSelectFilterDiscipline?: (id: DisciplineId | null) => void;
  onClearAllFilters?: () => void;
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

const KIND_LABELS: Record<UniverseNodeKind, string> = {
  opportunity: 'Opportunity',
  funder: 'Funder',
  project: 'Project',
  scientist: 'Scientist',
  institution: 'Organization',
  publication: 'Publication',
  question: 'Question',
};

export const UniverseTextView: React.FC<UniverseTextViewProps> = ({
  dataset,
  layout,
  layers,
  questionNodes = [],
  publicationNodes = [],
  filterDiscipline,
  hiddenDisciplines,
  filterKind,
  nlResult,
  selectedEntityId,
  onSelectEntity,
  onLocateInMode,
  classificationMode = 'phase2b_inferred',
  multidisciplinaryMode = false,
  savedState,
  onSetStatus,
  onToggleLayer,
  onSelectFilterDiscipline,
  onClearAllFilters,
}) => {
  const [tab, setTab] = useState<TextTab>('all');
  const [sortKey, setSortKey] = useState<SortKey>(nlResult ? 'relevance' : 'amount');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(0);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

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
      } else if (r.entity.kind === 'publication') {
        dateStr = r.entity.item.year ? String(r.entity.item.year) : null;
        locationHint = r.entity.item.venue || 'OpenAlex';
      } else if (r.entity.kind === 'question') {
        dateStr = r.entity.item.targetDeadline || r.entity.item.createdAt?.slice(0, 10) || null;
        locationHint = 'Local proposal';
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
    if (nlResult || layers.publications) publicationNodes.forEach(pushNodeRecord);
    if (nlResult || layers.questions) questionNodes.forEach(pushNodeRecord);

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
  }, [dataset, layout, layers, publicationNodes, questionNodes, hiddenDisciplines, filterKind, filterDiscipline, nlResult, classificationMode]);

  // Tab counts
  const tabCounts = useMemo(() => {
    const c = { all: allRows.length, funder: 0, opportunity: 0, project: 0, scientist: 0, institution: 0, publication: 0, question: 0 };
    for (const row of allRows) {
      if (row.kind === 'funder') c.funder++;
      else if (row.kind === 'opportunity') c.opportunity++;
      else if (row.kind === 'project') c.project++;
      else if (row.kind === 'scientist') c.scientist++;
      else if (row.kind === 'institution') c.institution++;
      else if (row.kind === 'publication') c.publication++;
      else if (row.kind === 'question') c.question++;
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
      let description = '';
      let url: string | null = null;
      let record = r.nodeRecord;

      if (r.entity.kind === 'funder') {
        const f = r.entity.item;
        fundingLabel = summarizeFundingByCurrency(f.loadedProjectIds, dataset).label;
        location = inferRegionFromRecord(f.providers.join(' '), f.name, f.url);
        subMeta = `${f.role.replace('_', ' ')} · ${f.loadedProjectIds.length.toLocaleString('en-US')} loaded projects`;
        description = f.topics?.length ? `Topics: ${f.topics.slice(0, 4).join(', ')}` : '';
        url = safeHref(f.url);
      } else if (r.entity.kind === 'opportunity') {
        const op = r.entity.item;
        const dl = computeDeadlineInfo(op.deadline, op.deadlineKind, op.status);
        deadlineLabel = dl.daysRemaining !== null ? `${dl.displayDate} (${dl.shortLabel})` : dl.displayDate;
        fundingLabel = op.max ? formatExactMoney(op.max, op.currency) : 'Not reported';
        location = inferRegionFromRecord(op.provider, op.title, op.url);
        subMeta = op.funders?.map((x) => x.name).join(', ') || op.provider || 'Unattributed agency';
        description = op.summary?.trim() || '';
        url = safeHref(op.url);
      } else if (r.entity.kind === 'project') {
        const p = r.entity.item;
        const cls = record ? record.classification : classifyProjectDiscipline(p);
        fundingLabel = formatExactMoney(p.amount, p.currency) + (p.measure ? ` (${p.measure.replaceAll('_', ' ')})` : '');
        location = inferRegionFromRecord(p.provider, p.orgs?.map((o) => o.name).join(' ') || p.title, p.url);
        subMeta = `${p.funders?.map((x) => x.name + (x.relation === 'administered_by' ? ' (administrator)' : '')).join(', ') || 'Unattributed'} · ${p.status || 'status unknown'}`;
        description = p.summary?.trim() || (p.topics?.length ? `Topics: ${p.topics.slice(0, 4).join(', ')}` : '');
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
        description = s.topics?.length ? `Linked research: ${s.topics.slice(0, 4).join(', ')}` : `${s.projectIds.length} linked project${s.projectIds.length === 1 ? '' : 's'}`;
        url = safeHref(s.url);
      } else if (r.entity.kind === 'organization') {
        const o = r.entity.item;
        fundingLabel = summarizeFundingByCurrency(o.projectIds, dataset).label;
        location = inferRegionFromRecord('', o.name, o.url);
        subMeta = o.funders.slice(0, 2).join(', ') || 'ASEH recorded org';
        description = `${o.projectIds.length.toLocaleString('en-US')} projects · ${o.scientistIds.length.toLocaleString('en-US')} researchers`;
        url = safeHref(o.url);
      } else if (r.entity.kind === 'publication') {
        const pub = r.entity.item;
        fundingLabel = 'Not applicable';
        location = pub.venue || 'OpenAlex';
        subMeta = `${pub.authors.slice(0, 2).join(', ') || 'Author unreported'}${pub.year ? ' · ' + pub.year : ''}`;
        description = pub.concepts?.length ? pub.concepts.slice(0, 4).join(', ') : '';
        url = safeHref(pub.url || (pub.doi ? `https://doi.org/${pub.doi}` : null));
      } else if (r.entity.kind === 'question') {
        const q = r.entity.item;
        fundingLabel = q.estimatedBudget ? formatExactMoney(q.estimatedBudget, q.currency) : 'Not reported';
        deadlineLabel = q.targetDeadline || '—';
        location = 'Local proposal';
        subMeta = q.disciplines.slice(0, 2).join(', ') || 'Research proposal';
        description = q.description || '';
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
        description,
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

  const tabDefs: Array<{ id: TextTab; label: string; shortLabel: string; count: number }> = [
    { id: 'all', label: `All (${tabCounts.all.toLocaleString('en-US')})`, shortLabel: 'All', count: tabCounts.all },
    { id: 'opportunity', label: `Opportunities (${tabCounts.opportunity.toLocaleString('en-US')})`, shortLabel: 'Grants', count: tabCounts.opportunity },
    { id: 'funder', label: `Funders (${tabCounts.funder.toLocaleString('en-US')})`, shortLabel: 'Funders', count: tabCounts.funder },
    { id: 'project', label: `Projects (${tabCounts.project.toLocaleString('en-US')})`, shortLabel: 'Projects', count: tabCounts.project },
    { id: 'scientist', label: `Scientists (${tabCounts.scientist.toLocaleString('en-US')})`, shortLabel: 'Scientists', count: tabCounts.scientist },
    { id: 'institution', label: `Orgs (${tabCounts.institution.toLocaleString('en-US')})`, shortLabel: 'Orgs', count: tabCounts.institution },
    { id: 'publication', label: `Papers (${tabCounts.publication.toLocaleString('en-US')})`, shortLabel: 'Papers', count: tabCounts.publication },
    { id: 'question', label: `Other (${tabCounts.question.toLocaleString('en-US')})`, shortLabel: 'Other', count: tabCounts.question },
  ];

  const desktopTabDefs = tabDefs.filter((t) => (t.id !== 'publication' && t.id !== 'question') || t.count > 0);
  const mobileHasActiveFilters = filterDiscipline !== null || hiddenDisciplines.size > 0 || filterKind !== null;

  return (
    <div className="w-full md:h-full bg-[#060A13] text-[#E7ECF2] flex flex-col pt-2 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pt-[76px] md:pb-[155px] px-3 sm:px-6 md:overflow-hidden">
      {/* Mobile Compact Category Toolbar + Sort/Filter Sheet Trigger (< 768px) */}
      <div className="md:hidden flex items-center gap-2 pb-2 border-b border-[#1A2538]">
        <div
          className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
          role="tablist"
          aria-label="Filter results by entity type"
        >
          {tabDefs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setTab(t.id);
                  setPage(0);
                }}
                className={`min-h-[40px] px-3 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors border ${
                  active
                    ? 'bg-[#E7ECF2] text-[#09101E] border-[#E7ECF2]'
                    : 'bg-[#0B1220] text-[#9BB0CB] border-[#1E2B3E] active:bg-[#142034]'
                }`}
              >
                {t.shortLabel}
                {t.count > 0 && (
                  <span className={`ml-1.5 font-mono text-[10.5px] tabular-nums ${active ? 'text-[#334155]' : 'text-[#6E83A0]'}`}>
                    {t.count.toLocaleString('en-US')}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setMobileFilterOpen(true)}
          aria-label="Sort and filter results"
          className={`min-h-[44px] min-w-[44px] px-2.5 inline-flex items-center justify-center gap-1 rounded-xl border text-xs font-medium shrink-0 transition-colors ${
            mobileHasActiveFilters
              ? 'bg-[#172842] border-[#D4AF37] text-[#F5EFE0]'
              : 'bg-[#0B1220] border-[#243248] text-[#CBD5E1]'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>
      </div>

      {/* Mobile Compact Match Count Line (hidden when search summary bar already displays match count) */}
      {!nlResult && (
        <div className="md:hidden pt-1.5 pb-1 flex items-center justify-between gap-2 text-[11px] text-[#8EA2BF]">
          <span className="font-mono tabular-nums truncate">
            {filteredAndSorted.length.toLocaleString('en-US')} result{filteredAndSorted.length === 1 ? '' : 's'}
            {tab !== 'all' ? ` · ${tabDefs.find((t) => t.id === tab)?.shortLabel}` : ''}
            {filterDiscipline ? ` · ${DISCIPLINES.find((d) => d.id === filterDiscipline)?.shortLabel || filterDiscipline}` : ''}
          </span>
          <button
            type="button"
            onClick={() => setMobileFilterOpen(true)}
            className="text-[11px] font-medium text-[#A9B9CD] shrink-0"
          >
            Sort: {effectiveSortKey === 'amount' ? 'Funding' : effectiveSortKey.charAt(0).toUpperCase() + effectiveSortKey.slice(1)} {sortDir === 'asc' ? '↑' : '↓'}
          </button>
        </div>
      )}

      {/* Desktop Sub-header tabs & sort bar (preserved intact >= 768px) */}
      <div className="hidden md:flex flex-col lg:flex-row lg:items-center justify-between gap-2 pb-3 border-b border-[#1B2639] pr-0 lg:pr-[240px]">
        <div className="flex items-center gap-1 overflow-x-auto commons-scroll pb-0.5">
          {desktopTabDefs.map((t) => (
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

      {/* Results Container: natural page flow on mobile (<768px), internal scroll on desktop (>=768px) */}
      <div className="md:flex-1 md:overflow-y-auto md:commons-scroll mt-1 md:mt-2">
        {pageRows.length === 0 ? (
          <div className="py-12 md:py-16 px-4 text-center space-y-2">
            <p className="text-sm text-[#9BB0CB]">
              No records match your active search, category, or discipline filters.
            </p>
            {(tab !== 'all' || mobileHasActiveFilters) && (
              <button
                type="button"
                onClick={() => {
                  setTab('all');
                  onClearAllFilters?.();
                }}
                className="min-h-[44px] px-4 rounded-xl border border-[#3B5275] text-xs font-medium text-[#E7ECF2] md:hidden"
              >
                Show all loaded records
              </button>
            )}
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

            {/* Mobile Compact Readable Result Cards (< 768px) */}
            <div className="md:hidden divide-y divide-[#172133]">
              {pageRows.map((row) => {
                const isSel = selectedEntityId === row.record.id;
                const isMenuOpen = openMenuId === row.record.id;
                const savedStatus = savedState?.statuses[row.record.id];
                const isSaved = savedStatus === 'saved' || savedStatus === 'prioritized';
                const provBasis =
                  row.record.entity.kind === 'project'
                    ? projectDisciplineBasis(row.record.entity.item, row.record.classification)
                    : row.record.classification.provenance === 'source-reported'
                      ? 'Source'
                      : row.record.classification.provenance === 'provisional'
                        ? 'Provisional'
                        : row.record.classification.provenance === 'ai-inferred'
                          ? 'Inferred'
                          : row.record.classification.basis === 'observed'
                            ? 'Source'
                            : row.record.classification.basis === 'inferred'
                              ? 'Inferred'
                              : 'Unclassified';

                return (
                  <article
                    key={`m:${row.record.kind}:${row.record.id}`}
                    className={`py-3.5 px-1 transition-colors ${isSel ? 'bg-[#101C30] -mx-1 px-2 rounded-xl' : ''}`}
                  >
                    <div className="flex items-start gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectEntity(row.record.entity)}
                        className="flex-1 min-w-0 text-left space-y-1.5"
                      >
                        {/* Quiet 1-line unboxed metadata kicker */}
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#8EA2BF]">
                          <EntityShapeGlyph kind={row.record.kind} color={row.record.classification.primaryColor} size={11} />
                          <span className="text-[#CBD5E1]">{KIND_LABELS[row.record.kind]}</span>
                          <span aria-hidden="true">·</span>
                          <span>{row.record.discipline}</span>
                          {provBasis && provBasis !== 'Source' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#D4B978]">{provBasis}</span>
                            </>
                          )}
                          {row.relevance !== null && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums text-[#86EFAC]">Rel {row.relevance}</span>
                            </>
                          )}
                        </div>

                        {/* Primary Title */}
                        <h3 className="text-[15px] font-medium leading-snug text-[#F5EFE0] line-clamp-2">
                          {row.record.label}
                        </h3>

                        {/* Funder / Affiliated Org */}
                        {row.subMeta && (
                          <div className="text-xs text-[#9BB0CB] line-clamp-1">{row.subMeta}</div>
                        )}

                        {/* Funding / Deadline line */}
                        {(row.fundingLabel !== 'Not reported' && row.fundingLabel !== 'Not applicable') ||
                        (row.record.kind === 'opportunity' && row.deadlineLabel !== '—') ? (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] font-mono tabular-nums text-[#CEDEED]">
                            {row.fundingLabel !== 'Not reported' && row.fundingLabel !== 'Not applicable' && (
                              <span>{row.fundingLabel}</span>
                            )}
                            {row.record.kind === 'opportunity' && row.deadlineLabel !== '—' && (
                              <span className="text-[#E2BB77]">Due {row.deadlineLabel}</span>
                            )}
                          </div>
                        ) : null}

                        {/* Short description excerpt */}
                        {row.description && (
                          <p className="text-[12.5px] leading-relaxed text-[#8EA2BF] line-clamp-2">
                            {row.description}
                          </p>
                        )}
                      </button>

                      {/* Overflow menu button (>=44px touch target) */}
                      <button
                        type="button"
                        onClick={() => setOpenMenuId(isMenuOpen ? null : row.record.id)}
                        aria-expanded={isMenuOpen}
                        aria-label={`More actions for ${row.record.label}`}
                        className="min-h-[44px] min-w-[44px] -mt-1 -mr-1.5 flex items-center justify-center rounded-xl text-[#8EA2BF] active:bg-white/10 shrink-0"
                      >
                        <MoreHorizontal className="w-5 h-5" />
                      </button>
                    </div>

                    {/* Expandable secondary actions */}
                    {isMenuOpen && (
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            onLocateInMode('2d', row.record);
                          }}
                          className="min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-xl bg-[#0C1526] border border-[#243248] text-xs text-[#E7ECF2]"
                        >
                          <Network className="w-4 h-4" /> Locate in 2D
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            onLocateInMode('3d', row.record);
                          }}
                          className="min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-xl bg-[#0C1526] border border-[#243248] text-xs text-[#E7ECF2]"
                        >
                          <Box className="w-4 h-4" /> Locate in 3D
                        </button>
                        {onSetStatus && (
                          <button
                            type="button"
                            onClick={() => onSetStatus(row.record.id, isSaved ? null : 'saved')}
                            className={`min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-xl border text-xs ${
                              isSaved
                                ? 'bg-[#241E0D] border-[#D4AF37] text-[#F5D061]'
                                : 'bg-[#0C1526] border-[#243248] text-[#E7ECF2]'
                            }`}
                          >
                            <Bookmark className="w-4 h-4" fill={isSaved ? 'currentColor' : 'none'} />
                            {isSaved ? 'Saved' : 'Save'}
                          </button>
                        )}
                        {row.url && (
                          <a
                            href={row.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-xl bg-[#0C1526] border border-[#243248] text-xs text-[#60A5FA]"
                          >
                            <ExternalLink className="w-4 h-4" /> View Source
                          </a>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Pagination & Scientific Integrity Notice */}
      <div className="pt-3 mt-2 border-t border-[#1B2639] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[11px] font-mono text-[#7A8EA8]">
        <div className="truncate sm:whitespace-normal">
          Showing {(safePage * PAGE_SIZE + (pageRows.length ? 1 : 0)).toLocaleString('en-US')}–
          {(safePage * PAGE_SIZE + pageRows.length).toLocaleString('en-US')} of{' '}
          {filteredAndSorted.length.toLocaleString('en-US')}
          {dataset.coverage && (
            <span className="hidden md:inline">
              {' '}· Loaded {dataset.coverage.selectedInternational.toLocaleString('en-US')} /{' '}
              {dataset.coverage.availableInternational.toLocaleString('en-US')} international (+baseline) ·{' '}
              {dataset.coverage.isFullArchive ? 'Full archive loaded' : 'Search covers loaded subset'}
            </span>
          )}
          {!dataset.coverage && <span className="hidden md:inline"> · Counts reflect loaded records, not full org size</span>}
        </div>
        <div className="flex items-center justify-between sm:justify-end gap-2">
          <button
            type="button"
            disabled={safePage === 0}
            onClick={() => {
              setPage((p) => Math.max(0, p - 1));
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:p-1 flex items-center justify-center rounded-xl md:rounded border border-[#243248] disabled:opacity-35 hover:bg-[#142034]"
            aria-label="Previous page"
          >
            <ChevronLeft className="w-4 h-4 md:w-3.5 md:h-3.5" />
          </button>
          <span className="tabular-nums text-[#CBD5E1]">
            Page {safePage + 1} / {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages - 1}
            onClick={() => {
              setPage((p) => Math.min(totalPages - 1, p + 1));
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:p-1 flex items-center justify-center rounded-xl md:rounded border border-[#243248] disabled:opacity-35 hover:bg-[#142034]"
            aria-label="Next page"
          >
            <ChevronRight className="w-4 h-4 md:w-3.5 md:h-3.5" />
          </button>
        </div>
      </div>

      {/* Mobile Sort & Filter Bottom Sheet */}
      <MobileBottomSheet
        open={mobileFilterOpen}
        onClose={() => setMobileFilterOpen(false)}
        title="Sort & filter results"
        subtitle={`${filteredAndSorted.length.toLocaleString('en-US')} matching records`}
        footer={
          <button
            type="button"
            onClick={() => setMobileFilterOpen(false)}
            className="w-full min-h-[44px] rounded-xl bg-[#E7ECF2] text-[#09101E] text-sm font-semibold"
          >
            Show {filteredAndSorted.length.toLocaleString('en-US')} results
          </button>
        }
      >
        {/* Sort Controls */}
        <section className="space-y-2.5">
          <h3 className="text-xs font-medium text-[#9BB0CB]">Sort by</h3>
          <select
            aria-label="Sort results"
            value={effectiveSortKey}
            onChange={(e) => handleSort(e.target.value as SortKey)}
            className="w-full min-h-[44px] rounded-xl bg-[#0C1526] border border-[#2C3F5E] px-3 text-sm text-[#E7ECF2]"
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

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSortDir('desc')}
              aria-pressed={sortDir === 'desc'}
              className={`min-h-[44px] rounded-xl border text-xs font-medium ${
                sortDir === 'desc'
                  ? 'bg-[#172842] border-[#D4AF37] text-white'
                  : 'bg-[#0C1526] border-[#243248] text-[#9BB0CB]'
              }`}
            >
              Descending ↓
            </button>
            <button
              type="button"
              onClick={() => setSortDir('asc')}
              aria-pressed={sortDir === 'asc'}
              className={`min-h-[44px] rounded-xl border text-xs font-medium ${
                sortDir === 'asc'
                  ? 'bg-[#172842] border-[#D4AF37] text-white'
                  : 'bg-[#0C1526] border-[#243248] text-[#9BB0CB]'
              }`}
            >
              Ascending ↑
            </button>
          </div>
        </section>

        {/* Discipline Filter */}
        {onSelectFilterDiscipline && (
          <section className="pt-4 border-t border-[#1A2538] space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-medium text-[#9BB0CB]">Scientific discipline</h3>
              {filterDiscipline && (
                <button
                  type="button"
                  onClick={() => onSelectFilterDiscipline(null)}
                  className="text-xs text-[#D4AF37]"
                >
                  Clear
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {DISCIPLINES.map((d) => {
                const active = filterDiscipline === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      onSelectFilterDiscipline(active ? null : d.id);
                      setPage(0);
                    }}
                    className={`min-h-[44px] px-2.5 rounded-xl border flex items-center gap-2 text-left text-xs ${
                      active
                        ? 'bg-[#172842] border-[#D4AF37] text-white'
                        : 'bg-[#0C1526] border-[#1E2B3E] text-[#CBD5E1]'
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: d.color }} />
                    <span className="truncate">{d.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Loaded Entity Layers (when browsing without search) */}
        {onToggleLayer && !nlResult && (
          <section className="pt-4 border-t border-[#1A2538] space-y-2.5">
            <h3 className="text-xs font-medium text-[#9BB0CB]">Include entity types in browse view</h3>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['funders', 'Funders'],
                  ['projects', 'Projects'],
                  ['scientists', 'Scientists'],
                  ['institutions', 'Organizations'],
                  ['opportunities', 'Opportunities'],
                  ['publications', 'Publications'],
                  ['questions', 'Questions'],
                ] as Array<[keyof UniverseLayers, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => onToggleLayer(key)}
                  aria-pressed={layers[key]}
                  className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium ${
                    layers[key]
                      ? 'bg-[#172842] border-[#3B5275] text-white'
                      : 'bg-[#0C1526] border-[#1E2B3E] text-[#7E96B8]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>
        )}

        {mobileHasActiveFilters && onClearAllFilters && (
          <button
            type="button"
            onClick={() => {
              onClearAllFilters();
              setTab('all');
              setPage(0);
            }}
            className="w-full min-h-[44px] rounded-xl border border-[#3B5275] text-xs font-medium text-[#E7ECF2]"
          >
            Reset all filters
          </button>
        )}
      </MobileBottomSheet>
    </div>
  );
};

