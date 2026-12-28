import React, { useMemo, useState } from 'react';
import { Search, GitFork, Bookmark, ArrowLeft, ChevronRight } from 'lucide-react';
import type {
  AsehDataset,
  FunderProfile,
  MatchWeights,
  NavHistoryItem,
  SavedState,
  ScientistProfile,
  SelectedEntity,
  UserPerspective,
} from '../types/commons';
import {
  computeDeadlineInfo,
  formatMoney,
  interpolateCompatibilityColor,
  matchFunderToProject,
  matchScientistToOpportunity,
} from '../data/matchingEngine';
import { EgoGraph } from './EgoGraph';

interface DiscoverViewProps {
  dataset: AsehDataset;
  perspective: UserPerspective;
  scientistProfile: ScientistProfile;
  funderProfile: FunderProfile;
  weights: MatchWeights;
  savedState: SavedState;
  isDark: boolean;
  egoRoot: SelectedEntity | null;
  navHistory: NavHistoryItem[];
  onSetEgoRoot: (entity: SelectedEntity | null) => void;
  onSelectEntity: (entity: SelectedEntity) => void;
  onBackToNetwork: () => void;
}

type DirectoryTab = 'opportunities' | 'projects' | 'scientists' | 'funders' | 'institutions';

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  dataset,
  perspective,
  scientistProfile,
  funderProfile,
  weights,
  savedState,
  isDark,
  egoRoot,
  navHistory,
  onSetEgoRoot,
  onSelectEntity,
  onBackToNetwork,
}) => {
  const [tab, setTab] = useState<DirectoryTab>(perspective === 'scientist' ? 'opportunities' : 'projects');
  const [query, setQuery] = useState('');
  const [disciplineFilter, setDisciplineFilter] = useState('');
  const [page, setPage] = useState(0);
  const pageSize = 24;

  const disciplines = useMemo(() => {
    const s = new Set<string>();
    dataset.projects.forEach((p) => {
      if (p.discipline) s.add(p.discipline);
    });
    return [...s].sort();
  }, [dataset.projects]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (tab === 'opportunities') {
      return dataset.opportunities
        .filter((o) => !q || o._search.includes(q))
        .map((o) => ({
          item: o,
          match: matchScientistToOpportunity(scientistProfile, o, weights),
          deadline: computeDeadlineInfo(o.deadline, o.deadlineKind, o.status),
        }))
        .sort((a, b) => (b.match.score ?? -1) - (a.match.score ?? -1));
    }
    if (tab === 'projects') {
      return dataset.projects
        .filter((p) => (!disciplineFilter || p.discipline === disciplineFilter) && (!q || p._search.includes(q)))
        .slice(0, q || disciplineFilter ? 1000 : 400)
        .map((p) => ({
          item: p,
          match: perspective === 'funder' ? matchFunderToProject(funderProfile, p, weights) : undefined,
        }))
        .sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0) || Number(b.item.year || 0) - Number(a.item.year || 0));
    }
    if (tab === 'scientists') {
      return dataset.scientists
        .filter((s) => !q || s._search.includes(q))
        .map((s) => ({ item: s }));
    }
    if (tab === 'funders') {
      return dataset.funderDirectory
        .filter((f) => !q || f._search.includes(q))
        .map((f) => ({ item: f }));
    }
    return dataset.organizations
      .filter((o) => !q || o._search.includes(q))
      .map((o) => ({ item: o }));
  }, [dataset, disciplineFilter, funderProfile, perspective, query, scientistProfile, tab, weights]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pageItems = filtered.slice(safePage * pageSize, (safePage + 1) * pageSize);

  const openEntityById = (item: NavHistoryItem) => {
    if (item.kind === 'project') {
      const p = dataset.projectById.get(item.id);
      if (p) onSetEgoRoot({ kind: 'project', item: p });
    } else if (item.kind === 'opportunity') {
      const o = dataset.opportunityById.get(item.id);
      if (o) onSetEgoRoot({ kind: 'opportunity', item: o });
    } else if (item.kind === 'scientist') {
      const s = dataset.scientistById.get(item.id);
      if (s) onSetEgoRoot({ kind: 'scientist', item: s });
    } else if (item.kind === 'funder') {
      const f = dataset.funderById.get(item.id);
      if (f) onSetEgoRoot({ kind: 'funder', item: f });
    } else if (item.kind === 'organization') {
      const o = dataset.organizationById.get(item.id);
      if (o) onSetEgoRoot({ kind: 'organization', item: o });
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-medium tracking-tight text-balance">
            Discover the research ecosystem
          </h1>
          <p className="text-sm text-[#53606E] dark:text-[#94A3B8] mt-1">
            Full snapshot: {dataset.stats.projects.toLocaleString('en-US')} projects · {dataset.stats.scientist.toLocaleString('en-US')} scientists · {dataset.stats.opportunities.toLocaleString('en-US')} opportunities · {dataset.stats.organization.toLocaleString('en-US')} organizations.
            Browsing {dataset.projects.length.toLocaleString('en-US')} stratified sample projects and all {dataset.opportunities.length.toLocaleString('en-US')} opportunities.
          </p>
        </div>
        <button
          type="button"
          onClick={onBackToNetwork}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-[#D5D1C7] dark:border-[#243040] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0 self-start"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Return to My Network
        </button>
      </div>

      {/* Interactive Ego Relationship Explorer */}
      {egoRoot && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#53606E] dark:text-[#94A3B8]">
            <span className="font-mono uppercase text-[10px] tracking-wider">Exploration trail:</span>
            {navHistory.slice(-5).map((h, i) => (
              <React.Fragment key={`${h.id}-${i}`}>
                {i > 0 && <ChevronRight className="w-3 h-3 opacity-50" />}
                <button
                  type="button"
                  onClick={() => openEntityById(h)}
                  className="hover:text-[#141C24] dark:hover:text-white underline decoration-dotted underline-offset-4 truncate max-w-[180px]"
                >
                  {h.label}
                </button>
              </React.Fragment>
            ))}
          </div>
          <EgoGraph
            dataset={dataset}
            root={egoRoot}
            isDark={isDark}
            onSelectEntity={(ent) => {
              onSelectEntity(ent);
              if (['project', 'opportunity', 'scientist', 'funder', 'organization'].includes(ent.kind)) {
                onSetEgoRoot(ent);
              }
            }}
            onBack={() => onSetEgoRoot(null)}
          />
        </section>
      )}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2 border-t border-[#E2DFD7] dark:border-[#1E293B]">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EAE7DF] dark:bg-[#141C26] overflow-x-auto">
          {(
            [
              ['opportunities', `Opportunities (${dataset.opportunities.length})`],
              ['projects', `Projects (${dataset.projects.length.toLocaleString('en-US')})`],
              ['scientists', `Scientists (${dataset.scientists.length.toLocaleString('en-US')})`],
              ['funders', `Funders (${dataset.funderDirectory.length})`],
              ['institutions', `Institutions (${dataset.organizations.length.toLocaleString('en-US')})`],
            ] as Array<[DirectoryTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setPage(0);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                tab === id
                  ? 'bg-white dark:bg-[#223044] text-[#141C24] dark:text-[#F1F5F9] shadow-sm'
                  : 'text-[#53606E] dark:text-[#94A3B8] hover:text-[#141C24] dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {tab === 'projects' && (
            <select
              value={disciplineFilter}
              onChange={(e) => {
                setDisciplineFilter(e.target.value);
                setPage(0);
              }}
              className="px-3 py-2 text-xs rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
            >
              <option value="">All disciplines</option>
              {disciplines.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          )}
          <div className="relative flex-1 sm:w-72">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
              placeholder={`Search ${tab}…`}
              className="w-full pl-8 pr-3 py-2 text-xs rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
            />
          </div>
        </div>
      </div>

      {/* Results List (clean hairline rows, zero pill clutter) */}
      <div className="text-xs font-mono text-[#64748B] dark:text-[#8B9BB0] tabular-nums">
        Showing {pageItems.length} of {filtered.length.toLocaleString('en-US')} records
      </div>

      <div className="divide-y divide-[#E2DFD7] dark:divide-[#1E293B] border-y border-[#E2DFD7] dark:border-[#1E293B]">
        {pageItems.map((row: any) => {
          const item = row.item;
          const isSaved = savedState.statuses[item.id] === 'saved' || savedState.statuses[item.id] === 'prioritized';
          const title = item.title || item.name;
          return (
            <div
              key={item.id}
              className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#EFECE4]/50 dark:hover:bg-[#131B26]/60 px-2 -mx-2 rounded transition-colors"
            >
              <button
                type="button"
                className="text-left flex-1 min-w-0"
                onClick={() => {
                  if (tab === 'opportunities') onSelectEntity({ kind: 'opportunity', item, match: row.match, deadline: row.deadline });
                  else if (tab === 'projects') onSelectEntity({ kind: 'project', item, match: row.match });
                  else if (tab === 'scientists') onSelectEntity({ kind: 'scientist', item });
                  else if (tab === 'funders') onSelectEntity({ kind: 'funder', item });
                  else onSelectEntity({ kind: 'organization', item });
                }}
              >
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-[#141C24] dark:text-[#F1F5F9] truncate">{title}</span>
                  {isSaved && <Bookmark className="w-3.5 h-3.5 text-[#14532D] dark:text-[#4ADE80] shrink-0" />}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[#53606E] dark:text-[#94A3B8] mt-1 font-mono tabular-nums">
                  {tab === 'opportunities' && (
                    <>
                      <span>{item.funders?.[0]?.name || item.provider}</span>
                      <span>·</span>
                      <span style={{ color: interpolateCompatibilityColor(row.match.score, isDark) }}>
                        {row.match.score !== null ? `Match ${row.match.score}/100` : 'Insufficient info'}
                      </span>
                      <span>·</span>
                      <span>{row.deadline.shortLabel}</span>
                      <span>·</span>
                      <span>{item.max ? `Max ${formatMoney(item.max, item.currency)}` : 'Amt N/A'}</span>
                    </>
                  )}
                  {tab === 'projects' && (
                    <>
                      <span>{item.discipline || 'Unclassified'}</span>
                      <span>·</span>
                      <span>{item.status}</span>
                      <span>·</span>
                      <span>{item.year || 'n.d.'}</span>
                      <span>·</span>
                      <span>{item.amount ? formatMoney(item.amount, item.currency) : 'Amt N/A'}</span>
                    </>
                  )}
                  {tab === 'scientists' && (
                    <>
                      <span>Public record ({item.provider})</span>
                      <span>·</span>
                      <span>{item.projectIds.length} sample grant{item.projectIds.length === 1 ? '' : 's'}</span>
                      {item.orgs[0] && (
                        <>
                          <span>·</span>
                          <span>{item.orgs[0]}</span>
                        </>
                      )}
                    </>
                  )}
                  {tab === 'funders' && (
                    <>
                      <span>{item.role.replace('_', ' ')}</span>
                      <span>·</span>
                      <span>{item.opportunityIds.length} open/forecast calls</span>
                      <span>·</span>
                      <span>
                        {item.loadedProjectIds.length} sample grants
                        {item.snapshotProjectCount ? ` (${item.snapshotProjectCount.toLocaleString('en-US')} snapshot)` : ''}
                      </span>
                    </>
                  )}
                  {tab === 'institutions' && (
                    <>
                      <span>{item.projectIds.length} sample grants</span>
                      <span>·</span>
                      <span>{item.scientistIds.length} linked researchers</span>
                    </>
                  )}
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  const ent: SelectedEntity =
                    tab === 'opportunities'
                      ? { kind: 'opportunity', item, match: row.match, deadline: row.deadline }
                      : tab === 'projects'
                        ? { kind: 'project', item, match: row.match }
                        : tab === 'scientists'
                          ? { kind: 'scientist', item }
                          : tab === 'funders'
                            ? { kind: 'funder', item }
                            : { kind: 'organization', item };
                  onSetEgoRoot(ent);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#D5D1C7] dark:border-[#243040] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0 self-start sm:self-center"
              >
                <GitFork className="w-3.5 h-3.5" /> Explore graph
              </button>
            </div>
          );
        })}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            disabled={safePage === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="px-3 py-1.5 text-xs font-medium rounded-md border border-[#D5D1C7] dark:border-[#243040] disabled:opacity-40"
          >
            Previous
          </button>
          <span className="text-xs font-mono tabular-nums text-[#64748B] dark:text-[#8B9BB0]">
            Page {safePage + 1} of {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage + 1 >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            className="px-3 py-1.5 text-xs font-medium rounded-md border border-[#D5D1C7] dark:border-[#243040] disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
};
