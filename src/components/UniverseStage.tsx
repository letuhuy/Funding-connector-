import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Landmark,
  RotateCcw,
  Search,
} from 'lucide-react';
import type {
  AsehDataset,
  FunderProfile,
  MatchWeights,
  PublicationEntity,
  ScientistProfile,
  ScientificQuestion,
  SelectedEntity,
  UserPerspective,
} from '../types/commons';
import {
  buildQuestionPositions,
  buildUniverseLayout,
  type UniverseNodeKind,
  type UniverseNodeRecord,
  type Vec3,
} from '../data/universeLayout';
import {
  DISCIPLINE_BY_ID,
  classifyDisciplines,
  type DisciplineId,
} from '../data/disciplines';
import {
  interpolateCompatibilityColor,
  matchFunderToProject,
  matchScientistToOpportunity,
} from '../data/matchingEngine';
import { STORAGE_KEYS } from '../data/defaults';
import {
  ScientificUniverse,
  type MatchmakingEdge,
  type SharedUniverseFocus,
  type UniverseLayers,
} from './ScientificUniverse';
import { UniverseFallback2D } from './UniverseFallback2D';
import { UniverseLegend } from './UniverseLegend';
import { EntityShapeGlyph } from './EntityShapeGlyph';

interface UniverseStageProps {
  dataset: AsehDataset;
  scientistProfile: ScientistProfile;
  funderProfile: FunderProfile;
  weights: MatchWeights;
  localQuestions: ScientificQuestion[];
  livePublications: PublicationEntity[];
  pubLoading: boolean;
  layers: UniverseLayers;
  onToggleLayer: (k: keyof UniverseLayers) => void;
  selectedEntity: SelectedEntity | null;
  onSelectEntity: (ent: SelectedEntity) => void;
  onLaunchPerspective: (p: UserPerspective) => void;
  mode: '2d' | '3d';
  onChangeMode: (m: '2d' | '3d') => void;
  webglSupported: boolean;
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
  isReturningFromNetwork?: boolean;
}

function getSelectedId(entity: SelectedEntity | null): string | null {
  if (!entity) return null;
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
}

