import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu, RefreshCw, X } from 'lucide-react';
import type {
  AsehDataset,
  ItemActionStatus,
  PublicationEntity,
  SavedState,
  ScientificQuestion,
  SelectedEntity,
} from './types/commons';
import { loadAsehDataset } from './data/asehLoader';
import {
  applyCoverageTarget,
  createInitialProgressiveSession,
  type CoverageLoadProgress,
  type ProgressiveSession,
} from './data/progressiveCoverage';
import { clearExpansionCache, getCacheStorageEstimate } from './data/expansionCache';
import type { UniverseDisplayStats } from './data/universeLayout';
import type { DisciplineClassification } from './data/disciplines';
import {
  setPackagedClassificationStatus,
  type AggregatedEntityProfile,
} from './data/classificationEngine';
import {
  DEFAULT_SAVED_STATE,
  STARTER_LOCAL_QUESTIONS,
  STORAGE_KEYS,
  loadArrayFromStorage,
  loadFromStorage,
} from './data/defaults';
import { fetchOpenAlexPublications } from './data/externalImport';
import {
  detectSoftwareWebGL,
  isWebGLAvailable,
  type UniverseLayers,
} from './components/ScientificUniverse';
import { UniverseStage } from './components/UniverseStage';
import { DataCoverageControl } from './components/DataCoverageControl';
import { ClassificationControl } from './components/ClassificationControl';
import { applyPhase2b, isClassificationMode, loadPhase2b, type ClassificationMode, type Phase2bIndex } from './data/phase2b';
import { applyPhase2cd, loadPhase2cd, type Phase2cdIndex } from './data/phase2cd';
import { applyPhase2g, loadPhase2g, type Phase2gIndex } from './data/phase2g';
type JoinedPhase2Index = Phase2cdIndex & { phase2g?: Phase2gIndex };
import { EntityInspector } from './components/EntityInspector';
import { SavedView } from './components/SavedView';
import { EcosystemIntelligence } from './components/EcosystemIntelligence';
import { MobileUniverseConfig } from './components/MobileUniverseConfig';

