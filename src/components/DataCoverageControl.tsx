import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Database, Trash2, X } from 'lucide-react';
import type { AsehDataset } from '../types/commons';
import type { UniverseDisplayStats } from '../data/universeLayout';
import { COVERAGE_PRESETS, type CoverageLoadProgress, getTargetCountForPercent } from '../data/progressiveCoverage';

export interface SearchScopeInfo {
  mode: 'loaded_subset' | 'full_archive';
  loadedInternational: number;
  availableInternational: number;
  percent: number;
  semanticIndexed?: number;
  semanticTotal?: number;
  semanticCapped?: boolean;
}

interface DataCoverageControlProps {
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
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${mb.toFixed(mb >= 10 ? 1 : 2)} MB`;
}

export const DataCoverageControl: React.FC<DataCoverageControlProps> = ({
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
}) => {
  const [open, setOpen] = useState(false);
  const [draftPct, setDraftPct] = useState(percent);

  useEffect(() => {
    setDraftPct(percent);
  }, [percent]);

  const expansion = dataset.expansion;
  if (!expansion) return null;

  const cov = dataset.coverage;
  const available = cov?.availableInternational ?? expansion.counts.project;
  const loadedIntl = cov?.selectedInternational ?? Math.max(0, dataset.projects.length - (cov?.baselineProjects ?? 0));
  const baselineCount = cov?.baselineProjects ?? Math.max(0, dataset.projects.length - loadedIntl);
  const totalBatches = cov?.totalBatches ?? expansion.batches.filter((b) => !b.overview).length;
  const cachedBatches = cov?.cachedBatches ?? 0;
  const isFull = cov?.isFullArchive ?? false;
  const displayedProjects = displayStats?.displayedProjects ?? dataset.projects.length;
  const clusteredMode = displayStats?.clusteredMode ?? false;

  const targetCountPreview = getTargetCountForPercent(expansion, draftPct);
  const progressPct =
    loading && progress
      ? progress.neededBatches > 0
        ? Math.min(99, Math.max(4, Math.round(((progress.loadedBatches - (cov?.loadedBatches ?? 0) + 1) / progress.neededBatches) * 100)))
        : progress.phase === 'indexing'
          ? 92
          : 45
      : 0;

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

  return (
    <div className="relative shrink-0 border-b border-[#1A2538] bg-[#070C17] text-[11px] text-[#8EA2BF] z-20">
      {/* Compact Collapsible Summary Bar */}
      <div className="w-full px-3 sm:px-6 py-1.5 flex items-center justify-between gap-2 min-h-[34px]">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="data-coverage-drawer"
          onClick={() => setOpen((o) => !o)}
          className="flex-1 min-w-0 flex items-center gap-2 text-left hover:text-[#F5EFE0] transition-colors"
        >
          <Database className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
          <span className="font-medium text-[#E7ECF2] whitespace-nowrap">Scientific Universe</span>
          <span className="font-mono tabular-nums text-[#D4AF37] whitespace-nowrap">{percent}%</span>
          <span className="hidden xs:inline sm:inline font-mono tabular-nums text-[#7E96B8] truncate">
            · {loadedIntl.toLocaleString('en-US')} / {available.toLocaleString('en-US')} intl
            {displayedProjects < dataset.projects.length
              ? ` · ${displayedProjects.toLocaleString('en-US')} displayed`
              : ''}
          </span>
          {loading && (
            <span className="hidden md:inline font-mono text-[10px] text-[#67E8F9] truncate">
              · {progress?.label || 'Loading…'}
            </span>
          )}
          <span className="ml-auto shrink-0 inline-flex items-center gap-1 text-[10px] font-mono text-[#7E96B8]">
            <span className="hidden sm:inline">{open ? 'Hide' : 'Coverage'}</span>
            {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </span>
        </button>

        {loading && (
          <button
            type="button"
            onClick={onCancelLoad}
            className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#7F1D1D] bg-[#1F0F12] text-[#FCA5A5] hover:bg-[#31161B] font-mono text-[10px]"
          >
            <X className="w-3 h-3" /> Cancel
          </button>
        )}
      </div>

      {/* Subtle hairline progress bar while loading */}
      {loading && (
        <div className="h-[2px] w-full bg-[#131D30] overflow-hidden">
          <div
            className="h-full bg-[#D4AF37] transition-all duration-200"
            style={{ width: `${Math.max(5, progressPct)}%` }}
          />
        </div>
      )}

      {/* Expanded Coverage Control Drawer */}
      {open && (
        <div
          id="data-coverage-drawer"
          className="px-3 sm:px-6 pb-3 pt-2 border-t border-[#141E30] bg-[#09101E] space-y-3"
        >
          {/* Slider + Live Target Readout */}
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <label htmlFor="coverage-slider" className="text-[11px] font-medium text-[#E7ECF2]">
                International archive coverage
              </label>
              <span className="font-mono text-[11px] tabular-nums text-[#CBD5E1]">
                <span className="text-[#D4AF37] font-medium">{draftPct}%</span> ·{' '}
                {targetCountPreview.toLocaleString('en-US')} / {available.toLocaleString('en-US')} records
              </span>
            </div>

            <div className="flex items-center gap-3">
              <input
                id="coverage-slider"
                type="range"
                min={1}
                max={100}
                step={1}
                value={draftPct}
                aria-label="Data coverage percentage"
                onChange={(e) => setDraftPct(Number(e.target.value))}
                onPointerUp={(e) => commitSlider(Number((e.target as HTMLInputElement).value))}
                onKeyUp={(e) => {
                  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
                    commitSlider(Number((e.target as HTMLInputElement).value));
                  }
                }}
                className="flex-1 min-w-0 h-1.5 rounded-full appearance-none bg-[#1B2840] accent-[#D4AF37] cursor-pointer"
              />
              {draftPct !== percent && !loading && (
                <button
                  type="button"
                  onClick={() => commitSlider(draftPct)}
                  className="px-2.5 py-1 rounded bg-[#D4AF37] hover:bg-[#E5C151] text-[#09101E] font-mono text-[10.5px] font-semibold whitespace-nowrap shrink-0"
                >
                  Apply {draftPct}%
                </button>
              )}
            </div>

            {/* Quick-selection preset buttons */}
            <div className="flex flex-wrap items-center gap-1.5">
              {COVERAGE_PRESETS.map((preset) => {
                const active = percent === preset && !loading;
                const pending = draftPct === preset && loading;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => commitSlider(preset)}
                    aria-pressed={active}
                    className={`px-2 py-0.5 rounded font-mono text-[10.5px] tabular-nums border transition-colors ${
                      active
                        ? 'bg-[#D4AF37] text-[#09101E] border-[#D4AF37] font-semibold'
                        : pending
                          ? 'bg-[#1D2D48] text-[#67E8F9] border-[#3B5B82]'
                          : 'bg-[#0C1526] text-[#9BB0CB] border-[#223047] hover:text-white hover:border-[#3B5275]'
                    }`}
                  >
                    {preset}%
                  </button>
                );
              })}
              <span className="ml-auto text-[10px] text-[#6E83A0]">
                Deterministic stratified sample · monotonic growth
              </span>
            </div>
          </div>

          {/* Honest Unboxed 3-Column Metrics: Available · Loaded · Displayed */}
          <div className="grid grid-cols-3 gap-3 pt-2 border-t border-[#152033]">
            <div>
              <div className="text-[9.5px] font-mono uppercase tracking-wider text-[#6E83A0]">Available</div>
              <div className="font-mono text-[13px] tabular-nums text-[#E7ECF2] font-medium mt-0.5">
                {available.toLocaleString('en-US')}
              </div>
              <div className="text-[9.5px] text-[#6E83A0] truncate">
                NIH + CORDIS ({totalBatches} batches)
              </div>
            </div>
            <div>
              <div className="text-[9.5px] font-mono uppercase tracking-wider text-[#6E83A0]">Loaded</div>
              <div className="font-mono text-[13px] tabular-nums text-[#D4AF37] font-medium mt-0.5">
                {loadedIntl.toLocaleString('en-US')}
              </div>
              <div className="text-[9.5px] text-[#6E83A0] truncate">
                +{baselineCount.toLocaleString('en-US')} baseline · {cov?.yearsLoaded ?? 0} yrs
              </div>
            </div>
            <div>
              <div className="text-[9.5px] font-mono uppercase tracking-wider text-[#6E83A0]">Displayed</div>
              <div className="font-mono text-[13px] tabular-nums text-[#86EFAC] font-medium mt-0.5">
                {displayedProjects.toLocaleString('en-US')}
              </div>
              <div className="text-[9.5px] text-[#6E83A0] truncate">
                {clusteredMode ? 'Cluster LOD + zoom' : 'All projects shown'}
              </div>
            </div>
          </div>

          {/* Live Progress Details */}
          {loading && progress && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#152033] text-[10.5px] font-mono text-[#67E8F9]">
              <span>
                {progress.label} · {progress.loadedBatches}/{totalBatches} batches in session ·{' '}
                {formatBytes(progress.bytesDownloaded)} transferred
              </span>
              <button
                type="button"
                onClick={onCancelLoad}
                className="px-2 py-0.5 rounded border border-[#7F1D1D] text-[#FCA5A5] hover:bg-[#2B1418]"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Strata, Cache & Scope Footer */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 pt-2 border-t border-[#152033] text-[10px] font-mono text-[#7E96B8]">
            <div className="space-x-2">
              {providerSummary && <span>{providerSummary}</span>}
              <span>· {isFull ? 'Full archive loaded' : 'Search covers loaded subset'}</span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="tabular-nums">
                Cache: {cachedBatches}/{totalBatches} batches ({formatBytes(cacheStats.bytes)})
                {!cacheStats.persistentApi ? ' · memory' : ''}
              </span>
              {cacheStats.count > 0 && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={onClearCache}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#2A384E] text-[#9BB0CB] hover:text-white hover:border-[#475D80] disabled:opacity-40"
                  title="Clear locally cached expansion batches"
                >
                  <Trash2 className="w-2.5 h-2.5" /> Clear cache
                </button>
              )}
            </div>
          </div>

          {/* Optional Legacy Single-Batch Inspector */}
          <details className="pt-1 border-t border-[#131C2D] text-[10px] text-[#6E83A0]">
            <summary className="cursor-pointer hover:text-[#CBD5E1] select-none w-fit">
              Inspect single source batch
            </summary>
            <div className="pt-2 flex flex-wrap items-center gap-2">
              <select
                aria-label="International project batch"
                disabled={loading}
                value={dataset.activeBatch}
                onChange={(e) => onSelectLegacyBatch(e.target.value)}
                className="max-w-[260px] rounded border border-[#30415C] bg-[#0E1729] text-[#E7ECF2] px-2 py-1 text-[10.5px]"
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
              <span>Partial expansion: NIH + CORDIS · Unclassified records preserved</span>
            </div>
          </details>
        </div>
      )}

      {error && (
        <div role="alert" className="px-3 sm:px-6 pb-1.5 text-[10.5px] font-mono text-[#F87171]">
          {error}
        </div>
      )}
    </div>
  );
};
