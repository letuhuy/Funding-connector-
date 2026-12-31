import React from 'react';
import {
  Bookmark,
  ExternalLink,
  GitFork,
  Star,
  X,
  EyeOff,
  ChevronRight,
  AlertTriangle,
  Calendar,
} from 'lucide-react';
import type {
  AsehDataset,
  ItemActionStatus,
  MatchBreakdown,
  SavedState,
  SelectedEntity,
} from '../types/commons';
import {
  formatExactMoney,
  interpolateCompatibilityColor,
} from '../data/matchingEngine';
import { classifyDisciplines, classifyProjectDiscipline, projectDisciplineBasis, type DisciplineClassification } from '../data/disciplines';
import type { AggregatedEntityProfile } from '../data/classificationEngine';

interface EntityInspectorProps {
  entity: SelectedEntity | null;
  dataset: AsehDataset;
  savedState: SavedState;
  isDark: boolean;
  expandedOrgs: Set<string>;
  projectClassificationById?: Map<string, DisciplineClassification>;
  entityProfileById?: Map<string, AggregatedEntityProfile>;
  onClose: () => void;
  onSetStatus: (id: string, status: ItemActionStatus | null) => void;
  onSetReminder: (id: string, date: string) => void;
  onSelectEntity: (entity: SelectedEntity) => void;
  onExploreEgo: (entity: SelectedEntity) => void;
  onToggleExpandOrg: (orgName: string) => void;
}

function safeHref(url?: string | null): string | null {
  if (!url) return null;
  return /^https?:\/\//i.test(url) ? url : null;
}

