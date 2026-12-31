import React from 'react';
import { Activity, X } from 'lucide-react';
import { DISCIPLINES } from '../data/disciplines';
import type { UniverseDiagnostics } from '../data/universeLayout';

interface UniverseDiagnosticsPanelProps {
  open: boolean;
  onToggleOpen: () => void;
  diagnostics: UniverseDiagnostics;
  renderedPubLinks: number;
  inline?: boolean;
}

const statusLabel = (s: 'loaded' | 'not_supplied' | 'invalid') =>
  s === 'loaded' ? 'Loaded' : s === 'invalid' ? 'Invalid' : 'Not supplied';

const statusColor = (s: 'loaded' | 'not_supplied' | 'invalid') =>
  s === 'loaded' ? 'text-[#4ADE80]' : s === 'invalid' ? 'text-[#F87171]' : 'text-[#8EA2BF]';

export const UniverseDiagnosticsPanel: React.FC<UniverseDiagnosticsPanelProps> = ({
  open,
  onToggleOpen,
  diagnostics,
  renderedPubLinks,
  inline = false,
}) => {
  const totalRenderedLinks = diagnostics.renderedObservedLinks.total + renderedPubLinks;
  const totalAvailableLinks = diagnostics.availableObservedLinks.total + renderedPubLinks;
  const maxDiscAvail = Math.max(
    1,
    ...DISCIPLINES.map((d) => diagnostics.observedByDiscipline[d.id]?.available || 0)
  );

  const panelBody = (
    <div
      className={
        inline
          ? 'w-full space-y-3 text-[#CBD5E1]'
          : 'w-[296px] max-w-[calc(100vw-24px)] max-h-[calc(100vh-248px)] overflow-y-auto commons-scroll rounded-lg bg-[#09101E] border border-[#243248] p-3 shadow-2xl space-y-3 text-[#CBD5E1]'
      }
    >
      {/* Header */}
      {!inline && (
        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#1B2639]">
          <span className="font-mono text-[10px] uppercase tracking-wider text-[#9EB2CE]">
            Graph &amp; Classification Diagnostics
          </span>
          <button
            type="button"
            onClick={onToggleOpen}
            aria-label="Close diagnostics"
            className="p-0.5 rounded text-[#7A8EA8] hover:text-white hover:bg-[#162236]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

            {/* 1. Coverage & Link Totals */}
            <div className="grid grid-cols-2 gap-2 font-mono text-[10px] tabular-nums">
              <div className="rounded bg-[#0D1627] border border-[#1B2639] p-2">
                <div className="text-[#7A8EA8] text-[9px] uppercase">Projects</div>
                <div className="text-[#F1F5F9] text-[12px] font-semibold mt-0.5">
                  {diagnostics.displayedProjects.toLocaleString('en-US')}
                </div>
                <div className="text-[#6E829E] text-[9px]">
                  of {diagnostics.loadedProjects.toLocaleString('en-US')} loaded
                </div>
              </div>
              <div className="rounded bg-[#0D1627] border border-[#1B2639] p-2">
                <div className="text-[#7A8EA8] text-[9px] uppercase">Prepared Links</div>
                <div className="text-[#67E8F9] text-[12px] font-semibold mt-0.5">
                  {totalRenderedLinks.toLocaleString('en-US')}
                </div>
                <div className="text-[#6E829E] text-[9px]">
                  of {totalAvailableLinks.toLocaleString('en-US')} available
                </div>
              </div>
            </div>

            {/* 2. By Relationship Type */}
            <div className="pt-1.5 border-t border-[#1B2639] space-y-1">
              <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#7A8EA8]">
                Prepared observed links by relationship
              </div>
              <div className="space-y-1 font-mono text-[10px] tabular-nums">
                {[
                  ['Funder → Project', diagnostics.renderedObservedLinks.funderProject, diagnostics.availableObservedLinks.funderProject],
                  ['Scientist → Project', diagnostics.renderedObservedLinks.scientistProject, diagnostics.availableObservedLinks.scientistProject],
                  ['Org → Project', diagnostics.renderedObservedLinks.orgProject, diagnostics.availableObservedLinks.orgProject],
                  ['Funder → Opportunity', diagnostics.renderedObservedLinks.funderOpportunity, diagnostics.availableObservedLinks.funderOpportunity],
                  ['Project → Publication', renderedPubLinks, renderedPubLinks],
                ].map(([label, ren, avail]) => (
                  <div key={String(label)} className="flex items-center justify-between gap-2">
                    <span className="text-[#B8C7DC]">{label}</span>
                    <span className="text-[#E2E8F0]">
                      {Number(ren).toLocaleString('en-US')}
                      <span className="text-[#647896]"> / {Number(avail).toLocaleString('en-US')}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* 3. Observed Links by Discipline */}
            <div className="pt-1.5 border-t border-[#1B2639] space-y-1.5">
              <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#7A8EA8]">
                Prepared observed links by discipline (prepared / avail)
              </div>
              <div className="space-y-1">
                {DISCIPLINES.map((d) => {
                  const row = diagnostics.observedByDiscipline[d.id] || { available: 0, rendered: 0 };
                  if (row.available === 0 && row.rendered === 0) return null;
                  const availPct = Math.max(2, (row.available / maxDiscAvail) * 100);
                  const renPct = row.available > 0 ? Math.min(availPct, (row.rendered / row.available) * availPct) : 0;
                  return (
                    <div key={d.id} className="space-y-0.5">
                      <div className="flex items-center justify-between gap-2 text-[9.5px] font-mono tabular-nums">
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <span className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: d.color }} />
                          <span className="truncate text-[#CBD5E1]">{d.shortLabel}</span>
                        </span>
                        <span className="text-[#E2E8F0] shrink-0">
                          {row.rendered.toLocaleString('en-US')}
                          <span className="text-[#647896]"> / {row.available.toLocaleString('en-US')}</span>
                        </span>
                      </div>
                      <div className="relative h-1.5 w-full rounded-full bg-[#131E31] overflow-hidden">
                        <div
                          className="absolute inset-y-0 left-0 rounded-full opacity-25"
                          style={{ width: `${availPct}%`, backgroundColor: d.color }}
                        />
                        <div
                          className="absolute inset-y-0 left-0 rounded-full"
                          style={{ width: `${renPct}%`, backgroundColor: d.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 4. Classification Provenance */}
            <div className="pt-1.5 border-t border-[#1B2639] space-y-1 font-mono text-[10px] tabular-nums">
              <div className="text-[9.5px] uppercase tracking-wider text-[#7A8EA8]">
                Connected Projects & Provenance
              </div>
              <div className="flex justify-between">
                <span className="text-[#9EB2CE]">Classified / Unclassified</span>
                <span className="text-[#E2E8F0]">
                  {diagnostics.connectedProjects.classified.toLocaleString('en-US')} /{' '}
                  {diagnostics.connectedProjects.unclassified.toLocaleString('en-US')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#4ADE80]">Source-reported</span>
                <span>{diagnostics.classificationBreakdown.sourceReported.toLocaleString('en-US')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#FCD34D]">AI-inferred</span>
                <span>{diagnostics.classificationBreakdown.aiInferred.toLocaleString('en-US')}</span>
              </div>
              {diagnostics.classificationBreakdown.provisional > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#F59E0B]">Provisional</span>
                  <span>{diagnostics.classificationBreakdown.provisional.toLocaleString('en-US')}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-[#94A3B8]">Unclassified</span>
                <span>{diagnostics.classificationBreakdown.unclassified.toLocaleString('en-US')}</span>
              </div>
              <div className="flex justify-between pt-0.5 text-[9.5px] text-[#7A8EA8]">
                <span>Multidisciplinary projects</span>
                <span>{diagnostics.multidisciplinaryProjects.toLocaleString('en-US')}</span>
              </div>
            </div>

            {/* 5. Recalculated Entity Profiles */}
            <div className="pt-1.5 border-t border-[#1B2639] font-mono text-[9.5px] tabular-nums space-y-0.5 text-[#8EA2BF]">
              <div className="uppercase tracking-wider text-[#7A8EA8] mb-0.5">
                Profiles Recalculated from Projects
              </div>
              <div>
                Funders: {diagnostics.entityProfilesRecalculated.funders.toLocaleString('en-US')} · Scientists:{' '}
                {diagnostics.entityProfilesRecalculated.scientists.toLocaleString('en-US')} · Orgs:{' '}
                {diagnostics.entityProfilesRecalculated.organizations.toLocaleString('en-US')}
              </div>
            </div>

            {/* 6. Active Engine & Optional Sidecars */}
            <div className="pt-1.5 border-t border-[#1B2639] font-mono text-[9.5px] space-y-1">
              <div className="uppercase tracking-wider text-[#7A8EA8]">
                Classification Engine & Sidecars
              </div>
              <div className="text-[#8EA2BF] break-all">Build: {import.meta.env.VITE_ASEH_BUILD_SHA?.slice(0,12) || 'preview'} · {import.meta.env.VITE_ASEH_BUILD_AT || 'unknown build time'}</div>
              <div className="flex justify-between">
                <span className="text-[#9EB2CE]">Active engine</span>
                <span className="text-[#F1F5F9] font-medium">{diagnostics.activeEngineVersion}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9EB2CE]">Mode</span>
                <span className="text-[#CBD5E1]">
                  {diagnostics.classificationMode === 'source_only' ? 'Source and provider taxonomy only' : 'Inferred + source'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9EB2CE]">Phase 2C sidecar</span>
                <span className={statusColor(diagnostics.phase2cStatus)}>
                  {statusLabel(diagnostics.phase2cStatus)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9EB2CE]">Phase 2D sidecar</span>
                <span className={statusColor(diagnostics.phase2dStatus)}>
                  {statusLabel(diagnostics.phase2dStatus)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9EB2CE]">Phase 2G evidence sidecar</span>
                <span className={statusColor(diagnostics.phase2gStatus || 'not_supplied')}>{statusLabel(diagnostics.phase2gStatus || 'not_supplied')}</span>
              </div>
              <div className="text-[9px] text-[#6E829E] leading-snug pt-0.5">
                {diagnostics.sidecarDetail}
              </div>
            </div>
    </div>
  );

  if (inline) {
    return panelBody;
  }

  return (
    <div className="flex flex-col items-end" aria-label="Graph diagnostics panel">
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={open}
        aria-controls="universe-diagnostics-panel"
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#09101E] border border-[#29384F] text-[11px] font-medium text-[#E2E8F0] hover:bg-[#132035] hover:border-[#3D5578] transition-colors shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]"
      >
        <Activity className="w-3.5 h-3.5 text-[#67E8F9]" aria-hidden="true" />
        <span>Diagnostics</span>
      </button>

      <div
        id="universe-diagnostics-panel"
        aria-hidden={!open}
        className={`grid transition-[grid-template-rows,opacity,transform] duration-200 ease-out origin-top-right ${
          open
            ? 'grid-rows-[1fr] opacity-100 translate-y-0 mt-1.5 pointer-events-auto'
            : 'grid-rows-[0fr] opacity-0 -translate-y-1 mt-0 pointer-events-none'
        }`}
      >
        <div className="overflow-hidden">{panelBody}</div>
      </div>
    </div>
  );
};