export const UniverseStage: React.FC<UniverseStageProps> = ({
  dataset,
  scientistProfile,
  funderProfile,
  weights,
  localQuestions,
  livePublications,
  pubLoading,
  layers,
  onToggleLayer,
  selectedEntity,
  onSelectEntity,
  onLaunchPerspective,
  mode,
  onChangeMode,
  webglSupported,
  reducedMotion,
  onToggleReducedMotion,
  isReturningFromNetwork,
}) => {
  // Compute deterministic layout ONCE for both 2D and 3D modes (zero reload / refetch!)
  const layout = useMemo(() => buildUniverseLayout(dataset), [dataset]);
  const questionNodes = useMemo(
    () => buildQuestionPositions(localQuestions, layout.clusters),
    [localQuestions, layout.clusters]
  );

  const publicationNodes = useMemo<UniverseNodeRecord[]>(() => {
    return livePublications.map((pub, idx) => {
      const classification = classifyDisciplines(pub.concepts, pub.title, pub.id);
      const ang = (idx / Math.max(1, livePublications.length)) * Math.PI * 2 + 0.4;
      const r = 48 + (idx % 2) * 14;
      return {
        id: pub.id,
        kind: 'publication',
        label: pub.title,
        subtitle: `${pub.authors[0] || 'Author'} · ${pub.year || 'n.d.'} · OpenAlex (CC0 live)`,
        pos: { x: Math.cos(ang) * r, y: 28 + (idx % 3) * 4, z: Math.sin(ang) * r },
        size: 0.72,
        clusterId: classification.primaryId,
        discipline: DISCIPLINE_BY_ID.get(classification.primaryId)!.shortLabel,
        classification,
        amount: null,
        currency: null,
        searchText: `${pub.title} ${pub.authors.join(' ')} ${pub.concepts.join(' ')}`.toLowerCase(),
        entity: { kind: 'publication', item: pub },
      };
    });
  }, [livePublications]);

  const matchmakingEdges = useMemo<MatchmakingEdge[]>(() => {
    const out: MatchmakingEdge[] = [];
    if (!layers.matchmakingLinks) return out;

    const sciScored = layout.opportunities
      .filter((op) => op.entity.kind === 'opportunity')
      .map((op) => ({
        op,
        m: op.entity.kind === 'opportunity' ? matchScientistToOpportunity(scientistProfile, op.entity.item, weights) : null,
      }))
      .filter((x) => (x.m?.score ?? 0) >= 48)
      .sort((a, b) => (b.m?.score ?? 0) - (a.m?.score ?? 0))
      .slice(0, 18);

    for (const item of sciScored) {
      const score = item.m?.score ?? 50;
      out.push({
        from: { x: 0, y: 26, z: 0 },
        to: item.op.pos,
        colorHex: interpolateCompatibilityColor(score, true),
        label: item.op.label,
        score,
      });
    }

    const funScored = layout.projects
      .filter((p) => p.entity.kind === 'project')
      .map((p) => ({
        p,
        m: p.entity.kind === 'project' ? matchFunderToProject(funderProfile, p.entity.item, weights) : null,
      }))
      .filter((x) => (x.m?.score ?? 0) >= 52)
      .sort((a, b) => (b.m?.score ?? 0) - (a.m?.score ?? 0))
      .slice(0, 18);

    for (const item of funScored) {
      const score = item.m?.score ?? 52;
      out.push({
        from: { x: 0, y: -22, z: 0 },
        to: item.p.pos,
        colorHex: interpolateCompatibilityColor(score, true),
        label: item.p.label,
        score,
      });
    }
    return out;
  }, [layers.matchmakingLinks, layout.opportunities, layout.projects, scientistProfile, funderProfile, weights]);

  // Shared UI & filter state preserved seamlessly across 2D <-> 3D!
  const [legendOpen, setLegendOpen] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.legendOpen);
      if (saved === 'true') return true;
      if (saved === 'false') return false;
    } catch {}
    // Default to collapsed on mobile devices for unobstructed exploration
    return typeof window !== 'undefined' ? window.innerWidth >= 768 : true;
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.legendOpen, String(legendOpen));
    } catch {}
  }, [legendOpen]);

  const [dockOpen, setDockOpen] = useState(true);
  const [lod, setLod] = useState<'overview' | 'intermediate' | 'close'>('overview');
  const [filterDiscipline, setFilterDiscipline] = useState<DisciplineId | null>(null);
  const [hiddenDisciplines, setHiddenDisciplines] = useState<Set<DisciplineId>>(new Set());
  const [filterKind, setFilterKind] = useState<UniverseNodeKind | null>(null);
  const [searchText, setSearchText] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);

  // Shared camera area-of-focus preserved across 2D <-> 3D switches
  const focusRef = useRef<SharedUniverseFocus>({ x: 0, y: 0, z: 0, dist: 158 });
  const [flyToCommand, setFlyToCommand] = useState<{ seq: number; pos: Vec3 } | null>(null);
  const [resetCommand, setResetCommand] = useState(0);
  const [perspectiveCommand, setPerspectiveCommand] = useState<{ seq: number; perspective: UserPerspective } | null>(null);
  const [isTransitioningMode, setIsTransitioningMode] = useState(false);
  const seqRef = useRef(0);

  const selectedEntityId = getSelectedId(selectedEntity);

  // Smooth animated transition when toggling between 2D and 3D
  const handleSwitchMode = (next: '2d' | '3d') => {
    if (next === mode) return;
    if (reducedMotion) {
      onChangeMode(next);
      return;
    }
    setIsTransitioningMode(true);
    window.setTimeout(() => {
      onChangeMode(next);
      window.setTimeout(() => setIsTransitioningMode(false), 180);
    }, 140);
  };

  const handleToggleHideDiscipline = (id: DisciplineId) => {
    setHiddenDisciplines((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleClearAllFilters = () => {
    setFilterDiscipline(null);
    setHiddenDisciplines(new Set());
    setFilterKind(null);
  };

  const searchResults = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (q.length < 2) return [];
    const out: UniverseNodeRecord[] = [];
    const pool = [
      ...layout.funders,
      ...layout.opportunities,
      ...layout.projects,
      ...layout.scientists,
      ...layout.institutions,
      ...questionNodes,
    ];
    for (const r of pool) {
      if (hiddenDisciplines.has(r.classification.primaryId)) continue;
      if (r.searchText.includes(q)) {
        out.push(r);
        if (out.length >= 12) break;
      }
    }
    return out;
  }, [layout, questionNodes, searchText, hiddenDisciplines]);

  // Keyboard shortcuts (H = Controls, L = Legend, 2/3 = mode)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'h' || e.key === 'H') setDockOpen((o) => !o);
      else if (e.key === 'l' || e.key === 'L') setLegendOpen((o) => !o);
      else if (e.key === '2') handleSwitchMode('2d');
      else if (e.key === '3' && webglSupported) handleSwitchMode('3d');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const counts = useMemo(() => {
    let visNodes = 0;
    let visEdges = 0;
    if (layers.funders) visNodes += layout.nodeCountByKind.funder;
    if (layers.projects) visNodes += layout.nodeCountByKind.project;
    if (layers.scientists) visNodes += layout.nodeCountByKind.scientist;
    if (layers.institutions) visNodes += layout.nodeCountByKind.institution;
    if (layers.opportunities) visNodes += layout.nodeCountByKind.opportunity;
    if (layers.questions) visNodes += questionNodes.length;
    if (layers.publications) visNodes += publicationNodes.length;
    if (layers.observedLinks) {
      if (layers.funders && layers.projects) visEdges += layout.edges.funding.length;
      if (layers.scientists) visEdges += layout.edges.scientist.length;
      if (layers.institutions) visEdges += layout.edges.institution.length;
      if (layers.opportunities) visEdges += layout.edges.opportunity.length;
    }
    if (layers.matchmakingLinks) visEdges += matchmakingEdges.length;
    return { visNodes, visEdges };
  }, [layers, layout, questionNodes.length, publicationNodes.length, matchmakingEdges.length]);

  const entityButtons: Array<{ key: keyof UniverseLayers; kind: UniverseNodeKind; label: string; count: number }> = [
    { key: 'funders', kind: 'funder', label: 'Funders', count: layout.nodeCountByKind.funder },
    { key: 'projects', kind: 'project', label: 'Projects', count: layout.nodeCountByKind.project },
    { key: 'scientists', kind: 'scientist', label: 'Scientists', count: layout.nodeCountByKind.scientist },
    { key: 'institutions', kind: 'institution', label: 'Orgs', count: layout.nodeCountByKind.institution },
    { key: 'opportunities', kind: 'opportunity', label: 'Open Calls', count: layout.nodeCountByKind.opportunity },
  ];

  return (
    <div className="relative w-full h-full min-h-[calc(100vh-56px)] bg-[#060A13] overflow-hidden select-none text-[#E7ECF2]">
      {/* Active Viewport (smooth morph fade/scale between 2D and 3D) */}
      <div
        className={`absolute inset-0 transition-[opacity,transform] duration-200 ease-out ${
          isTransitioningMode ? 'opacity-0 scale-[0.985]' : 'opacity-100 scale-100'
        }`}
      >
        {mode === '3d' ? (
          <ScientificUniverse
            layout={layout}
            questionNodes={questionNodes}
            publicationNodes={publicationNodes}
            matchmakingEdges={matchmakingEdges}
            scientistProfile={scientistProfile}
            funderProfile={funderProfile}
            weights={weights}
            layers={layers}
            filterDiscipline={filterDiscipline}
            hiddenDisciplines={hiddenDisciplines}
            filterKind={filterKind}
            selectedEntityId={selectedEntityId}
            initialFocus={focusRef.current}
            onFocusChange={(f) => { focusRef.current = f; }}
            flyToCommand={flyToCommand}
            resetCommand={resetCommand}
            perspectiveCommand={perspectiveCommand}
            onSelectEntity={onSelectEntity}
            onLaunchPerspective={onLaunchPerspective}
            onLodChange={setLod}
            reducedMotion={reducedMotion}
            isReturningFromNetwork={isReturningFromNetwork}
          />
        ) : (
          <UniverseFallback2D
            layout={layout}
            questionNodes={questionNodes}
            publicationNodes={publicationNodes}
            matchmakingEdges={matchmakingEdges}
            layers={layers}
            filterDiscipline={filterDiscipline}
            hiddenDisciplines={hiddenDisciplines}
            filterKind={filterKind}
            selectedEntityId={selectedEntityId}
            initialFocus={focusRef.current}
            onFocusChange={(f) => { focusRef.current = f; }}
            flyToCommand={flyToCommand}
            resetCommand={resetCommand}
            onSelectEntity={onSelectEntity}
            reducedMotion={reducedMotion}
          />
        )}
      </div>

      {/* Minimal Top-Left Observatory Header */}
      <div className="pointer-events-none absolute top-4 left-4 sm:top-5 sm:left-6 max-w-[min(360px,62vw)] space-y-1 z-10">
        <div className="font-serif text-xl sm:text-[26px] font-medium leading-tight tracking-tight text-[#F3F6FA]">
          The Scientific Universe
        </div>
        <div className="font-mono text-[10px] sm:text-[10.5px] tabular-nums text-[#8EA2BF] leading-relaxed">
          {counts.visNodes.toLocaleString('en-US')} nodes · {counts.visEdges.toLocaleString('en-US')} links · {mode === '3d' ? `3D (${lod})` : '2D plane'}
        </div>
      </div>

      {/* Top-Right Compact HUD: Clearly Visible 2D | 3D Toggle + Collapsible Legend */}
      <div className="absolute top-4 right-4 z-20 flex flex-col items-end gap-1.5">
        <div className="flex items-center gap-1.5">
          {/* Prominent compact 2D | 3D toggle */}
          <div
            role="group"
            aria-label="Visualization mode"
            className="inline-flex items-center p-0.5 rounded-md bg-[#09101E] border border-[#29384F] shadow-lg"
          >
            <button
              type="button"
              onClick={() => handleSwitchMode('2d')}
              aria-pressed={mode === '2d'}
              className={`px-2.5 py-1 text-[11px] font-mono font-medium rounded transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] ${
                mode === '2d'
                  ? 'bg-[#E7ECF2] text-[#09101E]'
                  : 'text-[#8EA2BF] hover:text-white'
              }`}
            >
              2D
            </button>
            <button
              type="button"
              disabled={!webglSupported}
              onClick={() => handleSwitchMode('3d')}
              aria-pressed={mode === '3d'}
              title={webglSupported ? 'Switch to 3D Scientific Universe' : 'WebGL is unavailable on this device'}
              className={`px-2.5 py-1 text-[11px] font-mono font-medium rounded transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] ${
                mode === '3d'
                  ? 'bg-[#E7ECF2] text-[#09101E]'
                  : webglSupported
                    ? 'text-[#8EA2BF] hover:text-white'
                    : 'text-[#475569] cursor-not-allowed'
              }`}
            >
              3D
            </button>
          </div>
        </div>

        {/* Shared Collapsible Interactive Legend */}
        <UniverseLegend
          open={legendOpen}
          onToggleOpen={() => setLegendOpen((o) => !o)}
          mode={mode}
          layers={layers}
          onToggleLayer={onToggleLayer}
          filterDiscipline={filterDiscipline}
          onSelectFilterDiscipline={setFilterDiscipline}
          hiddenDisciplines={hiddenDisciplines}
          onToggleHideDiscipline={handleToggleHideDiscipline}
          filterKind={filterKind}
          onSelectFilterKind={setFilterKind}
          onClearAllFilters={handleClearAllFilters}
          disciplineCounts={layout.disciplineCounts}
          classificationStats={layout.classificationStats}
        />
      </div>

      {/* Universal Search Popover */}
      {searchOpen && (
        <div className="absolute bottom-36 left-1/2 -translate-x-1/2 w-[min(460px,92vw)] rounded-lg bg-[#0A111F] border border-[#243248] p-3 z-20 shadow-2xl">
          <div className="flex items-center gap-2 border-b border-[#1E2A3D] pb-2">
            <Search className="w-3.5 h-3.5 text-[#7E96B8]" />
            <input
              autoFocus
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Find any funder, project, scientist, org, or call…"
              className="flex-1 bg-transparent text-xs text-white outline-none placeholder:text-[#5F7390]"
            />
            <button
              type="button"
              onClick={() => setSearchOpen(false)}
              className="text-[11px] font-mono text-[#7E96B8] hover:text-white"
            >
              Close
            </button>
          </div>
          <div className="max-h-56 overflow-y-auto commons-scroll mt-1.5 divide-y divide-[#182233]">
            {searchText.trim().length < 2 ? (
              <div className="py-3 text-[11px] text-[#6B809E] font-mono">
                Type 2+ characters to jump directly to any loaded entity (preserved across 2D & 3D).
              </div>
            ) : searchResults.length === 0 ? (
              <div className="py-3 text-[11px] text-[#6B809E]">No matching records found.</div>
            ) : (
              searchResults.map((r) => (
                <button
                  key={`${r.kind}:${r.id}`}
                  type="button"
                  onClick={() => {
                    seqRef.current += 1;
                    setFlyToCommand({ seq: seqRef.current, pos: r.pos });
                    onSelectEntity(r.entity);
                    setSearchOpen(false);
                  }}
                  className="w-full py-2 text-left hover:bg-[#142034] px-2 rounded transition-colors flex items-center gap-2.5"
                >
                  <EntityShapeGlyph kind={r.kind} color={r.classification.primaryColor} size={14} />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-[#E7ECF2] truncate">{r.label}</div>
                    <div className="font-mono text-[10px] text-[#7E96B8] truncate">
                      {r.kind} · {r.subtitle}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Shared Collapsible Bottom Control Dock */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 bottom-0 z-20 flex flex-col items-center transition-transform duration-200 max-w-[min(1040px,96vw)] w-full ${
          dockOpen ? 'translate-y-0 pb-3 sm:pb-4' : 'translate-y-[calc(100%-32px)]'
        }`}
      >
        <button
          type="button"
          onClick={() => setDockOpen((o) => !o)}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-t-md bg-[#0B1220] border border-b-0 border-[#243248] text-[10.5px] font-mono text-[#9BB0CB] hover:text-white"
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          {dockOpen ? 'Hide Controls' : 'Show Controls'}
        </button>

        <div className="w-full rounded-lg bg-[#0A111E]/95 border border-[#243248] px-3 py-2 sm:px-3.5 sm:py-2.5 flex flex-col gap-2 shadow-2xl">
          {/* Row 1: Perspectives + Utility Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (mode === '3d' && !reducedMotion) {
                    seqRef.current += 1;
                    setPerspectiveCommand({ seq: seqRef.current, perspective: 'scientist' });
                  } else {
                    onLaunchPerspective('scientist');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#10B981] hover:bg-[#059669] text-[#042318] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Compass className="w-3.5 h-3.5" /> For Scientists
              </button>
              <button
                type="button"
                onClick={() => {
                  if (mode === '3d' && !reducedMotion) {
                    seqRef.current += 1;
                    setPerspectiveCommand({ seq: seqRef.current, perspective: 'funder' });
                  } else {
                    onLaunchPerspective('funder');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#D4AF37] hover:bg-[#C09B28] text-[#1A1303] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Landmark className="w-3.5 h-3.5" /> For Funders
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSearchOpen((s) => !s)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-[#29384F] text-[#C3D1E3] hover:bg-[#162236] whitespace-nowrap"
              >
                <Search className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Search</span>
                {searchText.trim().length >= 2 && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setResetCommand((c) => c + 1)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-[#29384F] text-[#C3D1E3] hover:bg-[#162236] whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                <span className="hidden sm:inline">Reset</span>
              </button>
              <button
                type="button"
                onClick={onToggleReducedMotion}
                className={`px-2 py-1.5 text-[10.5px] font-mono rounded-md border whitespace-nowrap ${
                  reducedMotion
                    ? 'border-[#67E8F9] text-[#67E8F9]'
                    : 'border-[#29384F] text-[#8EA2BF] hover:text-white'
                }`}
              >
                {reducedMotion ? 'Motion: Off' : 'Motion: On'}
              </button>
            </div>
          </div>

          {/* Row 2: Independent Layer Toggles */}
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#1B2639]">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#6F84A3] mr-0.5 hidden sm:inline">
              Entities
            </span>
            {entityButtons.map((b) => {
              const active = layers[b.key];
              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => onToggleLayer(b.key)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#17243A] border-[#3B5275] text-[#F1F5F9]'
                      : 'border-[#1E2B3E] text-[#788EA9] hover:text-[#CBD5E1] hover:border-[#2E405C]'
                  }`}
                >
                  <EntityShapeGlyph kind={b.kind} color={active ? '#E2E8F0' : '#64748B'} size={12} />
                  <span>{b.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => onToggleLayer('publications')}
              aria-pressed={layers.publications}
              className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded border whitespace-nowrap ${
                layers.publications
                  ? 'bg-[#17243A] border-[#3B5275] text-[#F1F5F9]'
                  : 'border-[#1E2B3E] text-[#788EA9] hover:text-[#CBD5E1]'
              }`}
            >
              <EntityShapeGlyph kind="publication" size={11} />
              {pubLoading ? 'Loading…' : 'Papers'}
            </button>
            <button
              type="button"
              onClick={() => onToggleLayer('questions')}
              aria-pressed={layers.questions}
              className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded border whitespace-nowrap ${
                layers.questions
                  ? 'bg-[#17243A] border-[#3B5275] text-[#F1F5F9]'
                  : 'border-[#1E2B3E] text-[#788EA9] hover:text-[#CBD5E1]'
              }`}
            >
              <EntityShapeGlyph kind="question" size={11} />
              Questions
            </button>

            <span className="font-mono text-[10px] uppercase tracking-wider text-[#6F84A3] ml-1 mr-0.5 hidden sm:inline">
              Links
            </span>
            <button
              type="button"
              onClick={() => onToggleLayer('observedLinks')}
              aria-pressed={layers.observedLinks}
              className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded border whitespace-nowrap ${
                layers.observedLinks
                  ? 'bg-[#17243A] border-[#3B5275] text-[#F1F5F9]'
                  : 'border-[#1E2B3E] text-[#788EA9] hover:text-[#CBD5E1]'
              }`}
            >
              <span className="w-3 h-[2px] bg-[#94A3B8] inline-block" /> Observed
            </button>
            <button
              type="button"
              onClick={() => onToggleLayer('matchmakingLinks')}
              aria-pressed={layers.matchmakingLinks}
              className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded border whitespace-nowrap ${
                layers.matchmakingLinks
                  ? 'bg-[#122D24] border-[#10B981]/60 text-[#86EFAC]'
                  : 'border-[#1E2B3E] text-[#788EA9] hover:text-[#CBD5E1]'
              }`}
            >
              <span className="w-3 border-t-2 border-dashed border-[#22C55E] inline-block" /> Matches
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
