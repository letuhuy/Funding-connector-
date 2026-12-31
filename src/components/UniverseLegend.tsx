import React from 'react';
import { BookOpen, Eye, EyeOff, X } from 'lucide-react';
import { DISCIPLINES, type DisciplineId } from '../data/disciplines';
import type { UniverseNodeKind } from '../data/universeLayout';
import type { UniverseLayers } from './ScientificUniverse';
import { EntityShapeGlyph } from './EntityShapeGlyph';

interface UniverseLegendProps {
  open: boolean;
  onToggleOpen: () => void;
  mode: '2d' | '3d' | 'text';
  layers: UniverseLayers;
  onToggleLayer: (k: keyof UniverseLayers) => void;
  filterDiscipline: DisciplineId | null;
  onSelectFilterDiscipline: (id: DisciplineId | null) => void;
  hiddenDisciplines: Set<DisciplineId>;
  onToggleHideDiscipline: (id: DisciplineId) => void;
  filterKind: UniverseNodeKind | null;
  onSelectFilterKind: (k: UniverseNodeKind | null) => void;
  onClearAllFilters: () => void;
  disciplineCounts: Record<DisciplineId, number>;
  classificationStats: {
    observedProjects: number;
    inferredProjects: number;
    missingProjects: number;
    multidisciplinaryNodes: number;
  };
  classificationMode?: 'phase2b_inferred' | 'source_only';
  multidisciplinaryMode?: boolean;
  provenanceBreakdown?: {
    sourceReported: number;
    aiInferred: number;
    provisional: number;
    unclassified: number;
  };
  activeEngineVersion?: string;
  inline?: boolean;
}

const ENTITY_LEGEND_ITEMS: Array<{
  kind: UniverseNodeKind;
  layerKey: keyof UniverseLayers;
  label: string;
  shape3D: string;
  shape2D: string;
}> = [
  { kind: 'funder', layerKey: 'funders', label: 'Funding agencies', shape3D: 'Starburst', shape2D: 'Star' },
  { kind: 'scientist', layerKey: 'scientists', label: 'Scientists', shape3D: 'Human figure', shape2D: 'Silhouette' },
  { kind: 'institution', layerKey: 'institutions', label: 'Universities & orgs', shape3D: 'Cube', shape2D: 'Square' },
  { kind: 'project', layerKey: 'projects', label: 'Research projects', shape3D: 'Sphere', shape2D: 'Circle' },
  { kind: 'opportunity', layerKey: 'opportunities', label: 'Open opportunities', shape3D: 'Ring', shape2D: 'Outlined ring' },
];