type UnifiedView = 'universe' | 'discover' | 'saved';

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected rendering error.' };
  }
  componentDidCatch(error: Error) {
    console.error('App error boundary caught:', error);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center px-6 bg-[#060A13] text-[#E7ECF2]">
          <div className="max-w-md w-full text-center space-y-4">
            <h1 className="font-serif text-2xl font-medium text-[#F5EFE0]">Analogue Scientific Commons</h1>
            <p className="text-xs font-mono text-[#F87171]">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[#E7ECF2] text-[#0B1016]"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Reload application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <CommonsApp />
    </AppErrorBoundary>
  );
}

function CommonsApp() {
  const [rawDataset, setDataset] = useState<AsehDataset | null>(null);
  const [classificationMode, setClassificationMode] = useState<ClassificationMode>(() => {
    try { const v = localStorage.getItem('aseh-classification-mode'); if (isClassificationMode(v)) return v; } catch {}
    return 'conservative';
  });
  const [classificationIndex, setClassificationIndex] = useState<Phase2bIndex | JoinedPhase2Index | null>(null);
  const [classificationStatus, setClassificationStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const initClassification = useCallback(() => {
    setClassificationStatus('loading');
    loadPhase2cd().then(async index => {
      try { const phase2g = await loadPhase2g(index); setPackagedClassificationStatus(index.rows.size, 'loaded'); return {...index, phase2g} as JoinedPhase2Index; }
      catch (e) { console.warn('Phase 2G unavailable; retaining C/D labels', e); setPackagedClassificationStatus(index.rows.size, 'invalid'); return index as JoinedPhase2Index; }
    })
      .catch(() => { setPackagedClassificationStatus(0); return loadPhase2b(); })
      .then(index => { setClassificationIndex(index); setClassificationStatus('ready'); })
      .catch(() => setClassificationStatus('error'));
  }, []);
  useEffect(() => { initClassification(); }, [initClassification]);
  useEffect(() => { try { localStorage.setItem('aseh-classification-mode', classificationMode); } catch {} }, [classificationMode]);
  const dataset = useMemo(() => rawDataset && classificationIndex
    ? ('phase2cVersion' in classificationIndex.manifest ? ((classificationIndex as JoinedPhase2Index).phase2g ? applyPhase2g(rawDataset, classificationIndex as Phase2cdIndex, (classificationIndex as JoinedPhase2Index).phase2g!, classificationMode) : applyPhase2cd(rawDataset, classificationIndex as Phase2cdIndex, classificationMode)) : applyPhase2b(rawDataset, classificationIndex as Phase2bIndex, classificationMode))
    : rawDataset, [rawDataset, classificationIndex, classificationMode]);
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadLabel, setLoadLabel] = useState('Initializing Analogue Scientific Commons…');
  const [coveragePercent, setCoveragePercent] = useState(2);
  const [coverageLoading, setCoverageLoading] = useState(false);
  const [coverageProgress, setCoverageProgress] = useState<CoverageLoadProgress | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cacheStats, setCacheStats] = useState<{ count: number; bytes: number; persistentApi: boolean }>({
    count: 0,
    bytes: 0,
    persistentApi: true,
  });
  const [displayStats, setDisplayStats] = useState<UniverseDisplayStats | null>(null);
  const sidecarTick = classificationIndex?.rows.size || 0;
  const [syncedClassifications, setSyncedClassifications] = useState<{
    projects: Map<string, DisciplineClassification>;
    entities: Map<string, AggregatedEntityProfile>;
  }>({ projects: new Map(), entities: new Map() });
  const sessionRef = useRef<ProgressiveSession | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    try {
      return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    } catch {
      return false;
    }
  });

  const webglSupported = useMemo(() => isWebGLAvailable(), []);
  const [universeMode, setUniverseMode] = useState<'2d' | '3d' | 'text'>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.universeMode);
      if (saved === '2d' || saved === '3d' || saved === 'text') {
        if (saved === '3d' && !webglSupported) return '2d';
        return saved;
      }
    } catch {}
    if (!webglSupported) return '2d';
    const isMobile =
      typeof window !== 'undefined' &&
      (window.innerWidth < 768 || (navigator.maxTouchPoints > 0 && window.innerWidth < 1024));
    if (isMobile || detectSoftwareWebGL()) return '2d';
    return '3d';
  });

  const [view, setView] = useState<UnifiedView>('universe');

  const [savedState, setSavedState] = useState<SavedState>(() =>
    loadFromStorage(STORAGE_KEYS.saved, DEFAULT_SAVED_STATE)
  );
  const [savedSearches, setSavedSearches] = useState<string[]>(() =>
    loadArrayFromStorage(STORAGE_KEYS.savedSearches, [])
  );
  const [localQuestions, setLocalQuestions] = useState<ScientificQuestion[]>(() =>
    loadArrayFromStorage(STORAGE_KEYS.questions, STARTER_LOCAL_QUESTIONS)
  );

  // Unified Universe layer state (default: Funders + Research Projects)
  const [universeLayers, setUniverseLayers] = useState<UniverseLayers>({
    funders: true,
    projects: true,
    scientists: false,
    institutions: false,
    opportunities: false,
    publications: false,
    questions: false,
    observedLinks: true,
    matchmakingLinks: false,
  });

  const [livePublications, setLivePublications] = useState<PublicationEntity[]>([]);
  const [pubLoading, setPubLoading] = useState(false);

  const [expandedOrgs, setExpandedOrgs] = useState<Set<string>>(new Set());
  const [storedSelectedEntity, setSelectedEntity] = useState<SelectedEntity | null>(null);
  const selectedEntity = useMemo(() => {
    if (storedSelectedEntity?.kind === 'project') {
      const item = dataset?.projectById.get(storedSelectedEntity.item.id);
      if (item) return { ...storedSelectedEntity, item };
    }
    return storedSelectedEntity;
  }, [storedSelectedEntity, dataset]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileConfigOpen, setMobileConfigOpen] = useState(false);
  const [graphFullscreen, setGraphFullscreen] = useState(false);

  // Automatically exit graph fullscreen when switching to Text mode or leaving Universe view
  useEffect(() => {
    if (view !== 'universe' || universeMode === 'text') {
      setGraphFullscreen(false);
    }
  }, [view, universeMode]);

  const cmdSeqRef = useRef(0);
  const [runQueryCommand, setRunQueryCommand] = useState<{ seq: number; query: string } | null>(null);
  const [focusEntityCommand, setFocusEntityCommand] = useState<{
    seq: number;
    entity: SelectedEntity;
  } | null>(null);

  // Keep dark observatory theme active across Universe, Saved, and Inspector
  useEffect(() => {
    document.documentElement.classList.add('dark');
    try {
      localStorage.setItem(STORAGE_KEYS.theme, 'dark');
    } catch {}
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.universeMode, universeMode);
    } catch {}
  }, [universeMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.saved, JSON.stringify(savedState));
    } catch {}
  }, [savedState]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.savedSearches, JSON.stringify(savedSearches));
    } catch {}
  }, [savedSearches]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.questions, JSON.stringify(localQuestions));
    } catch {}
  }, [localQuestions]);

  const refreshCacheStats = useCallback(() => {
    void getCacheStorageEstimate().then((est) => setCacheStats(est));
  }, []);

  // Load ASEH baseline + initial stratified overview on mount
  const initData = useCallback(() => {
    setLoadError(null);
    setLoadProgress(12);
    setLoadLabel('Loading Scientific Universe baseline & overview…');
    createInitialProgressiveSession((p, label) => {
      setLoadProgress(p);
      setLoadLabel(label);
    })
      .then(({ session, dataset: initial }) => {
        sessionRef.current = session;
        setCoveragePercent(session.currentPercent);
        setLoadProgress(100);
        setDataset(initial);
        refreshCacheStats();
      })
      .catch((err: Error) => {
        // Fallback to standard loader if anything unexpected happens
        loadAsehDataset((p, label) => {
          setLoadProgress(p);
          setLoadLabel(label);
        })
          .then((d) => setDataset(d))
          .catch((fallbackErr: Error) =>
            setLoadError(fallbackErr?.message || err?.message || 'Unable to load ASEH dataset.')
          );
      });
  }, [refreshCacheStats]);

  useEffect(() => {
    initData();
    return () => {
      abortRef.current?.abort();
    };
  }, [initData]);

  const handleLayoutClassificationSync = useCallback(
    (projects: Map<string, DisciplineClassification>, entities: Map<string, AggregatedEntityProfile>) => {
      setSyncedClassifications({ projects, entities });
    },
    []
  );

  const keepValidSelection = useCallback((next: AsehDataset, prev: SelectedEntity | null): SelectedEntity | null => {
    if (!prev) return null;
    if (prev.kind === 'project') return next.projectById.has(prev.item.id) ? prev : null;
    if (prev.kind === 'opportunity') return next.opportunityById.has(prev.item.id) ? prev : null;
    if (prev.kind === 'scientist') return next.scientistById.has(prev.item.id) ? prev : null;
    if (prev.kind === 'organization') return next.organizationById.has(prev.item.id) ? prev : null;
    if (prev.kind === 'funder') return next.funderById.has(prev.item.id) ? prev : null;
    return prev;
  }, []);

  const handleSelectCoverage = useCallback(
    async (targetPct: number) => {
      const session = sessionRef.current;
      if (!session) return;
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      setCoverageLoading(true);
      setBatchError(null);
      try {
        const result = await applyCoverageTarget(session, targetPct, {
          signal: ctrl.signal,
          onProgress: (prog) => setCoverageProgress(prog),
          onPartialDataset: (partial) => {
            setDataset(partial);
            setCoveragePercent(partial.coverage?.percent ?? targetPct);
            setSelectedEntity((prev) => keepValidSelection(partial, prev));
          },
        });
        setDataset(result.dataset);
        setCoveragePercent(result.percent);
        setSelectedEntity((prev) => keepValidSelection(result.dataset, prev));
        refreshCacheStats();
      } catch (err) {
        if (!ctrl.signal.aborted) {
          setBatchError(err instanceof Error ? err.message : 'Unable to load requested data coverage.');
        }
      } finally {
        if (abortRef.current === ctrl) {
          abortRef.current = null;
          setCoverageLoading(false);
        }
      }
    },
    [keepValidSelection, refreshCacheStats]
  );

  const handleCancelCoverage = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleClearCache = useCallback(async () => {
    await clearExpansionCache();
    refreshCacheStats();
  }, [refreshCacheStats]);

  const switchBatch = async (batch: string) => {
    if (coverageLoading || batch === dataset?.activeBatch) return;
    abortRef.current?.abort();
    setCoverageLoading(true);
    setBatchError(null);
    try {
      const next = await loadAsehDataset(undefined, batch);
      setSelectedEntity((prev) => keepValidSelection(next, prev));
      setDataset(next);
    } catch (error) {
      setBatchError(error instanceof Error ? error.message : 'Could not load batch.');
    } finally {
      setCoverageLoading(false);
    }
  };

  const savedTotalCount = useMemo(() => {
    const entityCount = Object.values(savedState.statuses).filter(
      (s) => s === 'saved' || s === 'prioritized'
    ).length;
    return entityCount + savedSearches.length;
  }, [savedState.statuses, savedSearches.length]);

  const ensureLivePublications = useCallback(async () => {
    if (livePublications.length > 0 || pubLoading) return;
    setPubLoading(true);
    try {
      const pubs = await fetchOpenAlexPublications('interdisciplinary climate biology', 8);
      setLivePublications(pubs);
    } catch {
      // Non-fatal: OpenAlex is optional live enrichment
    } finally {
      setPubLoading(false);
    }
  }, [livePublications.length, pubLoading]);

  const handleToggleUniverseLayer = (key: keyof UniverseLayers) => {
    const nextVal = !universeLayers[key];
    setUniverseLayers((prev) => ({ ...prev, [key]: nextVal }));
    if (key === 'publications' && nextVal) {
      ensureLivePublications();
    }
  };

  const handleSetStatus = (id: string, status: ItemActionStatus | null) => {
    setSavedState((prev) => {
      const next = { ...prev.statuses };
      if (status === null) delete next[id];
      else next[id] = status;
      return { ...prev, statuses: next };
    });
  };

  const handleSetReminder = (id: string, date: string) => {
    setSavedState((prev) => {
      const next = { ...prev.reminders };
      if (!date) delete next[id];
      else next[id] = date;
      return { ...prev, reminders: next };
    });
  };

  const handleToggleSaveSearch = (query: string) => {
    const clean = query.trim();
    if (!clean) return;
    setSavedSearches((prev) => {
      const exists = prev.some((q) => q.toLowerCase() === clean.toLowerCase());
      if (exists) return prev.filter((q) => q.toLowerCase() !== clean.toLowerCase());
      return [clean, ...prev];
    });
  };

  const handleDeleteSavedSearch = (query: string) => {
    setSavedSearches((prev) => prev.filter((q) => q !== query));
  };

  const handleRunSavedSearch = (query: string) => {
    cmdSeqRef.current += 1;
    setRunQueryCommand({ seq: cmdSeqRef.current, query });
    setSelectedEntity(null);
    setView('universe');
  };

  const handleLocateEntity = (ent: SelectedEntity) => {
    cmdSeqRef.current += 1;
    setFocusEntityCommand({ seq: cmdSeqRef.current, entity: ent });
    setSelectedEntity(ent);
    setView('universe');
  };

  const handleToggleExpandOrg = (orgName: string) => {
    setExpandedOrgs((prev) => {
      const next = new Set(prev);
      if (next.has(orgName)) next.delete(orgName);
      else next.add(orgName);
      return next;
    });
  };

  const navItems: Array<{ id: UnifiedView; label: string }> = [
    { id: 'universe', label: 'Universe' },
    { id: 'discover', label: 'Discover' },
    { id: 'saved', label: savedTotalCount > 0 ? `Saved (${savedTotalCount})` : 'Saved' },
  ];

  if (!dataset) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6 bg-[#060A13] text-[#E7ECF2]">
        <div className="max-w-md w-full text-center space-y-4">
          <h1 className="font-serif text-3xl font-medium tracking-tight text-[#F5EFE0]">
            Analogue Scientific Commons
          </h1>
          {loadError ? (
            <div className="space-y-3">
              <p className="text-sm text-[#F87171]">{loadError}</p>
              <button
                type="button"
                onClick={initData}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[#E7ECF2] text-[#0B1016]"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Retry loading dataset
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-xs font-mono text-[#8EA2BF]">{loadLabel}</p>
              <div className="w-full h-1.5 rounded-full bg-[#162133] overflow-hidden">
                <div
                  className="h-full bg-[#D4AF37] transition-all duration-200"
                  style={{ width: `${Math.max(4, loadProgress)}%` }}
                />
              </div>
              <p className="text-[11px] font-mono tabular-nums text-[#637896]">
                Loading baseline and international overview · no paid services
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  const classificationVersionLabel = classificationIndex
    ? 'phase2cVersion' in classificationIndex.manifest
      ? (classificationIndex as JoinedPhase2Index).phase2g
        ? 'Phase 2H (C/D/G)'
        : 'Phase 2C + 2D CPU (2G unavailable)'
      : 'Phase 2B (fallback)'
    : 'ASEH';

  const isMobileTextMode = view === 'universe' && universeMode === 'text';

  return (
    <div
      className={`flex flex-col bg-[#060A13] text-[#E7ECF2] ${
        view === 'universe'
          ? isMobileTextMode
            ? 'min-h-dvh md:h-dvh md:overflow-hidden'
            : 'h-dvh overflow-hidden'
          : 'min-h-dvh'
      }`}
    >
      {/* Minimal Top Navigation Bar (zero backdrop-blur over WebGL) */}
      {!graphFullscreen && (
        <header className="sticky top-0 z-30 shrink-0 pt-safe border-b bg-[#060A13] border-[#1A2538] text-[#E7ECF2]">
          <div className="h-12 md:h-14 px-3.5 sm:px-6 flex items-center justify-between gap-4 md:gap-6">
            <button
              type="button"
              onClick={() => {
                setView('universe');
                setMobileMenuOpen(false);
              }}
              className="font-serif text-[17px] md:text-lg font-medium tracking-tight whitespace-nowrap shrink-0 text-[#F5EFE0] min-h-[44px] flex items-center"
            >
              Analogue Commons
            </button>

            <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-8 text-[13.5px] font-medium">
              {navItems.map((item) => {
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setView(item.id)}
                    className={`relative py-1 whitespace-nowrap shrink-0 transition-colors ${
                      active ? 'text-[#F5EFE0]' : 'text-[#7E96B8] hover:text-[#F5EFE0]'
                    }`}
                  >
                    {item.label}
                    {active && (
                      <span className="absolute left-0 right-0 -bottom-[17px] h-[2px] bg-[#D4AF37]" />
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden md:inline font-mono text-[10px] text-[#6E83A0] tabular-nums">
                ASEH · {dataset.snapshot}{dataset.expansion ? ' + expansion' : ''}
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={mobileMenuOpen}
                className="md:hidden min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-lg text-[#E7ECF2] hover:bg-white/10 active:bg-white/15"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && !graphFullscreen && (
        <div
          className="md:hidden fixed inset-0 z-40 flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileMenuOpen(false)}
            className="backdrop-fade-in fixed inset-0 bg-black/60"
          />
          <nav className="relative z-10 mt-[calc(3rem+env(safe-area-inset-top,0px))] border-b px-3 py-2 flex flex-col gap-1 bg-[#09101E] border-[#1A2538] text-[#E7ECF2] shadow-2xl">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setView(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`min-h-[44px] text-left px-3.5 py-2.5 text-[15px] rounded-lg transition-colors ${
                  view === item.id
                    ? 'bg-[#162338] font-medium text-[#F5EFE0]'
                    : 'text-[#B7C7DC] active:bg-[#111C2F]'
                }`}
              >
                {item.label}
              </button>
            ))}
            <div className="mt-1 pt-2 px-3.5 pb-1 border-t border-[#1A2538] flex items-center justify-between text-[11px] font-mono text-[#7E96B8] tabular-nums">
              <span>ASEH · {dataset.snapshot}{dataset.expansion ? ' + intl' : ''}</span>
              <span>{coveragePercent}% loaded</span>
            </div>
          </nav>
        </div>
      )}

      {/* Main Content */}
      <main
        className={`flex-1 flex flex-col min-h-0 ${
          view === 'universe'
            ? isMobileTextMode
              ? 'md:overflow-hidden'
              : 'overflow-hidden'
            : ''
        }`}
      >
        {view === 'universe' && (
          <div className={`flex-1 min-h-0 flex flex-col ${isMobileTextMode ? '' : ''}`}>
            {/* Desktop Coverage & Classification Bars (preserved intact >= 768px) */}
            <div className="hidden md:block shrink-0">
              <DataCoverageControl
                dataset={dataset}
                displayStats={displayStats}
                percent={coveragePercent}
                loading={coverageLoading}
                progress={coverageProgress}
                error={batchError}
                cacheStats={cacheStats}
                onSelectCoverage={(pct) => void handleSelectCoverage(pct)}
                onCancelLoad={handleCancelCoverage}
                onClearCache={() => void handleClearCache()}
                onSelectLegacyBatch={(batchId) => void switchBatch(batchId)}
              />
              <ClassificationControl
                dataset={dataset}
                mode={classificationMode}
                onChange={setClassificationMode}
                status={classificationStatus}
                onRetry={initClassification}
                version={classificationVersionLabel}
              />
            </div>

            {/* Mobile Unified Compact Config Bar + Bottom Sheet (< 768px) */}
            {!graphFullscreen && (
              <MobileUniverseConfig
                dataset={dataset}
                displayStats={displayStats}
                percent={coveragePercent}
                loading={coverageLoading}
                progress={coverageProgress}
                error={batchError}
                cacheStats={cacheStats}
                onSelectCoverage={(pct) => void handleSelectCoverage(pct)}
                onCancelLoad={handleCancelCoverage}
                onClearCache={() => void handleClearCache()}
                onSelectLegacyBatch={(batchId) => void switchBatch(batchId)}
                classificationMode={classificationMode}
                onChangeClassificationMode={setClassificationMode}
                classificationStatus={classificationStatus}
                onRetryClassification={initClassification}
                classificationVersion={classificationVersionLabel}
                open={mobileConfigOpen}
                onOpenChange={setMobileConfigOpen}
                hideTrigger={universeMode !== 'text'}
              />
            )}

            <div className={`flex-1 min-h-0 relative ${isMobileTextMode ? 'flex flex-col' : ''}`}>
              <UniverseStage
                dataset={dataset}
                localQuestions={localQuestions}
                livePublications={livePublications}
                pubLoading={pubLoading}
                layers={universeLayers}
                onToggleLayer={handleToggleUniverseLayer}
                selectedEntity={selectedEntity}
                onSelectEntity={setSelectedEntity}
                savedSearches={savedSearches}
                onToggleSaveSearch={handleToggleSaveSearch}
                savedState={savedState}
                onSetStatus={handleSetStatus}
                runQueryCommand={runQueryCommand}
                focusEntityCommand={focusEntityCommand}
                mode={universeMode}
                onChangeMode={setUniverseMode}
                webglSupported={webglSupported}
                reducedMotion={reducedMotion}
                onToggleReducedMotion={() => setReducedMotion((r) => !r)}
                onDisplayStatsChange={setDisplayStats}
                sidecarTick={sidecarTick}
                onClassificationSync={handleLayoutClassificationSync}
                mobileConfigSummary={`${coveragePercent}% · ${classificationMode === 'conservative' ? 'Conservative' : classificationMode === 'balanced' ? 'Balanced' : 'Exploratory'}`}
                onOpenMobileConfig={() => setMobileConfigOpen(true)}
                onCollapseMobileConfig={() => setMobileConfigOpen(false)}
                graphFullscreen={graphFullscreen}
                onToggleGraphFullscreen={() => setGraphFullscreen((f) => !f)}
              />
            </div>
          </div>
        )}

        {view === 'discover' && (
          <EcosystemIntelligence dataset={dataset}
            classificationLabel={classificationMode + (classificationStatus === 'ready' ? ' classification' : ' · classification '+classificationStatus)}
            savedState={savedState} onSelect={setSelectedEntity} onSetStatus={handleSetStatus}
            onUniverse={() => {setSelectedEntity(null);setView('universe');}} />
        )}
        {view === 'saved' && (
          <SavedView
            dataset={dataset}
            savedState={savedState}
            savedSearches={savedSearches}
            localQuestions={localQuestions}
            onSetStatus={handleSetStatus}
            onRunSavedSearch={handleRunSavedSearch}
            onDeleteSavedSearch={handleDeleteSavedSearch}
            onAddQuestion={(q) => setLocalQuestions((prev) => [q, ...prev])}
            onDeleteQuestion={(id) => setLocalQuestions((prev) => prev.filter((q) => q.id !== id))}
            onSelectEntity={setSelectedEntity}
          />
        )}
      </main>

      {/* Contextual Entity Inspector Drawer */}
      <EntityInspector
        entity={selectedEntity}
        dataset={dataset}
        savedState={savedState}
        isDark={true}
        expandedOrgs={expandedOrgs}
        projectClassificationById={view === 'universe' ? syncedClassifications.projects : undefined}
        entityProfileById={view === 'universe' ? syncedClassifications.entities : undefined}
        onClose={() => setSelectedEntity(null)}
        onSetStatus={handleSetStatus}
        onSetReminder={handleSetReminder}
        onSelectEntity={setSelectedEntity}
        onExploreEgo={handleLocateEntity}
        onToggleExpandOrg={handleToggleExpandOrg}
      />
    </div>
  );
}


