import React, { useState } from 'react';
import { Upload, Search, Check } from 'lucide-react';
import type {
  FunderProfile,
  MatchWeights,
  ScientistProfile,
  UserPerspective,
} from '../types/commons';
import { DISCIPLINE_SUGGESTIONS } from '../data/defaults';
import { importFromOrcid, parseLocalCvText, searchOpenAlexAuthor } from '../data/externalImport';

interface ProfileViewProps {
  perspective: UserPerspective;
  scientistProfile: ScientistProfile;
  funderProfile: FunderProfile;
  weights: MatchWeights;
  onUpdateScientist: (p: ScientistProfile) => void;
  onUpdateFunder: (p: FunderProfile) => void;
  onUpdateWeights: (w: MatchWeights) => void;
  onOpenNetwork: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  perspective,
  scientistProfile,
  funderProfile,
  weights,
  onUpdateScientist,
  onUpdateFunder,
  onUpdateWeights,
  onOpenNetwork,
}) => {
  const [editMode, setEditMode] = useState<UserPerspective>(perspective);
  const [orcidInput, setOrcidInput] = useState(scientistProfile.orcid);
  const [alexInput, setAlexInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const handleOrcid = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await importFromOrcid(orcidInput);
      onUpdateScientist({
        ...scientistProfile,
        name: r.name || scientistProfile.name,
        orcid: r.identifier || orcidInput,
        institution: r.institution || scientistProfile.institution,
        priorWork: r.priorWork || scientistProfile.priorWork,
        topics: r.topics.length ? [...new Set([...r.topics, ...scientistProfile.topics])].slice(0, 14) : scientistProfile.topics,
        importedFrom: { source: 'ORCID', identifier: r.identifier, importedAt: new Date().toISOString().slice(0, 10) },
      });
      setNotice({ kind: 'ok', text: `Imported public ORCID data${r.name ? ` for ${r.name}` : ''}. Network updated.` });
    } catch (err: any) {
      setNotice({ kind: 'err', text: err?.message || 'ORCID lookup failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleOpenAlex = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await searchOpenAlexAuthor(alexInput);
      onUpdateScientist({
        ...scientistProfile,
        name: r.name || scientistProfile.name,
        institution: r.institution || scientistProfile.institution,
        priorWork: r.priorWork || scientistProfile.priorWork,
        topics: r.topics.length ? [...new Set([...r.topics, ...scientistProfile.topics])].slice(0, 14) : scientistProfile.topics,
        importedFrom: { source: 'OpenAlex', identifier: r.identifier, importedAt: new Date().toISOString().slice(0, 10) },
      });
      setNotice({ kind: 'ok', text: `Imported OpenAlex author profile for ${r.name}. Network updated.` });
    } catch (err: any) {
      setNotice({ kind: 'err', text: err?.message || 'OpenAlex lookup failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCvUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const txt = await file.text();
      const r = parseLocalCvText(txt);
      onUpdateScientist({
        ...scientistProfile,
        topics: r.topics,
        priorWork: r.priorWork || scientistProfile.priorWork,
        importedFrom: { source: 'CV Upload', identifier: file.name, importedAt: new Date().toISOString().slice(0, 10) },
      });
      setNotice({ kind: 'ok', text: `Extracted ${r.topics.length} keywords locally from ${file.name}.` });
    } catch (err: any) {
      setNotice({ kind: 'err', text: err?.message || 'Failed to read CV.' });
    }
  };

  return (
    <div className="max-w-[1100px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-medium tracking-tight">My Profile & Match Preferences</h1>
          <p className="text-sm text-[#53606E] dark:text-[#94A3B8] mt-1">
            Changes immediately recalculate compatibility scores and reposition your network graph. Saved locally in your browser.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenNetwork}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-[#141C24] text-white dark:bg-[#E7ECF2] dark:text-[#0B1016] shrink-0 self-start"
        >
          <Check className="w-3.5 h-3.5" /> View updated network
        </button>
      </div>

      <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EAE7DF] dark:bg-[#141C26] w-fit">
        <button
          type="button"
          onClick={() => setEditMode('scientist')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
            editMode === 'scientist'
              ? 'bg-white dark:bg-[#223044] text-[#141C24] dark:text-[#F1F5F9] shadow-sm'
              : 'text-[#53606E] dark:text-[#94A3B8]'
          }`}
        >
          Scientist Profile
        </button>
        <button
          type="button"
          onClick={() => setEditMode('funder')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
            editMode === 'funder'
              ? 'bg-white dark:bg-[#223044] text-[#141C24] dark:text-[#F1F5F9] shadow-sm'
              : 'text-[#53606E] dark:text-[#94A3B8]'
          }`}
        >
          Funder Profile
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-5">
          {editMode === 'scientist' ? (
            <>
              {/* External Public Import */}
              <section className="p-5 rounded-lg border border-[#E2DFD7] dark:border-[#1E293B] bg-white dark:bg-[#121923] space-y-3">
                <h2 className="font-serif text-lg font-medium">Import Public Research Record</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">ORCID iD</label>
                    <div className="flex gap-1.5">
                      <input
                        value={orcidInput}
                        onChange={(e) => setOrcidInput(e.target.value)}
                        placeholder="0000-0002-1825-0097"
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-md bg-[#FAF9F5] dark:bg-[#0D131C] border border-[#D5D1C7] dark:border-[#243040]"
                      />
                      <button type="button" disabled={busy} onClick={handleOrcid} className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#D5D1C7] dark:border-[#243040] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B]">
                        Fetch
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">OpenAlex Author</label>
                    <div className="flex gap-1.5">
                      <input
                        value={alexInput}
                        onChange={(e) => setAlexInput(e.target.value)}
                        placeholder="Search name…"
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-md bg-[#FAF9F5] dark:bg-[#0D131C] border border-[#D5D1C7] dark:border-[#243040]"
                      />
                      <button type="button" disabled={busy} onClick={handleOpenAlex} className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#D5D1C7] dark:border-[#243040] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B]">
                        <Search className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#D5D1C7] dark:border-[#243040] hover:bg-[#EFECE4] dark:hover:bg-[#1E293B] cursor-pointer">
                    <Upload className="w-3.5 h-3.5" /> Upload CV (.txt / .md)
                    <input type="file" accept=".txt,.md,.csv" className="hidden" onChange={(e) => handleCvUpload(e.target.files?.[0])} />
                  </label>
                  {scientistProfile.importedFrom && (
                    <span className="text-[10.5px] font-mono text-[#64748B] dark:text-[#8B9BB0]">
                      Source: {scientistProfile.importedFrom.source}
                    </span>
                  )}
                </div>
                {notice && (
                  <p className={`text-xs ${notice.kind === 'ok' ? 'text-[#15803D] dark:text-[#4ADE80]' : 'text-[#B91C1C] dark:text-[#F87171]'}`}>
                    {notice.text}
                  </p>
                )}
              </section>

              {/* Fields */}
              <section className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">Full name</label>
                    <input
                      value={scientistProfile.name}
                      onChange={(e) => onUpdateScientist({ ...scientistProfile, name: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">Institution / Affiliation</label>
                    <input
                      value={scientistProfile.institution}
                      onChange={(e) => onUpdateScientist({ ...scientistProfile, institution: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">Location</label>
                    <input
                      value={scientistProfile.location}
                      onChange={(e) => onUpdateScientist({ ...scientistProfile, location: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">Career stage</label>
                    <select
                      value={scientistProfile.careerStage}
                      onChange={(e) => onUpdateScientist({ ...scientistProfile, careerStage: e.target.value as any })}
                      className="w-full px-3 py-2 text-sm rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                    >
                      <option value="early_career">Early career / Postdoc</option>
                      <option value="mid_career">Mid-career PI</option>
                      <option value="senior">Senior researcher</option>
                      <option value="independent">Independent</option>
                      <option value="team_lead">Team lead</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1.5">Disciplines</label>
                  <div className="flex flex-wrap gap-1.5">
                    {DISCIPLINE_SUGGESTIONS.map((d) => {
                      const active = scientistProfile.disciplines.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() =>
                            onUpdateScientist({
                              ...scientistProfile,
                              disciplines: active
                                ? scientistProfile.disciplines.filter((x) => x !== d)
                                : [...scientistProfile.disciplines, d],
                            })
                          }
                          className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                            active
                              ? 'bg-[#141C24] text-white border-[#141C24] dark:bg-[#E7ECF2] dark:text-[#0B1016] dark:border-[#E7ECF2]'
                              : 'border-[#D5D1C7] dark:border-[#243040] text-[#475569] dark:text-[#CBD5E1]'
                          }`}
                        >
                          {d}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">Research topics & keywords (comma-separated)</label>
                  <input
                    value={scientistProfile.topics.join(', ')}
                    onChange={(e) => onUpdateScientist({ ...scientistProfile, topics: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })}
                    className="w-full px-3 py-2 text-xs rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">Methods & technical expertise</label>
                  <input
                    value={scientistProfile.methods.join(', ')}
                    onChange={(e) => onUpdateScientist({ ...scientistProfile, methods: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })}
                    className="w-full px-3 py-2 text-xs rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">Prior projects / bio summary</label>
                  <textarea
                    rows={3}
                    value={scientistProfile.priorWork}
                    onChange={(e) => onUpdateScientist({ ...scientistProfile, priorWork: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">Min award</label>
                    <input
                      type="number"
                      value={scientistProfile.desiredFundingMin ?? ''}
                      onChange={(e) => onUpdateScientist({ ...scientistProfile, desiredFundingMin: e.target.value ? Number(e.target.value) : null })}
                      className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">Max award</label>
                    <input
                      type="number"
                      value={scientistProfile.desiredFundingMax ?? ''}
                      onChange={(e) => onUpdateScientist({ ...scientistProfile, desiredFundingMax: e.target.value ? Number(e.target.value) : null })}
                      className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">Currency</label>
                    <select
                      value={scientistProfile.desiredCurrency}
                      onChange={(e) => onUpdateScientist({ ...scientistProfile, desiredCurrency: e.target.value as any })}
                      className="w-full px-3 py-2 text-xs font-mono rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                    >
                      <option value="USD">USD</option>
                      <option value="GBP">GBP</option>
                      <option value="EUR">EUR</option>
                    </select>
                  </div>
                </div>
              </section>
            </>
          ) : (
            <section className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">Funder / Program name</label>
                  <input
                    value={funderProfile.name}
                    onChange={(e) => onUpdateFunder({ ...funderProfile, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">Organization type</label>
                  <input
                    value={funderProfile.organizationType}
                    onChange={(e) => onUpdateFunder({ ...funderProfile, organizationType: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">Philanthropic mission</label>
                <textarea
                  rows={3}
                  value={funderProfile.mission}
                  onChange={(e) => onUpdateFunder({ ...funderProfile, mission: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">Priority topics (comma-separated)</label>
                <input
                  value={funderProfile.topics.join(', ')}
                  onChange={(e) => onUpdateFunder({ ...funderProfile, topics: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })}
                  className="w-full px-3 py-2 text-xs rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">Min budget</label>
                  <input
                    type="number"
                    value={funderProfile.budgetMin ?? ''}
                    onChange={(e) => onUpdateFunder({ ...funderProfile, budgetMin: e.target.value ? Number(e.target.value) : null })}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">Max budget</label>
                  <input
                    type="number"
                    value={funderProfile.budgetMax ?? ''}
                    onChange={(e) => onUpdateFunder({ ...funderProfile, budgetMax: e.target.value ? Number(e.target.value) : null })}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-mono uppercase text-[#64748B] mb-1">Team preference</label>
                  <select
                    value={funderProfile.fundingPreference}
                    onChange={(e) => onUpdateFunder({ ...funderProfile, fundingPreference: e.target.value as any })}
                    className="w-full px-3 py-2 text-xs rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                  >
                    <option value="either">Either</option>
                    <option value="individual">Individual PI</option>
                    <option value="collaborative_team">Collaborative team</option>
                  </select>
                </div>
              </div>
              <div className="space-y-3 pt-2">
                {[
                  { key: 'basicVsApplied' as const, label: 'Basic (0) vs Applied (100)' },
                  { key: 'riskTolerance' as const, label: 'Risk tolerance' },
                  { key: 'neglectednessFocus' as const, label: 'Neglected / overlooked focus' },
                  { key: 'interdisciplinaryFocus' as const, label: 'Interdisciplinary focus' },
                ].map(({ key, label }) => (
                  <div key={key}>
                    <div className="flex justify-between text-xs mb-1">
                      <span>{label}</span>
                      <span className="font-mono tabular-nums">{funderProfile[key]}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={funderProfile[key]}
                      onChange={(e) => onUpdateFunder({ ...funderProfile, [key]: Number(e.target.value) })}
                      className="commons-slider w-full"
                    />
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Matching factor weights */}
        <aside className="p-5 rounded-lg border border-[#E2DFD7] dark:border-[#1E293B] bg-white dark:bg-[#121923] h-fit space-y-4">
          <div>
            <h2 className="font-serif text-lg font-medium">Matching Weights</h2>
            <p className="text-xs text-[#64748B] dark:text-[#8B9BB0] mt-0.5">
              Deadlines never alter compatibility scores.
            </p>
          </div>
          {(
            [
              ['semantic', 'Semantic & topic overlap'],
              ['discipline', 'Discipline alignment'],
              ['methods', 'Method compatibility'],
              ['fundingFit', 'Award amount fit'],
              ['eligibility', 'Eligibility constraint weight'],
              ['community', 'Community / team overlap'],
            ] as Array<[keyof MatchWeights, string]>
          ).map(([key, label]) => (
            <div key={key}>
              <div className="flex justify-between text-xs mb-1">
                <span>{label}</span>
                <span className="font-mono tabular-nums text-[#53606E] dark:text-[#94A3B8]">{weights[key]}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={weights[key]}
                onChange={(e) => onUpdateWeights({ ...weights, [key]: Number(e.target.value) })}
                className="commons-slider w-full"
              />
            </div>
          ))}
        </aside>
      </div>
    </div>
  );
};