export const UniverseLegend: React.FC<UniverseLegendProps> = ({
  open,
  onToggleOpen,
  mode,
  layers,
  onToggleLayer,
  filterDiscipline,
  onSelectFilterDiscipline,
  hiddenDisciplines,
  onToggleHideDiscipline,
  filterKind,
  onSelectFilterKind,
  onClearAllFilters,
  disciplineCounts,
  classificationStats,
  classificationMode = 'phase2b_inferred',
  multidisciplinaryMode = false,
  provenanceBreakdown,
  activeEngineVersion,
  inline = false,
}) => {
  const hasFilters =
    filterDiscipline !== null || filterKind !== null || hiddenDisciplines.size > 0;

  const panelBody = (
    <div
      className={
        inline
          ? 'w-full space-y-4 text-[#CBD5E1]'
          : 'w-[262px] max-w-[calc(100vw-24px)] max-h-[calc(100vh-236px)] overflow-y-auto commons-scroll rounded-lg bg-[#09101E]/96 border border-[#243248] p-3 shadow-2xl space-y-3 text-[#CBD5E1]'
      }
    >
      {/* Header + Reset (hidden in inline sheet because sheet provides header) */}
      {!inline ? (
        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#1B2639]">
          <span className="font-mono text-[10px] uppercase tracking-wider text-[#9EB2CE]">
            {mode === '3d' ? '3D Universe Key' : '2D Network Key'}
          </span>
          <div className="flex items-center gap-1">
            {hasFilters && (
              <button
                type="button"
                onClick={onClearAllFilters}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono text-[#E2E8F0] bg-[#162742] hover:bg-[#1E3559]"
                aria-label="Clear all legend filters"
              >
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={onToggleOpen}
              aria-label="Collapse legend"
              className="p-0.5 rounded text-[#7A8EA8] hover:text-white hover:bg-[#162236]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : (
        hasFilters && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[#9EB2CE]">Active filters applied</span>
            <button
              type="button"
              onClick={onClearAllFilters}
              className="min-h-[40px] px-3 rounded-lg text-xs font-medium text-[#E2E8F0] bg-[#162742] hover:bg-[#1E3559]"
            >
              Reset filters
            </button>
          </div>
        )
      )}

            {/* 1. Entity Types & Shapes (highlight OR hide/show) */}
            <div>
              <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#7A8EA8] mb-1.5">
                Entity Types · Click to highlight
              </div>
              <div className="space-y-0.5">
                {ENTITY_LEGEND_ITEMS.map((item) => {
                  const isHighlighted = filterKind === item.kind;
                  const isLayerVisible = layers[item.layerKey];
                  const isDimmed = filterKind !== null && !isHighlighted;
                  return (
                    <div
                      key={item.kind}
                      className={`flex items-center gap-1 rounded px-1 py-0.5 transition-colors ${
                        isHighlighted ? 'bg-[#172842]' : 'hover:bg-[#121D30]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectFilterKind(isHighlighted ? null : item.kind)}
                        aria-pressed={isHighlighted}
                        className={`flex-1 flex items-center justify-between gap-2 text-left min-w-0 ${
                          inline ? 'min-h-[44px] text-[13px] py-2' : 'text-[11px] py-0.5'
                        } ${
                          isHighlighted
                            ? 'text-white font-medium'
                            : !isLayerVisible || isDimmed
                              ? 'text-[#556882]'
                              : 'text-[#CBD5E1]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <EntityShapeGlyph
                            kind={item.kind}
                            color={isHighlighted ? '#F8FAFC' : isLayerVisible ? '#CBD5E1' : '#475569'}
                            size={13}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        <span className={`font-mono text-[#6E829E] shrink-0 ${inline ? 'text-[10.5px]' : 'text-[9px]'}`}>
                          {mode === '3d' ? item.shape3D : item.shape2D}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleLayer(item.layerKey)}
                        aria-label={`${isLayerVisible ? 'Hide' : 'Show'} ${item.label}`}
                        title={`${isLayerVisible ? 'Hide' : 'Show'} layer`}
                        className={`rounded transition-colors shrink-0 flex items-center justify-center ${
                          inline ? 'min-h-[44px] min-w-[44px]' : 'p-1'
                        } ${
                          isLayerVisible
                            ? 'text-[#7A8EA8] hover:text-white'
                            : 'text-[#475569] hover:text-[#CBD5E1]'
                        }`}
                      >
                        {isLayerVisible ? <Eye className={inline ? 'w-4 h-4' : 'w-3 h-3'} /> : <EyeOff className={inline ? 'w-4 h-4' : 'w-3 h-3'} />}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 2. Scientific Disciplines & Colors (highlight OR hide/show) */}
            <div className="pt-2 border-t border-[#1B2639]">
              <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#7A8EA8] mb-1.5">
                Disciplines & classification status
              </div>
              <div className="space-y-0.5">
                {DISCIPLINES.map((d) => {
                  const isHighlighted = filterDiscipline === d.id;
                  const isHidden = hiddenDisciplines.has(d.id);
                  const isDimmed = (filterDiscipline !== null && !isHighlighted) || isHidden;
                  return (
                    <div
                      key={d.id}
                      className={`flex items-center gap-1 rounded px-1 py-0.5 transition-colors ${
                        isHighlighted ? 'bg-[#172842]' : 'hover:bg-[#121D30]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectFilterDiscipline(isHighlighted ? null : d.id)}
                        aria-pressed={isHighlighted}
                        className={`flex-1 flex items-center justify-between gap-2 text-left min-w-0 ${
                          inline ? 'min-h-[44px] text-[13px] py-2' : 'text-[10.5px] py-0.5'
                        } ${
                          isHighlighted
                            ? 'text-white font-medium'
                            : isDimmed
                              ? 'text-[#556882]'
                              : 'text-[#CBD5E1]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-sm shrink-0"
                            style={{ backgroundColor: d.color, opacity: isDimmed ? 0.28 : 1 }}
                          />
                          <span className={`truncate ${isHidden ? 'line-through' : ''}`}>
                            {d.id === 'unclassified' ? 'Unclassified (status)' : d.shortLabel}
                          </span>
                        </span>
                        <span className={`font-mono tabular-nums text-[#6E829E] shrink-0 ${inline ? 'text-[11px]' : 'text-[9.5px]'}`}>
                          {(disciplineCounts[d.id] || 0).toLocaleString('en-US')}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleHideDiscipline(d.id)}
                        aria-label={`${isHidden ? 'Show' : 'Hide'} ${d.label}`}
                        title={`${isHidden ? 'Show' : 'Hide'} discipline`}
                        className={`rounded transition-colors shrink-0 flex items-center justify-center ${
                          inline ? 'min-h-[44px] min-w-[44px]' : 'p-1'
                        } ${
                          isHidden
                            ? 'text-[#475569] hover:text-[#CBD5E1]'
                            : 'text-[#7A8EA8] hover:text-white'
                        }`}
                      >
                        {isHidden ? <EyeOff className={inline ? 'w-4 h-4' : 'w-3 h-3'} /> : <Eye className={inline ? 'w-4 h-4' : 'w-3 h-3'} />}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. Connection Encoding */}
            <div className="pt-2 border-t border-[#1B2639] space-y-1.5 text-[10px]">
              <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#7A8EA8]">
                Connections & Encoding
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2">
                  <span className="w-5 h-[2px] bg-[#60A5FA] inline-block rounded-full" />
                  <span>Observed link (colored by connected project)</span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2">
                  <span className="w-5 border-t-2 border-dashed border-[#22C55E] inline-block" />
                  <span>Inferred / potential match</span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2">
                  <span className="inline-flex h-1.5 w-5 rounded-full overflow-hidden">
                    <span className="flex-1 bg-[#10B981]" />
                    <span className="flex-1 bg-[#F59E0B]" />
                    <span className="flex-1 bg-[#8B5CF6]" />
                  </span>
                  <span>Multidisciplinary arcs{multidisciplinaryMode ? ' + bridges' : ''}</span>
                </span>
              </div>
              <div className="pt-1 border-t border-[#172133] space-y-0.5 text-[9.5px] text-[#8EA2BF]">
                <div>Solid relationships = observed · Dashed matches = inferred</div>
                <div>Discipline bridges: solid = source/provider taxonomy; dashed = provisional</div>
                <div>Colors can be inferred even on observed links. Provider taxonomy may be text-mined.</div>
                <div>Node shape = entity type · Color = discipline</div>
                <div>Compatibility: green strong · amber moderate · red weak</div>
              </div>
            </div>

            {/* 4. Provenance summary */}
            <div className="pt-2 border-t border-[#1B2639] font-mono text-[9.5px] text-[#7A8EA8] space-y-0.5 tabular-nums">
              {activeEngineVersion && (
                <div className="text-[#CBD5E1] font-medium mb-0.5">
                  {activeEngineVersion} · {classificationMode === 'source_only' ? 'Source only' : 'Inferred + source'}
                </div>
              )}
              <div>
                Source / provider-mapped:{' '}
                {(provenanceBreakdown?.sourceReported ?? classificationStats.observedProjects).toLocaleString('en-US')}
              </div>
              <div>
                AI-inferred:{' '}
                {(provenanceBreakdown?.aiInferred ?? classificationStats.inferredProjects).toLocaleString('en-US')}
              </div>
              {(provenanceBreakdown?.provisional ?? 0) > 0 && (
                <div>
                  Provisional: {provenanceBreakdown!.provisional.toLocaleString('en-US')}
                </div>
              )}
              <div>
                Unclassified:{' '}
                {(provenanceBreakdown?.unclassified ?? classificationStats.missingProjects).toLocaleString('en-US')}
              </div>
            </div>
    </div>
  );

  if (inline) {
    return panelBody;
  }

  return (
    <div className="flex flex-col items-end" aria-label="Graph legend and filters">
      {/* Compact unobtrusive collapsed button (always visible to reopen) */}
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={open}
        aria-controls="universe-legend-panel"
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#09101E] border border-[#29384F] text-[11px] font-medium text-[#E2E8F0] hover:bg-[#132035] hover:border-[#3D5578] transition-colors shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]"
      >
        <BookOpen className="w-3.5 h-3.5 text-[#9EB2CE]" aria-hidden="true" />
        <span>Legend</span>
        {hasFilters && !open && (
          <span
            className="w-1.5 h-1.5 rounded-full bg-[#10B981]"
            title="Active filters preserved"
            aria-label="Filters active"
          />
        )}
      </button>

      {/* Smoothly animated collapsible drawer (solid dark surface — zero backdrop-filter over WebGL) */}
      <div
        id="universe-legend-panel"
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


