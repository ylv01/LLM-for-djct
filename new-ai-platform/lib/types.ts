export type Bar = {
  date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number;
  preClose: number | null;
  volume: number | null;
  amount: number | null;
  openInterest: number | null;
  premium: number | null;
  nav: number | null;
  navDate: string | null;
  symbol: string | null;
};
export type Metrics = {
  date: string;
  close: number;
  change: number | null;
  volumeRatio: number | null;
  avgVolume: number | null;
  priorHigh: number | null;
  priorLow: number | null;
  ma5: number | null;
  ma20: number | null;
  maxDrawdown: number;
  dailyVol: number | null;
  oiChange: number | null;
  trend: string;
  signals: string[];
  warnings: string[];
  observations: number;
  periodReturn: number;
  periodStart: string;
  periodBars: number;
  threshold: number;
};
export type Asset = {
  id: string;
  name: string;
  market: string;
  unit: string;
  source: string;
  endpoint: string;
  bars: Bar[];
  metrics: Metrics;
  rejected: number;
  duplicates: number;
  fetchedAt?: string;
};
export type Snapshot = {
  source: string;
  date: string;
  threshold: number;
  assets: Asset[];
  errors: { id: string; name: string; market: string; message: string }[];
  fetchedAt: string;
  scope: string;
  marketCount: number;
  signalCount: number;
};
export type Extra = { data?: unknown; error?: string; endpoint: string };
export type Detail = {
  asset: Asset;
  facts: Record<string, unknown>;
  history: {
    samples: { date: string; endDate: string; return5: number }[];
    count: number;
    positiveCount: number;
    average: number | null;
    note: string;
  };
  extras: Record<string, Extra>;
};
export type News = {
  items: {
    content: string;
    time: string;
    date: string;
    source: string;
    stock: string;
    plate: string;
    code: string;
  }[];
  scope: string;
  endpoint: string;
};
export type Monitor = {
  enabled: boolean;
  source: string;
  date: string;
  threshold: number;
  followLatest: boolean;
  interval: number;
  lastRun: string | null;
  lastError: string | null;
  runs: number;
  records: {
    key: string;
    id: string;
    name: string;
    market: string;
    date: string;
    signal: string;
    source: string;
    threshold: number;
    createdAt: string;
  }[];
};
