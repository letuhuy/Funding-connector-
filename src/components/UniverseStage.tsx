import { projectGraphPresentation, isUnclassifiedDisplay, type UnclassifiedDisplay } from '../data/graphPresentation';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bookmark,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Layers,
  Lightbulb,
  Maximize2,
  Minimize2,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AsehDataset,
  FunderProfile,
  ItemActionStatus,
  MatchWeights,
  PublicationEntity,
  SavedState,
  ScientistProfile,
  ScientificQuestion,
  SelectedEntity,
} from '../types/commons';
import {
  buildPublicationObservedEdges,
  buildQuestionPositions,
  buildUniverseLayout,
  type UniverseDisplayStats,
  type UniverseNodeKind,
  type UniverseNodeRecord,
  type Vec3,
} from '../data/universeLayout';
import {
  DISCIPLINE_BY_ID,
  classifyDisciplines,
  type DisciplineClassification,
  type DisciplineId,
} from '../data/disciplines';
import type {
  AggregatedEntityProfile,
  ClassificationMode,
} from '../data/classificationEngine';
import {
  interpolateCompatibilityColor,
  matchFunderToProject,
  matchScientistToOpportunity,
} from '../data/matchingEngine';
import {
  SUGGESTED_NL_QUERIES,
  runUniverseNlSearch,
  type SearchFilterOverrides,
} from '../data/nlSearchEngine';
import {
  DEFAULT_FUNDER_PROFILE,
  DEFAULT_SCIENTIST_PROFILE,
  DEFAULT_WEIGHTS,
  STORAGE_KEYS,
} from '../data/defaults';
import {
  ScientificUniverse,
  type MatchmakingEdge,
  type SharedUniverseFocus,
  type UniverseLayers,
} from './ScientificUniverse';
import { UniverseFallback2D } from './UniverseFallback2D';
import { UniverseTextView } from './UniverseTextView';
import { UniverseLegend } from './UniverseLegend';
import { UniverseDiagnosticsPanel } from './UniverseDiagnosticsPanel';
import { EntityShapeGlyph } from './EntityShapeGlyph';
import { MobileBottomSheet } from './MobileBottomSheet';
import type { SemanticDocument, SemanticHit } from '../data/semanticModel';

