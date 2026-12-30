import type { Phase2bDecision } from '../data/phase2b';

export interface EntityRef {
  id?: string;
  name: string;
  url?: string;
  relation?: string;
}

export interface AsehProject {
  id: string;
  title: string;
  summary?: string;
  discipline?: string;
  /** Derived display-only classification; null = no Phase 2B assignment. */
  phase2b?: Phase2bDecision | null;
  sourceCategory?: string | null;
  sourceId?: string;
  reference?: string;
  measure?: string;
  status?: string;
  year?: string;
  start?: string | null;
  end?: string | null;
  amount?: string | number | null;
  currency?: string | null;
  url?: string;
  provider?: string;
  funders?: EntityRef[];
  people?: EntityRef[];
  orgs?: EntityRef[];
  topics?: string[];
  kind: 'project';
  _search: string;
}

export type DeadlineKind = 'dated' | 'estimated' | 'rolling' | 'missing';

export interface AsehOpportunity {
  id: string;
  title: string;
  summary?: string;
  status?: string;
  deadline?: string | null;
  deadlineKind?: DeadlineKind | string;
  eligibility?: string | null;
  min?: string | number | null;
  max?: string | number | null;
  currency?: string | null;
  url?: string;
  provider?: string;
  funders?: EntityRef[];
  signal?: string;
  kind: 'opportunity';
  _search: string;
}

export interface ScientistEntity {
  id: string;
  name: string;
  url?: string;
  provider?: string;
  projectIds: string[];
  orgs: string[];
  funders: string[];
  disciplines: string[];
  topics: string[];
  kind: 'scientist';
  sourceType: 'public_record' | 'local_user';
  _search: string;
}

export interface OrganizationEntity {
  id: string;
  name: string;
  url?: string;
  projectIds: string[];
  scientistIds: string[];
  funders: string[];
  disciplines: string[];
  kind: 'organization';
  _search: string;
}

export interface FunderEntity {
  id: string;
  name: string;
  url?: string;
  snapshotProjectCount?: number;
  loadedProjectIds: string[];
  opportunityIds: string[];
  disciplines: string[];
  topics: string[];
  providers: string[];
  role: 'historical_funder' | 'opportunity_agency' | 'both';
  kind: 'funder';
  _search: string;
}

export interface ScientificQuestion {
  id: string;
  title: string;
  description: string;
  disciplines: string[];
  keywords: string[];
  estimatedBudget?: number | null;
  currency?: string | null;
  targetDeadline?: string | null;
  createdAt: string;
  origin: 'local_proposal';
  kind: 'question';
}

export interface PublicationEntity {
  id: string;
  title: string;
  authors: string[];
  year: number | null;
  venue?: string;
  citedBy?: number;
  doi?: string;
  url?: string;
  concepts: string[];
  linkedProjectIds?: string[];
  source: 'OpenAlex (CC0 live)';
  kind: 'publication';
}

export interface AsehSource {
  provider: string;
  license: string | null;
  terms?: string;
  url?: string;
}

export interface AsehStats {
  projects: number;
  entities: number;
  relationships: number;
  opportunities: number;
  scientist: number;
  organization: number;
  funder: number;
  publication: number;
}

export interface CountEntry {
  name: string;
  count: number;
}

export interface ExpansionBatch {
  id: string; label: string; path: string; count: number; bytes: number; sha256: string; overview: boolean; decodedBytes: number; decodedSha256: string;
}
export interface ExpansionManifest {
  version: string; retrievedAt: string; complete: boolean;
  counts: { project: number; organization: number; funder: number };
  projectsByProvider: Record<string, number>;
  failures: Record<string, string>;
  sources: AsehSource[];
  batches: ExpansionBatch[];
}
export interface CoverageMetadata {
  percent: number; // 1..100
  availableInternational: number; // total records in expansion manifest (e.g. 304578)
  loadedInternationalPool: number; // distinct international records downloaded/cached in memory
  selectedInternational: number; // deterministic stratified prefix currently included in dataset.projects
  baselineProjects: number; // baseline ASEH display subset count
  loadedBatches: number;
  cachedBatches: number;
  totalBatches: number;
  providersLoaded: Record<string, number>;
  yearsLoaded: number;
  searchScope: 'loaded_subset' | 'full_archive';
  isFullArchive: boolean;
}

export interface AsehDataset {
  expansion?: ExpansionManifest;
  activeBatch?: string;
  coverage?: CoverageMetadata;
  snapshot: string;
  stats: AsehStats;
  sources: AsehSource[];
  disciplines: CountEntry[];
  funders: CountEntry[];
  years: CountEntry[];
  projects: AsehProject[];
  opportunities: AsehOpportunity[];
  scientists: ScientistEntity[];
  organizations: OrganizationEntity[];
  funderDirectory: FunderEntity[];
  projectById: Map<string, AsehProject>;
  opportunityById: Map<string, AsehOpportunity>;
  scientistById: Map<string, ScientistEntity>;
  organizationById: Map<string, OrganizationEntity>;
  funderById: Map<string, FunderEntity>;
}

