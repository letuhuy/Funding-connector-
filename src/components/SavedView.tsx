import React, { useState } from 'react';
import { Download, Plus, RotateCcw, Search, Trash2, ExternalLink } from 'lucide-react';
import type {
  AsehDataset,
  ItemActionStatus,
  SavedState,
  ScientificQuestion,
  SelectedEntity,
} from '../types/commons';
import { computeDeadlineInfo, formatMoney } from '../data/matchingEngine';

interface SavedViewProps {
  dataset: AsehDataset;
  savedState: SavedState;
  savedSearches: string[];
  localQuestions: ScientificQuestion[];
  onSetStatus: (id: string, status: ItemActionStatus | null) => void;
  onRunSavedSearch: (query: string) => void;
  onDeleteSavedSearch: (query: string) => void;
  onAddQuestion: (q: ScientificQuestion) => void;
  onDeleteQuestion: (id: string) => void;
  onSelectEntity: (ent: SelectedEntity) => void;
}

export const SavedView: React.FC<SavedViewProps> = ({
  dataset,
  savedState,
  savedSearches,
  localQuestions,
  onSetStatus,
  onRunSavedSearch,
  onDeleteSavedSearch,
  onAddQuestion,
  onDeleteQuestion,
  onSelectEntity,
}) => {
  const [subTab, setSubTab] = useState<'saved' | 'searches' | 'questions' | 'sources'>('saved');
  const [qTitle, setQTitle] = useState('');
  const [qDesc, setQDesc] = useState('');
  const [qKeywords, setQKeywords] = useState('');
  const [qBudget, setQBudget] = useState('');

  const resolveEntry = (id: string) => {
    const opp = dataset.opportunityById.get(id);
    if (opp) {
      return {
        kind: 'opportunity' as const,
        title: opp.title,
        sub: `${opp.funders?.[0]?.name || opp.provider} · ${computeDeadlineInfo(opp.deadline, opp.deadlineKind, opp.status).shortLabel} · ${opp.max ? formatMoney(opp.max, opp.currency) : 'Amt N/A'}`,
        entity: { kind: 'opportunity' as const, item: opp },
      };
    }
    const proj = dataset.projectById.get(id);
    if (proj) {
      return {
        kind: 'project' as const,
        title: proj.title,
        sub: `${proj.discipline || 'Project'} · ${proj.year || 'n.d.'} · ${proj.amount ? formatMoney(proj.amount, proj.currency) : 'Amt N/A'}`,
        entity: { kind: 'project' as const, item: proj },
      };
    }
    const sci = dataset.scientistById.get(id);
    if (sci) {
      return {
        kind: 'scientist' as const,
        title: sci.name,
        sub: `Public researcher · ${sci.projectIds.length} grants`,
        entity: { kind: 'scientist' as const, item: sci },
      };
    }
    const fund = dataset.funderById.get(id);
    if (fund) {
      return {
        kind: 'funder' as const,
        title: fund.name,
        sub: `Funder · ${fund.opportunityIds.length} calls`,
        entity: { kind: 'funder' as const, item: fund },
      };
    }
    const org = dataset.organizationById.get(id);
    if (org) {
      return {
        kind: 'organization' as const,
        title: org.name,
        sub: `Organization · ${org.projectIds.length} grants`,
        entity: { kind: 'organization' as const, item: org },
      };
    }
    const q = localQuestions.find((x) => x.id === id);
    if (q) {
      return {
        kind: 'question' as const,
        title: q.title,
        sub: 'Local research question',
        entity: { kind: 'question' as const, item: q },
      };
    }
    return null;
  };

  const entries = Object.entries(savedState.statuses)
    .map(([id, status]) => ({ id, status, info: resolveEntry(id) }))
    .filter((x) => x.info !== null);

  const prioritized = entries.filter((x) => x.status === 'prioritized');
  const saved = entries.filter((x) => x.status === 'saved');

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      snapshot: dataset.snapshot,
      savedState,
      savedSearches,
      localQuestions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `analogue-commons-saved-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const handleCreateQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!qTitle.trim()) return;
    onAddQuestion({
      id: `local:q:${Date.now()}`,
      title: qTitle.trim(),
      description: qDesc.trim() || 'Proposed research question stored locally in this browser.',
      disciplines: [],
      keywords: qKeywords.split(',').map((s) => s.trim()).filter(Boolean),
      estimatedBudget: qBudget ? Number(qBudget) : null,
      currency: 'USD',
      targetDeadline: null,
      createdAt: new Date().toISOString().slice(0, 10),
      origin: 'local_proposal',
      kind: 'question',
    });
    setQTitle('');
    setQDesc('');
    setQKeywords('');
    setQBudget('');
  };

  return (
    <div className="max-w-[1040px] mx-auto px-4 sm:px-6 py-6 space-y-6 text-[#E7ECF2]">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-medium tracking-tight text-[#F5EFE0]">
            Saved Entities & Searches
          </h1>
          <p className="text-xs font-mono text-[#8EA2BF] mt-1">
            Stored exclusively on your device in browser local storage.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportJson}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#29384F] bg-[#0B1220] hover:bg-[#142034] text-[#E2E8F0] shrink-0"
        >
          <Download className="w-3.5 h-3.5" /> Export JSON
        </button>
      </div>

      <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B1220] border border-[#1E2B3E] w-fit overflow-x-auto max-w-full">
        {(
          [
            ['saved', `Entities (${prioritized.length + saved.length})`],
            ['searches', `Searches (${savedSearches.length})`],
            ['questions', `Questions (${localQuestions.length})`],
            ['sources', 'Sources'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
              subTab === id
                ? 'bg-[#172842] text-white'
                : 'text-[#8EA2BF] hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'saved' && (
        <div className="space-y-6">
          {[
            { heading: 'Prioritized', items: prioritized, empty: 'No prioritized entities yet.' },
            { heading: 'Saved', items: saved, empty: 'No saved entities yet. Click any node in the Scientific Universe to save it.' },
          ].map((sec) => (
            <section key={sec.heading}>
              <h2 className="font-mono text-[11px] uppercase tracking-wider text-[#7A8EA8] mb-2">
                {sec.heading} · {sec.items.length}
              </h2>
              {sec.items.length === 0 ? (
                <p className="text-xs text-[#6E829E] py-3 border-y border-[#1B2639]">{sec.empty}</p>
              ) : (
                <div className="divide-y divide-[#1B2639] border-y border-[#1B2639]">
                  {sec.items.map((e) => (
                    <div key={e.id} className="py-3 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onSelectEntity(e.info!.entity)}
                        className="text-left flex-1 min-w-0"
                      >
                        <div className="text-sm font-medium text-[#F1F5F9] truncate">{e.info!.title}</div>
                        <div className="text-[11px] font-mono text-[#7E96B8] mt-0.5 tabular-nums">
                          {e.info!.sub}
                          {savedState.reminders[e.id] ? ` · Reminder: ${savedState.reminders[e.id]}` : ''}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetStatus(e.id, null)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-[#243248] hover:bg-[#142034] shrink-0 text-[#CBD5E1]"
                      >
                        <RotateCcw className="w-3 h-3" /> Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      {subTab === 'searches' && (
        <div className="space-y-2">
          {savedSearches.length === 0 ? (
            <p className="text-xs text-[#6E829E] py-4 border-y border-[#1B2639]">
              No saved searches yet. Run any natural language query in the Scientific Universe and click Save.
            </p>
          ) : (
            <div className="divide-y divide-[#1B2639] border-y border-[#1B2639]">
              {savedSearches.map((query) => (
                <div key={query} className="py-3 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onRunSavedSearch(query)}
                    className="flex-1 text-left flex items-center gap-2.5 min-w-0 group"
                  >
                    <Search className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                    <span className="text-sm text-[#E2E8F0] group-hover:text-white truncate">{query}</span>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRunSavedSearch(query)}
                      className="px-2.5 py-1 text-xs rounded bg-[#10B981] text-[#042318] font-medium"
                    >
                      Open in Universe
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSavedSearch(query)}
                      aria-label="Delete saved search"
                      className="p-1.5 rounded text-[#7A8EA8] hover:text-[#F87171]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'questions' && (
        <div className="space-y-6">
          <form onSubmit={handleCreateQuestion} className="p-4 rounded-lg border border-[#1E2B3E] bg-[#0B1220] space-y-3">
            <h2 className="font-serif text-lg font-medium text-[#F5EFE0]">Add a local research question</h2>
            <input
              value={qTitle}
              onChange={(e) => setQTitle(e.target.value)}
              placeholder="Question title…"
              required
              className="w-full px-3 py-2 text-sm rounded-md bg-[#060A13] border border-[#243248] text-white"
            />
            <textarea
              rows={2}
              value={qDesc}
              onChange={(e) => setQDesc(e.target.value)}
              placeholder="Brief hypothesis or motivation…"
              className="w-full px-3 py-2 text-xs rounded-md bg-[#060A13] border border-[#243248] text-white"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                value={qKeywords}
                onChange={(e) => setQKeywords(e.target.value)}
                placeholder="Keywords (comma-separated)"
                className="px-3 py-2 text-xs rounded-md bg-[#060A13] border border-[#243248] text-white"
              />
              <input
                type="number"
                value={qBudget}
                onChange={(e) => setQBudget(e.target.value)}
                placeholder="Estimated budget (USD)"
                className="px-3 py-2 text-xs font-mono rounded-md bg-[#060A13] border border-[#243248] text-white"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-md bg-[#E7ECF2] text-[#060A13]"
            >
              <Plus className="w-3.5 h-3.5" /> Add question
            </button>
          </form>

          <div className="divide-y divide-[#1B2639] border-y border-[#1B2639]">
            {localQuestions.map((q) => (
              <div key={q.id} className="py-3 flex items-start justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-[#F1F5F9]">{q.title}</div>
                  <p className="text-xs text-[#8EA2BF] mt-0.5">{q.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteQuestion(q.id)}
                  aria-label="Delete question"
                  className="p-1.5 text-[#7A8EA8] hover:text-[#F87171]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'sources' && (
        <div className="space-y-4">
          <div className="font-mono text-xs tabular-nums divide-y divide-[#1B2639] border-y border-[#1B2639]">
            {[
              ['Snapshot date', dataset.snapshot],
              ['Projects', `${dataset.stats.projects.toLocaleString('en-US')} baseline snapshot · ${dataset.projects.length.toLocaleString('en-US')} loaded`],
              ...(dataset.expansion ? [
                ['International expansion (partial)', `${dataset.expansion.counts.project.toLocaleString('en-US')} NIH + CORDIS records`],
                ['Expansion retrieval', dataset.expansion.retrievedAt.slice(0,10)],
                ['Failed sources', 'NSF 2023–2025; no new calls or researchers'],
              ] : []),
              ['Scientists', `${dataset.stats.scientist.toLocaleString('en-US')} snapshot · ${dataset.scientists.length.toLocaleString('en-US')} loaded`],
              ['Opportunities', `${dataset.stats.opportunities.toLocaleString('en-US')} loaded`],
              ['Organizations', `${dataset.stats.organization.toLocaleString('en-US')} snapshot · ${dataset.organizations.length.toLocaleString('en-US')} loaded`],
              ['Funders', `${dataset.funderDirectory.length} indexed`],
            ].map(([k, v]) => (
              <div key={k} className="py-2 flex justify-between gap-4">
                <span className="text-[#7A8EA8]">{k}</span>
                <span className="text-[#E2E8F0]">{v}</span>
              </div>
            ))}
          </div>
          <div className="divide-y divide-[#1B2639] border-y border-[#1B2639] text-xs">
            {dataset.sources.map((s, i) => (
              <div key={`${s.provider}-${i}`} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <span className="font-medium text-[#E2E8F0]">{s.provider}</span>
                  <span className="text-[#7A8EA8]"> · {s.license || 'Consult provider terms'}</span>
                </div>
                {(s.terms || s.url) && /^https?:\/\//i.test(s.terms || s.url || '') && (
                  <a
                    href={s.terms || s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#60A5FA] hover:underline font-mono text-[11px]"
                  >
                    Terms <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