interface UniverseStageProps {
  dataset: AsehDataset;
  scientistProfile?: ScientistProfile;
  funderProfile?: FunderProfile;
  weights?: MatchWeights;
  localQuestions: ScientificQuestion[];
  livePublications: PublicationEntity[];
  pubLoading: boolean;
  layers: UniverseLayers;
  onToggleLayer: (k: keyof UniverseLayers) => void;
  selectedEntity: SelectedEntity | null;
  onSelectEntity: (ent: SelectedEntity) => void;
  savedSearches: string[];
  onToggleSaveSearch: (query: string) => void;
  savedState?: SavedState;
  onSetStatus?: (id: string, status: ItemActionStatus | null) => void;
  runQueryCommand?: { seq: number; query: string } | null;
  focusEntityCommand?: { seq: number; entity: SelectedEntity } | null;
  mode: '2d' | '3d' | 'text';
  onChangeMode: (m: '2d' | '3d' | 'text') => void;
  webglSupported: boolean;
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
  onDisplayStatsChange?: (stats: UniverseDisplayStats) => void;
  sidecarTick?: number;
  onClassificationSync?: (
    projects: Map<string, DisciplineClassification>,
    entities: Map<string, AggregatedEntityProfile>
  ) => void;
  mobileConfigSummary?: string;
  onOpenMobileConfig?: () => void;
  onCollapseMobileConfig?: () => void;
  graphFullscreen?: boolean;
  onToggleGraphFullscreen?: () => void;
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
  scientistProfile = DEFAULT_SCIENTIST_PROFILE,
  funderProfile = DEFAULT_FUNDER_PROFILE,
  weights = DEFAULT_WEIGHTS,
  localQuestions,
  livePublications,
  pubLoading,
  layers,
  onToggleLayer,
  selectedEntity,
  onSelectEntity,
  savedSearches,
  onToggleSaveSearch,
  savedState,
  onSetStatus,
  runQueryCommand,
  focusEntityCommand,
  mode,
  onChangeMode,
  webglSupported,
  reducedMotion,
  onToggleReducedMotion,
  onDisplayStatsChange,
  sidecarTick = 0,
  onClassificationSync,
  mobileConfigSummary,
  onOpenMobileConfig,
  onCollapseMobileConfig,
  graphFullscreen = false,
  onToggleGraphFullscreen,
}) => {
  const isCompactViewport = typeof window !== 'undefined' && window.innerWidth < 768;
  const maxRenderedProjects = isCompactViewport ? 2600 : 6500;
  const maxRenderedOrgs = isCompactViewport ? 1400 : 3500;

  // Persisted Classification Mode & Multidisciplinary Overlay toggles
  const [classificationMode, setClassificationMode] = useState<ClassificationMode>(() => {
    try {
      const saved = localStorage.getItem('aseh:classificationMode');
      if (saved === 'source_only' || saved === 'phase2b_inferred') return saved;
    } catch {}
    return 'phase2b_inferred';
  });
  const [multidisciplinaryMode, setMultidisciplinaryMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('aseh:multidisciplinaryMode') === 'true';
    } catch {}
    return false;
  });
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [unclassifiedDisplay,setUnclassifiedDisplay] = useState<UnclassifiedDisplay>(() => {
    try {const value=localStorage.getItem('aseh:unclassifiedDisplay');if(isUnclassifiedDisplay(value))return value;}catch{}
    return 'subdued';
  });
  useEffect(()=>{try{localStorage.setItem('aseh:unclassifiedDisplay',unclassifiedDisplay);}catch{}},[unclassifiedDisplay]);


  useEffect(() => {
    try { localStorage.setItem('aseh:classificationMode', classificationMode); } catch {}
  }, [classificationMode]);
  useEffect(() => {
    try { localStorage.setItem('aseh:multidisciplinaryMode', String(multidisciplinaryMode)); } catch {}
  }, [multidisciplinaryMode]);

  // Natural Language Search State (persisted seamlessly across coverage slider changes & all 3 views!)
  const [nlDraft, setNlDraft] = useState('');
  const [nlQuery, setNlQuery] = useState('');
  const [nlOverrides, setNlOverrides] = useState<SearchFilterOverrides>({});
  const [searchHideUnrelated, setSearchHideUnrelated] = useState(false);
  const [searchBarOpen, setSearchBarOpen] = useState(true);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [searchPriorityIds, setSearchPriorityIds] = useState<string[]>([]);

  // Mobile-dedicated sheet & summary state (zero clutter on <768px)
  const [mobileSearchSettingsOpen, setMobileSearchSettingsOpen] = useState(false);
  const [mobileLegendOpen, setMobileLegendOpen] = useState(false);
  const [mobileLayersOpen, setMobileLayersOpen] = useState(false);
  const [mobileDiagnosticsOpen, setMobileDiagnosticsOpen] = useState(false);
  const [mobileSummaryOpen, setMobileSummaryOpen] = useState(false);
  const [mobileGraphSearchOpen, setMobileGraphSearchOpen] = useState(false);

  const selectedEntityId = getSelectedId(selectedEntity);
  const priorityIds = useMemo(() => {
    if (!selectedEntityId && searchPriorityIds.length === 0) return undefined;
    const s = new Set<string>(searchPriorityIds);
    if (selectedEntityId) s.add(selectedEntityId);
    return s;
  }, [selectedEntityId, searchPriorityIds]);

  const layout = useMemo(
    () =>
      buildUniverseLayout(dataset, {
        maxRenderedProjects,
        maxRenderedOrgs,
        priorityIds,
        classificationMode,
        multidisciplinaryMode,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dataset, maxRenderedProjects, maxRenderedOrgs, priorityIds, classificationMode, multidisciplinaryMode, sidecarTick]
  );

  useEffect(() => {
    onDisplayStatsChange?.(layout.displayStats);
    onClassificationSync?.(layout.projectClassificationById, layout.entityProfileById);
  }, [layout, onDisplayStatsChange, onClassificationSync]);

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

  const renderedPubLinks = useMemo(
    () => buildPublicationObservedEdges(publicationNodes, layout).length,
    [publicationNodes, layout]
  );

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
        targetId: item.op.id,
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
        targetId: item.p.id,
        colorHex: interpolateCompatibilityColor(score, true),
        label: item.p.label,
        score,
      });
    }
    return out;
  }, [layers.matchmakingLinks, layout.opportunities, layout.projects, scientistProfile, funderProfile, weights]);

  // Shared collapsible Legend state persisted across visits
  const [legendOpen, setLegendOpen] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.legendOpen);
      if (saved === 'true') return true;
      if (saved === 'false') return false;
    } catch {}
    return typeof window !== 'undefined' ? window.innerWidth >= 768 : true;
  });

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEYS.legendOpen, String(legendOpen)); } catch {}
  }, [legendOpen]);

  // Optional on-device Potion 8M semantic search with INCREMENTAL indexing as coverage grows.
  // Designed around a clean search-scope interface (`loaded_subset` vs. future `full_archive`).
  const [semanticEnabled, setSemanticEnabled] = useState(false);
  const [semanticStatus, setSemanticStatus] = useState('');
  const [semanticMeta, setSemanticMeta] = useState<{ indexed: number; total: number; capped: boolean } | null>(null);
  const [semanticResult, setSemanticResult] = useState<{ query: string; dataset: AsehDataset; scores: Map<string, number> } | null>(null);
  const semanticWorker = useRef<Worker | null>(null);
  const sentDocIdsRef = useRef<Set<string>>(new Set());
  const semanticSeq = useRef(0);
  const MAX_SEMANTIC_DOCS = isCompactViewport ? 24_000 : 60_000;

  useEffect(() => () => {
    semanticWorker.current?.terminate();
    semanticWorker.current = null;
    sentDocIdsRef.current.clear();
  }, []);

  useEffect(() => {
    const requestId = ++semanticSeq.current;
    if (!semanticEnabled || !nlQuery.trim()) {
      setSemanticResult(null);
      setSemanticStatus('');
      setSemanticMeta(null);
      if (!semanticEnabled) {
        semanticWorker.current?.terminate();
        semanticWorker.current = null;
        sentDocIdsRef.current.clear();
      }
      return;
    }

    if (!semanticWorker.current) {
      try {
        semanticWorker.current = new Worker(new URL('../data/semanticSearch.worker.ts', import.meta.url), { type: 'module' });
        sentDocIdsRef.current.clear();
      } catch {
        semanticWorker.current = null;
        setSemanticStatus('AI unavailable · keyword results');
        return;
      }
    }

    // Collect only NEW docs not yet sent to the worker (incremental append!)
    const newDocs: SemanticDocument[] = [];
    for (let i = 0; i < dataset.projects.length; i++) {
      const p = dataset.projects[i];
      if (sentDocIdsRef.current.has(p.id)) continue;
      if (sentDocIdsRef.current.size < MAX_SEMANTIC_DOCS) {
        sentDocIdsRef.current.add(p.id);
        newDocs.push({
          id: p.id,
          kind: 'project',
          text: [p.title, p.discipline, ...(p.topics || []), p.summary?.slice(0, 1800)].filter(Boolean).join(' '),
        });
      }
    }
    for (let i = 0; i < dataset.opportunities.length; i++) {
      const o = dataset.opportunities[i];
      if (sentDocIdsRef.current.has(o.id)) continue;
      if (sentDocIdsRef.current.size < MAX_SEMANTIC_DOCS) {
        sentDocIdsRef.current.add(o.id);
        newDocs.push({
          id: o.id,
          kind: 'opportunity',
          text: [o.title, o.summary?.slice(0, 1800)].filter(Boolean).join(' '),
        });
      }
    }

    const worker = semanticWorker.current;
    setSemanticStatus(newDocs.length > 0 ? 'AI updating index · keyword results ready' : 'AI searching…');
    worker.onmessage = (
      event: MessageEvent<{
        id: number;
        status: string;
        hits?: SemanticHit[];
        progress?: number;
        indexedCount?: number;
        totalDocs?: number;
        capped?: boolean;
      }>
    ) => {
      const msg = event.data;
      if (msg.id !== semanticSeq.current) return;
      if (msg.status === 'ready') {
        const indexed = msg.indexedCount ?? sentDocIdsRef.current.size;
        const total = dataset.projects.length + dataset.opportunities.length;
        const capped = indexed < total;
        setSemanticMeta({ indexed, total, capped });
        setSemanticResult({
          query: nlQuery,
          dataset,
          scores: new Map((msg.hits || []).map((h) => [h.id, h.similarity])),
        });
        setSemanticStatus(
          capped
            ? `AI + keywords · ${indexed.toLocaleString('en-US')} / ${total.toLocaleString('en-US')} indexed`
            : 'AI + keywords · loaded data'
        );
      } else if (msg.status === 'error') {
        setSemanticStatus('AI unavailable · keyword results');
        worker.terminate();
        if (semanticWorker.current === worker) {
          semanticWorker.current = null;
          sentDocIdsRef.current.clear();
        }
      } else if (msg.status === 'indexing') {
        setSemanticStatus(
          `AI indexing ${msg.progress || 0}% (${(msg.indexedCount || 0).toLocaleString('en-US')}) · keywords ready`
        );
      } else if (msg.status === 'loading') {
        setSemanticStatus('AI downloading local model · keyword results available');
      }
    };
    worker.onerror = () => {
      if (requestId !== semanticSeq.current) return;
      setSemanticStatus('AI unavailable · keyword results');
      worker.terminate();
      if (semanticWorker.current === worker) {
        semanticWorker.current = null;
        sentDocIdsRef.current.clear();
      }
    };

    worker.postMessage({
      id: requestId,
      query: nlQuery,
      mode: 'append',
      maxDocs: MAX_SEMANTIC_DOCS,
      docs: newDocs.length > 0 ? newDocs : undefined,
      base: new URL('./semantic-model/', document.baseURI).href,
    });
    return () => {
      semanticSeq.current++;
    };
  }, [nlQuery, dataset, semanticEnabled, MAX_SEMANTIC_DOCS]);

  const scores =
    semanticEnabled && semanticResult?.query === nlQuery && semanticResult.dataset === dataset
      ? semanticResult.scores
      : undefined;
  const nlResult = useMemo(
    () => runUniverseNlSearch(nlQuery, layout, dataset, nlOverrides, scores),
    [nlQuery, layout, dataset, nlOverrides, scores]
  );

  // Shared UI & filter state preserved seamlessly across 3D | 2D | Text View
  const [dockOpen, setDockOpen] = useState(false);
  const [lod, setLod] = useState<'overview' | 'intermediate' | 'close'>('overview');
  const [filterDiscipline, setFilterDiscipline] = useState<DisciplineId | null>(null);
  const [hiddenDisciplines, setHiddenDisciplines] = useState<Set<DisciplineId>>(new Set());
  const [filterKind, setFilterKind] = useState<UniverseNodeKind | null>(null);

  const focusRef = useRef<SharedUniverseFocus>({ x: 0, y: 0, z: 0, dist: 158 });
  const [flyToCommand, setFlyToCommand] = useState<{ seq: number; pos: Vec3 } | null>(null);
  const [resetCommand, setResetCommand] = useState(0);
  const [isTransitioningMode, setIsTransitioningMode] = useState(false);
  const seqRef = useRef(0);
  const noopLaunch = useMemo(() => () => {}, []);

  const handleSwitchMode = (next: '2d' | '3d' | 'text') => {
    if (next === mode) return;
    if (reducedMotion) {
      onChangeMode(next);
      return;
    }
    setIsTransitioningMode(true);
    window.setTimeout(() => {
      onChangeMode(next);
      window.setTimeout(() => setIsTransitioningMode(false), 160);
    }, 120);
  };

  const executeNlSearch = (raw: string) => {
    const clean = raw.trim();
    setNlDraft(clean);
    setNlQuery(clean);
    setNlOverrides({});
    setShowSuggestions(false);
    setMobileSummaryOpen(false);
    setMobileSearchSettingsOpen(false);
    setMobileGraphSearchOpen(false);
    onCollapseMobileConfig?.();
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    if (!clean) {
      setSearchPriorityIds([]);
      return;
    }

    // Auto-enable layers matching interpreted entity types so results are immediately visible!
    const preview = runUniverseNlSearch(clean, layout, dataset);
    if (preview) {
      setSearchPriorityIds([...preview.directMatchIds].slice(0, 120));
      const kinds = preview.parsed.entityKinds;
      if ((kinds.includes('opportunity') || (!kinds.length && preview.matchCounts.opportunity)) && !layers.opportunities) onToggleLayer('opportunities');
      if (kinds.includes('scientist') && !layers.scientists) onToggleLayer('scientists');
      if (kinds.includes('institution') && !layers.institutions) onToggleLayer('institutions');
      if (kinds.includes('funder') && !layers.funders) onToggleLayer('funders');
      if ((kinds.includes('project') || (!kinds.length && preview.matchCounts.project)) && !layers.projects) onToggleLayer('projects');
      if (preview.centroid) {
        seqRef.current += 1;
        setFlyToCommand({ seq: seqRef.current, pos: preview.centroid });
      }
    } else {
      setSearchPriorityIds([]);
    }
  };

  const clearAllSearchAndFilters = () => {
    setNlDraft('');
    setNlQuery('');
    setNlOverrides({});
    setSearchPriorityIds([]);
    setFilterDiscipline(null);
    setHiddenDisciplines(new Set());
    setFilterKind(null);
    setMobileSummaryOpen(false);
    setResetCommand((c) => c + 1);
  };

  const handleLocateInMode = (targetMode: '3d' | '2d', record: UniverseNodeRecord) => {
    const useMode = targetMode === '3d' && !webglSupported ? '2d' : targetMode;
    onSelectEntity(record.entity);
    focusRef.current = { x: record.pos.x, y: record.pos.y, z: record.pos.z, dist: 56 };
    seqRef.current += 1;
    setFlyToCommand({ seq: seqRef.current, pos: record.pos });
    handleSwitchMode(useMode);
  };

  const handleToggleHideDiscipline = (id: DisciplineId) => {
    setHiddenDisciplines((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Run external saved-search query when triggered from Saved view
  const lastRunSeqRef = useRef<number>(0);
  useEffect(() => {
    if (!runQueryCommand || runQueryCommand.seq === lastRunSeqRef.current) return;
    lastRunSeqRef.current = runQueryCommand.seq;
    setSearchBarOpen(true);
    executeNlSearch(runQueryCommand.query);
  });

  // Fly to a specific entity when triggered from EntityInspector
  const lastFocusSeqRef = useRef<number>(0);
  useEffect(() => {
    if (!focusEntityCommand || focusEntityCommand.seq === lastFocusSeqRef.current) return;
    lastFocusSeqRef.current = focusEntityCommand.seq;
    const id = getSelectedId(focusEntityCommand.entity);
    if (!id) return;
    const allNodes: UniverseNodeRecord[] = [
      ...layout.funders,
      ...layout.projects,
      ...layout.scientists,
      ...layout.institutions,
      ...layout.opportunities,
      ...questionNodes,
      ...publicationNodes,
    ];
    const target = allNodes.find((n) => n.id === id);
    if (!target) return;
    if (target.kind === 'funder' && !layers.funders) onToggleLayer('funders');
    if (target.kind === 'project' && !layers.projects) onToggleLayer('projects');
    if (target.kind === 'scientist' && !layers.scientists) onToggleLayer('scientists');
    if (target.kind === 'institution' && !layers.institutions) onToggleLayer('institutions');
    if (target.kind === 'opportunity' && !layers.opportunities) onToggleLayer('opportunities');
    if (target.kind === 'question' && !layers.questions) onToggleLayer('questions');
    if (target.kind === 'publication' && !layers.publications) onToggleLayer('publications');
    handleLocateInMode(mode === 'text' ? (webglSupported ? '3d' : '2d') : mode, target);
  });

  const isCurrentSearchSaved = nlQuery
    ? savedSearches.some((q) => q.toLowerCase() === nlQuery.toLowerCase())
    : false;

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'l' || e.key === 'L') setLegendOpen((o) => !o);
      else if (e.key === 'h' || e.key === 'H') setDockOpen((o) => !o);
      else if (e.key === '1' && webglSupported) handleSwitchMode('3d');
      else if (e.key === '2') handleSwitchMode('2d');
      else if (e.key === '3') handleSwitchMode('text');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const graphLayout = useMemo(() => {
    const reveal = new Set<string>(nlResult?.directMatchIds || []);
    if(selectedEntityId) reveal.add(selectedEntityId);
    return projectGraphPresentation(layout,unclassifiedDisplay,reveal);
  },[layout,unclassifiedDisplay,nlResult,selectedEntityId]);
  const graphMatchmakingEdges = useMemo(() => {
    const eligible = new Set([...graphLayout.projects,...graphLayout.opportunities].map(n=>n.id));
    return matchmakingEdges.filter(e=>!e.targetId || eligible.has(e.targetId));
  },[graphLayout,matchmakingEdges]);
  const counts = useMemo(() => {
    const shown = mode === 'text' ? layout : graphLayout;
    let visNodes = 0;
    let visEdges = 0;
    if (layers.funders) visNodes += shown.funders.length;
    if (layers.projects) visNodes += shown.projects.length;
    if (layers.scientists) visNodes += shown.scientists.length;
    if (layers.institutions) visNodes += shown.institutions.length;
    if (layers.opportunities) visNodes += shown.opportunities.length;
    if (layers.questions) visNodes += questionNodes.length;
    if (layers.publications) visNodes += publicationNodes.length;
    if (layers.observedLinks) {
      if (layers.funders && layers.projects) visEdges += shown.edges.funding.length;
      if (layers.scientists) visEdges += shown.edges.scientist.length;
      if (layers.institutions) visEdges += shown.edges.institution.length;
      if (layers.opportunities) visEdges += shown.edges.opportunity.length;
    }
    if (layers.matchmakingLinks) visEdges += graphMatchmakingEdges.length;
    return { visNodes, visEdges };
  }, [layers, layout, graphLayout, mode, questionNodes.length, publicationNodes.length, graphMatchmakingEdges.length]);

  const entityButtons: Array<{ key: keyof UniverseLayers; kind: UniverseNodeKind; label: string }> = [
    { key: 'funders', kind: 'funder', label: 'Funders' },
    { key: 'projects', kind: 'project', label: 'Projects' },
    { key: 'scientists', kind: 'scientist', label: 'Scientists' },
    { key: 'institutions', kind: 'institution', label: 'Orgs' },
    { key: 'opportunities', kind: 'opportunity', label: 'Open Calls' },
  ];

  const hasMobileFilters =
    filterDiscipline !== null || filterKind !== null || hiddenDisciplines.size > 0;

  const isMobileText = mode === 'text';

  return (
    <div
      className={`relative w-full min-h-0 bg-[#060A13] text-[#E7ECF2] ${
        isMobileText
          ? 'flex-1 flex flex-col md:block md:h-full md:overflow-hidden md:select-none'
          : 'h-full overflow-hidden select-none'
      }`}
    >
      {/* Mobile Text Mode: Compact Top Mode Bar (3D | 2D | Text) — zero floating legend/layers/motion */}
      {isMobileText && (
        <div className="md:hidden shrink-0 px-3 pt-2 pb-1.5 flex items-center justify-between gap-2 bg-[#060A13] border-b border-[#162033]">
          <div
            role="group"
            aria-label="Universe visualization mode"
            className="inline-flex items-center p-0.5 rounded-lg bg-[#0A1220] border border-[#243248]"
          >
            <button
              type="button"
              disabled={!webglSupported}
              onClick={() => handleSwitchMode('3d')}
              aria-pressed={false}
              className={`min-h-[38px] px-3 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                webglSupported ? 'text-[#9BB0CB] active:bg-[#172842]' : 'text-[#475569] cursor-not-allowed'
              }`}
            >
              3D
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('2d')}
              aria-pressed={false}
              className="min-h-[38px] px-3 text-xs font-medium rounded-md whitespace-nowrap text-[#9BB0CB] active:bg-[#172842] transition-colors"
            >
              2D
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('text')}
              aria-pressed={true}
              className="min-h-[38px] px-3 text-xs font-semibold rounded-md whitespace-nowrap bg-[#E7ECF2] text-[#09101E]"
            >
              Text
            </button>
          </div>

          {/* Collapsible single-line summary toggle when a search is active */}
          {nlResult ? (
            <button
              type="button"
              onClick={() => setMobileSummaryOpen((o) => !o)}
              aria-expanded={mobileSummaryOpen}
              className="flex-1 min-w-0 min-h-[38px] px-2.5 flex items-center justify-end gap-1 text-[11.5px] font-mono tabular-nums text-[#A9B9CD] active:text-white"
            >
              <span className="truncate">
                <span className="text-[#86EFAC] font-semibold">
                  {nlResult.matchCount.toLocaleString('en-US')}
                </span>{' '}
                match{nlResult.matchCount === 1 ? '' : 'es'}
                {nlResult.contextCount > 0 && (
                  <span className="text-[#7E96B8]">
                    {' '}· {nlResult.contextCount.toLocaleString('en-US')} ctx
                  </span>
                )}
              </span>
              {mobileSummaryOpen ? (
                <ChevronUp className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              )}
            </button>
          ) : (
            <span className="text-[11px] font-mono tabular-nums text-[#7E96B8] truncate">
              {counts.visNodes.toLocaleString('en-US')} nodes
            </span>
          )}
        </div>
      )}

      {/* Mobile Text Mode: Expandable Search Summary Breakdown */}
      {isMobileText && nlResult && mobileSummaryOpen && (
        <div className="md:hidden shrink-0 px-3 py-2.5 bg-[#09101E] border-b border-[#243248] space-y-2.5 text-xs">
          <div className="space-y-1">
            <div className="text-[#F5EFE0] font-medium">
              {nlResult.matchCount.toLocaleString('en-US')} direct match{nlResult.matchCount === 1 ? '' : 'es'}
              {nlResult.contextCount > 0
                ? ` · ${nlResult.contextCount.toLocaleString('en-US')} contextual connections`
                : ''}
            </div>
            <div className="text-[11.5px] text-[#9BB0CB] leading-snug">
              {Object.entries(nlResult.matchCounts)
                .map(
                  ([kind, count]) =>
                    `${count.toLocaleString('en-US')} ${kind === 'opportunity' ? 'opportunities' : kind === 'institution' ? 'orgs' : kind + 's'}`
                )
                .join(' · ')}
            </div>
            <div className="text-[11px] text-[#7E96B8] leading-snug">
              Direct matches directly answer your query; contextual connections are linked network records.{' '}
              {dataset.coverage
                ? dataset.coverage.isFullArchive
                  ? 'Full archive loaded.'
                  : `Loaded coverage: ${dataset.coverage.percent}% of ${dataset.coverage.availableInternational.toLocaleString('en-US')} international projects.`
                : ''}
            </div>
            {semanticEnabled && semanticStatus && (
              <div className="text-[11px] text-[#86EFAC]" role="status">
                {semanticStatus}
              </div>
            )}
          </div>

          {/* Removable interpreted filter chips */}
          {(nlResult.parsed.entityKinds.length > 0 ||
            nlResult.parsed.geoLabel ||
            nlResult.parsed.minAmount !== null ||
            nlResult.parsed.maxDeadlineDays !== null ||
            nlResult.parsed.careerStages.includes('early_career')) && (
            <div className="flex flex-wrap gap-1.5">
              {nlResult.parsed.entityKinds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setNlOverrides((o) => ({ ...o, entityKinds: [] }))}
                  className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg bg-[#142238] border border-[#2F4668] text-[11px] text-[#CBD5E1]"
                >
                  Type: {nlResult.parsed.entityKinds.join(', ')} <X className="w-3.5 h-3.5" />
                </button>
              )}
              {nlResult.parsed.geoLabel && (
                <button
                  type="button"
                  onClick={() => setNlOverrides((o) => ({ ...o, geoLabel: null }))}
                  className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg bg-[#142238] border border-[#2F4668] text-[11px] text-[#CBD5E1]"
                >
                  Region: {nlResult.parsed.geoLabel} <X className="w-3.5 h-3.5" />
                </button>
              )}
              {nlResult.parsed.minAmount !== null && (
                <button
                  type="button"
                  onClick={() => setNlOverrides((o) => ({ ...o, minAmount: null }))}
                  className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg bg-[#142238] border border-[#2F4668] text-[11px] text-[#CBD5E1]"
                >
                  ≥ {nlResult.parsed.currencyHint || '$'}{nlResult.parsed.minAmount.toLocaleString('en-US')} <X className="w-3.5 h-3.5" />
                </button>
              )}
              {nlResult.parsed.maxDeadlineDays !== null && (
                <button
                  type="button"
                  onClick={() => setNlOverrides((o) => ({ ...o, maxDeadlineDays: null }))}
                  className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg bg-[#142238] border border-[#2F4668] text-[11px] text-[#CBD5E1]"
                >
                  ≤ {nlResult.parsed.maxDeadlineDays}d <X className="w-3.5 h-3.5" />
                </button>
              )}
              {nlResult.parsed.careerStages.includes('early_career') && (
                <button
                  type="button"
                  onClick={() => setNlOverrides((o) => ({ ...o, requireEarlyCareer: false }))}
                  className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg bg-[#2A2210] border border-[#6E561B] text-[11px] text-[#FCD34D]"
                >
                  Early-career (verify) <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {nlQuery && (
              <button
                type="button"
                onClick={() => onToggleSaveSearch(nlQuery)}
                className={`min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl border text-xs font-medium ${
                  isCurrentSearchSaved
                    ? 'border-[#D4AF37] bg-[#241E0D] text-[#F5D061]'
                    : 'border-[#29384F] text-[#E7ECF2] bg-[#0C1526]'
                }`}
              >
                <Bookmark className="w-4 h-4" />
                {isCurrentSearchSaved ? 'Saved' : 'Save Search'}
              </button>
            )}
            <button
              type="button"
              onClick={clearAllSearchAndFilters}
              className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl border border-[#3B5275] text-xs font-medium text-white bg-[#132035]"
            >
              <RotateCcw className="w-4 h-4" />
              Reset Universe
            </button>
          </div>
        </div>
      )}

      {/* Active View Layer */}
      <div
        className={
          isMobileText
            ? `flex-1 min-h-0 flex flex-col md:block md:absolute md:inset-0 transition-[opacity,transform] duration-200 ease-out ${
                isTransitioningMode ? 'opacity-0 scale-[0.988]' : 'opacity-100 scale-100'
              }`
            : `absolute inset-0 transition-[opacity,transform] duration-200 ease-out ${
                isTransitioningMode ? 'opacity-0 scale-[0.988]' : 'opacity-100 scale-100'
              }`
        }
      >
        {mode === '3d' && (
          <ScientificUniverse
            layout={graphLayout}
            questionNodes={questionNodes}
            publicationNodes={publicationNodes}
            matchmakingEdges={graphMatchmakingEdges}
            scientistProfile={scientistProfile}
            funderProfile={funderProfile}
            weights={weights}
            layers={layers}
            filterDiscipline={filterDiscipline}
            hiddenDisciplines={hiddenDisciplines}
            filterKind={filterKind}
            nlResult={nlResult}
            searchHideUnrelated={searchHideUnrelated}
            selectedEntityId={selectedEntityId}
            initialFocus={focusRef.current}
            onFocusChange={(f) => { focusRef.current = f; }}
            flyToCommand={flyToCommand}
            resetCommand={resetCommand}
            perspectiveCommand={null}
            onSelectEntity={onSelectEntity}
            onLaunchPerspective={noopLaunch}
            onLodChange={setLod}
            reducedMotion={reducedMotion}
            onWebGLFallback={() => onChangeMode('2d')}
            multidisciplinaryMode={multidisciplinaryMode}
          />
        )}
        {mode === '2d' && (
          <UniverseFallback2D
            layout={graphLayout}
            questionNodes={questionNodes}
            publicationNodes={publicationNodes}
            matchmakingEdges={graphMatchmakingEdges}
            layers={layers}
            filterDiscipline={filterDiscipline}
            hiddenDisciplines={hiddenDisciplines}
            filterKind={filterKind}
            nlResult={nlResult}
            searchHideUnrelated={searchHideUnrelated}
            selectedEntityId={selectedEntityId}
            initialFocus={focusRef.current}
            onFocusChange={(f) => { focusRef.current = f; }}
            flyToCommand={flyToCommand}
            resetCommand={resetCommand}
            onSelectEntity={onSelectEntity}
            reducedMotion={reducedMotion}
            multidisciplinaryMode={multidisciplinaryMode}
          />
        )}
        {mode === 'text' && (
          <UniverseTextView
            dataset={dataset}
            layout={layout}
            layers={layers}
            questionNodes={questionNodes}
            publicationNodes={publicationNodes}
            filterDiscipline={filterDiscipline}
            hiddenDisciplines={hiddenDisciplines}
            filterKind={filterKind}
            nlResult={nlResult}
            selectedEntityId={selectedEntityId}
            onSelectEntity={onSelectEntity}
            onLocateInMode={handleLocateInMode}
            classificationMode={classificationMode}
            multidisciplinaryMode={multidisciplinaryMode}
            savedState={savedState}
            onSetStatus={onSetStatus}
            onToggleLayer={onToggleLayer}
            onSelectFilterDiscipline={setFilterDiscipline}
            onClearAllFilters={() => {
              setFilterDiscipline(null);
              setHiddenDisciplines(new Set());
              setFilterKind(null);
            }}
          />
        )}
      </div>

      {/* Desktop Minimal Top-Left Observatory Header (hidden on mobile <768px) */}
      <div className="hidden md:block pointer-events-none absolute top-3.5 left-4 sm:top-4 sm:left-6 max-w-[min(360px,54vw)] z-20">
        <div className="font-serif text-lg sm:text-[24px] font-medium leading-tight tracking-tight text-[#F3F6FA]">
          The Scientific Universe
        </div>
        <div className="font-mono text-[9.5px] sm:text-[10px] tabular-nums text-[#8EA2BF]">
          {nlResult
            ? `${nlResult.matchCount.toLocaleString('en-US')} matches · ${nlResult.contextCount.toLocaleString('en-US')} contextual`
            : `${counts.visNodes.toLocaleString('en-US')} prepared nodes · ${counts.visEdges.toLocaleString('en-US')} links`}
          {mode === '3d' ? ` · 3D (${lod})` : mode === '2d' ? ' · 2D' : ' · Text'}
        </div>
      </div>

      {/* Desktop Top-Right Compact HUD (preserved intact >= 768px) */}
      <div className="hidden md:flex absolute top-3.5 right-4 z-30 flex-col items-end gap-1.5">
        <div
          role="group"
          aria-label="Universe visualization mode"
          className="inline-flex items-center p-0.5 rounded-md bg-[#09101E] border border-[#29384F] shadow-lg"
        >
          <button
            type="button"
            disabled={!webglSupported}
            onClick={() => handleSwitchMode('3d')}
            aria-pressed={mode === '3d'}
            className={`px-2 sm:px-2.5 py-1 text-[10.5px] sm:text-[11px] font-mono font-medium rounded whitespace-nowrap transition-colors ${
              mode === '3d'
                ? 'bg-[#E7ECF2] text-[#09101E]'
                : webglSupported
                  ? 'text-[#8EA2BF] hover:text-white'
                  : 'text-[#475569] cursor-not-allowed'
            }`}
          >
            3D <span className="hidden sm:inline">Universe</span>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchMode('2d')}
            aria-pressed={mode === '2d'}
            className={`px-2 sm:px-2.5 py-1 text-[10.5px] sm:text-[11px] font-mono font-medium rounded whitespace-nowrap transition-colors ${
              mode === '2d' ? 'bg-[#E7ECF2] text-[#09101E]' : 'text-[#8EA2BF] hover:text-white'
            }`}
          >
            2D <span className="hidden sm:inline">Universe</span>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchMode('text')}
            aria-pressed={mode === 'text'}
            className={`px-2 sm:px-2.5 py-1 text-[10.5px] sm:text-[11px] font-mono font-medium rounded whitespace-nowrap transition-colors ${
              mode === 'text' ? 'bg-[#E7ECF2] text-[#09101E]' : 'text-[#8EA2BF] hover:text-white'
            }`}
          >
            Text <span className="hidden sm:inline">View</span>
          </button>
        </div>

        {mode !== 'text' && <label className="max-w-full flex items-center gap-1 rounded-md border border-[#29384F] bg-[#09101E] px-2 py-1 text-[10.5px] text-[#CBD5E1]" title="Only affects graph rendering. Records remain available in text view and search. Search matches and selected projects stay visible.">
          <span>Unclassified</span>
          <select aria-label="Unclassified graph visibility" value={unclassifiedDisplay} onChange={e=>setUnclassifiedDisplay(e.target.value as UnclassifiedDisplay)} className="bg-[#101C2C] rounded px-1 py-1 text-[#E2E8F0]">
            <option value="subdued">Subdued</option><option value="all">Show all</option><option value="hidden">Hide projects</option>
          </select>
        </label>}
        <UniverseLegend
          open={legendOpen}
          onToggleOpen={() => {
            setLegendOpen((o) => {
              if (!o) setDiagnosticsOpen(false);
              return !o;
            });
          }}
          mode={mode}
          layers={layers}
          onToggleLayer={onToggleLayer}
          filterDiscipline={filterDiscipline}
          onSelectFilterDiscipline={setFilterDiscipline}
          hiddenDisciplines={hiddenDisciplines}
          onToggleHideDiscipline={handleToggleHideDiscipline}
          filterKind={filterKind}
          onSelectFilterKind={setFilterKind}
          onClearAllFilters={() => {
            setFilterDiscipline(null);
            setHiddenDisciplines(new Set());
            setFilterKind(null);
          }}
          disciplineCounts={layout.disciplineCounts}
          classificationStats={layout.classificationStats}
          classificationMode={classificationMode}
          multidisciplinaryMode={multidisciplinaryMode}
          provenanceBreakdown={layout.diagnostics.classificationBreakdown}
          activeEngineVersion={layout.diagnostics.activeEngineVersion}
        />

        <UniverseDiagnosticsPanel
          open={diagnosticsOpen}
          onToggleOpen={() => {
            setDiagnosticsOpen((o) => {
              if (!o) setLegendOpen(false);
              return !o;
            });
          }}
          diagnostics={layout.diagnostics}
          renderedPubLinks={renderedPubLinks}
        />
      </div>

      {/* Mobile 2D/3D Graph HUD: minimal top row + compact floating icon buttons */}
      {!isMobileText && (
        <>
          <div className="md:hidden absolute top-2.5 left-2.5 right-2.5 z-30 flex items-center justify-between gap-2 pointer-events-none">
            {!graphFullscreen ? (
              <div
                role="group"
                aria-label="Universe visualization mode"
                className="pointer-events-auto inline-flex items-center p-0.5 rounded-lg bg-[#09101E]/95 border border-[#29384F] shadow-lg"
              >
                <button
                  type="button"
                  disabled={!webglSupported}
                  onClick={() => handleSwitchMode('3d')}
                  aria-pressed={mode === '3d'}
                  className={`min-h-[38px] px-3 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                    mode === '3d'
                      ? 'bg-[#E7ECF2] text-[#09101E] font-semibold'
                      : webglSupported
                        ? 'text-[#9BB0CB]'
                        : 'text-[#475569] cursor-not-allowed'
                  }`}
                >
                  3D
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchMode('2d')}
                  aria-pressed={mode === '2d'}
                  className={`min-h-[38px] px-3 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                    mode === '2d' ? 'bg-[#E7ECF2] text-[#09101E] font-semibold' : 'text-[#9BB0CB]'
                  }`}
                >
                  2D
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchMode('text')}
                  aria-pressed={false}
                  className="min-h-[38px] px-3 text-xs font-medium rounded-md whitespace-nowrap text-[#9BB0CB]"
                >
                  Text
                </button>
              </div>
            ) : (
              <div />
            )}

            <div className="pointer-events-auto flex items-center gap-1.5">
              {!graphFullscreen && onOpenMobileConfig && (
                <button
                  type="button"
                  onClick={onOpenMobileConfig}
                  aria-label="Open Universe settings"
                  className="min-h-[44px] px-2.5 inline-flex items-center gap-1.5 rounded-xl bg-[#09101E]/95 border border-[#29384F] text-[11px] font-mono text-[#E2E8F0] shadow-lg active:bg-[#172842]"
                >
                  <span className="tabular-nums text-[#D4AF37]">{mobileConfigSummary?.split(' · ')[0] || ''}</span>
                  <Settings className="w-4 h-4 text-[#9EB2CE]" />
                </button>
              )}
              {onToggleGraphFullscreen && (
                <button
                  type="button"
                  onClick={onToggleGraphFullscreen}
                  aria-label={graphFullscreen ? 'Exit full screen' : 'Enter full screen'}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#09101E]/95 border border-[#29384F] text-[#E2E8F0] shadow-lg active:bg-[#172842]"
                >
                  {graphFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              )}
            </div>
          </div>

          {/* Floating compact bottom-right Legend & Layers triggers */}
          <div
            className={`md:hidden fixed right-3 z-30 flex flex-col gap-2 pointer-events-auto ${
              graphFullscreen
                ? 'bottom-[max(1rem,env(safe-area-inset-bottom))]'
                : 'bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))]'
            }`}
          >
            <button
              type="button"
              onClick={() => setMobileLayersOpen(true)}
              aria-label="Open graph layers and controls"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-[#09101E]/95 border border-[#29384F] text-[#E2E8F0] shadow-xl active:bg-[#172842]"
            >
              <Layers className="w-5 h-5 text-[#9EB2CE]" />
            </button>
            <button
              type="button"
              onClick={() => setMobileLegendOpen(true)}
              aria-label="Open graph legend"
              className="relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-[#09101E]/95 border border-[#29384F] text-[#E2E8F0] shadow-xl active:bg-[#172842]"
            >
              <BookOpen className="w-5 h-5 text-[#9EB2CE]" />
              {hasMobileFilters && (
                <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-[#10B981]" />
              )}
            </button>
          </div>
        </>
      )}

      {/* Desktop Persistent Collapsible Bottom Natural Language Search + Layer Controls (preserved intact >= 768px) */}
      <div className="hidden md:flex absolute left-1/2 -translate-x-1/2 bottom-0 z-20 w-full max-w-[min(920px,96vw)] flex-col items-center max-h-[calc(100%-5rem)] pb-2.5 sm:pb-3 pointer-events-none">
        <div className="w-full min-h-0 overflow-y-auto overscroll-contain">
        {/* Suggested Queries Popover */}
        {showSuggestions && searchBarOpen && (
          <div className="pointer-events-auto mb-1.5 w-full rounded-lg bg-[#09101E] border border-[#243248] p-2.5 shadow-2xl space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-[#7A8EA8]">
              <span>Example Natural Language Queries (Runs locally · $0)</span>
              <button type="button" onClick={() => setShowSuggestions(false)} className="hover:text-white">
                Close
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-1">
              {SUGGESTED_NL_QUERIES.map((sq) => (
                <button
                  key={sq}
                  type="button"
                  onClick={() => executeNlSearch(sq)}
                  className="text-left text-[11px] px-2.5 py-1.5 rounded bg-[#0E182B] hover:bg-[#172842] text-[#CBD5E1] hover:text-white border border-[#1B2840] transition-colors leading-snug"
                >
                  {sq}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Active Search Summary & Interpreted Filter Chips */}
        {nlResult && (
          <div className="pointer-events-auto mb-1.5 w-full rounded-md bg-[#09101E]/96 border border-[#2A3F5F] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] shadow-xl">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="font-mono text-[#86EFAC] font-medium tabular-nums">
                {nlResult.matchCount.toLocaleString('en-US')} match{nlResult.matchCount === 1 ? '' : 'es'}
              </span>
              <span className="text-[#9BB0CB]">
                {Object.entries(nlResult.matchCounts).map(([kind, count]) =>
                  `${count.toLocaleString('en-US')} ${kind === 'opportunity' ? 'calls' : kind === 'institution' ? 'orgs' : kind + 's'}`
                ).join(' · ')}{' '}
                {dataset.coverage
                  ? dataset.coverage.isFullArchive
                    ? 'in full archive'
                    : `in loaded data (${dataset.coverage.percent}% of ${dataset.coverage.availableInternational.toLocaleString('en-US')} intl)`
                  : 'in loaded data'}
              </span>
              {semanticEnabled && semanticStatus && <span role="status" className="text-[#86EFAC]">{semanticStatus}</span>}
              {semanticEnabled && semanticMeta?.capped && !semanticStatus.includes('indexed') && (
                <span className="text-[#9BB0CB] font-mono text-[9.5px]">
                  AI indexed {semanticMeta.indexed.toLocaleString('en-US')} / {semanticMeta.total.toLocaleString('en-US')}
                </span>
              )}
              {nlResult.researchEvidenceById.size > 0 && nlResult.parsed.entityKinds.includes('scientist') && (
                <span className="text-[#9BB0CB]">Linked research, not verified professional titles</span>
              )}
              {nlResult.contextCount > 0 && (
                <span className="font-mono text-[#7A8EA8] tabular-nums">
                  · {nlResult.contextCount} contextual
                </span>
              )}
              {nlResult.parsed.entityKinds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setNlOverrides((o) => ({ ...o, entityKinds: [] }))}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#142238] border border-[#2F4668] text-[#CBD5E1] hover:text-white"
                  title="Remove entity filter"
                >
                  Type: {nlResult.parsed.entityKinds.join(', ')} <X className="w-2.5 h-2.5" />
                </button>
              )}
              {nlResult.parsed.geoLabel && (
                <button
                  type="button"
                  onClick={() => setNlOverrides((o) => ({ ...o, geoLabel: null }))}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#142238] border border-[#2F4668] text-[#CBD5E1] hover:text-white"
                  title="Remove region filter"
                >
                  Region: {nlResult.parsed.geoLabel} <X className="w-2.5 h-2.5" />
                </button>
              )}
              {nlResult.parsed.minAmount !== null && (
                <button
                  type="button"
                  onClick={() => setNlOverrides((o) => ({ ...o, minAmount: null }))}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#142238] border border-[#2F4668] text-[#CBD5E1] hover:text-white"
                  title="Remove funding threshold"
                >
                  ≥ {nlResult.parsed.currencyHint || '$'}{nlResult.parsed.minAmount.toLocaleString('en-US')} <X className="w-2.5 h-2.5" />
                </button>
              )}
              {nlResult.parsed.maxDeadlineDays !== null && (
                <button
                  type="button"
                  onClick={() => setNlOverrides((o) => ({ ...o, maxDeadlineDays: null }))}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#142238] border border-[#2F4668] text-[#CBD5E1] hover:text-white"
                  title="Remove deadline filter"
                >
                  ≤ {nlResult.parsed.maxDeadlineDays}d <X className="w-2.5 h-2.5" />
                </button>
              )}
              {nlResult.parsed.careerStages.includes('early_career') && (
                <button
                  type="button"
                  onClick={() => setNlOverrides((o) => ({ ...o, requireEarlyCareer: false }))}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#2A2210] border border-[#6E561B] text-[#FCD34D]"
                  title="Eligibility requires verification"
                >
                  Early-career (verify) <X className="w-2.5 h-2.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {nlQuery && (
                <button
                  type="button"
                  onClick={() => onToggleSaveSearch(nlQuery)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono text-[10px] transition-colors ${
                    isCurrentSearchSaved
                      ? 'border-[#D4AF37] bg-[#241E0D] text-[#F5D061]'
                      : 'border-[#29384F] text-[#CBD5E1] hover:bg-[#162236]'
                  }`}
                >
                  <Bookmark className="w-2.5 h-2.5" />
                  {isCurrentSearchSaved ? 'Saved' : 'Save'}
                </button>
              )}
              {mode !== 'text' && (
                <button
                  type="button"
                  onClick={() => setSearchHideUnrelated((v) => !v)}
                  className="px-2 py-0.5 rounded border border-[#29384F] font-mono text-[10px] text-[#CBD5E1] hover:bg-[#162236]"
                >
                  {searchHideUnrelated ? 'Show dimmed' : 'Hide unrelated'}
                </button>
              )}
              <button
                type="button"
                onClick={clearAllSearchAndFilters}
                className="px-2 py-0.5 rounded border border-[#3B5275] font-mono text-[10px] text-white hover:bg-[#1A2D4A]"
              >
                Reset Universe
              </button>
            </div>
          </div>
        )}

        {/* Collapsible Layer & Display Controls Dock */}
        {dockOpen && (
          <div className="pointer-events-auto mt-1.5 w-full rounded-lg bg-[#0A111E]/96 border border-[#243248] px-3 py-2 flex flex-col gap-2 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#8EA2BF]">
                Entity &amp; Link Layers
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={clearAllSearchAndFilters}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] rounded border border-[#29384F] text-[#CBD5E1] hover:bg-[#162236]"
                >
                  <RotateCcw className="w-3 h-3" /> Reset Universe
                </button>
                <button
                  type="button"
                  onClick={onToggleReducedMotion}
                  className={`px-2 py-1 text-[10.5px] font-mono rounded border ${
                    reducedMotion ? 'border-[#67E8F9] text-[#67E8F9]' : 'border-[#29384F] text-[#8EA2BF]'
                  }`}
                >
                  {reducedMotion ? 'Motion: Off' : 'Motion: On'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-[#1B2639]">
              {entityButtons.map((b) => {
                const active = layers[b.key];
                return (
                  <button
                    key={b.key}
                    type="button"
                    onClick={() => onToggleLayer(b.key)}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[10.5px] font-medium rounded border ${
                      active
                        ? 'bg-[#17243A] border-[#3B5275] text-white'
                        : 'border-[#1E2B3E] text-[#788EA9] hover:text-[#CBD5E1]'
                    }`}
                  >
                    <EntityShapeGlyph kind={b.kind} color={active ? '#E2E8F0' : '#64748B'} size={11} />
                    {b.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => onToggleLayer('publications')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] rounded border ${
                  layers.publications ? 'bg-[#17243A] border-[#3B5275] text-white' : 'border-[#1E2B3E] text-[#788EA9]'
                }`}
              >
                {pubLoading ? 'Loading…' : 'Papers'}
              </button>
              <button
                type="button"
                onClick={() => onToggleLayer('questions')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] rounded border ${
                  layers.questions ? 'bg-[#17243A] border-[#3B5275] text-white' : 'border-[#1E2B3E] text-[#788EA9]'
                }`}
              >
                Questions
              </button>
              <button
                type="button"
                onClick={() => onToggleLayer('observedLinks')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] rounded border ${
                  layers.observedLinks ? 'bg-[#17243A] border-[#3B5275] text-white' : 'border-[#1E2B3E] text-[#788EA9]'
                }`}
              >
                Observed links
              </button>
              <button
                type="button"
                onClick={() => onToggleLayer('matchmakingLinks')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] rounded border ${
                  layers.matchmakingLinks ? 'bg-[#122D24] border-[#10B981]/60 text-[#86EFAC]' : 'border-[#1E2B3E] text-[#788EA9]'
                }`}
              >
                Potential matches
              </button>
            </div>

            {/* Classification Mode & Multidisciplinary Overlay Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#1B2639]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[9.5px] uppercase tracking-wider text-[#7A8EA8]">
                  Classification:
                </span>
                <button
                  type="button"
                  onClick={() => setClassificationMode('phase2b_inferred')}
                  aria-pressed={classificationMode === 'phase2b_inferred'}
                  className={`px-2 py-0.5 text-[10px] font-mono rounded border transition-colors ${
                    classificationMode === 'phase2b_inferred'
                      ? 'bg-[#172842] border-[#3B5275] text-white'
                      : 'border-[#1E2B3E] text-[#788EA9] hover:text-[#CBD5E1]'
                  }`}
                >
                  Source + Inferred ({layout.diagnostics.activeEngineVersion})
                </button>
                <button
                  type="button"
                  onClick={() => setClassificationMode('source_only')}
                  aria-pressed={classificationMode === 'source_only'}
                  className={`px-2 py-0.5 text-[10px] font-mono rounded border transition-colors ${
                    classificationMode === 'source_only'
                      ? 'bg-[#172842] border-[#3B5275] text-white'
                      : 'border-[#1E2B3E] text-[#788EA9] hover:text-[#CBD5E1]'
                  }`}
                >
                  Source-reported only
                </button>
              </div>
              <button
                type="button"
                onClick={() => setMultidisciplinaryMode((v) => !v)}
                aria-pressed={multidisciplinaryMode}
                className={`px-2 py-0.5 text-[10px] font-mono rounded border transition-colors ${
                  multidisciplinaryMode
                    ? 'bg-[#2A2040] border-[#8B5CF6] text-[#DDD6FE]'
                    : 'border-[#1E2B3E] text-[#788EA9] hover:text-[#CBD5E1]'
                }`}
              >
                Multidisciplinary: {multidisciplinaryMode ? 'On' : 'Off'}
              </button>
            </div>
          </div>
        )}
        </div>

        {/* Small Toggle Tab row: Search toggle + Controls toggle */}
        <div className="pointer-events-auto shrink-0 flex items-center gap-1.5 mt-1 mb-1">
          <button
            type="button"
            onClick={() => setSearchBarOpen((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-t bg-[#0B1220] border border-b-0 border-[#243248] text-[10px] font-mono text-[#9BB0CB] hover:text-white"
          >
            <Search className="w-2.5 h-2.5" />
            {searchBarOpen ? 'Hide Search' : 'Search Universe'}
          </button>
          <button type="button" onClick={()=>setSemanticEnabled(v=>!v)} aria-pressed={semanticEnabled}
            title="On-device AI semantic search · first use downloads a small model"
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-t text-[10px] font-mono border ${semanticEnabled?'bg-[#123B32] text-[#86EFAC] border-[#10B981]':'bg-[#0B1220] border-[#243248] text-[#9BB0CB]'}`}>
            AI: {semanticEnabled?'On':'Off'}
          </button>
          <button
            type="button"
            onClick={() => setDockOpen((o) => !o)}
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-t bg-[#0B1220] border border-b-0 border-[#243248] text-[10px] font-mono text-[#9BB0CB] hover:text-white"
          >
            {dockOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
            {dockOpen ? 'Hide Controls' : 'Controls & Layers'}
          </button>
        </div>

        {/* Main Natural Language Search Bar */}
        {searchBarOpen && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              executeNlSearch(nlDraft);
            }}
            className="pointer-events-auto shrink-0 w-full rounded-lg bg-[#0A111E] border border-[#2C3F5E] px-2.5 py-1.5 sm:px-3 sm:py-2 flex items-center gap-2 shadow-2xl"
          >
            <Search className="w-4 h-4 text-[#7E96B8] shrink-0" />
            <input
              value={nlDraft}
              onChange={(e) => setNlDraft(e.target.value)}
              placeholder="Search the scientific universe…"
              aria-label="Natural language search across the scientific universe"
              enterKeyHint="search"
              className="flex-1 min-w-0 bg-transparent text-xs sm:text-[13px] text-[#F1F5F9] outline-none placeholder:text-[#647896]"
            />
            <button
              type="button"
              onClick={() => setShowSuggestions((s) => !s)}
              title="Suggested queries"
              aria-label="Toggle suggested queries"
              className={`p-1.5 rounded hover:bg-[#162236] transition-colors shrink-0 ${
                showSuggestions ? 'text-[#F5C84C]' : 'text-[#7E96B8]'
              }`}
            >
              <Lightbulb className="w-3.5 h-3.5" />
            </button>
            {(nlDraft || nlQuery) && (
              <button
                type="button"
                onClick={clearAllSearchAndFilters}
                aria-label="Clear search"
                className="p-1.5 rounded text-[#7E96B8] hover:text-white hover:bg-[#162236] shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="submit"
              className="px-3 py-1.5 rounded-md bg-[#10B981] hover:bg-[#059669] text-[#042318] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              Search
            </button>
          </form>
        )}


      </div>

      {/* Mobile Persistent Bottom Search Bar (safe-area aware, >=44px targets) */}
      {!graphFullscreen && (
        <div className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#060A13]/96 border-t border-[#1A2538] px-2.5 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {/* Active search compact line above bar in 2D/3D graph mode */}
          {!isMobileText && nlResult && !mobileGraphSearchOpen && (
            <button
              type="button"
              onClick={() => setMobileSummaryOpen(true)}
              className="w-full mb-1.5 px-2.5 py-1 flex items-center justify-between gap-2 rounded-lg bg-[#0B1424] border border-[#243248] text-[11px] font-mono tabular-nums text-[#CBD5E1]"
            >
              <span className="truncate">
                <span className="text-[#86EFAC] font-semibold">
                  {nlResult.matchCount.toLocaleString('en-US')}
                </span>{' '}
                matches · {nlResult.contextCount.toLocaleString('en-US')} ctx
              </span>
              <span className="text-[#7E96B8] shrink-0">Details</span>
            </button>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              executeNlSearch(nlDraft);
            }}
            className="flex items-center gap-1.5"
          >
            <div className="flex-1 min-w-0 flex items-center gap-1.5 rounded-xl bg-[#0C1526] border border-[#2C3F5E] pl-3 pr-1 min-h-[44px] focus-within:border-[#D4AF37]">
              <Search className="w-4 h-4 text-[#7E96B8] shrink-0" aria-hidden="true" />
              <input
                value={nlDraft}
                onChange={(e) => setNlDraft(e.target.value)}
                onFocus={() => setMobileGraphSearchOpen(true)}
                onBlur={() => setMobileGraphSearchOpen(false)}
                placeholder="Search universe…"
                aria-label="Search the scientific universe"
                enterKeyHint="search"
                className="flex-1 min-w-0 bg-transparent text-[15px] text-[#F1F5F9] outline-none placeholder:text-[#647896] py-2"
              />
              {(nlDraft || nlQuery) && (
                <button
                  type="button"
                  onClick={clearAllSearchAndFilters}
                  aria-label="Clear search"
                  className="min-h-[40px] min-w-[36px] flex items-center justify-center rounded-lg text-[#8EA2BF] active:bg-white/10 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="submit"
              aria-label="Search"
              className="min-h-[44px] px-3.5 rounded-xl bg-[#D4AF37] text-[#09101E] text-xs font-semibold whitespace-nowrap shrink-0 active:scale-[0.98] transition-transform"
            >
              Go
            </button>

            <button
              type="button"
              onClick={() => setMobileSearchSettingsOpen(true)}
              aria-label="Search settings and filters"
              className={`relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border shrink-0 transition-colors ${
                semanticEnabled
                  ? 'bg-[#123B32] border-[#10B981] text-[#86EFAC]'
                  : 'bg-[#0C1526] border-[#2C3F5E] text-[#CBD5E1]'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              {semanticEnabled && (
                <span className="sr-only">Semantic search enabled</span>
              )}
            </button>
          </form>
        </div>
      )}

      {/* Mobile Search Settings Bottom Sheet (AI toggle, suggested queries, config, diagnostics) */}
      <MobileBottomSheet
        open={mobileSearchSettingsOpen}
        onClose={() => setMobileSearchSettingsOpen(false)}
        title="Search & settings"
        subtitle="On-device search · no paid APIs"
      >
        {/* Local Semantic Search Toggle */}
        <div className="flex items-start justify-between gap-3 rounded-xl bg-[#0C1526] border border-[#223047] p-3.5">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 text-sm font-medium text-[#F5EFE0]">
              <Sparkles className="w-4 h-4 text-[#86EFAC] shrink-0" />
              AI semantic search
            </div>
            <p className="text-xs text-[#9BB0CB] leading-relaxed">
              Local open-source Potion 8M embedding model. Runs on your device ($0).
            </p>
            {semanticEnabled && semanticStatus && (
              <p className="text-[11px] font-mono text-[#86EFAC]" role="status">
                {semanticStatus}
              </p>
            )}
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={semanticEnabled}
            onClick={() => setSemanticEnabled((v) => !v)}
            className={`min-h-[44px] min-w-[60px] px-3 rounded-xl border text-xs font-semibold shrink-0 transition-colors ${
              semanticEnabled
                ? 'bg-[#123B32] border-[#10B981] text-[#86EFAC]'
                : 'bg-[#101A2C] border-[#33465E] text-[#9BB0CB]'
            }`}
          >
            {semanticEnabled ? 'On' : 'Off'}
          </button>
        </div>

        {/* Example queries */}
        <div className="space-y-2">
          <h3 className="text-xs font-medium text-[#9BB0CB]">Example searches</h3>
          <div className="flex flex-col gap-1.5">
            {SUGGESTED_NL_QUERIES.map((sq) => (
              <button
                key={sq}
                type="button"
                onClick={() => executeNlSearch(sq)}
                className="min-h-[44px] text-left px-3.5 py-2.5 rounded-xl bg-[#0C1526] border border-[#223047] text-[13px] text-[#E7ECF2] active:bg-[#172842] leading-snug"
              >
                {sq}
              </button>
            ))}
          </div>
        </div>

        {/* Quick access to Universe Settings & Diagnostics */}
        <div className="pt-3 border-t border-[#1A2538] grid grid-cols-1 gap-2">
          {onOpenMobileConfig && (
            <button
              type="button"
              onClick={() => {
                setMobileSearchSettingsOpen(false);
                onOpenMobileConfig();
              }}
              className="min-h-[48px] px-4 rounded-xl bg-[#0C1526] border border-[#243248] flex items-center justify-between gap-2 text-sm text-[#E7ECF2] active:bg-[#172842]"
            >
              <span className="inline-flex items-center gap-2.5">
                <Settings className="w-4 h-4 text-[#D4AF37]" />
                Dataset &amp; classification
              </span>
              <span className="text-xs font-mono text-[#8EA2BF]">{mobileConfigSummary || ''}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setMobileSearchSettingsOpen(false);
              setMobileDiagnosticsOpen(true);
            }}
            className="min-h-[48px] px-4 rounded-xl bg-[#0C1526] border border-[#243248] flex items-center justify-between gap-2 text-sm text-[#E7ECF2] active:bg-[#172842]"
          >
            <span className="inline-flex items-center gap-2.5">
              <Activity className="w-4 h-4 text-[#67E8F9]" />
              Graph &amp; link diagnostics
            </span>
            <span className="text-xs font-mono text-[#8EA2BF] tabular-nums">
              {(layout.diagnostics.renderedObservedLinks.total + renderedPubLinks).toLocaleString('en-US')} links
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              clearAllSearchAndFilters();
              setMobileSearchSettingsOpen(false);
            }}
            className="min-h-[44px] px-4 rounded-xl border border-[#3B5275] flex items-center justify-center gap-2 text-sm text-[#CBD5E1] active:bg-[#172842]"
          >
            <RotateCcw className="w-4 h-4" />
            Reset search &amp; filters
          </button>
        </div>
      </MobileBottomSheet>

      {/* Mobile Legend Bottom Sheet */}
      <MobileBottomSheet
        open={mobileLegendOpen}
        onClose={() => setMobileLegendOpen(false)}
        title={mode === '3d' ? '3D Universe legend' : '2D Network legend'}
        subtitle="Shape = entity type · Color = discipline"
      >
        <UniverseLegend
          inline
          open={true}
          onToggleOpen={() => setMobileLegendOpen(false)}
          mode={mode}
          layers={layers}
          onToggleLayer={onToggleLayer}
          filterDiscipline={filterDiscipline}
          onSelectFilterDiscipline={setFilterDiscipline}
          hiddenDisciplines={hiddenDisciplines}
          onToggleHideDiscipline={handleToggleHideDiscipline}
          filterKind={filterKind}
          onSelectFilterKind={setFilterKind}
          onClearAllFilters={() => {
            setFilterDiscipline(null);
            setHiddenDisciplines(new Set());
            setFilterKind(null);
          }}
          disciplineCounts={layout.disciplineCounts}
          classificationStats={layout.classificationStats}
          classificationMode={classificationMode}
          multidisciplinaryMode={multidisciplinaryMode}
          provenanceBreakdown={layout.diagnostics.classificationBreakdown}
          activeEngineVersion={layout.diagnostics.activeEngineVersion}
        />
      </MobileBottomSheet>

      {/* Mobile Graph Layers & Controls Bottom Sheet */}
      <MobileBottomSheet
        open={mobileLayersOpen}
        onClose={() => setMobileLayersOpen(false)}
        title="Graph layers & controls"
        subtitle={`${counts.visNodes.toLocaleString('en-US')} nodes · ${counts.visEdges.toLocaleString('en-US')} links`}
      >
        <div className="space-y-2">
          <h3 className="text-xs font-medium text-[#9BB0CB]">Entity layers</h3>
          <div className="grid grid-cols-2 gap-2">
            {entityButtons.map((b) => {
              const active = layers[b.key];
              return (
                <button
                  key={b.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onToggleLayer(b.key)}
                  className={`min-h-[44px] px-3 rounded-xl border inline-flex items-center gap-2 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#172842] border-[#3B5275] text-white'
                      : 'bg-[#0C1526] border-[#1E2B3E] text-[#8EA2BF]'
                  }`}
                >
                  <EntityShapeGlyph kind={b.kind} color={active ? '#E2E8F0' : '#64748B'} size={13} />
                  {b.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => onToggleLayer('publications')}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium ${
                layers.publications ? 'bg-[#172842] border-[#3B5275] text-white' : 'bg-[#0C1526] border-[#1E2B3E] text-[#8EA2BF]'
              }`}
            >
              {pubLoading ? 'Loading…' : 'Publications'}
            </button>
            <button
              type="button"
              onClick={() => onToggleLayer('questions')}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium ${
                layers.questions ? 'bg-[#172842] border-[#3B5275] text-white' : 'bg-[#0C1526] border-[#1E2B3E] text-[#8EA2BF]'
              }`}
            >
              Questions
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-[#1A2538] space-y-2">
          <h3 className="text-xs font-medium text-[#9BB0CB]">Link layers</h3>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onToggleLayer('observedLinks')}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium ${
                layers.observedLinks ? 'bg-[#172842] border-[#3B5275] text-white' : 'bg-[#0C1526] border-[#1E2B3E] text-[#8EA2BF]'
              }`}
            >
              Observed links
            </button>
            <button
              type="button"
              onClick={() => onToggleLayer('matchmakingLinks')}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium ${
                layers.matchmakingLinks ? 'bg-[#122D24] border-[#10B981]/60 text-[#86EFAC]' : 'bg-[#0C1526] border-[#1E2B3E] text-[#8EA2BF]'
              }`}
            >
              Potential matches
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-[#1A2538] space-y-3">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#9BB0CB]">Unclassified project visibility</span>
            <select
              value={unclassifiedDisplay}
              onChange={(e) => setUnclassifiedDisplay(e.target.value as UnclassifiedDisplay)}
              className="w-full min-h-[44px] rounded-xl border border-[#29384F] bg-[#0C1526] px-3 text-sm text-[#E7ECF2]"
            >
              <option value="subdued">Subdued</option>
              <option value="all">Show all</option>
              <option value="hidden">Hide projects</option>
            </select>
          </label>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onToggleReducedMotion}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium ${
                reducedMotion ? 'border-[#67E8F9] text-[#67E8F9] bg-[#0D1E2E]' : 'border-[#29384F] text-[#CBD5E1] bg-[#0C1526]'
              }`}
            >
              Motion: {reducedMotion ? 'Reduced' : 'On'}
            </button>
            <button
              type="button"
              onClick={() => setMultidisciplinaryMode((v) => !v)}
              aria-pressed={multidisciplinaryMode}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium ${
                multidisciplinaryMode ? 'border-[#8B5CF6] text-[#DDD6FE] bg-[#211A36]' : 'border-[#29384F] text-[#CBD5E1] bg-[#0C1526]'
              }`}
            >
              Multi-disc: {multidisciplinaryMode ? 'On' : 'Off'}
            </button>
          </div>

          {nlResult && (
            <button
              type="button"
              onClick={() => setSearchHideUnrelated((v) => !v)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#29384F] bg-[#0C1526] text-xs font-medium text-[#E7ECF2]"
            >
              {searchHideUnrelated ? 'Show dimmed non-matches' : 'Hide unrelated nodes'}
            </button>
          )}
        </div>

        <div className="pt-3 border-t border-[#1A2538] space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setClassificationMode('phase2b_inferred')}
              aria-pressed={classificationMode === 'phase2b_inferred'}
              className={`min-h-[44px] px-2.5 rounded-xl border text-xs font-medium ${
                classificationMode === 'phase2b_inferred'
                  ? 'bg-[#172842] border-[#3B5275] text-white'
                  : 'bg-[#0C1526] border-[#1E2B3E] text-[#8EA2BF]'
              }`}
            >
              Source + Inferred
            </button>
            <button
              type="button"
              onClick={() => setClassificationMode('source_only')}
              aria-pressed={classificationMode === 'source_only'}
              className={`min-h-[44px] px-2.5 rounded-xl border text-xs font-medium ${
                classificationMode === 'source_only'
                  ? 'bg-[#172842] border-[#3B5275] text-white'
                  : 'bg-[#0C1526] border-[#1E2B3E] text-[#8EA2BF]'
              }`}
            >
              Source only
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setMobileLayersOpen(false);
              setMobileDiagnosticsOpen(true);
            }}
            className="w-full min-h-[44px] px-3 rounded-xl border border-[#243248] bg-[#0C1526] flex items-center justify-center gap-2 text-xs text-[#67E8F9]"
          >
            <Activity className="w-4 h-4" />
            View graph diagnostics
          </button>

          <button
            type="button"
            onClick={() => {
              clearAllSearchAndFilters();
              setMobileLayersOpen(false);
            }}
            className="w-full min-h-[44px] px-3 rounded-xl border border-[#3B5275] flex items-center justify-center gap-2 text-xs font-medium text-white"
          >
            <RotateCcw className="w-4 h-4" />
            Reset Universe
          </button>
        </div>
      </MobileBottomSheet>

      {/* Mobile Diagnostics Bottom Sheet */}
      <MobileBottomSheet
        open={mobileDiagnosticsOpen}
        onClose={() => setMobileDiagnosticsOpen(false)}
        title="Diagnostics"
        subtitle="Observed links & classification provenance"
      >
        <UniverseDiagnosticsPanel
          inline
          open={true}
          onToggleOpen={() => setMobileDiagnosticsOpen(false)}
          diagnostics={layout.diagnostics}
          renderedPubLinks={renderedPubLinks}
        />
      </MobileBottomSheet>

      {/* Mobile 2D/3D Search Summary Sheet */}
      {!isMobileText && nlResult && (
        <MobileBottomSheet
          open={mobileSummaryOpen}
          onClose={() => setMobileSummaryOpen(false)}
          title={`${nlResult.matchCount.toLocaleString('en-US')} match${nlResult.matchCount === 1 ? '' : 'es'}`}
          subtitle={
            nlResult.contextCount > 0
              ? `${nlResult.contextCount.toLocaleString('en-US')} contextual connections`
              : 'Direct search matches'
          }
        >
          <div className="space-y-2 text-sm text-[#CBD5E1]">
            <p className="text-xs text-[#9BB0CB]">
              {Object.entries(nlResult.matchCounts)
                .map(([kind, count]) => `${count.toLocaleString('en-US')} ${kind === 'opportunity' ? 'opportunities' : kind === 'institution' ? 'orgs' : kind + 's'}`)
                .join(' · ')}
            </p>
            {dataset.coverage && (
              <p className="text-xs text-[#7E96B8]">
                {dataset.coverage.isFullArchive
                  ? 'Full archive loaded.'
                  : `Loaded coverage: ${dataset.coverage.percent}% of ${dataset.coverage.availableInternational.toLocaleString('en-US')} international records.`}
              </p>
            )}
          </div>
          <div className="grid grid-cols-1 gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setMobileSummaryOpen(false);
                handleSwitchMode('text');
              }}
              className="min-h-[44px] rounded-xl bg-[#E7ECF2] text-[#09101E] text-sm font-semibold"
            >
              View results in Text Mode
            </button>
            {nlQuery && (
              <button
                type="button"
                onClick={() => onToggleSaveSearch(nlQuery)}
                className="min-h-[44px] rounded-xl border border-[#29384F] bg-[#0C1526] text-sm text-[#F5EFE0] inline-flex items-center justify-center gap-2"
              >
                <Bookmark className="w-4 h-4" />
                {isCurrentSearchSaved ? 'Saved search' : 'Save search'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setSearchHideUnrelated((v) => !v)}
              className="min-h-[44px] rounded-xl border border-[#29384F] bg-[#0C1526] text-sm text-[#CBD5E1]"
            >
              {searchHideUnrelated ? 'Show dimmed nodes' : 'Hide unrelated nodes'}
            </button>
            <button
              type="button"
              onClick={clearAllSearchAndFilters}
              className="min-h-[44px] rounded-xl border border-[#3B5275] text-sm text-white inline-flex items-center justify-center gap-2"
            >
              <RotateCcw className="w-4 h-4" />
              Reset Universe
            </button>
          </div>
        </MobileBottomSheet>
      )}
    </div>
  );
};

