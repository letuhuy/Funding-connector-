import React, { useEffect, useState } from 'react';
import { Settings, Trash2, X, RefreshCw } from 'lucide-react';
import type { AsehDataset } from '../types/commons';
import type { UniverseDisplayStats } from '../data/universeLayout';
import {
  COVERAGE_PRESETS,
  getTargetCountForPercent,
  type CoverageLoadProgress,
} from '../data/progressiveCoverage';
import { CLASSIFICATION_MODES, type ClassificationMode } from '../data/phase2b';
import { MobileBottomSheet } from './MobileBottomSheet';

interface MobileUniverseConfigProps {
  dataset: AsehDataset;
  displayStats: UniverseDisplayStats | null;
  percent: number;
  loading: boolean;
  progress: CoverageLoadProgress | null;
  error: string | null;
  cacheStats: { count: number; bytes: number; persistentApi: boolean };
  onSelectCoverage: (pct: number) => void;
  onCancelLoad: () => void;
  onClearCache: () => void;
  onSelectLegacyBatch: (batchId: string) => void;
  classificationMode: ClassificationMode;
  onChangeClassificationMode: (mode: ClassificationMode) => void;
  classificationStatus: 'loading' | 'ready' | 'error';
  onRetryClassification: () => void;
  classificationVersion: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  extraContent?: React.ReactNode;
  hideTrigger?: boolean;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${mb.toFixed(mb >= 10 ? 1 : 2)} MB`;
}

export const MobileUniverseConfig: React.FC<MobileUniverseConfigProps> = ({
  dataset,
  displayStats,
  percent,
  loading,
  progress,
  error,
  cacheStats,
  onSelectCoverage,
  onCancelLoad,
  onClearCache,
  onSelectLegacyBatch,
  classificationMode,
  onChangeClassificationMode,
  classificationStatus,
  onRetryClassification,
  classificationVersion,
  open,
  onOpenChange,
  extraContent,
  hideTrigger = false,
}) => {
  const [draftPct, setDraftPct] = useState(percent);
  useEffect(() => setDraftPct(percent), [percent]);

  const expansion = dataset.expansion;
  const cov = dataset.coverage;
  const available = cov?.availableInternational ?? expansion?.counts.project ?? dataset.projects.length;
  const loadedIntl = cov?.selectedInternational ?? Math.max(0, dataset.projects.length - (cov?.baselineProjects ?? 0));
  const baselineCount = cov?.baselineProjects ?? Math.max(0, dataset.projects.length - loadedIntl);
  const totalBatches = cov?.totalBatches ?? expansion?.batches.filter((b) => !b.overview).length ?? 0;
  const cachedBatches = cov?.cachedBatches ?? 0;
  const displayedProjects = displayStats?.displayedProjects ?? dataset.projects.length;
  const targetCountPreview = expansion ? getTargetCountForPercent(expansion, draftPct) : dataset.projects.length;

  const modeLabel = CLASSIFICATION_MODES.find((m) => m.value === classificationMode)?.label ?? classificationMode;
  const phase2h = classificationVersion.includes('2H');
  const fullCoverage: Record<ClassificationMode, string> = {
    conservative: '12.6%',
    balanced: '52.3%',
    exploratory: '94.4%',
  };

  const classifiedCount = dataset.projects.reduce((n, p) => n + Number(!!p.phase2b), 0);
  const provisionalCount = dataset.projects.reduce(
    (n, p) => n + Number(p.phase2b?.basis === 'transfer' || p.phase2b?.basis === 'tentative'),
    0
  );
  const taxonomyCount = dataset.projects.reduce(
    (n, p) => n + Number(p.phase2b?.evidence?.kind === 'provider_taxonomy'),
    0
  );
  const evidenceCount = dataset.projects.reduce(
    (n, p) => n + Number(p.phase2b?.evidence?.kind === 'provisional_evidence'),
    0
  );

  const description = phase2h
    ? classificationMode === 'conservative'
      ? 'Prior source crosswalks and validation-supported predictions only. Switch to Exploratory for broader, provisional coverage.'
      : classificationMode === 'balanced'
        ? 'Adds mapped provider taxonomy (may be machine-generated) and prior >=70% candidates.'
        : 'Adds prior >=60% candidates and Phase 2G evidence candidates. Not verified scientific accuracy or probabilities.'
    : CLASSIFICATION_MODES.find((m) => m.value === classificationMode)?.description ?? '';

  const providerSummary = cov
    ? Object.entries(cov.providersLoaded)
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `${k}: ${v.toLocaleString('en-US')}`)
        .join(' · ')
    : '';

  const commitSlider = (val: number) => {
    const clamped = Math.max(1, Math.min(100, Math.round(val)));
    setDraftPct(clamped);
    if (clamped !== percent || loading) {
      onSelectCoverage(clamped);
    }
  };

  const progressPct =
    loading && progress
      ? progress.neededBatches > 0
        ? Math.min(
            99,
            Math.max(4, Math.round(((progress.loadedBatches - (cov?.loadedBatches ?? 0) + 1) / progress.neededBatches) * 100))
          )
        : progress.phase === 'indexing'
          ? 92
          : 45
      : 0;

  return (
    <div className="md:hidden shrink-0">
      {!hideTrigger && (
        <div className="relative border-b border-[#1A2538] bg-[#070C17] px-3">
          <div className="flex items-center justify-between gap-2 min-h-[44px]">
            <button
              type="button"
              onClick={() => onOpenChange(true)}
              aria-expanded={open}
              aria-label="Open Scientific Universe settings"
              className="flex-1 min-w-0 min-h-[44px] flex items-center gap-2 text-left text-[12.5px] text-[#E7ECF2] active:opacity-80"
            >
              <span className="font-medium text-[#F5EFE0] truncate">Scientific Universe</span>
              <span className="text-[#475D7A]" aria-hidden="true">·</span>
              <span className="font-mono text-[11.5px] tabular-nums text-[#D4AF37] shrink-0">
                {percent}%
              </span>
              <span className="text-[#475D7A]" aria-hidden="true">·</span>
              <span className="text-[12px] text-[#A9B9CD] truncate">{modeLabel}</span>
              <Settings className="w-4 h-4 ml-auto text-[#8EA2BF] shrink-0" aria-hidden="true" />
            </button>

            {loading && (
              <button
                type="button"
                onClick={onCancelLoad}
                aria-label="Cancel loading"
                className="min-h-[36px] px-2.5 inline-flex items-center gap-1 rounded-md border border-[#7F1D1D] bg-[#1F0F12] text-[#FCA5A5] text-[11px] font-medium shrink-0"
              >
                <X className="w-3.5 h-3.5" /> Cancel
              </button>
            )}
          </div>

          {loading && (
            <div className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#131D30] overflow-hidden">
              <div
                className="h-full bg-[#D4AF37] transition-all duration-200"
                style={{ width: `${Math.max(6, progressPct)}%` }}
              />
            </div>
          )}

          {error && (
            <div role="alert" className="pb-2 text-[11px] text-[#F87171]">
              {error}
            </div>
          )}
        </div>
      )}

      <MobileBottomSheet
        open={open}
        onClose={() => onOpenChange(false)}
        title="Universe settings"
        subtitle={`${percent}% archive loaded · ${modeLabel} classification`}
        footer={
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="w-full min-h-[44px] rounded-xl bg-[#E7ECF2] text-[#09101E] text-sm font-semibold active:scale-[0.99] transition-transform"
          >
            Done
          </button>
        }
      >
        {/* 1. Scientific discipline classification */}
        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-medium text-[#F5EFE0]">Classification mode</h3>
            <span className="text-[11px] font-mono text-[#8EA2BF]">{classificationVersion}</span>
          </div>

          <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Classification mode">
            {CLASSIFICATION_MODES.map((m) => {
              const active = classificationMode === m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={classificationStatus !== 'ready'}
                  onClick={() => onChangeClassificationMode(m.value)}
                  className={`min-h-[48px] px-2 py-2 rounded-xl border text-center transition-colors disabled:opacity-50 ${
                    active
                      ? 'bg-[#172842] border-[#D4AF37] text-[#F5EFE0]'
                      : 'bg-[#0C1526] border-[#223047] text-[#9BB0CB]'
                  }`}
                >
                  <div className="text-xs font-medium leading-tight">{m.label}</div>
                  {phase2h && (
                    <div className="text-[10.5px] font-mono tabular-nums text-[#8EA2BF] mt-0.5">
                      {fullCoverage[m.value]}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {classificationStatus === 'loading' && (
            <p className="text-xs text-[#8EA2BF]" role="status">
              Loading ASEH classification labels…
            </p>
          )}
          {(classificationStatus === 'error' || classificationVersion.includes('unavailable')) && (
            <div className="flex items-center justify-between gap-2 text-xs text-[#F87171]">
              <span>
                {classificationStatus === 'error'
                  ? 'Classification data unavailable — original labels retained.'
                  : 'Phase 2G unavailable — retaining C/D labels.'}
              </span>
              <button
                type="button"
                onClick={onRetryClassification}
                className="min-h-[44px] px-3 inline-flex items-center gap-1 rounded-lg border border-[#3B5275] text-[#D4AF37] shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Retry
              </button>
            </div>
          )}

          {classificationStatus === 'ready' && (
            <div className="space-y-1.5 text-xs text-[#9BB0CB] leading-relaxed">
              <p>{description}</p>
              <p className="text-[11px] font-mono tabular-nums text-[#7E96B8]">
                {classifiedCount.toLocaleString('en-US')} / {dataset.projects.length.toLocaleString('en-US')} loaded projects labeled
                {taxonomyCount || evidenceCount
                  ? ` · ${taxonomyCount.toLocaleString('en-US')} taxonomy · ${evidenceCount.toLocaleString('en-US')} evidence candidates`
                  : ''}
                {provisionalCount ? ` · ${provisionalCount.toLocaleString('en-US')} tentative/provisional` : ''}
              </p>
              {phase2h && (
                <p className="text-[11px] text-[#7E96B8]">
                  Full-snapshot coverage percentages are shown above; loaded sample proportions may differ.
                </p>
              )}
            </div>
          )}
        </section>

        {/* 2. Dataset coverage slider */}
        {expansion && (
          <section className="pt-4 border-t border-[#1A2538] space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-medium text-[#F5EFE0]">Dataset coverage</h3>
              <span className="font-mono text-xs tabular-nums text-[#D4AF37]">
                {draftPct}% · {targetCountPreview.toLocaleString('en-US')} intl
              </span>
            </div>

            <div className="flex items-center gap-3 py-1">
              <input
                id="mobile-coverage-slider"
                type="range"
                min={1}
                max={100}
                step={1}
                value={draftPct}
                aria-label="Dataset coverage percentage"
                onChange={(e) => setDraftPct(Number(e.target.value))}
                onPointerUp={(e) => commitSlider(Number((e.target as HTMLInputElement).value))}
                className="flex-1 min-w-0 h-2 rounded-full appearance-none bg-[#1B2840] accent-[#D4AF37]"
              />
              {draftPct !== percent && !loading && (
                <button
                  type="button"
                  onClick={() => commitSlider(draftPct)}
                  className="min-h-[44px] px-3.5 rounded-xl bg-[#D4AF37] text-[#09101E] text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  Apply
                </button>
              )}
            </div>

            <div className="grid grid-cols-6 gap-1.5">
              {COVERAGE_PRESETS.map((preset) => {
                const active = percent === preset && !loading;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => commitSlider(preset)}
                    aria-pressed={active}
                    className={`min-h-[44px] rounded-xl font-mono text-[11px] tabular-nums border transition-colors ${
                      active
                        ? 'bg-[#D4AF37] text-[#09101E] border-[#D4AF37] font-semibold'
                        : 'bg-[#0C1526] text-[#9BB0CB] border-[#223047]'
                    }`}
                  >
                    {preset}%
                  </button>
                );
              })}
            </div>

            {loading && progress && (
              <div className="flex items-center justify-between gap-2 text-xs font-mono text-[#67E8F9]">
                <span className="truncate">{progress.label}</span>
                <button
                  type="button"
                  onClick={onCancelLoad}
                  className="min-h-[40px] px-3 rounded-lg border border-[#7F1D1D] text-[#FCA5A5] shrink-0"
                >
                  Cancel
                </button>
              </div>
            )}

            <div className="grid grid-cols-3 gap-3 pt-2 border-t border-[#152033]">
              <div>
                <div className="text-[11px] text-[#7E96B8]">Available</div>
                <div className="font-mono text-sm tabular-nums text-[#E7ECF2] font-medium mt-0.5">
                  {available.toLocaleString('en-US')}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#7E96B8]">Loaded</div>
                <div className="font-mono text-sm tabular-nums text-[#D4AF37] font-medium mt-0.5">
                  {loadedIntl.toLocaleString('en-US')}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#7E96B8]">Displayed</div>
                <div className="font-mono text-sm tabular-nums text-[#86EFAC] font-medium mt-0.5">
                  {displayedProjects.toLocaleString('en-US')}
                </div>
              </div>
            </div>

            <div className="text-[11px] text-[#7E96B8] leading-relaxed space-y-1">
              <div>
                +{baselineCount.toLocaleString('en-US')} baseline records · {cov?.yearsLoaded ?? 0} yrs · deterministic stratified sampling
              </div>
              {providerSummary && <div className="font-mono">{providerSummary}</div>}
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="font-mono tabular-nums">
                  Cache: {cachedBatches}/{totalBatches} ({formatBytes(cacheStats.bytes)})
                </span>
                {cacheStats.count > 0 && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={onClearCache}
                    className="min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-lg border border-[#2A384E] text-[#CBD5E1] disabled:opacity-40"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Clear cache
                  </button>
                )}
              </div>
            </div>

            <details className="pt-2 border-t border-[#152033] text-xs text-[#8EA2BF]">
              <summary className="cursor-pointer min-h-[44px] flex items-center select-none">
                Inspect single source batch
              </summary>
              <div className="pt-1 pb-2 space-y-2">
                <select
                  aria-label="International project batch"
                  disabled={loading}
                  value={dataset.activeBatch}
                  onChange={(e) => onSelectLegacyBatch(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#30415C] bg-[#0E1729] text-[#E7ECF2] px-3 text-xs"
                >
                  {expansion.batches
                    .filter((b) => b.overview)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        Scientific Universe (5,000-row overview)
                      </option>
                    ))}
                  {Object.keys(expansion.projectsByProvider).map((provider) => (
                    <optgroup key={provider} label={provider}>
                      {expansion.batches
                        .filter((b) => !b.overview && b.id.startsWith(provider.toLowerCase() + '-'))
                        .map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.label} ({b.count.toLocaleString('en-US')})
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
                <p className="text-[11px] text-[#7E96B8]">
                  Unclassified records preserved. Snapshot {dataset.snapshot}.
                </p>
              </div>
            </details>
          </section>
        )}

        {/* 3. Optional extra content injected from UniverseStage (e.g., Diagnostics) */}
        {extraContent && (
          <section className="pt-4 border-t border-[#1A2538] space-y-3">{extraContent}</section>
        )}
      </MobileBottomSheet>
    </div>
  );
};
