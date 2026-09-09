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
    phase: 'scanning' | 'summarizing';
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
