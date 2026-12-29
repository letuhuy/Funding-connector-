import type {
  FunderProfile,
  MatchWeights,
  SavedState,
  ScientistProfile,
  ScientificQuestion,
} from '../types/commons';

export const DEFAULT_SCIENTIST_PROFILE: ScientistProfile = {
  name: 'Your Research Profile',
  title: 'Starter Profile · Edit Anytime',
  orcid: '',
  institution: 'Research University',
  qualifications: 'PhD / Principal Investigator',
  careerStage: 'early_career',
  location: 'United States',
  geographicPreferences: ['United States', 'United Kingdom', 'European Union'],
  disciplines: ['Climate & climate change', 'Environmental science', 'Atmospheric science'],
  topics: ['climate', 'adaptation', 'water', 'resilience', 'coastal', 'ecosystem', 'energy', 'modeling'],
  methods: ['simulation', 'statistical modeling', 'remote sensing', 'field studies'],
  communities: ['AGU', 'NOAA Climate', 'NSF'],
  priorWork: 'Interdisciplinary climate adaptation, watershed resilience, and atmospheric modeling for vulnerable communities.',
  questions: [
    'How do compounding coastal flood and heat events shift regional infrastructure resilience over 20-year horizons?',
  ],
  desiredFundingMin: 150000,
  desiredFundingMax: 2500000,
  desiredCurrency: 'USD',
  projectDurationMonths: 36,
  interdisciplinaryInterest: 82,
  importedFrom: {
    source: 'Sample',
    importedAt: 'Editable starter template',
  },
};

export const DEFAULT_FUNDER_PROFILE: FunderProfile = {
  name: 'Your Funder Profile',
  organizationType: 'Philanthropic Foundation (Starter)',
  mission: 'Accelerate high-originality, overlooked research in climate resilience, public health, and sustainable energy systems with measurable societal value.',
  disciplines: ['Climate & climate change', 'Energy', 'Atmospheric phys. & chemistry', 'Public health'],
  topics: ['climate', 'renewable', 'energy', 'carbon', 'water', 'health', 'resilience', 'biodiversity', 'ai'],
  budgetMin: 75000,
  budgetMax: 2500000,
  currency: 'USD',
  geographicPreferences: ['Global', 'United States', 'United Kingdom', 'Europe'],
  preferredDurationMonths: 36,
  basicVsApplied: 55,
  riskTolerance: 72,
  neglectednessFocus: 78,
  interdisciplinaryFocus: 85,
  societalOutcomes: ['Climate mitigation & adaptation', 'Equitable health outcomes', 'Clean energy transition'],
  fundingPreference: 'either',
};

export const DEFAULT_WEIGHTS: MatchWeights = {
  semantic: 85,
  discipline: 70,
  methods: 55,
  fundingFit: 65,
  eligibility: 80,
  community: 40,
};

export const DEFAULT_SAVED_STATE: SavedState = {
  statuses: {},
  notes: {},
  reminders: {},
};

export const STARTER_LOCAL_QUESTIONS: ScientificQuestion[] = [
  {
    id: 'local:q:coastal-early-warning',
    title: 'Low-cost sensor meshes for compound coastal flood forecasting',
    description: 'Combining open hydrological sensors with physics-informed ML to provide sub-hourly warning in underserved estuaries.',
    disciplines: ['Climate & climate change', 'Hydrology', 'Artificial intelligence'],
    keywords: ['coastal', 'flood', 'climate', 'sensor', 'resilience', 'water', 'modeling'],
    estimatedBudget: 450000,
    currency: 'USD',
    targetDeadline: null,
    createdAt: '2026-12-23',
    origin: 'local_proposal',
    kind: 'question',
  },
  {
    id: 'local:q:grid-thermal-storage',
    title: 'Long-duration ambient thermal storage for rural renewable microgrids',
    description: 'Evaluating phase-change mineral substrates capable of stabilizing multi-day solar/wind deficits without critical rare earths.',
    disciplines: ['Energy', 'Materials sciences'],
    keywords: ['energy', 'renewable', 'storage', 'thermal', 'grid', 'materials'],
    estimatedBudget: 800000,
    currency: 'USD',
    targetDeadline: null,
    createdAt: '2026-12-23',
    origin: 'local_proposal',
    kind: 'question',
  },
];

export const DISCIPLINE_SUGGESTIONS = [
  'Climate & climate change',
  'Artificial intelligence',
  'Energy',
  'Biomolecules & biochemistry',
  'Atmospheric phys. & chemistry',
  'Agri-environmental science',
  'Animal science',
  'Bioengineering',
  'Materials sciences',
  'Mathematical sciences',
  'Civil eng. & built environment',
  'Astronomy - observation',
  'Public health',
  'Neuroscience',
  'Marine & ocean science',
  'Economics & policy',
  'History',
  'Archaeology',
  'Psychology & mental health',
  'Info. & commun. Technol.',
];

export const STORAGE_KEYS = {
  scientistProfile: 'asc-scientist-profile-v2',
  funderProfile: 'asc-funder-profile-v2',
  weights: 'asc-match-weights-v2',
  saved: 'asc-saved-state-v2',
  questions: 'asc-local-questions-v2',
  theme: 'asc-theme-v2',
  perspective: 'asc-perspective-v2',
  onboarded: 'asc-onboarded-v2',
  universeMode: 'asc-universe-mode-v1',
  legendOpen: 'asc-legend-open-v1',
  savedSearches: 'asc-saved-searches-v1',
};

export function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

export function loadArrayFromStorage<T>(key: string, fallback: T[]): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}
