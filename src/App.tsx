import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Moon,
  Sun,
  Search,
  Layers,
  Menu,
  X,
  RefreshCw,
  Globe,
} from 'lucide-react';
import type {
  AppView,
  AsehDataset,
  FunderProfile,
  ItemActionStatus,
  MatchWeights,
  NavHistoryItem,
  NetworkLayers,
  PublicationEntity,
  SavedState,
  ScientistProfile,
  ScientificQuestion,
  SelectedEntity,
  UserPerspective,
} from './types/commons';
import { loadAsehDataset } from './data/asehLoader';
import {
  DEFAULT_FUNDER_PROFILE,
  DEFAULT_SAVED_STATE,
  DEFAULT_SCIENTIST_PROFILE,
  DEFAULT_WEIGHTS,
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
import { NetworkGraph } from './components/NetworkGraph';
import { EntityInspector } from './components/EntityInspector';
import { OnboardingModal } from './components/OnboardingModal';
import { DiscoverView } from './components/DiscoverView';
import { SavedView } from './components/SavedView';
import { ProfileView } from './components/ProfileView';

export default function App() {
  const [dataset, setDataset] = useState<AsehDataset | null>(null);
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadLabel, setLoadLabel] = useState('Initializing Analogue Scientific Commons…');
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.theme);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
    } catch {}
    return true; // Default to refined dark slate/navy matching the Scientific Universe
  });

  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    try {
      return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    } catch {
      return false;
    }
  });

  const webglSupported = useMemo(() => isWebGLAvailable(), []);
  const [universeMode, setUniverseMode] = useState<'2d' | '3d'>(() => {
    if (!isWebGLAvailable()) return '2d';
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.universeMode);
      if (saved === '2d' || saved === '3d') return saved;
    } catch {}
    const isMobile = typeof window !== 'undefined' && (window.innerWidth < 768 || (navigator.maxTouchPoints > 0 && window.innerWidth < 1024));
    if (isMobile || detectSoftwareWebGL()) return '2d';
    return '3d';
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.universeMode, universeMode);
    } catch {}
  }, [universeMode]);

  // Default landing page: The Scientific Universe (3D interactive galaxy)
  const [view, setView] = useState<AppView>('universe');
  const [returningFromNetwork, setReturningFromNetwork] = useState(false);

  const [perspective, setPerspective] = useState<UserPerspective>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.perspective);
      return saved === 'funder' ? 'funder' : 'scientist';
    } catch {
      return 'scientist';
    }
  });

  const [scientistProfile, setScientistProfile] = useState<ScientistProfile>(() =>
    loadFromStorage(STORAGE_KEYS.scientistProfile, DEFAULT_SCIENTIST_PROFILE)
  );
  const [funderProfile, setFunderProfile] = useState<FunderProfile>(() =>
    loadFromStorage(STORAGE_KEYS.funderProfile, DEFAULT_FUNDER_PROFILE)
  );
  const [weights, setWeights] = useState<MatchWeights>(() =>
    loadFromStorage(STORAGE_KEYS.weights, DEFAULT_WEIGHTS)
  );
  const [savedState, setSavedState] = useState<SavedState>(() =>
    loadFromStorage(STORAGE_KEYS.saved, DEFAULT_SAVED_STATE)
  );
  const [localQuestions, setLocalQuestions] = useState<ScientificQuestion[]>(() =>
    loadArrayFromStorage(STORAGE_KEYS.questions, STARTER_LOCAL_QUESTIONS)
  );

  // Global 3D Universe layer state (default: Funders + Research Projects)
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

  // Personalized My Network layer state
  const [layers, setLayers] = useState<NetworkLayers>({
    scientists: false,
    projects: false,
    institutions: false,
    expandedCalls: false,
    questions: false,
    publications: false,
    cofunders: false,
  });

  const [livePublications, setLivePublications] = useState<PublicationEntity[]>([]);
  const [pubLoading, setPubLoading] = useState(false);
  const [pubNote, setPubNote] = useState<string | null>(null);

  const [maxConnections, setMaxConnections] = useState<number>(12);
  const [groupByOrg, setGroupByOrg] = useState<boolean>(true);
  const [showExpired, setShowExpired] = useState<boolean>(false);
  const [expandedOrgs, setExpandedOrgs] = useState<Set<string>>(new Set());
  const [searchFilter, setSearchFilter] = useState('');
  const [selectedEntity, setSelectedEntity] = useState<SelectedEntity | null>(null);
  const [egoRoot, setEgoRoot] = useState<SelectedEntity | null>(null);
  const [navHistory, setNavHistory] = useState<NavHistoryItem[]>([]);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(STORAGE_KEYS.theme, isDark ? 'dark' : 'light');
    } catch {}
  }, [isDark]);

  // Persist local state
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEYS.perspective, perspective); } catch {}
  }, [perspective]);
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEYS.scientistProfile, JSON.stringify(scientistProfile)); } catch {}
  }, [scientistProfile]);
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEYS.funderProfile, JSON.stringify(funderProfile)); } catch {}
  }, [funderProfile]);
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEYS.weights, JSON.stringify(weights)); } catch {}
  }, [weights]);
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEYS.saved, JSON.stringify(savedState)); } catch {}
  }, [savedState]);
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEYS.questions, JSON.stringify(localQuestions)); } catch {}
  }, [localQuestions]);

  // Load ASEH dataset on mount
  const initData = useCallback(() => {
    setLoadError(null);
    loadAsehDataset((p, label) => {
      setLoadProgress(p);
      setLoadLabel(label);
    })
      .then((d) => setDataset(d))
      .catch((err: any) => setLoadError(err?.message || 'Unable to load ASEH dataset.'));
  }, []);

  useEffect(() => {
    initData();
  }, [initData]);

  const savedCount = useMemo(
    () => Object.values(savedState.statuses).filter((s) => s === 'saved' || s === 'prioritized').length,
    [savedState.statuses]
  );

  const ensureLivePublications = useCallback(async () => {
    if (livePublications.length > 0 || pubLoading) return;
    setPubLoading(true);
    setPubNote(null);
    try {
      const q = (
        perspective === 'scientist'
          ? scientistProfile.topics.slice(0, 3).join(' ') || scientistProfile.disciplines[0]
          : funderProfile.topics.slice(0, 3).join(' ')
      ) || 'climate adaptation';
      const pubs = await fetchOpenAlexPublications(q, 8);
      setLivePublications(pubs);
      setPubNote(pubs.length ? `Loaded ${pubs.length} OpenAlex works` : 'No works returned');
    } catch {
      setPubNote('OpenAlex live lookup unavailable');
    } finally {
      setPubLoading(false);
    }
  }, [funderProfile.topics, livePublications.length, perspective, pubLoading, scientistProfile.disciplines, scientistProfile.topics]);

  const handleToggleUniverseLayer = (key: keyof UniverseLayers) => {
    const nextVal = !universeLayers[key];
    setUniverseLayers((prev) => ({ ...prev, [key]: nextVal }));
    if (key === 'publications' && nextVal) {
      ensureLivePublications();
    }
  };

  const handleToggleLayer = (key: keyof NetworkLayers) => {
    const nextVal = !layers[key];
    setLayers((prev) => ({ ...prev, [key]: nextVal }));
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

  const handleToggleExpandOrg = (orgName: string) => {
    setExpandedOrgs((prev) => {
      const next = new Set(prev);
      if (next.has(orgName)) next.delete(orgName);
      else next.add(orgName);
      return next;
    });
  };

  const pushHistory = (ent: SelectedEntity) => {
    let item: NavHistoryItem | null = null;
    if (ent.kind === 'project') item = { id: ent.item.id, kind: 'project', label: ent.item.title };
    else if (ent.kind === 'opportunity') item = { id: ent.item.id, kind: 'opportunity', label: ent.item.title };
    else if (ent.kind === 'scientist') item = { id: ent.item.id, kind: 'scientist', label: ent.item.name };
    else if (ent.kind === 'funder') item = { id: ent.item.id, kind: 'funder', label: ent.item.name };
    else if (ent.kind === 'organization') item = { id: ent.item.id, kind: 'organization', label: ent.item.name };
    if (!item) return;
    setNavHistory((prev) => {
      if (prev[prev.length - 1]?.id === item!.id) return prev;
      return [...prev.slice(-11), item!];
    });
  };

  const handleExploreEgo = (ent: SelectedEntity) => {
    setEgoRoot(ent);
    pushHistory(ent);
    setSelectedEntity(ent);
    setView('discover');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLaunchPerspectiveFromUniverse = (p: UserPerspective) => {
    setPerspective(p);
    setSelectedEntity(null);
    setReturningFromNetwork(false);
    setView('network');
  };

  const handleReturnToUniverse = () => {
    setSelectedEntity(null);
    setReturningFromNetwork(true);
    setView('universe');
  };

  // Exactly 4 primary destinations as specified
  const navItems: Array<{ id: AppView; label: string }> = [
    { id: 'universe', label: 'Scientific Universe' },
    { id: 'network', label: 'My Network' },
    { id: 'saved', label: savedCount > 0 ? `Saved Items (${savedCount})` : 'Saved Items' },
    { id: 'profile', label: 'My Profile' },
  ];

  // Loading & error views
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
                ASEH snapshot · 100,205 projects · 39,724 scientists · 427,396 links
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  const isUniverseView = view === 'universe';

  return (
    <div
      className={`min-h-screen flex flex-col ${
        isUniverseView
          ? 'bg-[#060A13] text-[#E7ECF2]'
          : 'bg-[#F6F5F0] dark:bg-[#0B1016] text-[#141C24] dark:text-[#E7ECF2]'
      }`}
    >
      {/* Strict 3-Zone Top Navigation Bar (zero backdrop-blur over WebGL) */}
      <header
        className={`sticky top-0 z-30 h-14 px-4 sm:px-6 flex items-center justify-between gap-8 border-b ${
          isUniverseView
            ? 'bg-[#060A13] border-[#1A2538] text-[#E7ECF2]'
            : 'bg-[#F6F5F0] dark:bg-[#0B1016] border-[#E2DFD7] dark:border-[#1E293B]'
        }`}
      >
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={handleReturnToUniverse}
          className={`font-serif text-lg font-medium tracking-tight whitespace-nowrap shrink-0 ${
            isUniverseView ? 'text-[#F5EFE0]' : 'text-[#141C24] dark:text-[#F1F5F9]'
          }`}
        >
          Analogue Commons
        </button>

        {/* Zone 2: Exactly 4 primary single-line text links */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7 text-[13.5px] font-medium">
          {navItems.map((item) => {
            const active = view === item.id || (item.id === 'network' && view === 'discover');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'universe') handleReturnToUniverse();
                  else setView(item.id);
                }}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? isUniverseView
                      ? 'text-[#F5EFE0]'
                      : 'text-[#141C24] dark:text-[#F1F5F9]'
                    : isUniverseView
                      ? 'text-[#7E96B8] hover:text-[#F5EFE0]'
                      : 'text-[#5F6B7A] dark:text-[#94A3B8] hover:text-[#141C24] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    className={`absolute left-0 right-0 -bottom-[17px] h-[2px] ${
                      isUniverseView ? 'bg-[#D4AF37]' : 'bg-[#141C24] dark:bg-[#E7ECF2]'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Theme switch + 1 primary action */}
        <div className="flex items-center gap-2.5 shrink-0">
          {!isUniverseView && (
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-md text-[#475569] dark:text-[#CBD5E1] hover:bg-[#EAE7DF] dark:hover:bg-[#1E293B] transition-colors"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => setOnboardingOpen(true)}
            className={`hidden sm:inline-flex px-3.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-opacity hover:opacity-90 ${
              isUniverseView
                ? 'bg-[#D4AF37] text-[#171204]'
                : 'bg-[#141C24] text-[#FAF9F5] dark:bg-[#E7ECF2] dark:text-[#0B1016]'
            }`}
          >
            Personalize
          </button>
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
        <div
          className={`md:hidden border-b px-4 py-3 flex flex-col gap-1 z-30 ${
            isUniverseView
              ? 'bg-[#09101E] border-[#1A2538] text-[#E7ECF2]'
              : 'bg-[#FAF9F5] dark:bg-[#0F151E] border-[#E2DFD7] dark:border-[#1E293B]'
          }`}
        >
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id === 'universe') handleReturnToUniverse();
                else setView(item.id);
                setMobileMenuOpen(false);
              }}
              className={`text-left px-3 py-2 text-sm rounded-md ${
                view === item.id
                  ? isUniverseView
                    ? 'bg-[#162338] font-medium text-[#F5EFE0]'
                    : 'bg-[#EAE7DF] dark:bg-[#1E293B] font-medium'
                  : 'opacity-75'
              }`}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setOnboardingOpen(true);
            }}
            className="mt-2 px-3 py-2 text-xs font-medium rounded-md bg-[#D4AF37] text-[#171204]"
          >
            Personalize Profile
          </button>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-h-0">
        {view === 'universe' && (
          <div className="flex-1 h-[calc(100vh-56px)] min-h-[560px]">
            <UniverseStage
              dataset={dataset}
              scientistProfile={scientistProfile}
              funderProfile={funderProfile}
              weights={weights}
              localQuestions={localQuestions}
              livePublications={livePublications}
              pubLoading={pubLoading}
              layers={universeLayers}
              onToggleLayer={handleToggleUniverseLayer}
              selectedEntity={selectedEntity}
              onSelectEntity={(ent) => {
                setSelectedEntity(ent);
                pushHistory(ent);
              }}
              onLaunchPerspective={handleLaunchPerspectiveFromUniverse}
              mode={universeMode}
              onChangeMode={setUniverseMode}
              webglSupported={webglSupported}
              reducedMotion={reducedMotion}
              onToggleReducedMotion={() => setReducedMotion((r) => !r)}
              isReturningFromNetwork={returningFromNetwork}
            />
          </div>
        )}

        {view === 'network' && (
          <div className="flex-1 flex flex-col px-3 sm:px-5 py-3 gap-2.5 min-h-0">
            {/* Compact Workspace Toolbar */}
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleReturnToUniverse}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-[#D5D1C7] dark:border-[#243040] hover:bg-[#EAE7DF] dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0"
                >
                  <Globe className="w-3.5 h-3.5 text-[#D4AF37]" /> Universe
                </button>

                {/* Perspective Toggle */}
                <div className="flex items-center p-0.5 rounded-lg bg-[#EAE7DF] dark:bg-[#141C26]">
                  <button
                    type="button"
                    onClick={() => {
                      setPerspective('scientist');
                      setSelectedEntity(null);
                    }}
                    className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                      perspective === 'scientist'
                        ? 'bg-white dark:bg-[#223044] text-[#141C24] dark:text-[#F1F5F9] shadow-sm'
                        : 'text-[#53606E] dark:text-[#94A3B8]'
                    }`}
                  >
                    For Scientists
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPerspective('funder');
                      setSelectedEntity(null);
                    }}
                    className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                      perspective === 'funder'
                        ? 'bg-white dark:bg-[#223044] text-[#141C24] dark:text-[#F1F5F9] shadow-sm'
                        : 'text-[#53606E] dark:text-[#94A3B8]'
                    }`}
                  >
                    For Funders
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setView('discover')}
                  className="px-2.5 py-1 text-xs font-medium rounded-md border border-[#D5D1C7] dark:border-[#243040] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#EAE7DF] dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0"
                >
                  Directory
                </button>
              </div>

              {/* Layer Toggles & Quick Controls */}
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={searchFilter}
                    onChange={(e) => setSearchFilter(e.target.value)}
                    placeholder={perspective === 'scientist' ? 'Filter calls…' : 'Filter projects…'}
                    className="w-36 sm:w-44 pl-7 pr-2.5 py-1 text-xs rounded-md bg-white dark:bg-[#141C26] border border-[#D5D1C7] dark:border-[#243040]"
                  />
                </div>

                <span className="hidden sm:inline-flex items-center gap-1 text-[10.5px] font-mono text-[#64748B] dark:text-[#8B9BB0] ml-1">
                  <Layers className="w-3 h-3" /> Layers:
                </span>

                {(
                  [
                    ['scientists', 'Scientists', true],
                    ['projects', 'Projects', perspective === 'scientist'],
                    ['institutions', 'Institutions', perspective === 'scientist'],
                    ['questions', 'Questions', true],
                    ['publications', pubLoading ? 'Loading…' : 'Publications', perspective === 'scientist'],
                    ['cofunders', 'Co-funders', perspective === 'funder'],
                  ] as Array<[keyof NetworkLayers, string, boolean]>
                )
                  .filter(([, , show]) => show)
                  .map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleToggleLayer(key)}
                      className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                        layers[key]
                          ? 'bg-[#141C24] text-white border-[#141C24] dark:bg-[#E7ECF2] dark:text-[#0B1016] dark:border-[#E7ECF2]'
                          : 'border-[#D5D1C7] dark:border-[#243040] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#EAE7DF] dark:hover:bg-[#1E293B]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}

                {perspective === 'scientist' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setGroupByOrg((g) => !g)}
                      className="px-2 py-1 text-[11px] font-medium rounded border border-[#D5D1C7] dark:border-[#243040] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#EAE7DF] dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0"
                    >
                      {groupByOrg ? 'By Org' : 'Individual Calls'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowExpired((s) => !s)}
                      className={`px-2 py-1 text-[11px] font-medium rounded border whitespace-nowrap shrink-0 ${
                        showExpired
                          ? 'border-[#B45309] text-[#B45309] dark:text-[#FCD34D] dark:border-[#F59E0B]'
                          : 'border-[#D5D1C7] dark:border-[#243040] text-[#64748B] dark:text-[#94A3B8]'
                      }`}
                    >
                      {showExpired ? 'Showing expired' : 'Show expired'}
                    </button>
                  </>
                )}

                <select
                  aria-label="Visible matches count"
                  value={maxConnections}
                  onChange={(e) => setMaxConnections(Number(e.target.value))}
                  className="px-2 py-1 text-[11px] font-mono tabular-nums rounded border border-[#D5D1C7] dark:border-[#243040] bg-white dark:bg-[#141C26]"
                >
                  <option value={8}>Top 8</option>
                  <option value={12}>Top 12</option>
                  <option value={20}>Top 20</option>
                  <option value={35}>Top 35</option>
                </select>
              </div>
            </div>

            {pubNote && layers.publications && (
              <div className="text-[10.5px] font-mono text-[#53606E] dark:text-[#94A3B8] px-1">
                {pubNote} · Live CC0 records from OpenAlex (not bundled in ASEH snapshot)
              </div>
            )}

            {/* Dominant Interactive Network Stage */}
            <div className="flex-1 min-h-[560px] lg:h-[calc(100vh-148px)]">
              <NetworkGraph
                dataset={dataset}
                perspective={perspective}
                scientistProfile={scientistProfile}
                funderProfile={funderProfile}
                weights={weights}
                layers={layers}
                savedState={savedState}
                localQuestions={localQuestions}
                livePublications={livePublications}
                maxConnections={maxConnections}
                groupByOrg={groupByOrg}
                showExpired={showExpired}
                isDark={isDark}
                searchFilter={searchFilter}
                expandedOrgs={expandedOrgs}
                onSelectEntity={(ent) => {
                  setSelectedEntity(ent);
                  pushHistory(ent);
                }}
                onToggleExpandOrg={handleToggleExpandOrg}
              />
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-2 px-1 text-[10.5px] font-mono text-[#64748B] dark:text-[#8B9BB0]">
              <span>
                ASEH snapshot {dataset.snapshot} · {dataset.stats.projects.toLocaleString('en-US')} total projects ({dataset.projects.length.toLocaleString('en-US')} loaded) · {dataset.opportunities.length.toLocaleString('en-US')} opportunities
              </span>
              <span>
                Verify deadlines & eligibility with source funders · Local prototype storage only
              </span>
            </footer>
          </div>
        )}

        {view === 'discover' && (
          <DiscoverView
            dataset={dataset}
            perspective={perspective}
            scientistProfile={scientistProfile}
            funderProfile={funderProfile}
            weights={weights}
            savedState={savedState}
            isDark={isDark}
            egoRoot={egoRoot}
            navHistory={navHistory}
            onSetEgoRoot={(ent) => {
              setEgoRoot(ent);
              if (ent) pushHistory(ent);
            }}
            onSelectEntity={(ent) => {
              setSelectedEntity(ent);
              pushHistory(ent);
            }}
            onBackToNetwork={() => setView('network')}
          />
        )}

        {view === 'saved' && (
          <SavedView
            dataset={dataset}
            savedState={savedState}
            scientistProfile={scientistProfile}
            funderProfile={funderProfile}
            localQuestions={localQuestions}
            onSetStatus={handleSetStatus}
            onAddQuestion={(q) => setLocalQuestions((prev) => [q, ...prev])}
            onDeleteQuestion={(id) => setLocalQuestions((prev) => prev.filter((q) => q.id !== id))}
            onSelectEntity={(ent) => setSelectedEntity(ent)}
          />
        )}

        {view === 'profile' && (
          <ProfileView
            perspective={perspective}
            scientistProfile={scientistProfile}
            funderProfile={funderProfile}
            weights={weights}
            onUpdateScientist={setScientistProfile}
            onUpdateFunder={setFunderProfile}
            onUpdateWeights={setWeights}
            onOpenNetwork={() => setView('network')}
          />
        )}
      </main>

      {/* Right-hand Entity Inspector Drawer */}
      <EntityInspector
        entity={selectedEntity}
        dataset={dataset}
        savedState={savedState}
        isDark={isDark}
        expandedOrgs={expandedOrgs}
        onClose={() => setSelectedEntity(null)}
        onSetStatus={handleSetStatus}
        onSetReminder={handleSetReminder}
        onSelectEntity={(ent) => {
          setSelectedEntity(ent);
          pushHistory(ent);
        }}
        onExploreEgo={handleExploreEgo}
        onToggleExpandOrg={handleToggleExpandOrg}
      />

      {/* Hybrid Personalization Onboarding Modal */}
      <OnboardingModal
        open={onboardingOpen}
        initialProfile={scientistProfile}
        onClose={() => setOnboardingOpen(false)}
        onComplete={(p) => {
          setScientistProfile(p);
          setPerspective('scientist');
          setOnboardingOpen(false);
          setView('network');
        }}
      />
    </div>
  );
}
