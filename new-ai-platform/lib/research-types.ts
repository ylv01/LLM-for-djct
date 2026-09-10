export type ResearchFact = {
  id: string;
  name: string;
  market: string;
  date: string;
  unit: string;
  endpoint: string;
  close: number | null;
  change: number | null;
  volumeRatio: number | null;
  oiChange: number | null;
  trend: string;
  trendStrengthening: boolean;
  signals: string[];
  unavailableSignals?: string[];
  risks: string[];
  followUp: string[];
  missing: string[];
  assessment?: RiskAssessment;
  probability?: ProbabilityStudy;
  events?: MarketEvent[];
  funds?: Funds;
};
export type ResearchCard = ResearchFact & {
  headline: string;
  priority: number;
  changeLabel: string;
  added: string[];
  removed: string[];
  unassessed?: string[];
  previousTrend: string | null;
  evidence: string[];
  scenarios?: PathScenario[];
};
export type ResearchAIStatus = 'pending' | 'running' | 'complete' | 'fallback';
export type ResearchRun = {
  id: string;
  date: string;
  threshold: number;
  createdAt: string;
  checkedAt: string;
  previousId: string | null;
  unchangedChecks: number;
  summary: string;
  enrichmentError?: string | null;
  tracking?: {
    id: string;
    name: string;
    startDate: string;
    riskAtStart: string | null;
    outcome: {
      status: string;
      endDate?: string;
      returnPercent?: number;
      maximumDecline?: number;
    } | null;
  }[];
  alerts?: {
    id: string;
    name: string;
    previous: string;
    state: string;
    reason: string;
  }[];
  context?: {
    events: MarketEvent[];
    newEventIds?: string[];
    errors: { message: string }[];
    coverage: {
      startDate: string;
      endDate: string;
      pages: number;
      truncated: boolean;
    } | null;
  };
  facts: ResearchFact[];
  cards: ResearchCard[];
  errors: { id: string; name: string; message: string }[];
  groups: {
    market: string;
    date: string;
    count: number;
    up: number;
    down: number;
    range: number;
    insufficient: number;
    signalCount: number;
    jointIds: string[];
  }[];
  changes: {
    id: string;
    name: string;
    date: string;
    previousDate: string;
    previousTrend: string;
    trend: string;
    added: string[];
    removed: string[];
    unassessed?: string[];
  }[];
  ai: {
    status: ResearchAIStatus;
    model: string;
    elapsedMs: number | null;
    summary: string;
    error: string | null;
    observations: { title: string; text: string; evidenceIds: string[] }[];
  };
};
export type ResearchState = {
  config: {
    enabled: boolean;
    date: string;
    effectiveDate: string;
    threshold: number;
    interval: number;
    followLatest: boolean;
  };
  active: boolean;
  job: {
    date: string;
    threshold: number;
    phase: 'scanning' | 'enriching' | 'summarizing';
    startedAt: string;
  } | null;
  queued: boolean;
  lastCheck: { at: string; unchanged: boolean; error: string | null } | null;
  storageError: string | null;
  nextRunAt: string | null;
  latest: ResearchRun | null;
  history: {
    id: string;
    createdAt: string;
    date: string;
    status: ResearchAIStatus;
    signalCount: number;
    changeCount: number;
  }[];
};

export type RiskAssessment = {
  score: number | null;
  level: string;
  opportunityScore: number | null;
  factors: {
    name: string;
    value: number | boolean | null;
    reference?: number;
    points: number | null;
  }[];
  opportunityFactors: { name: string; points: number }[];
  invalidation: {
    ma5: number | null;
    priorLow: number | null;
    volumeThreshold: number;
  };
};
export type ProbabilityStudy = {
  baseline?: ProbabilityStudy;
  status: string;
  estimate: number | null;
  positiveEstimate: number | null;
  count: number;
  note: string;
  event?: string;
  horizon?: number;
  historyStart?: string;
  historyEnd?: string;
  observations?: number;
  definition?: string;
  frequency?: number | null;
  positiveFrequency?: number | null;
  interval95?: number[] | null;
  positiveInterval95?: number[] | null;
  validation?: {
    trainCount: number;
    testCount: number;
    trainEnd: string;
    testStart: string;
    sustained: {
      brier: number;
      baselineBrier: number;
      observed: number;
      trainingProbability: number;
      betterThanHalf: boolean;
    };
    positive: {
      brier: number;
      baselineBrier: number;
      observed: number;
      trainingProbability: number;
      betterThanHalf: boolean;
    };
  } | null;
};
export type MarketEvent = {
  id: string;
  time: string;
  date: string;
  source: string;
  category: string;
  content: string;
  links: { id: string; method: string }[];
};
export type Funds = {
  status: string;
  date: string | null;
  direction?: string;
  main?: number;
  mainRatio?: number | null;
  fiveDayMain?: number | null;
  unit?: string;
  error?: string | null;
};
export type PathScenario = {
  name?: string;
  basisDate: string;
  note: string;
  horizon: number;
  assumed: boolean;
  probability: null;
  path: {
    step: number;
    close: number;
    ma5: number;
    ma20: number;
    volumeRatio: number | null;
    oiChange: number | null;
    trend: string;
    signals: string[];
    risk: RiskAssessment;
    assumptions: {
      priceChange: number;
      volumeFactor: number;
      interestChange: number;
    };
  }[];
};