export const EntityInspector: React.FC<EntityInspectorProps> = ({
  entity,
  dataset,
  savedState,
  isDark,
  expandedOrgs,
  projectClassificationById,
  entityProfileById,
  onClose,
  onSetStatus,
  onSetReminder,
  onSelectEntity,
  onExploreEgo,
  onToggleExpandOrg,
}) => {
  if (!entity) return null;

  const getItemId = (): string | null => {
    switch (entity.kind) {
      case 'opportunity':
      case 'project':
      case 'scientist':
      case 'funder':
      case 'organization':
      case 'question':
      case 'publication':
        return entity.item.id;
      default:
        return null;
    }
  };

  const itemId = getItemId();
  const currentStatus = itemId ? savedState.statuses[itemId] : undefined;
  const currentReminder = itemId ? savedState.reminders[itemId] || '' : '';

  const renderMatchPanel = (m: MatchBreakdown) => (
    <div className="py-4 border-y border-[#E2DFD7] dark:border-[#1E293B]">
      <div className="flex items-baseline justify-between gap-2 mb-2">
        <span className="text-[11px] font-mono uppercase tracking-wider text-[#64748B] dark:text-[#8B9BB0]">
          Compatibility Breakdown
        </span>
        <span
          className="font-mono text-sm font-semibold tabular-nums"
          style={{ color: interpolateCompatibilityColor(m.score, isDark) }}
        >
          {m.score !== null ? `${m.score}/100` : 'N/A'} · {m.label}
        </span>
      </div>

      {m.score !== null && (
        <div className="h-1.5 w-full rounded-full bg-[#E8E5DD] dark:bg-[#1E293B] overflow-hidden mb-3">
          <div
            className="h-full rounded-full transition-all duration-200"
            style={{
              width: `${Math.max(3, m.score)}%`,
              backgroundColor: interpolateCompatibilityColor(m.score, isDark),
            }}
          />
        </div>
      )}

      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] font-mono tabular-nums mb-3 text-[#475569] dark:text-[#94A3B8]">
        <div>Semantic: {m.semanticScore !== null ? `${m.semanticScore}` : '—'}</div>
        <div>Discipline: {m.disciplineScore !== null ? `${m.disciplineScore}` : '—'}</div>
        <div>Methods: {m.methodScore !== null ? `${m.methodScore}` : '—'}</div>
        <div>Funding fit: {m.fundingFitScore !== null ? `${m.fundingFitScore}` : '—'}</div>
      </div>

      <div className="text-[11.5px] text-[#334155] dark:text-[#CBD5E1] mb-2">
        <span className="font-semibold">Eligibility: </span>
        <span
          className={
            m.eligibilityStatus === 'eligible'
              ? 'text-[#15803D] dark:text-[#4ADE80]'
              : m.eligibilityStatus === 'constrained'
                ? 'text-[#B91C1C] dark:text-[#F87171]'
                : 'text-[#64748B] dark:text-[#94A3B8]'
          }
        >
          {m.eligibilityStatus === 'eligible'
            ? 'Likely eligible'
            : m.eligibilityStatus === 'constrained'
              ? 'Restricted / check constraint'
              : 'Unknown / unverified'}
        </span>
        <span className="text-[#53606E] dark:text-[#94A3B8]"> — {m.eligibilityNote}</span>
      </div>

      <ul className="space-y-1 text-[12px] text-[#334155] dark:text-[#CBD5E1]">
        {m.reasons.map((r, i) => (
          <li key={i} className="leading-snug">
            · {r}
          </li>
        ))}
      </ul>

      {m.warnings.length > 0 && (
        <div className="mt-2.5 pt-2 border-t border-dashed border-[#E2DFD7] dark:border-[#1E293B] space-y-1">
          {m.warnings.map((w, i) => (
            <div key={i} className="flex items-start gap-1.5 text-[11px] text-[#92400E] dark:text-[#FCD34D]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      <p className="text-[10px] font-mono text-[#64748B] dark:text-[#8B9BB0] mt-2.5">
        Algorithmic compatibility estimate — not an observed funding relationship or probability of success.
      </p>
    </div>
  );

  const renderDisciplineMix = (
    classification: DisciplineClassification,
    provenance?: string,
    profile?: AggregatedEntityProfile
  ) => {
    const prov = classification.provenance;
    const provLabel =
      provenance ||
      (prov === 'source-reported'
        ? 'Source-reported'
        : prov === 'provisional'
          ? 'Provisional (AI-inferred)'
          : prov === 'ai-inferred'
            ? 'AI-inferred'
            : prov === 'unclassified'
              ? 'Unclassified'
              : classification.basis === 'observed'
                ? 'Source-reported'
                : classification.basis === 'inferred'
                  ? 'AI-inferred'
                  : 'Unclassified');

    return (
      <div className="py-2.5 border-y border-[#E2DFD7] dark:border-[#1E293B] space-y-2">
        <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono">
          <span className="uppercase tracking-wider text-[#64748B] dark:text-[#8B9BB0]">
            Scientific Disciplines
          </span>
          <span
            className={
              prov === 'source-reported' || (!prov && classification.basis === 'observed')
                ? 'text-[#15803D] dark:text-[#4ADE80]'
                : prov === 'provisional' || prov === 'ai-inferred' || classification.basis === 'inferred'
                  ? 'text-[#B45309] dark:text-[#FCD34D]'
                  : 'text-[#64748B] dark:text-[#94A3B8]'
            }
          >
            {provLabel}
          </span>
        </div>
        <div className="flex h-2 w-full rounded-full overflow-hidden bg-[#E8E5DD] dark:bg-[#1E293B]">
          {classification.mix.map((m) => (
            <div
              key={m.id}
              style={{ width: `${Math.max(4, m.weight * 100)}%`, backgroundColor: m.color }}
              title={`${m.label}: ${Math.round(m.weight * 100)}%`}
            />
          ))}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#334155] dark:text-[#CBD5E1]">
          {classification.mix.map((m) => (
            <span key={m.id} className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: m.color }} />
              <span>{m.label}</span>
              <span className="font-mono text-[10px] text-[#64748B] dark:text-[#8B9BB0] tabular-nums">
                {Math.round(m.weight * 100)}%
              </span>
              {m.provenance && m.provenance !== 'source-reported' && m.provenance !== 'unclassified' && (
                <span className="font-mono text-[9px] text-[#FCD34D]">(inferred)</span>
              )}
            </span>
          ))}
        </div>
        {profile && (
          <div className="text-[10px] font-mono text-[#64748B] dark:text-[#8B9BB0] space-y-0.5 pt-0.5">
            <div>
              {profile.connectedProjectCount} linked projects · {profile.sourceReportedCount} source-reported ·{' '}
              {profile.inferredOrProvisionalCount} inferred · {profile.unclassifiedProjectCount} unclassified
            </div>
            <div>{profile.profileNote}</div>
          </div>
        )}
      </div>
    );
  };

  const renderActionRow = () => {
    if (!itemId) return null;
    const isSaved = currentStatus === 'saved';
    const isPrio = currentStatus === 'prioritized';
    return (
      <div className="flex flex-wrap items-center gap-2 pt-3">
        <button
          type="button"
          onClick={() => onSetStatus(itemId, isSaved ? null : 'saved')}
          className={`min-h-[44px] md:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
            isSaved
              ? 'bg-[#141C24] text-white border-[#141C24] dark:bg-[#E7ECF2] dark:text-[#0B1016] dark:border-[#E7ECF2]'
              : 'border-[#D5D1C7] dark:border-[#2A3648] text-[#141C24] dark:text-[#E7ECF2] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B]'
          }`}
        >
          <Bookmark className="w-3.5 h-3.5" />
          {isSaved ? 'Saved' : 'Save'}
        </button>
        <button
          type="button"
          onClick={() => onSetStatus(itemId, isPrio ? null : 'prioritized')}
          className={`min-h-[44px] md:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
            isPrio
              ? 'bg-[#14532D] text-white border-[#14532D] dark:bg-[#22C55E] dark:text-[#07190E] dark:border-[#22C55E]'
              : 'border-[#D5D1C7] dark:border-[#2A3648] text-[#141C24] dark:text-[#E7ECF2] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B]'
          }`}
        >
          <Star className="w-3.5 h-3.5" />
          {isPrio ? 'Prioritized' : 'Prioritize'}
        </button>
        <button
          type="button"
          onClick={() => {
            onSetStatus(itemId, 'dismissed');
            onClose();
          }}
          className="min-h-[44px] md:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-[#D5D1C7] dark:border-[#2A3648] text-[#64748B] dark:text-[#94A3B8] hover:text-[#B91C1C] dark:hover:text-[#F87171] hover:border-[#FCA5A5] whitespace-nowrap shrink-0"
        >
          <EyeOff className="w-3.5 h-3.5" />
          Dismiss
        </button>
        {['opportunity', 'project', 'scientist', 'funder', 'organization'].includes(entity.kind) && (
          <button
            type="button"
            onClick={() => onExploreEgo(entity)}
            className="min-h-[44px] md:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-[#D5D1C7] dark:border-[#2A3648] text-[#141C24] dark:text-[#E7ECF2] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0"
          >
            <GitFork className="w-3.5 h-3.5" />
            Locate in Universe
          </button>
        )}
      </div>
    );
  };

  return (
    <aside
      aria-label="Entity details"
      className="fixed inset-y-0 right-0 z-50 w-full sm:w-[440px] pt-safe bg-[#FAF9F5] dark:bg-[#0F151E] border-l border-[#E2DFD7] dark:border-[#1E293B] shadow-2xl flex flex-col"
    >
      <div className="flex items-center justify-between px-4 sm:px-5 py-2.5 sm:py-3.5 border-b border-[#E2DFD7] dark:border-[#1E293B]">
        <div className="text-[11px] font-mono uppercase tracking-wider text-[#64748B] dark:text-[#8B9BB0]">
          {entity.kind === 'funder_group'
            ? 'Funding Organization'
            : entity.kind === 'opportunity'
              ? 'Funding Opportunity'
              : entity.kind === 'edge'
                ? 'Relationship Details'
                : entity.kind === 'question'
                  ? 'Proposed Research Question'
                  : entity.kind === 'publication'
                    ? 'Scholarly Publication'
                    : entity.kind}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:p-1.5 -mr-2 md:mr-0 flex items-center justify-center rounded-lg md:rounded-md text-[#53606E] dark:text-[#94A3B8] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B]"
        >
          <X className="w-5 h-5 md:w-4 md:h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto commons-scroll px-4 sm:px-5 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-4">
        {entity.kind === 'opportunity' && (() => {
          const opp = entity.item;
          const url = safeHref(opp.url);
          const relatedFunder = opp.funders?.[0]?.name
            ? dataset.funderDirectory.find((f) => f.name.toLowerCase() === opp.funders![0].name.toLowerCase())
            : undefined;
          return (
            <>
              <div>
                <h2 className="font-serif text-xl font-medium leading-snug text-[#141C24] dark:text-[#F1F5F9]">
                  {opp.title}
                </h2>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#53606E] dark:text-[#94A3B8] mt-1.5">
                  <span>{opp.funders?.map((f) => f.name).join(', ') || opp.provider}</span>
                  <span>·</span>
                  <span>{opp.status?.replaceAll('_', ' ') || 'Status unverified'}</span>
                  <span>·</span>
                  <span>{opp.provider || 'Grants.gov'}</span>
                </div>
                {renderActionRow()}
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs pt-2">
                <div>
                  <div className="font-mono text-[10px] uppercase text-[#64748B] dark:text-[#8B9BB0]">Award ceiling</div>
                  <div className="font-mono text-sm font-medium tabular-nums mt-0.5">
                    {formatExactMoney(opp.max, opp.currency)}
                  </div>
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase text-[#64748B] dark:text-[#8B9BB0]">Award floor</div>
                  <div className="font-mono text-sm font-medium tabular-nums mt-0.5">
                    {formatExactMoney(opp.min, opp.currency)}
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="font-mono text-[10px] uppercase text-[#64748B] dark:text-[#8B9BB0]">Deadline</div>
                  <div className="font-mono text-sm font-medium tabular-nums mt-0.5">
                    {entity.deadline?.exactLabel || opp.deadline || opp.deadlineKind || 'Not reported'}
                  </div>
                </div>
              </div>

              {renderDisciplineMix(classifyDisciplines([], `${opp.title} ${opp.summary || ''}`, opp.id))}

              {entity.match && renderMatchPanel(entity.match)}

              {opp.eligibility && (
                <div>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-[#64748B] dark:text-[#8B9BB0] mb-1">
                    Source Eligibility Text
                  </h3>
                  <p className="text-[12.5px] leading-relaxed text-[#334155] dark:text-[#CBD5E1]">{opp.eligibility}</p>
                </div>
              )}

              {opp.summary && (
                <div>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-[#64748B] dark:text-[#8B9BB0] mb-1">
                    Program Summary (Excerpt)
                  </h3>
                  <p className="text-[12.5px] leading-relaxed text-[#334155] dark:text-[#CBD5E1]">{opp.summary}</p>
                </div>
              )}

              <div className="pt-2 border-t border-[#E2DFD7] dark:border-[#1E293B]">
                <label className="flex items-center gap-1.5 text-[11px] font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1.5">
                  <Calendar className="w-3.5 h-3.5" /> Local reminder date
                </label>
                <input
                  type="date"
                  value={currentReminder}
                  onChange={(e) => onSetReminder(opp.id, e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040] text-[#141C24] dark:text-[#E7ECF2]"
                />
                <div className="text-[10px] text-[#64748B] dark:text-[#8B9BB0] mt-1">
                  Stored locally in your browser (email reminders require future backend).
                </div>
              </div>

              {relatedFunder && (
                <button
                  type="button"
                  onClick={() => onSelectEntity({ kind: 'funder', item: relatedFunder })}
                  className="w-full flex items-center justify-between px-3 py-2.5 rounded-md border border-[#E2DFD7] dark:border-[#1E293B] text-left hover:bg-[#EFECE4] dark:hover:bg-[#161F2B] transition-colors"
                >
                  <div>
                    <div className="text-xs font-medium">{relatedFunder.name}</div>
                    <div className="text-[10.5px] font-mono text-[#64748B] dark:text-[#8B9BB0]">
                      {relatedFunder.opportunityIds.length} opportunities · {relatedFunder.loadedProjectIds.length} sample projects
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#64748B]" />
                </button>
              )}

              <div className="pt-3 border-t border-[#E2DFD7] dark:border-[#1E293B] text-[11px] text-[#64748B] dark:text-[#8B9BB0] space-y-1">
                <div>Snapshot retrieved: {dataset.snapshot} · Verify deadlines & eligibility with source.</div>
                {url && (
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#1D4ED8] dark:text-[#60A5FA] hover:underline font-medium"
                  >
                    Open source record <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </>
          );
        })()}

        {entity.kind === 'funder_group' && (
          <>
            <div>
              <h2 className="font-serif text-xl font-medium leading-snug">{entity.funderName}</h2>
              <div className="text-xs text-[#53606E] dark:text-[#94A3B8] mt-1 font-mono tabular-nums">
                {entity.opportunities.length} matching call{entity.opportunities.length === 1 ? '' : 's'}
                {entity.maxKnownAward ? ` · Up to ${formatExactMoney(entity.maxKnownAward, entity.awardCurrency)}` : ' · Award amount not reported'}
              </div>
              <div className="flex flex-wrap gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => onToggleExpandOrg(entity.funderName)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[#141C24] text-white dark:bg-[#E7ECF2] dark:text-[#0B1016] hover:opacity-90"
                >
                  {expandedOrgs.has(entity.funderName) ? 'Collapse calls on graph' : 'Expand calls on graph'}
                </button>
                {entity.funder && (
                  <button
                    type="button"
                    onClick={() => onExploreEgo({ kind: 'funder', item: entity.funder! })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-[#D5D1C7] dark:border-[#2A3648] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B]"
                  >
                    <GitFork className="w-3.5 h-3.5" /> Locate in Universe
                  </button>
                )}
              </div>
            </div>

            {renderMatchPanel(entity.bestMatch)}

            <div>
              <h3 className="text-xs font-mono uppercase tracking-wider text-[#64748B] dark:text-[#8B9BB0] mb-2">
                Constituent Opportunities
              </h3>
              <div className="divide-y divide-[#E2DFD7] dark:divide-[#1E293B]">
                {entity.opportunities.map(({ opp, match, deadline }) => (
                  <button
                    key={opp.id}
                    type="button"
                    onClick={() => onSelectEntity({ kind: 'opportunity', item: opp, match, deadline })}
                    className="w-full py-2.5 text-left hover:bg-[#EFECE4]/70 dark:hover:bg-[#161F2B] px-1.5 -mx-1.5 rounded transition-colors"
                  >
                    <div className="text-[12.5px] font-medium leading-snug">{opp.title}</div>
                    <div className="flex items-center gap-x-2 text-[10.5px] font-mono tabular-nums text-[#64748B] dark:text-[#8B9BB0] mt-1">
                      <span style={{ color: interpolateCompatibilityColor(match.score, isDark) }}>
                        {match.score !== null ? `${match.score}` : '—'}
                      </span>
                      <span>·</span>
                      <span>{deadline.shortLabel}</span>
                      <span>·</span>
                      <span>{opp.max ? formatExactMoney(opp.max, opp.currency) : 'Amt N/A'}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {entity.kind === 'project' && (() => {
          const p = entity.item;
          const url = safeHref(p.url);
          return (
            <>
              <div>
                <h2 className="font-serif text-xl font-medium leading-snug">{p.title}</h2>
                <div className="flex flex-wrap gap-x-2 text-xs text-[#53606E] dark:text-[#94A3B8] mt-1.5">
                  <span>{p.discipline || 'Unclassified'}</span>
                  <span>·</span>
                  <span>{p.status?.replaceAll('_', ' ') || 'Unknown status'}</span>
                  <span>·</span>
                  <span>{p.provider || 'Source'}</span>
                </div>
                {renderActionRow()}
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                <div>
                  <div className="font-mono text-[10px] uppercase text-[#64748B] dark:text-[#8B9BB0]">Recorded amount</div>
                  <div className="font-mono text-sm font-medium tabular-nums mt-0.5">
                    {formatExactMoney(p.amount, p.currency)}
                  </div>
                  {p.measure && <div className="text-[10px] text-[#94A3B8]">{p.measure.replaceAll("_", " ")}</div>}
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase text-[#64748B] dark:text-[#8B9BB0]">Year / Period</div>
                  <div className="font-mono text-sm font-medium tabular-nums mt-0.5">
                    {p.start ? p.start.slice(0, 10) : p.year || 'Unknown'}
                    {p.end ? ` → ${p.end.slice(0, 10)}` : ''}
                  </div>
                </div>
              </div>

              {p.sourceCategory && <div className="text-xs text-[#94A3B8]">Source study section / call code: {p.sourceCategory} (not a discipline)</div>}
              {p.phase2b && (
                <div className="rounded-md border border-[#33465E] px-3 py-2 space-y-1 text-xs">
                  <div className="font-medium">ASEH {p.phase2b.engine === 'phase2g' ? 'Phase 2G' : p.phase2b.engine === 'phase2d' ? 'Phase 2D' : p.phase2b.engine === 'phase2c' ? 'Phase 2C' : 'Phase 2B'}: {p.phase2b.domain}</div>
                  {p.phase2b.subdiscipline && <div>{p.phase2b.subdiscipline}{p.phase2b.subdisciplineTentative ? ' (candidate)' : ''}</div>}
                  <div className="text-[#A9B9CD]">{projectDisciplineBasis(p)}{p.phase2b.confidence !== null ? ` · ${(p.phase2b.confidence * 100).toFixed(1)}% mapped-label score` : ''}</div>
                  {p.phase2b.basis === 'transfer' && <div className="text-[#FCD34D]">Provider-specific validation unavailable; provisional.</div>}
                  {p.phase2b.basis === 'tentative' && p.phase2b.engine !== 'phase2g' && <div className="text-[#FCD34D]">Below conservative acceptance; tentative.</div>}
                  {p.phase2b.evidence?.kind === 'provider_taxonomy' && <div className="text-[#A9B9CD]">CORDIS EuroSciVoc taxonomy: may be text-mined, not an expert-verified discipline. Provider validation flag: {p.phase2b.evidence.providerValidationFlag} (scope unspecified).{p.phase2b.evidence.primaryTie ? ' Multiple primary tags tied; display primary chosen deterministically.' : ''}</div>}
                  {p.phase2b.evidence?.kind === 'provisional_evidence' && <div className="text-[#FCD34D]">Evidence-supported model candidate, Exploratory only. No calibrated probability or independent expert validation.</div>}
                  {p.phase2b.engine === 'phase2g' && !!p.phase2b.secondaryDomains?.length && <div className="text-[#A9B9CD]">Additional domains: {p.phase2b.secondaryDomains.map(d=>d.domain+' ('+(d.provenance==='provisional'?'provisional':'provider taxonomy')+')').join(', ')}. Equal display shares, not funding allocation or confidence.</div>}
                  {p.phase2b.subdisciplineConfidence !== null && <div className="text-[#A9B9CD]">Subdiscipline score: {(p.phase2b.subdisciplineConfidence * 100).toFixed(1)}%</div>}
                  <div className="text-[#94A3B8]">Original provider label: {p.sourceCategory || p.discipline || 'Not reported'}</div>
                </div>
              )}
              {renderDisciplineMix(
                projectClassificationById?.get(p.id) || classifyProjectDiscipline(p),
                projectDisciplineBasis(p, projectClassificationById?.get(p.id))
              )}

              {entity.match && renderMatchPanel(entity.match)}

              {p.summary && (
                <div>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-[#64748B] dark:text-[#8B9BB0] mb-1">
                    Project Description (Excerpt)
                  </h3>
                  <p className="text-[12.5px] leading-relaxed text-[#334155] dark:text-[#CBD5E1]">{p.summary}</p>
                </div>
              )}

              {(p.funders?.length || 0) > 0 && (
                <div>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-[#64748B] dark:text-[#8B9BB0] mb-1.5">
                    Funders / administering agencies
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {p.funders!.map((f, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          const found = dataset.funderDirectory.find((x) => x.name.toLowerCase() === f.name.toLowerCase());
                          if (found) onSelectEntity({ kind: 'funder', item: found });
                        }}
                        className="text-xs underline decoration-[#D5D1C7] dark:decoration-[#334155] underline-offset-4 hover:text-[#1D4ED8] dark:hover:text-[#60A5FA]"
                      >
                        {f.name}{f.relation ? ` (${f.relation.replaceAll("_", " ")})` : ""}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {(p.people?.length || 0) > 0 && (
                <div>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-[#64748B] dark:text-[#8B9BB0] mb-1.5">
                    Source-Linked Researchers
                  </h3>
                  <div className="space-y-1">
                    {p.people!.map((person, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          const found = person.id ? dataset.scientistById.get(person.id) : undefined;
                          if (found) onSelectEntity({ kind: 'scientist', item: found });
                        }}
                        className="block text-left text-xs underline decoration-[#D5D1C7] dark:decoration-[#334155] underline-offset-4 hover:text-[#1D4ED8] dark:hover:text-[#60A5FA]"
                      >
                        {person.name}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-[#64748B] dark:text-[#8B9BB0] mt-1">
                    Public grant record — does not imply availability or active request for funding.
                  </p>
                </div>
              )}

              {(p.orgs?.length || 0) > 0 && (
                <div>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-[#64748B] dark:text-[#8B9BB0] mb-1">
                    Institutions
                  </h3>
                  <div className="space-y-1">
                    {p.orgs!.map((o, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          const found = o.id ? dataset.organizationById.get(o.id) : undefined;
                          if (found) onSelectEntity({ kind: 'organization', item: found });
                        }}
                        className="block text-left text-xs underline decoration-[#D5D1C7] dark:decoration-[#334155] underline-offset-4 hover:text-[#1D4ED8] dark:hover:text-[#60A5FA]"
                      >
                        {o.name}{o.relation ? ` (${o.relation.replaceAll("_", " ")})` : ""}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {url && (
                <div className="pt-3 border-t border-[#E2DFD7] dark:border-[#1E293B]">
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] dark:text-[#60A5FA] hover:underline"
                  >
                    Open source record <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </>
          );
        })()}

        {entity.kind === 'scientist' && (() => {
          const s = entity.item;
          const url = safeHref(s.url);
          return (
            <>
              <div>
                <h2 className="font-serif text-xl font-medium">{s.name}</h2>
                <div className="text-xs text-[#53606E] dark:text-[#94A3B8] mt-1">
                  Public source-linked identity ({s.provider || 'ASEH'}) · {s.projectIds.length} sample grant{s.projectIds.length === 1 ? '' : 's'}
                </div>
                {renderActionRow()}
              </div>
              <div className="text-[11px] text-[#92400E] dark:text-[#FCD34D] flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>Derived from public grant records, not a registered platform account. Identity is source-specific.</span>
              </div>
              {(() => {
                const prof = entityProfileById?.get(s.id);
                return renderDisciplineMix(
                  prof?.classification || classifyDisciplines([...s.disciplines, ...s.topics], s.name, s.id),
                  undefined,
                  prof
                );
              })()}
              {entity.match && renderMatchPanel(entity.match)}
              {s.orgs.length > 0 && (
                <div>
                  <h3 className="text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1">Affiliations</h3>
                  <div className="text-xs text-[#334155] dark:text-[#CBD5E1]">{s.orgs.join(' · ')}</div>
                </div>
              )}
              {s.topics.length > 0 && (
                <div>
                  <h3 className="text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1">Observed Topics</h3>
                  <div className="text-xs text-[#334155] dark:text-[#CBD5E1]">{s.topics.join(' · ')}</div>
                </div>
              )}
              <div>
                <h3 className="text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1.5">Linked Projects</h3>
                <div className="divide-y divide-[#E2DFD7] dark:divide-[#1E293B]">
                  {s.projectIds.slice(0, 10).map((pid) => {
                    const p = dataset.projectById.get(pid);
                    if (!p) return null;
                    return (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => onSelectEntity({ kind: 'project', item: p })}
                        className="w-full py-2 text-left text-xs hover:text-[#1D4ED8] dark:hover:text-[#60A5FA]"
                      >
                        <div className="font-medium leading-snug">{p.title}</div>
                        <div className="font-mono text-[10px] text-[#64748B] dark:text-[#8B9BB0] mt-0.5">
                          {p.year || 'n.d.'} · {formatExactMoney(p.amount, p.currency)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
              {url && (
                <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-[#1D4ED8] dark:text-[#60A5FA] hover:underline">
                  Source record <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </>
          );
        })()}

        {entity.kind === 'funder' && (() => {
          const f = entity.item;
          return (
            <>
              <div>
                <h2 className="font-serif text-xl font-medium">{f.name}</h2>
                <div className="text-xs font-mono text-[#53606E] dark:text-[#94A3B8] mt-1 tabular-nums">
                  {f.opportunityIds.length} opportunities · {f.loadedProjectIds.length} sample grants
                  {f.snapshotProjectCount ? ` (${f.snapshotProjectCount.toLocaleString('en-US')} full snapshot)` : ''}
                </div>
                {renderActionRow()}
              </div>
              {(() => {
                const prof = entityProfileById?.get(f.id);
                return renderDisciplineMix(
                  prof?.classification || classifyDisciplines([...f.disciplines, ...f.topics.slice(0, 6)], f.name, f.id),
                  undefined,
                  prof
                );
              })()}
              {entity.match && renderMatchPanel(entity.match)}
              {f.disciplines.length > 0 && (
                <div>
                  <h3 className="text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1">Observed Disciplines</h3>
                  <div className="text-xs text-[#334155] dark:text-[#CBD5E1]">{f.disciplines.slice(0, 12).join(' · ')}</div>
                </div>
              )}
              {f.opportunityIds.length > 0 && (
                <div>
                  <h3 className="text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1.5">Opportunities</h3>
                  <div className="divide-y divide-[#E2DFD7] dark:divide-[#1E293B]">
                    {f.opportunityIds.slice(0, 8).map((oid) => {
                      const o = dataset.opportunityById.get(oid);
                      if (!o) return null;
                      return (
                        <button
                          key={oid}
                          type="button"
                          onClick={() => onSelectEntity({ kind: 'opportunity', item: o })}
                          className="w-full py-2 text-left text-xs hover:text-[#1D4ED8] dark:hover:text-[#60A5FA]"
                        >
                          {o.title}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          );
        })()}

        {entity.kind === 'organization' && (() => {
          const o = entity.item;
          const url = safeHref(o.url);
          return (
            <>
              <div>
                <h2 className="font-serif text-xl font-medium">{o.name}</h2>
                <div className="text-xs font-mono text-[#53606E] dark:text-[#94A3B8] mt-1 tabular-nums">
                  {o.projectIds.length} sample grants · {o.scientistIds.length} linked researchers
                </div>
                {renderActionRow()}
              </div>
              {(() => {
                const prof = entityProfileById?.get(o.id);
                return renderDisciplineMix(
                  prof?.classification || classifyDisciplines(o.disciplines, o.name, o.id),
                  undefined,
                  prof
                );
              })()}
              {o.disciplines.length > 0 && (
                <div>
                  <h3 className="text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1">Disciplines</h3>
                  <div className="text-xs text-[#334155] dark:text-[#CBD5E1]">{o.disciplines.join(' · ')}</div>
                </div>
              )}
              {o.funders.length > 0 && (
                <div>
                  <h3 className="text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1">Observed Funders</h3>
                  <div className="text-xs text-[#334155] dark:text-[#CBD5E1]">{o.funders.join(' · ')}</div>
                </div>
              )}
              {url && (
                <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-[#1D4ED8] dark:text-[#60A5FA] hover:underline">
                  Source record <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </>
          );
        })()}

        {entity.kind === 'question' && (
          <>
            <div>
              <h2 className="font-serif text-xl font-medium">{entity.item.title}</h2>
              <div className="text-xs text-[#92400E] dark:text-[#FCD34D] mt-1">
                Local browser proposal · Created {entity.item.createdAt}
              </div>
              {renderActionRow()}
            </div>
            <p className="text-[12.5px] leading-relaxed text-[#334155] dark:text-[#CBD5E1]">{entity.item.description}</p>
            {entity.match && renderMatchPanel(entity.match)}
            <div className="text-xs font-mono text-[#53606E] dark:text-[#94A3B8]">
              Keywords: {entity.item.keywords.join(', ')}
            </div>
          </>
        )}

        {entity.kind === 'publication' && (
          <>
            <div>
              <h2 className="font-serif text-xl font-medium leading-snug">{entity.item.title}</h2>
              <div className="text-xs text-[#53606E] dark:text-[#94A3B8] mt-1">
                {entity.item.authors.join(', ')} · {entity.item.year || 'n.d.'} · {entity.item.source}
              </div>
            </div>
            <div className="text-xs font-mono tabular-nums text-[#475569] dark:text-[#94A3B8]">
              Venue: {entity.item.venue || 'Not reported'} · Cited by: {entity.item.citedBy?.toLocaleString('en-US') ?? '—'}
            </div>
            {entity.item.url && safeHref(entity.item.url) && (
              <a
                href={safeHref(entity.item.url)!}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] dark:text-[#60A5FA] hover:underline"
              >
                Open publication <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </>
        )}

        {entity.kind === 'edge' && (
          <>
            <div>
              <h2 className="font-serif text-xl font-medium">{entity.label}</h2>
              <div className="text-xs font-mono text-[#64748B] dark:text-[#8B9BB0] mt-1">
                Relationship type: {entity.relationType}
                {entity.amountLabel ? ` · ${entity.amountLabel}` : ''}
              </div>
            </div>
            {entity.deadline && (
              <div className="text-xs font-mono tabular-nums text-[#334155] dark:text-[#CBD5E1]">
                Deadline: {entity.deadline.exactLabel}
              </div>
            )}
            {entity.match && renderMatchPanel(entity.match)}
            <ul className="space-y-1.5 text-[12.5px] text-[#334155] dark:text-[#CBD5E1]">
              {entity.notes.map((n, i) => (
                <li key={i}>· {n}</li>
              ))}
            </ul>
            {entity.sourceEntity && (
              <button
                type="button"
                onClick={() => onSelectEntity(entity.sourceEntity!)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[#141C24] text-white dark:bg-[#E7ECF2] dark:text-[#0B1016]"
              >
                Inspect connected entity <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </>
        )}
      </div>
    </aside>
  );
};