export interface ScientistProfile {
  name: string;
  title: string;
  orcid: string;
  institution: string;
  qualifications: string;
  careerStage: 'early_career' | 'mid_career' | 'senior' | 'independent' | 'team_lead';
  location: string;
  geographicPreferences: string[];
  disciplines: string[];
  topics: string[];
  methods: string[];
  communities: string[];
  priorWork: string;
  questions: string[];
  desiredFundingMin: number | null;
  desiredFundingMax: number | null;
  desiredCurrency: 'USD' | 'GBP' | 'EUR';
  projectDurationMonths: number;
  interdisciplinaryInterest: number; // 0..100
  importedFrom?: {
    source: 'ORCID' | 'OpenAlex' | 'CV Upload' | 'Sample';
    identifier?: string;
    importedAt: string;
  };
}

export interface FunderProfile {
  name: string;
  organizationType: string;
  mission: string;
  disciplines: string[];
  topics: string[];
  budgetMin: number | null;
  budgetMax: number | null;
  currency: 'USD' | 'GBP' | 'EUR';
  geographicPreferences: string[];
  preferredDurationMonths: number;
  basicVsApplied: number; // 0 basic .. 100 applied
  riskTolerance: number; // 0 low .. 100 high
  neglectednessFocus: number; // 0 .. 100
  interdisciplinaryFocus: number; // 0 .. 100
  societalOutcomes: string[];
  fundingPreference: 'individual' | 'collaborative_team' | 'either';
}

export interface MatchWeights {
  semantic: number; // 0..100
  discipline: number; // 0..100
  methods: number; // 0..100
  fundingFit: number; // 0..100
  eligibility: number; // 0..100
  community: number; // 0..100
}

export type EligibilityStatus = 'eligible' | 'constrained' | 'unknown';

export interface MatchBreakdown {
  score: number | null; // null = insufficient information
  band: 'very_strong' | 'strong' | 'moderate' | 'weak' | 'very_weak' | 'insufficient';
  label: string;
  color: string;
  darkColor: string;
  matchedTerms: string[];
  semanticScore: number | null;
  disciplineScore: number | null;
  methodScore: number | null;
  fundingFitScore: number | null;
  eligibilityStatus: EligibilityStatus;
  eligibilityNote: string;
  communityScore: number | null;
  reasons: string[];
  warnings: string[];
}

export interface DeadlineInfo {
  kind: 'dated' | 'estimated' | 'rolling' | 'missing' | 'expired';
  daysRemaining: number | null;
  displayDate: string;
  shortLabel: string;
  exactLabel: string;
}

export interface NetworkLayers {
  scientists: boolean;
  projects: boolean;
  institutions: boolean;
  expandedCalls: boolean;
  questions: boolean;
  publications: boolean;
  cofunders: boolean;
}

export type UserPerspective = 'scientist' | 'funder';
export type AppView = 'universe' | 'network' | 'discover' | 'saved' | 'profile';

export type ItemActionStatus = 'saved' | 'prioritized' | 'dismissed';

export interface SavedState {
  statuses: Record<string, ItemActionStatus>;
  notes: Record<string, string>;
  reminders: Record<string, string>; // ISO date
}

export interface NavHistoryItem {
  id: string;
  kind: 'project' | 'opportunity' | 'scientist' | 'funder' | 'organization' | 'question' | 'publication';
  label: string;
}

export type SelectedEntity =
  | { kind: 'opportunity'; item: AsehOpportunity; match?: MatchBreakdown; deadline?: DeadlineInfo }
  | { kind: 'funder_group'; funderName: string; funder?: FunderEntity; opportunities: Array<{ opp: AsehOpportunity; match: MatchBreakdown; deadline: DeadlineInfo }>; bestMatch: MatchBreakdown; nearestDeadline: DeadlineInfo; maxKnownAward: number | null; awardCurrency: string | null }
  | { kind: 'project'; item: AsehProject; match?: MatchBreakdown }
  | { kind: 'scientist'; item: ScientistEntity; match?: MatchBreakdown }
  | { kind: 'organization'; item: OrganizationEntity }
  | { kind: 'funder'; item: FunderEntity; match?: MatchBreakdown }
  | { kind: 'question'; item: ScientificQuestion; match?: MatchBreakdown }
  | { kind: 'publication'; item: PublicationEntity }
  | { kind: 'edge'; label: string; relationType: 'funding' | 'historical' | 'collaboration' | 'affiliation' | 'topic' | 'cofunding'; match?: MatchBreakdown; deadline?: DeadlineInfo; amountLabel?: string; notes: string[]; sourceEntity?: SelectedEntity };

