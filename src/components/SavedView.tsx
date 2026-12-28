import React, { useState } from 'react';
import { Download, Plus, RotateCcw, Trash2, ExternalLink } from 'lucide-react';
import type {
  AsehDataset,
  FunderProfile,
  ItemActionStatus,
  SavedState,
  ScientistProfile,
  ScientificQuestion,
  SelectedEntity,
} from '../types/commons';
import { computeDeadlineInfo, formatMoney } from '../data/matchingEngine';

interface SavedViewProps {
  dataset: AsehDataset;
  savedState: SavedState;
  scientistProfile: ScientistProfile;
  funderProfile: FunderProfile;
  localQuestions: ScientificQuestion[];
  onSetStatus: (id: string, status: ItemActionStatus | null) => void;
  onAddQuestion: (q: ScientificQuestion) => void;
  onDeleteQuestion: (id: string) => void;
  onSelectEntity: (ent: SelectedEntity) => void;
}

export const SavedView: React.FC<SavedViewProps> = ({
  dataset,
  savedState,
  scientistProfile,
  funderProfile,
  localQuestions,
  onSetStatus,
  onAddQuestion,
  onDeleteQuestion,
  onSelectEntity,
}) => {
  const [subTab, setSubTab] = useState<'saved' | 'questions' | 'sources'>('saved');
  const [qTitle, setQTitle] = useState('');
  const [qDesc, setQDesc] = useState('');
  const [qKeywords, setQKeywords] = useState('');
  const [qBudget, setQBudget] = useState('');

  const resolveEntry = (id: string) => {
    const opp = dataset.opportunityById.get(id);
    if (opp) return { kind: 'opportunity' as const, title: opp.title, sub: `${opp.funders?.[0]?.name || opp.provider} · ${computeDeadlineInfo(opp.deadline, opp.deadlineKind, opp.status).shortLabel} · ${opp.max ? formatMoney(opp.max, opp.currency) : 'Amt N/A'}`, entity: { kind: 'opportunity' as const, item: opp } };
    const proj = dataset.projectById.get(id);
    if (proj) return { kind: 'project' as const, title: proj.title, sub: `${proj.discipline || 'Project'} · ${proj.year || 'n.d.'} · ${proj.amount ? formatMoney(proj.amount, proj.currency) : 'Amt N/A'}`, entity: { kind: 'project' as const, item: proj } };
    const sci = dataset.scientistById.get(id);
    if (sci) return { kind: 'scientist' as const, title: sci.name, sub: `Public researcher · ${sci.projectIds.length} grants`, entity: { kind: 'scientist' as const, item: sci } };
    const fund = dataset.funderById.get(id);
    if (fund) return { kind: 'funder' as const, title: fund.name, sub: `Funder · ${fund.opportunityIds.length} calls`, entity: { kind: 'funder' as const, item: fund } };
    const org = dataset.organizationById.get(id);
    if (org) return { kind: 'organization' as const, title: org.name, sub: `Institution · ${org.projectIds.length} grants`, entity: { kind: 'organization' as const, item: org } };
    const q = localQuestions.find((x) => x.id === id);
    if (q) return { kind: 'question' as const, title: q.title, sub: 'Local research question', entity: { kind: 'question' as const, item: q } };
    return null;
  };

  const entries = Object.entries(savedState.statuses)
    .map(([id, status]) => ({ id, status, info: resolveEntry(id) }))
    .filter((x) => x.info !== null);

  const prioritized = entries.filter((x) => x.status === 'prioritized');
  const saved = entries.filter((x) => x.status === 'saved');
  const dismissed = entries.filter((x) => x.status === 'dismissed');

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      snapshot: dataset.snapshot,
      scientistProfile,
      funderProfile,
      savedState,
      localQuestions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `analogue-commons-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const handleExportCsv = () => {
    const rows = [['Status', 'Type', 'Title', 'Details', 'Reminder']];
    for (const e of [...prioritized, ...saved]) {
      rows.push([
        e.status,
        e.info!.kind,
        `"${e.info!.title.replace(/"/g, '""')}"`,
        `"${e.info!.sub.replace(/"/g, '""')}"`,
        savedState.reminders[e.id] || '',
      ]);
    }
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `analogue-shortlist-${new Date().toISOString().slice(0, 10)}.csv`;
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
      disciplines: scientistProfile.disciplines.slice(0, 3),
      keywords: qKeywords.split(',').map((s) => s.trim()).filter(Boolean),
      estimatedBudget: qBudget ? Number(qBudget) : null,
      currency: scientistProfile.desiredCurrency,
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
    <div className="max-w-[1100px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-medium tracking-tight">Saved Items & Data</h1>
          <p className="text-sm text-[#53606E] dark:text-[#94A3B8] mt-1">
            All saved opportunities, priorities, reminders, and proposed questions live exclusively in your browser storage.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#D5D1C7] dark:border-[#243040] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B]"
          >
            <Download className="w-3.5 h-3.5" /> CSV shortlist
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#141C24] text-white dark:bg-[#E7ECF2] dark:text-[#0B1016]"
          >
            <Download className="w-3.5 h-3.5" /> Export JSON
          </button>
        </div>
      </div>

      <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EAE7DF] dark:bg-[#141C26] w-fit">
        {(
          [
            ['saved', `Shortlist (${prioritized.length + saved.length})`],
            ['questions', `My Questions (${localQuestions.length})`],
            ['sources', 'Sources & Roadmap'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
              subTab === id
                ? 'bg-white dark:bg-[#223044] text-[#141C24] dark:text-[#F1F5F9] shadow-sm'
                : 'text-[#53606E] dark:text-[#94A3B8] hover:text-[#141C24] dark:hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'saved' && (
        <div className="space-y-6">
          {[
            { heading: 'Prioritized', items: prioritized, empty: 'No prioritized items yet. Click any node in My Network and choose Prioritize.' },
            { heading: 'Saved', items: saved, empty: 'No saved items yet. Bookmark opportunities, projects, or researchers to build your shortlist.' },
            { heading: 'Dismissed', items: dismissed, empty: 'No dismissed records.' },
          ].map((sec) => (
            <section key={sec.heading}>
              <h2 className="font-mono text-xs uppercase tracking-wider text-[#64748B] dark:text-[#8B9BB0] mb-2">
                {sec.heading} · {sec.items.length}
              </h2>
              {sec.items.length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-[#8B9BB0] py-3 border-y border-[#E2DFD7] dark:border-[#1E293B]">
                  {sec.empty}
                </p>
              ) : (
                <div className="divide-y divide-[#E2DFD7] dark:divide-[#1E293B] border-y border-[#E2DFD7] dark:border-[#1E293B]">
                  {sec.items.map((e) => (
                    <div key={e.id} className="py-3 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onSelectEntity(e.info!.entity)}
                        className="text-left flex-1 min-w-0"
                      >
                        <div className="text-sm font-medium truncate">{e.info!.title}</div>
                        <div className="text-[11px] font-mono text-[#64748B] dark:text-[#8B9BB0] mt-0.5 tabular-nums">
                          {e.info!.sub}
                          {savedState.reminders[e.id] ? ` · Reminder: ${savedState.reminders[e.id]}` : ''}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetStatus(e.id, null)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-[#D5D1C7] dark:border-[#243040] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B] shrink-0"
                      >
                        <RotateCcw className="w-3 h-3" /> Clear
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      {subTab === 'questions' && (
        <div className="space-y-6">
          <form onSubmit={handleCreateQuestion} className="p-5 rounded-lg border border-[#E2DFD7] dark:border-[#1E293B] bg-white dark:bg-[#121923] space-y-3">
            <h2 className="font-serif text-lg font-medium">Propose a scientific question (local browser entry)</h2>
            <p className="text-xs text-[#64748B] dark:text-[#8B9BB0]">
              Enable the Questions layer on My Network to visualize your proposed questions alongside real ASEH records.
            </p>
            <input
              value={qTitle}
              onChange={(e) => setQTitle(e.target.value)}
              placeholder="Question title…"
              required
              className="w-full px-3 py-2 text-sm rounded-md bg-[#FAF9F5] dark:bg-[#0D131C] border border-[#D5D1C7] dark:border-[#243040]"
            />
            <textarea
              rows={2}
              value={qDesc}
              onChange={(e) => setQDesc(e.target.value)}
              placeholder="Brief hypothesis, societal motivation, or experimental approach…"
              className="w-full px-3 py-2 text-xs rounded-md bg-[#FAF9F5] dark:bg-[#0D131C] border border-[#D5D1C7] dark:border-[#243040]"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                value={qKeywords}
                onChange={(e) => setQKeywords(e.target.value)}
                placeholder="Keywords (comma-separated)"
                className="px-3 py-2 text-xs rounded-md bg-[#FAF9F5] dark:bg-[#0D131C] border border-[#D5D1C7] dark:border-[#243040]"
              />
              <input
                type="number"
                value={qBudget}
                onChange={(e) => setQBudget(e.target.value)}
                placeholder={`Estimated budget (${scientistProfile.desiredCurrency})`}
                className="px-3 py-2 text-xs font-mono tabular-nums rounded-md bg-[#FAF9F5] dark:bg-[#0D131C] border border-[#D5D1C7] dark:border-[#243040]"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-[#141C24] text-white dark:bg-[#E7ECF2] dark:text-[#0B1016]"
            >
              <Plus className="w-3.5 h-3.5" /> Add local question
            </button>
          </form>

          <div className="divide-y divide-[#E2DFD7] dark:divide-[#1E293B] border-y border-[#E2DFD7] dark:border-[#1E293B]">
            {localQuestions.map((q) => (
              <div key={q.id} className="py-3.5 flex items-start justify-between gap-4">
                <div>
                  <div className="text-sm font-medium">{q.title}</div>
                  <p className="text-xs text-[#53606E] dark:text-[#94A3B8] mt-1">{q.description}</p>
                  <div className="text-[10.5px] font-mono text-[#64748B] dark:text-[#8B9BB0] mt-1">
                    Local proposal · {q.keywords.join(', ') || 'No keywords'}
                    {q.estimatedBudget ? ` · Est. ${formatMoney(q.estimatedBudget, q.currency)}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteQuestion(q.id)}
                  aria-label="Delete question"
                  className="p-1.5 text-[#64748B] hover:text-[#B91C1C]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'sources' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <section className="space-y-2">
              <h2 className="font-serif text-lg font-medium">Dataset Snapshot vs Loaded Index</h2>
              <p className="text-xs text-[#475569] dark:text-[#94A3B8] leading-relaxed">
                Retrieved {dataset.snapshot}. Compatibility scores are transparent research/eligibility overlaps computed locally — never statistically validated probabilities of grant success.
              </p>
              <div className="font-mono text-xs tabular-nums divide-y divide-[#E2DFD7] dark:divide-[#1E293B] border-y border-[#E2DFD7] dark:border-[#1E293B]">
                {[
                  ['Research projects', `${dataset.stats.projects.toLocaleString('en-US')} snapshot`, `${dataset.projects.length.toLocaleString('en-US')} loaded`],
                  ['Scientist entities', `${dataset.stats.scientist.toLocaleString('en-US')} snapshot`, `${dataset.scientists.length.toLocaleString('en-US')} loaded`],
                  ['Funding opportunities', `${dataset.stats.opportunities.toLocaleString('en-US')} snapshot`, `${dataset.opportunities.length.toLocaleString('en-US')} loaded`],
                  ['Organizations', `${dataset.stats.organization.toLocaleString('en-US')} snapshot`, `${dataset.organizations.length.toLocaleString('en-US')} loaded`],
                  ['Funders', `${dataset.stats.funder} snapshot`, `${dataset.funderDirectory.length} indexed (+ agencies)`],
                  ['Publications', `${dataset.stats.publication.toLocaleString('en-US')} snapshot`, 'Live OpenAlex lookup'],
                ].map(([label, snap, loaded]) => (
                  <div key={label} className="py-2 flex justify-between gap-2">
                    <span className="text-[#475569] dark:text-[#94A3B8]">{label}</span>
                    <span>
                      {snap} · <strong>{loaded}</strong>
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-2">
              <h2 className="font-serif text-lg font-medium">Future Community Functionality</h2>
              <p className="text-xs text-[#47556E] dark:text-[#94A3B8] leading-relaxed">
                This prototype intentionally uses browser-local storage only. Shared features requiring authentication and backend infrastructure are not simulated as real:
              </p>
              <ul className="text-xs text-[#47556E] dark:text-[#CBD5E1] space-y-1.5 pt-1">
                <li>· Claimable & verified scientist / funder accounts (ORCID login)</li>
                <li>· Voluntary collaboration requests & consented contact matching</li>
                <li>· Team formation, joint project proposals & co-funding rooms</li>
                <li>· Community feedback & voluntary grant outcome reporting (to calibrate real success probabilities)</li>
                <li>· Scheduled email deadline reminders & live call refreshes</li>
              </ul>
            </section>
          </div>

          <section className="space-y-2">
            <h2 className="font-serif text-lg font-medium">Source Provenance & Licensing</h2>
            <div className="divide-y divide-[#E2DFD7] dark:divide-[#1E293B] border-y border-[#E2DFD7] dark:border-[#1E293B] text-xs">
              {dataset.sources.map((s, idx) => (
                <div key={`${s.provider}-${idx}`} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong className="font-medium">{s.provider}</strong>
                    <span className="text-[#64748B] dark:text-[#8B9BB0]"> · {s.license || 'Consult provider terms'}</span>
                  </div>
                  {(s.terms || s.url) && /^https?:\/\//i.test(s.terms || s.url || '') && (
                    <a
                      href={s.terms || s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#1D4ED8] dark:text-[#60A5FA] hover:underline font-mono text-[11px]"
                    >
                      Terms <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
