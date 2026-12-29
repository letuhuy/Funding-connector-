import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { EntityInspector } from './components/EntityInspector';
import { SavedView } from './components/SavedView';

type UnifiedView = 'universe' | 'saved';

export default function App() {
  const [dataset, setDataset] = useState<AsehDataset | null>(null);
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadLabel, setLoadLabel] = useState('Initializing Analogue Scientific Commons…');
  const [datasetPanelOpen, setDatasetPanelOpen] = useState(false);
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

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
        if (saved === '3d' && !isWebGLAvailable()) return '2d';
        return saved;
      }
    } catch {}
    if (!isWebGLAvailable()) return '2d';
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
  const [selectedEntity, setSelectedEntity] = useState<SelectedEntity | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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

  // Load ASEH dataset on mount
  const initData = useCallback(() => {
    setLoadError(null);
    loadAsehDataset((p, label) => {
      setLoadProgress(p);
      setLoadLabel(label);
    })
      .then((d) => setDataset(d))
      .catch((err: Error) => setLoadError(err?.message || 'Unable to load ASEH dataset.'));
  }, []);

  useEffect(() => {
    initData();
  }, [initData]);

  const switchBatch = async (batch: string) => {
    if (batchLoading || batch === dataset?.activeBatch) return;
    setBatchLoading(true);
    setBatchError(null);
    try {
      const next = await loadAsehDataset(undefined, batch);
      setSelectedEntity(null);
      setDataset(next);
    } catch (error) {
      setBatchError(error instanceof Error ? error.message : 'Could not load batch.');
    } finally {
      setBatchLoading(false);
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

  return (
    <div className={`flex flex-col bg-[#060A13] text-[#E7ECF2] ${view === 'universe' ? 'h-dvh overflow-hidden' : 'min-h-screen'}`}>
      {/* Minimal Top Navigation Bar (zero backdrop-blur over WebGL) */}
      <header className="sticky top-0 z-30 h-14 shrink-0 px-4 sm:px-6 flex items-center justify-between gap-6 border-b bg-[#060A13] border-[#1A2538] text-[#E7ECF2]">
        <button
          type="button"
          onClick={() => setView('universe')}
          className="font-serif text-lg font-medium tracking-tight whitespace-nowrap shrink-0 text-[#F5EFE0]"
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
          <span className="hidden sm:inline font-mono text-[10px] text-[#6E83A0] tabular-nums">
            ASEH · {dataset.snapshot}{dataset.expansion ? " + expansion" : ""}
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle menu"
            className="md:hidden p-2 rounded-md hover:bg-white/10"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-b px-4 py-2.5 flex flex-col gap-1 z-30 bg-[#09101E] border-[#1A2538] text-[#E7ECF2]">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setView(item.id);
                setMobileMenuOpen(false);
              }}
              className={`text-left px-3 py-2 text-sm rounded-md ${
                view === item.id ? 'bg-[#162338] font-medium text-[#F5EFE0]' : 'opacity-80'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {/* Main Content */}
      <main className={`flex-1 flex flex-col min-h-0 ${view === 'universe' ? 'overflow-hidden' : ''}`}>
        {view === 'universe' && (
          <div className="flex-1 min-h-0 flex flex-col">
            {dataset.expansion && (
              <div className="shrink-0 border-b border-[#1A2538] text-[11px] text-[#8EA2BF]">
                <button type="button" aria-expanded={datasetPanelOpen} aria-controls="dataset-details"
                  onClick={() => setDatasetPanelOpen(open => !open)}
                  className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#101928]">
                  <span className="min-w-0 truncate">
                    Dataset · {batchLoading ? 'Loading…' : dataset.expansion.batches.find(b => b.id === dataset.activeBatch)?.label || 'International overview'}
                  </span>
                  <span className="shrink-0 text-[#E7ECF2]">{dataset.projects.length.toLocaleString()} projects · {datasetPanelOpen ? '−' : '+'}</span>
                </button>
                {datasetPanelOpen && (
                  <div id="dataset-details" className="px-3 pb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                <label className="flex items-center gap-2">
                  <span>Dataset</span>
                  <select aria-label="International project batch" disabled={batchLoading} value={dataset.activeBatch}
                    onChange={e => void switchBatch(e.target.value)}
                    className="max-w-[220px] rounded border border-[#30415C] bg-[#101928] text-[#E7ECF2] px-2 py-1">
                    {dataset.expansion.batches.filter(b => b.overview).map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
                    {Object.keys(dataset.expansion.projectsByProvider).map(provider => (
                      <optgroup key={provider} label={provider}>
                        {dataset.expansion!.batches.filter(b => !b.overview && b.id.startsWith(provider.toLowerCase() + '-')).map(b => <option key={b.id} value={b.id}>{b.label} ({b.count.toLocaleString()})</option>)}
                      </optgroup>
                    ))}
                  </select>
                </label>
                    <span>{dataset.expansion.counts.project.toLocaleString()} international records available</span>
                    <span>Partial expansion: NIH + CORDIS · search covers loaded batch + baseline</span>
                  </div>
                )}
                {batchError && <span role="alert" className="block px-3 pb-1 text-red-400">{batchError}</span>}
              </div>
            )}
            <div className="flex-1 min-h-0 relative">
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
              runQueryCommand={runQueryCommand}
              focusEntityCommand={focusEntityCommand}
              mode={universeMode}
              onChangeMode={setUniverseMode}
              webglSupported={webglSupported}
              reducedMotion={reducedMotion}
              onToggleReducedMotion={() => setReducedMotion((r) => !r)}
            />
            </div>
          </div>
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
