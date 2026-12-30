import type { AsehDataset } from '../types/commons';
import { CLASSIFICATION_MODES, type ClassificationMode } from '../data/phase2b';

export function ClassificationControl({ dataset, mode, onChange, status, onRetry, version }: {
  dataset: AsehDataset; mode: ClassificationMode; onChange: (mode: ClassificationMode) => void;
  status: 'loading' | 'ready' | 'error'; onRetry: () => void; version: string;
}) {
  const count = dataset.projects.reduce((n, p) => n + Number(!!p.phase2b), 0);
  const provisional = dataset.projects.reduce((n, p) => n + Number(p.phase2b?.basis === 'transfer' || p.phase2b?.basis === 'tentative'), 0);
  const phase2h = version.includes('2H');
  const taxonomy = dataset.projects.reduce((n,p)=>n+Number(p.phase2b?.evidence?.kind==='provider_taxonomy'),0);
  const evidence = dataset.projects.reduce((n,p)=>n+Number(p.phase2b?.evidence?.kind==='provisional_evidence'),0);
  const description = phase2h
    ? mode === 'conservative' ? 'Prior source crosswalks and validation-supported predictions only. Switch to Exploratory for broader, provisional coverage.'
      : mode === 'balanced' ? 'Adds mapped provider taxonomy (may be machine-generated) and prior ≥70% candidates.'
      : 'Adds prior ≥60% candidates and Phase 2G evidence candidates. Not verified scientific accuracy or probabilities.'
    : CLASSIFICATION_MODES.find(m => m.value === mode)!.description;
  const fullCoverage = {conservative:'12.6%',balanced:'52.3%',exploratory:'94.4%'};
  return (
    <section className="shrink-0 border-b border-[#1A2538] bg-[#09101E] px-3 sm:px-6 py-2 text-[#E7ECF2]" aria-label="Scientific discipline classification">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <label htmlFor="classification-mode" className="text-xs font-medium text-[#B7C7DC]">Classification</label>
        <select id="classification-mode" value={mode} disabled={status !== 'ready'} onChange={e => onChange(e.target.value as ClassificationMode)}
          className="rounded-md border border-[#33465E] bg-[#101C2C] px-2.5 py-1.5 text-xs text-[#E7ECF2] disabled:opacity-60">
          {CLASSIFICATION_MODES.map(m => <option key={m.value} value={m.value}>{m.label}{phase2h ? ' · '+fullCoverage[m.value] : ''}</option>)}
        </select>
        <span className="text-[11px] text-[#9BB0CB]" role="status">
          {status === 'loading' ? 'Loading ASEH classification labels…' : status === 'error' ? 'Classification data unavailable — original labels and keyword view retained.' :
            `${count.toLocaleString()} / ${dataset.projects.length.toLocaleString()} loaded projects with ${version} labels${taxonomy || evidence ? ` · ${taxonomy.toLocaleString()} new taxonomy / ${evidence.toLocaleString()} evidence candidates` : ''}${provisional ? ` · ${provisional.toLocaleString()} tentative / provisional` : ''}`}
        </span>
        {(status === 'error' || version.includes('unavailable')) && <button type="button" onClick={onRetry} className="text-xs underline text-[#D4AF37]">Retry</button>}
      </div>
      {status === 'ready' && <p className="text-[10.5px] leading-tight text-[#8EA2BF] mt-1">{description} {phase2h ? ' Full-snapshot coverage shown in dropdown; loaded data may differ. ' : ''}{version.includes('2D') && mode === 'exploratory' ? 'Includes Phase 2D provisional tag candidates at ≥ 0.60; scores are not comparable across models. ' : ''}{!phase2h && 'Scores measure mapped-label agreement, not verified scientific accuracy.'}</p>}
    </section>
  );
}

