import React, { useState } from 'react';
import { X, Upload, Search, ArrowRight, Check } from 'lucide-react';
import type { ScientistProfile } from '../types/commons';
import { DISCIPLINE_SUGGESTIONS } from '../data/defaults';
import { importFromOrcid, parseLocalCvText, searchOpenAlexAuthor } from '../data/externalImport';

interface OnboardingModalProps {
  open: boolean;
  initialProfile: ScientistProfile;
  onClose: () => void;
  onComplete: (profile: ScientistProfile) => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  open,
  initialProfile,
  onClose,
  onComplete,
}) => {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<ScientistProfile>(initialProfile);
  const [orcidInput, setOrcidInput] = useState(initialProfile.orcid);
  const [alexQuery, setAlexQuery] = useState('');
  const [cvText, setCvText] = useState('');
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [topicInput, setTopicInput] = useState(initialProfile.topics.join(', '));
  const [methodInput, setMethodInput] = useState(initialProfile.methods.join(', '));

  if (!open) return null;

  const toggleDiscipline = (d: string) => {
    setDraft((prev) => ({
      ...prev,
      disciplines: prev.disciplines.includes(d)
        ? prev.disciplines.filter((x) => x !== d)
        : [...prev.disciplines, d],
    }));
  };

  const handleOrcidImport = async () => {
    setImporting(true);
    setImportMsg(null);
    try {
      const res = await importFromOrcid(orcidInput);
      setDraft((prev) => ({
        ...prev,
        name: res.name || prev.name,
        orcid: res.identifier || orcidInput,
        institution: res.institution || prev.institution,
        priorWork: res.priorWork || res.biography || prev.priorWork,
        topics: res.topics.length ? [...new Set([...res.topics, ...prev.topics])].slice(0, 14) : prev.topics,
        importedFrom: { source: 'ORCID', identifier: res.identifier, importedAt: new Date().toISOString().slice(0, 10) },
      }));
      if (res.topics.length) setTopicInput(res.topics.join(', '));
      setImportMsg({ kind: 'ok', text: `Imported public ORCID profile${res.name ? ` for ${res.name}` : ''} (${res.workTitles.length} works scanned).` });
    } catch (err: any) {
      setImportMsg({ kind: 'err', text: err?.message || 'ORCID import failed.' });
    } finally {
      setImporting(false);
    }
  };

  const handleAlexImport = async () => {
    setImporting(true);
    setImportMsg(null);
    try {
      const res = await searchOpenAlexAuthor(alexQuery);
      setDraft((prev) => ({
        ...prev,
        name: res.name || prev.name,
        institution: res.institution || prev.institution,
        priorWork: res.priorWork || prev.priorWork,
        topics: res.topics.length ? [...new Set([...res.topics, ...prev.topics])].slice(0, 14) : prev.topics,
        importedFrom: { source: 'OpenAlex', identifier: res.identifier, importedAt: new Date().toISOString().slice(0, 10) },
      }));
      if (res.topics.length) setTopicInput(res.topics.join(', '));
      setImportMsg({ kind: 'ok', text: `Imported OpenAlex record for ${res.name}.` });
    } catch (err: any) {
      setImportMsg({ kind: 'err', text: err?.message || 'OpenAlex lookup failed.' });
    } finally {
      setImporting(false);
    }
  };

  const handleCvFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setCvText(text.slice(0, 12000));
    try {
      const res = parseLocalCvText(text);
      setTopicInput(res.topics.join(', '));
      setDraft((prev) => ({
        ...prev,
        topics: res.topics,
        priorWork: res.priorWork || prev.priorWork,
        importedFrom: { source: 'CV Upload', identifier: file.name, importedAt: new Date().toISOString().slice(0, 10) },
      }));
      setImportMsg({ kind: 'ok', text: `Extracted ${res.topics.length} keywords locally from ${file.name}.` });
    } catch (err: any) {
      setImportMsg({ kind: 'err', text: err?.message || 'Could not extract keywords.' });
    }
  };

  const handleApplyCvText = () => {
    try {
      const res = parseLocalCvText(cvText);
      setTopicInput(res.topics.join(', '));
      setDraft((prev) => ({
        ...prev,
        topics: res.topics,
        priorWork: res.priorWork || prev.priorWork,
        importedFrom: { source: 'CV Upload', importedAt: new Date().toISOString().slice(0, 10) },
      }));
      setImportMsg({ kind: 'ok', text: `Extracted ${res.topics.length} keywords locally from pasted text.` });
    } catch (err: any) {
      setImportMsg({ kind: 'err', text: err?.message || 'Paste more text first.' });
    }
  };

  const handleFinish = () => {
    const cleanTopics = topicInput.split(',').map((s) => s.trim()).filter(Boolean);
    const cleanMethods = methodInput.split(',').map((s) => s.trim()).filter(Boolean);
    onComplete({
      ...draft,
      title: draft.importedFrom?.source && draft.importedFrom.source !== 'Sample' ? `Imported via ${draft.importedFrom.source}` : 'Custom Profile',
      topics: cleanTopics.length ? cleanTopics : draft.topics,
      methods: cleanMethods.length ? cleanMethods : draft.methods,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]">
      <div className="w-full max-w-2xl rounded-xl bg-[#FAF9F5] dark:bg-[#0F151E] border border-[#E2DFD7] dark:border-[#1E293B] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2DFD7] dark:border-[#1E293B]">
          <div>
            <h2 className="font-serif text-xl font-medium">Personalize your scientific network</h2>
            <p className="text-xs text-[#64748B] dark:text-[#8B9BB0] mt-0.5">
              Step {step + 1} of 3 · Stored locally in your browser
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close onboarding" className="p-1.5 rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E293B]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto commons-scroll px-6 py-5 space-y-5">
          {step === 0 && (
            <div className="space-y-4">
              <p className="text-sm text-[#475569] dark:text-[#94A3B8]">
                Optionally import public research context from ORCID, OpenAlex (CC0), or a local text CV — or skip straight to selecting your disciplines.
              </p>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1">ORCID identifier (public API)</label>
                  <div className="flex gap-2">
                    <input
                      value={orcidInput}
                      onChange={(e) => setOrcidInput(e.target.value)}
                      placeholder="e.g. 0000-0002-1825-0097"
                      className="flex-1 px-3 py-2 text-xs font-mono rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                    />
                    <button
                      type="button"
                      disabled={importing}
                      onClick={handleOrcidImport}
                      className="px-3 py-2 text-xs font-medium rounded-md border border-[#D5D1C7] dark:border-[#243040] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B] whitespace-nowrap"
                    >
                      {importing ? 'Fetching…' : 'Import ORCID'}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1">OpenAlex author search (CC0)</label>
                  <div className="flex gap-2">
                    <input
                      value={alexQuery}
                      onChange={(e) => setAlexQuery(e.target.value)}
                      placeholder="Search your name, e.g. Jennifer Doudna"
                      className="flex-1 px-3 py-2 text-xs rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                    />
                    <button
                      type="button"
                      disabled={importing}
                      onClick={handleAlexImport}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[#D5D1C7] dark:border-[#243040] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B] whitespace-nowrap"
                    >
                      <Search className="w-3.5 h-3.5" /> Lookup
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1">Paste abstract / CV text (processed locally)</label>
                  <textarea
                    rows={3}
                    value={cvText}
                    onChange={(e) => setCvText(e.target.value)}
                    placeholder="Paste your research statement, recent abstracts, or CV summary…"
                    className="w-full px-3 py-2 text-xs rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                  />
                  <div className="flex items-center gap-2 mt-1.5">
                    <button
                      type="button"
                      onClick={handleApplyCvText}
                      className="px-3 py-1.5 text-xs font-medium rounded-md border border-[#D5D1C7] dark:border-[#243040] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B]"
                    >
                      Extract keywords
                    </button>
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#D5D1C7] dark:border-[#243040] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B] cursor-pointer">
                      <Upload className="w-3.5 h-3.5" /> Upload .txt / .md
                      <input type="file" accept=".txt,.md,.csv" className="hidden" onChange={(e) => handleCvFile(e.target.files?.[0])} />
                    </label>
                  </div>
                </div>

                {importMsg && (
                  <div className={`text-xs ${importMsg.kind === 'ok' ? 'text-[#15803D] dark:text-[#4ADE80]' : 'text-[#B91C1C] dark:text-[#F87171]'}`}>
                    {importMsg.text}
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1">Your name</label>
                  <input
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1">Institution</label>
                  <input
                    value={draft.institution}
                    onChange={(e) => setDraft({ ...draft, institution: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-2">
                  Research disciplines (select all that apply)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {DISCIPLINE_SUGGESTIONS.map((d) => {
                    const active = draft.disciplines.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => toggleDiscipline(d)}
                        className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                          active
                            ? 'bg-[#141C24] text-white border-[#141C24] dark:bg-[#E7ECF2] dark:text-[#0B1016] dark:border-[#E7ECF2]'
                            : 'border-[#D5D1C7] dark:border-[#243040] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B]'
                        }`}
                      >
                        {d}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1">Topics & keywords (comma-separated)</label>
                <input
                  value={topicInput}
                  onChange={(e) => setTopicInput(e.target.value)}
                  placeholder="climate, adaptation, modeling, genomics…"
                  className="w-full px-3 py-2 text-xs rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                />
              </div>
              <div>
                <label className="block text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1">Methods & technical expertise</label>
                <input
                  value={methodInput}
                  onChange={(e) => setMethodInput(e.target.value)}
                  placeholder="simulation, statistical modeling, clinical trials, spectroscopy…"
                  className="w-full px-3 py-2 text-xs rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1">Career stage</label>
                  <select
                    value={draft.careerStage}
                    onChange={(e) => setDraft({ ...draft, careerStage: e.target.value as any })}
                    className="w-full px-3 py-2 text-sm rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                  >
                    <option value="early_career">Early career / Postdoc / Asst. Prof</option>
                    <option value="mid_career">Mid-career PI</option>
                    <option value="senior">Senior researcher / Lab director</option>
                    <option value="independent">Independent scientist</option>
                    <option value="team_lead">Consortium / Team lead</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1">Location</label>
                  <input
                    value={draft.location}
                    onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1">Min target award ({draft.desiredCurrency})</label>
                  <input
                    type="number"
                    value={draft.desiredFundingMin ?? ''}
                    onChange={(e) => setDraft({ ...draft, desiredFundingMin: e.target.value ? Number(e.target.value) : null })}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1">Max target award ({draft.desiredCurrency})</label>
                  <input
                    type="number"
                    value={draft.desiredFundingMax ?? ''}
                    onChange={(e) => setDraft({ ...draft, desiredFundingMax: e.target.value ? Number(e.target.value) : null })}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-mono uppercase text-[#64748B] dark:text-[#8B9BB0] mb-1">Scientific question you want to investigate</label>
                <textarea
                  rows={2}
                  value={draft.questions[0] || ''}
                  onChange={(e) => setDraft({ ...draft, questions: e.target.value ? [e.target.value] : [] })}
                  placeholder="Describe the core open question driving your next project…"
                  className="w-full px-3 py-2 text-sm rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span>Interdisciplinary collaboration interest</span>
                  <span className="font-mono tabular-nums">{draft.interdisciplinaryInterest}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={draft.interdisciplinaryInterest}
                  onChange={(e) => setDraft({ ...draft, interdisciplinaryInterest: Number(e.target.value) })}
                  className="commons-slider w-full"
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-6 py-4 border-t border-[#E2DFD7] dark:border-[#1E293B]">
          <button
            type="button"
            onClick={() => (step === 0 ? onClose() : setStep(step - 1))}
            className="px-3.5 py-2 text-xs font-medium rounded-md border border-[#D5D1C7] dark:border-[#243040] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B]"
          >
            {step === 0 ? 'Skip for now' : 'Back'}
          </button>
          {step < 2 ? (
            <button
              type="button"
              onClick={() => setStep(step + 1)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-[#141C24] text-white dark:bg-[#E7ECF2] dark:text-[#0B1016] hover:opacity-90"
            >
              Continue <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-[#14532D] text-white dark:bg-[#22C55E] dark:text-[#07190E] hover:opacity-90"
            >
              <Check className="w-3.5 h-3.5" /> Update My Network
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
