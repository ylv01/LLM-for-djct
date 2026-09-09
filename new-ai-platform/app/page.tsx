'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChartNoAxesCombined,
  Radar,
  Newspaper,
  FileChartColumn,
  Database,
  CircleDot,
  RefreshCw,
  Download,
  ArrowRight,
  Sparkles,
  Search,
  Clock,
  Play,
  ShieldCheck,
  Layers,
  ChevronRight,
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
  ReferenceLine,
} from 'recharts';
import {
  SidebarProvider,
  Sidebar,
  SidebarHeader,
  SidebarContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarFooter,
  SidebarInset,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { Skeleton } from '@/components/ui/skeleton';
import {
  MARKETS,
  DEFAULT_DATE,
  scenario,
  sourceLabel,
} from '@/lib/market-engine.mjs';
import type { Asset, Snapshot, Detail, News, Monitor } from '@/lib/types';

const nav = [
  { name: '市场总览', en: 'MARKET OVERVIEW', icon: ChartNoAxesCombined },
  { name: '专题分析', en: 'ASSET RESEARCH', icon: Activity },
  { name: '异常监测', en: 'SIGNAL MONITOR', icon: Radar },
  { name: '事件与资讯', en: 'EVENT INTELLIGENCE', icon: Newspaper },
  { name: '分析报告', en: 'RESEARCH REPORT', icon: FileChartColumn },
];
const fmt = (n: number | null | undefined, d = 2) =>
  n == null || !Number.isFinite(n)
    ? '—'
    : n.toLocaleString('zh-CN', {
        minimumFractionDigits: d,
        maximumFractionDigits: d,
      });
const tone = (n: number | null | undefined) =>
  n == null ? '' : n >= 0 ? 'up' : 'down';
const time = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleTimeString('zh-CN', { hour12: false }) : '尚未运行';
async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const j = (await r.json()) as T & { error?: string };
  if (!r.ok) throw Error(j.error || '请求失败');
  return j;
}
function download(
  name: string,
  text: string,
  type = 'text/plain;charset=utf-8',
) {
  const u = URL.createObjectURL(new Blob(['\ufeff', text], { type }));
  const a = document.createElement('a');
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
function Choice({
  value,
  onChange,
  items,
  label,
}: {
  value: string;
  onChange: (s: string) => void;
  items: { value: string; label: string }[];
  label: string;
}) {
  return (
    <Select
      value={value}
      onValueChange={(v) => v !== null && onChange(String(v))}
    >
      <SelectTrigger aria-label={label} className="choice">
        <SelectValue>
          {items.find((i) => i.value === value)?.label || value}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {items.map((i) => (
          <SelectItem value={i.value} key={i.value}>
            {i.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
function Panel({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>{title}</h2>
          {subtitle && <p className="muted">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
function Empty({ text }: { text: string }) {
  return (
    <div className="empty-state">
      <Database size={28} />
      <p>{text}</p>
    </div>
  );
}
function Metric({
  label,
  value,
  note,
  color,
}: {
  label: string;
  value: string;
  note: string;
  color?: string;
}) {
  return (
    <section className="metric">
      <p>{label}</p>
      <strong className={color}>{value}</strong>
      <small>{note}</small>
    </section>
  );
}
function PriceChart({
  asset,
  compare = [],
}: {
  asset: Asset;
  compare?: Asset[];
}) {
  const multi = compare.length > 1;
  const selected = multi ? compare : [asset];
  const data = useMemo(() => {
    const selected = multi ? compare : [asset];
    if (multi) {
      const commonDates = selected[0].bars
        .filter((b) =>
          selected.every((a) => a.bars.some((x) => x.date === b.date)),
        )
        .slice(-60)
        .map((b) => b.date);
      const bases = selected.map(
        (a) => a.bars.find((b) => b.date === commonDates[0])?.close,
      );
      return commonDates.map((date) => {
        const row: Record<string, string | number | null> = { date };
        selected.forEach((a, i) => {
          const b = a.bars.find((b) => b.date === date);
          row['v' + i] = b && bases[i] ? (b.close / bases[i]! - 1) * 100 : null;
        });
        return row;
      });
    }
    return asset.bars
      .map((b, i) => ({
        ...b,
        ma5:
          i >= 4
            ? asset.bars.slice(i - 4, i + 1).reduce((s, r) => s + r.close, 0) /
              5
            : null,
        ma20:
          i >= 19
            ? asset.bars.slice(i - 19, i + 1).reduce((s, r) => s + r.close, 0) /
              20
            : null,
      }))
      .slice(-60);
  }, [asset, compare, multi]);
  return (
    <div className="chart-wrap">
      <div className="chart-legend">
        {multi ? (
          selected.map((a, i) => (
            <span key={a.id}>
              <i style={{ background: ['#3266e3', '#d99326', '#26a397'][i] }} />
              {a.name}
            </span>
          ))
        ) : (
          <>
            <span>
              <i style={{ background: '#3266e3' }} />
              收盘
            </span>
            <span>
              <i style={{ background: '#d99326' }} />
              MA5
            </span>
            <span>
              <i style={{ background: '#26a397' }} />
              MA20
            </span>
          </>
        )}
        <small>{multi ? '共同日期区间收益率（%）' : asset.unit}</small>
      </div>
      <div className="chart-box">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={data}
            margin={{ top: 12, right: 14, left: 8, bottom: 0 }}
          >
            <CartesianGrid
              strokeDasharray="3 4"
              vertical={false}
              stroke="#e8edf4"
            />
            <XAxis
              dataKey="date"
              tickFormatter={(v) => String(v).slice(5)}
              minTickGap={36}
              tick={{ fontSize: 12, fill: '#8492a8' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              domain={['auto', 'auto']}
              tick={{ fontSize: 12, fill: '#8492a8' }}
              tickFormatter={(v) =>
                fmt(Number(v), asset.market === 'ETF' ? 2 : 0)
              }
              axisLine={false}
              tickLine={false}
              width={65}
            />
            <Tooltip
              contentStyle={{
                fontSize: 13,
                border: '1px solid #e1e7ef',
                borderRadius: 8,
              }}
              formatter={(v: unknown) => fmt(Number(v), 3)}
            />
            {multi ? (
              selected.map((a, i) => (
                <Line
                  key={a.id}
                  name={a.name}
                  dataKey={'v' + i}
                  stroke={['#3266e3', '#d99326', '#26a397'][i]}
                  dot={false}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              ))
            ) : (
              <>
                <Line
                  name="收盘"
                  dataKey="close"
                  stroke="#3266e3"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  name="MA5"
                  dataKey="ma5"
                  stroke="#d99326"
                  strokeWidth={1.4}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  name="MA20"
                  dataKey="ma20"
                  stroke="#26a397"
                  strokeWidth={1.4}
                  dot={false}
                  isAnimationActive={false}
                />
              </>
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {!multi && (
        <div className="volume-chart">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ left: 65, right: 14 }}>
              <Tooltip
                formatter={(v: unknown) => fmt(Number(v), 0)}
                labelFormatter={(_, p) => p[0]?.payload?.date}
              />
              <Bar
                name="成交量（原接口单位）"
                dataKey="volume"
                fill="#9db8ed"
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      <p className="footnote">
        {multi
          ? '按共同数据日期对齐，以首个共同日期归零；未复权，不含汇率与交易成本。'
          : '最近最多60条日线；成交量展示原接口数值，不跨市场汇总。均线由程序计算。'}
      </p>
    </div>
  );
}
function DataTable({
  assets,
  onSelect,
  selected,
  onCompare,
}: {
  assets: Asset[];
  onSelect: (id: string) => void;
  selected: string[];
  onCompare: (id: string) => void;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>对比</TableHead>
          {[
            '标的 / 代码',
            '市场',
            '收盘',
            '单日涨跌',
            '量能倍数',
            '规则状态',
            '数据日期',
          ].map((x) => (
            <TableHead key={x}>{x}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {assets.map((a) => (
          <TableRow key={a.id} className="click-row">
            <TableCell>
              <Checkbox
                aria-label={'对比' + a.name}
                checked={selected.includes(a.id)}
                onCheckedChange={() => onCompare(a.id)}
              />
            </TableCell>
            <TableCell>
              <button className="asset-link" onClick={() => onSelect(a.id)}>
                <strong>{a.name}</strong>
                <small className="code">{a.id}</small>
              </button>
            </TableCell>
            <TableCell>
              <span className="market-label">{a.market}</span>
            </TableCell>
            <TableCell className="numeric">
              {fmt(a.metrics.close, a.market === 'ETF' ? 3 : 2)}
            </TableCell>
            <TableCell className={'numeric ' + tone(a.metrics.change)}>
              {fmt(a.metrics.change)}%
            </TableCell>
            <TableCell className="numeric">
              {fmt(a.metrics.volumeRatio)}×
            </TableCell>
            <TableCell>
              <span
                className={
                  'signal-tag ' +
                  (a.metrics.signals.length ? 'signal-alert' : '')
                }
              >
                {a.metrics.signals[0] || a.metrics.trend}
              </span>
            </TableCell>
            <TableCell className="table-date">{a.metrics.date}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function Home() {
  const [page, setPage] = useState(0),
    [source, setSource] = useState('akshare'),
    [date, setDate] = useState(DEFAULT_DATE),
    [dateInput, setDateInput] = useState(DEFAULT_DATE),
    [market, setMarket] = useState('全部市场'),
    [threshold, setThreshold] = useState(1.5),
    [refresh, setRefresh] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [query, setQuery] = useState(''),
    [sort, setSort] = useState('signal');
  const [selected, setSelected] = useState('CU0'),
    [compare, setCompare] = useState<string[]>([]),
    [detail, setDetail] = useState<Detail | null>(null),
    [detailError, setDetailError] = useState('');
  const [answer, setAnswer] = useState<{
      text: string;
      kind: string;
      note: string;
    } | null>(null),
    [question, setQuestion] = useState('解释当前信号及数据不足的部分'),
    [asking, setAsking] = useState(false);
  const [priceShift, setPriceShift] = useState(0),
    [volumeFactor, setVolumeFactor] = useState(1);
  const [news, setNews] = useState<News | null>(null),
    [newsError, setNewsError] = useState(''),
    [newsSearch, setNewsSearch] = useState('');
  const [report, setReport] = useState(''),
    [reportError, setReportError] = useState('');
  const [monitor, setMonitor] = useState<Monitor | null>(null),
    [monitorError, setMonitorError] = useState(''),
    [monitorBusy, setMonitorBusy] = useState(false),
    [followLatest, setFollowLatest] = useState(false);
  const [notice, setNotice] = useState('');
  const requestEpoch = useRef(0);
  const lastRefresh = useRef(0);
  const params = useMemo(
    () =>
      new URLSearchParams({
        source,
        date,
        threshold: String(threshold),
      }).toString(),
    [source, date, threshold],
  );
  useEffect(() => {
    const abort = new AbortController();
    requestEpoch.current++;
    queueMicrotask(() => {
      if (abort.signal.aborted) return;
      setLoading(true);
      setError('');
      setSnapshot(null);
      setAsking(false);
      setAnswer(null);
    });
    const forceRefresh = refresh !== lastRefresh.current;
    lastRefresh.current = refresh;
    api<Snapshot>(
      '/api/snapshot?' + params + (forceRefresh ? '&refresh=1' : ''),
      {
        signal: abort.signal,
      },
    )
      .then((s) => {
        setSnapshot(s);
        setSelected((id) =>
          s.assets.some((a) => a.id === id) ? id : s.assets[0]?.id || '',
        );
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [params, refresh]);
  useEffect(() => {
    const abort = new AbortController();
    requestEpoch.current++;
    queueMicrotask(() => {
      if (abort.signal.aborted) return;
      setDetail(null);
      setDetailError('');
      setAnswer(null);
      setAsking(false);
    });
    if (page === 1 && selected)
      api<Detail>(
        '/api/detail?' + params + '&id=' + encodeURIComponent(selected),
        { signal: abort.signal },
      )
        .then(setDetail)
        .catch((e) => {
          if (!abort.signal.aborted) setDetailError(e.message);
        });
    return () => abort.abort();
  }, [params, selected, page, refresh]);
  useEffect(() => {
    if (page !== 3) return;
    const abort = new AbortController();
    queueMicrotask(() => {
      if (abort.signal.aborted) return;
      setNews(null);
      setNewsError('');
    });
    api<News>('/api/news?' + params, { signal: abort.signal })
      .then(setNews)
      .catch((e) => {
        if (!abort.signal.aborted) setNewsError(e.message);
      });
    return () => abort.abort();
  }, [params, page, refresh]);
  useEffect(() => {
    if (page !== 4) return;
    const abort = new AbortController();
    queueMicrotask(() => {
      if (abort.signal.aborted) return;
      setReport('');
      setReportError('');
    });
    api<{ markdown: string }>('/api/report?' + params, { signal: abort.signal })
      .then((r) => setReport(r.markdown))
      .catch((e) => {
        if (!abort.signal.aborted) setReportError(e.message);
      });
    return () => abort.abort();
  }, [params, page, refresh]);
  useEffect(() => {
    if (page !== 2) return;
    let active = true;
    const poll = () =>
      api<Monitor>('/api/monitor')
        .then((x) => {
          if (active) setMonitor(x);
        })
        .catch((e) => {
          if (active) setMonitorError(e.message);
        });
    void poll();
    const t = setInterval(poll, 10000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [page]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 4500);
    return () => clearTimeout(t);
  }, [notice]);
  const assets = useMemo(() => snapshot?.assets || [], [snapshot]);
  const rows = useMemo(
    () =>
      assets
        .filter(
          (a) =>
            (market === '全部市场' || a.market === market) &&
            (!query ||
              `${a.name} ${a.id}`.toLowerCase().includes(query.toLowerCase())),
        )
        .sort((a, b) =>
          sort === 'change'
            ? (b.metrics.change ?? -Infinity) - (a.metrics.change ?? -Infinity)
            : sort === 'volume'
              ? (b.metrics.volumeRatio ?? -Infinity) -
                (a.metrics.volumeRatio ?? -Infinity)
              : b.metrics.signals.length - a.metrics.signals.length,
        ),
    [assets, market, query, sort],
  );
  const active = assets.find((a) => a.id === selected) || assets[0];
  const compareAssets = assets.filter((a) => compare.includes(a.id));
  const selectAsset = useCallback((id: string) => {
    setSelected(id);
    setPage(1);
    setPriceShift(0);
    setVolumeFactor(1);
  }, []);
  const toggleCompare = (id: string) => {
    if (compare.includes(id)) setCompare(compare.filter((x) => x !== id));
    else if (compare.length < 3) setCompare([...compare, id]);
    else setNotice('最多同时对比3个标的');
  };
  async function ask() {
    const epoch = ++requestEpoch.current;
    setAsking(true);
    setAnswer(null);
    try {
      const r = await api<{ text: string; kind: string; note: string }>(
        '/api/explain',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source,
            date,
            threshold,
            id: selected,
            question,
          }),
        },
      );
      if (epoch === requestEpoch.current) setAnswer(r);
    } catch (e) {
      if (epoch === requestEpoch.current)
        setAnswer({
          text: (e as Error).message,
          kind: 'error',
          note: '请求失败',
        });
    } finally {
      if (epoch === requestEpoch.current) setAsking(false);
    }
  }
  async function monitorAction(enabled: boolean, runNow = false) {
    setMonitorBusy(true);
    setMonitorError('');
    try {
      const m = await api<Monitor>('/api/monitor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source,
          date,
          threshold,
          enabled,
          runNow,
          followLatest: source !== 'demo' && followLatest,
          interval: 300,
        }),
      });
      setMonitor(m);
    } catch (e) {
      setMonitorError((e as Error).message);
    } finally {
      setMonitorBusy(false);
    }
  }
  function exportCSV() {
    const escape = (s: string | number | null | undefined) =>
      '"' +
      String(s ?? '')
        .replace(/^[=+@-]/, "'$&")
        .replace(/"/g, '""') +
      '"';
    const text = [
      [
        '数据模式',
        '代码',
        '标的',
        '市场',
        '数据日期',
        '收盘',
        '单日涨跌%',
        '成交量倍数',
        '信号',
        '接口',
      ],
      ...rows.map((a) => [
        source,
        a.id,
        a.name,
        a.market,
        a.metrics.date,
        a.metrics.close,
        a.metrics.change,
        a.metrics.volumeRatio,
        a.metrics.signals.join('、'),
        a.endpoint,
      ]),
    ]
      .map((r) => r.map(escape).join(','))
      .join('\r\n');
    download(`市场观察_${source}_${date}.csv`, text, 'text/csv;charset=utf-8');
  }
  // Optional browser-agent read surface uses the same visible selection and snapshot.
  useEffect(() => {
    const ctx = (
      document as unknown as {
        modelContext?: {
          registerTool: (
            tool: unknown,
            options: unknown,
          ) => void | Promise<void>;
        };
      }
    ).modelContext;
    if (!ctx) return;
    const lifecycle = new AbortController();
    try {
      void Promise.resolve(
        ctx.registerTool(
          {
            name: 'read_market_observations',
            title: '读取当前市场观察',
            description: '读取当前界面筛选后的观察结果，不更改数据或状态。',
            inputSchema: {
              type: 'object',
              properties: {},
              additionalProperties: false,
            },
            annotations: { readOnlyHint: true, untrustedContentHint: true },
            execute: (input: unknown) => {
              if (
                !input ||
                typeof input !== 'object' ||
                Object.keys(input).length
              )
                throw Error('不接受参数');
              return {
                source,
                date,
                market,
                loading,
                observations: rows.map((a) => ({
                  id: a.id,
                  name: a.name,
                  date: a.metrics.date,
                  signals: a.metrics.signals,
                  close: a.metrics.close,
                })),
              };
            },
          },
          { signal: lifecycle.signal },
        ),
      ).catch(() => {});
    } catch {}
    return () => lifecycle.abort();
  }, [source, date, market, loading, rows]);
  const applyDate = () => {
    if (
      !dateInput ||
      dateInput < '2020-01-01' ||
      dateInput > new Date().toLocaleDateString('en-CA')
    ) {
      setNotice('请选择2020年至今天之间的日期');
      return;
    }
    setDate(dateInput);
  };
  const scenarioResult = active
    ? scenario(active.metrics, priceShift, volumeFactor)
    : null;

  return (
    <SidebarProvider
      style={{ '--sidebar-width': '220px' } as React.CSSProperties}
    >
      <Sidebar className="platform-sidebar">
        <SidebarHeader>
          <div className="brand">
            <span className="brand-icon">
              <Activity size={24} />
            </span>
            <div>
              新AI平台<small>市场分析工作台</small>
            </div>
          </div>
        </SidebarHeader>
        <SidebarContent>
          <div className="nav-caption">研究工作空间</div>
          <SidebarMenu>
            {nav.map(({ name, icon: Icon }, i) => (
              <SidebarMenuItem key={name}>
                <SidebarMenuButton
                  isActive={i === page}
                  className="nav-item"
                  onClick={() => setPage(i)}
                >
                  <Icon size={18} />
                  <span>{name}</span>
                  {i === 2 && snapshot && (
                    <span className="nav-count">{snapshot.signalCount}</span>
                  )}
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
          <div className="sidebar-divider" />
          <div className="sidebar-scope">
            <Layers size={16} />
            <span>多资产研究</span>
            <p>
              A股 · 板块 · ETF
              <br />
              期货 · 期权 · 外盘 · 贵金属
            </p>
          </div>
        </SidebarContent>
        <SidebarFooter>
          <div className="sidebar-note">
            <CircleDot size={14} /> 本地独立运行
            <span>qwen35:9b · 分析解释</span>
          </div>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset>
        <header className="topbar">
          <div className="flex items-center gap-3">
            <SidebarTrigger />
            <span>研究工作空间</span>
            <span className="crumb">/</span>
            <strong>{nav[page].name}</strong>
          </div>
          <span className="status-pill">
            <span className="live-dot" />
            {sourceLabel(source)} · 历史回放
          </span>
        </header>
        <main className="workspace">
          <div className="page-heading">
            <div>
              <p className="eyebrow">{nav[page].en}</p>
              <h1>{nav[page].name}</h1>
              <p className="muted">
                {
                  [
                    '从市场变化出发，定位值得进一步研究的信号。',
                    '将行情、计算依据和解释放在同一研究视图。',
                    '规则产生信号，每一次触发都有可复核的依据。',
                    '按时间整理已覆盖资讯，保留事实与因果的边界。',
                    '将当前观察池的计算结果汇成可追溯报告。',
                  ][page]
                }
              </p>
            </div>
            <div className="toolbar">
              <Choice
                label="数据模式"
                value={source}
                onChange={(value) => {
                  setSource(value);
                  setMarket('全部市场');
                  setQuery('');
                  setCompare([]);
                }}
                items={[
                  { value: 'akshare', label: 'AKShare期货数据' },
                  { value: 'company', label: '公司真实数据' },
                  { value: 'demo', label: '虚构演示数据' },
                ]}
              />
              <Input
                aria-label="回放截止日期"
                type="date"
                value={dateInput}
                min="2020-01-01"
                onChange={(e) => setDateInput(e.target.value)}
                className="date-input"
              />
              <Button variant="outline" onClick={applyDate}>
                <Play size={14} />
                回放
              </Button>
              <Button
                variant="outline"
                aria-label="刷新当前数据"
                disabled={loading}
                onClick={() => setRefresh((r) => r + 1)}
              >
                <RefreshCw size={15} className={loading ? 'spin' : ''} />
              </Button>
            </div>
          </div>
          <div
            className={
              'source-banner ' + (source !== 'demo' ? 'real-source' : '')
            }
          >
            <Database size={17} />
            <span>
              <strong>{sourceLabel(source)}</strong> · 截止 {date} ·{' '}
              {snapshot?.scope || '正在读取观察池'}。
              {source === 'demo'
                ? '数值和资讯为虚构样本。'
                : '各市场以实际返回日期为准。'}
            </span>
            <span className="source-time">
              {snapshot ? '读取于 ' + time(snapshot.fetchedAt) : '正在读取'}
            </span>
          </div>
          {notice && <output className="notice">{notice}</output>}
          {error && (
            <div className="error-box" role="alert">
              {error}。没有自动混入演示数据，可切换模式或修改日期后重试。
            </div>
          )}
          {snapshot?.errors.length ? (
            <div className="error-box">
              {snapshot.errors.map((e) => `${e.name}：${e.message}`).join('；')}
            </div>
          ) : null}
          {loading ? (
            <div className="loading-state">
              <div className="metric-grid">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-32 rounded-lg" />
                ))}
              </div>
              <Skeleton className="h-80 rounded-lg" />
              <p className="muted">正在读取观察池并计算规则…</p>
            </div>
          ) : (
            snapshot && (
              <>
                {page === 0 && (
                  <>
                    <div className="metric-grid">
                      <Metric
                        label="覆盖市场"
                        value={String(snapshot.marketCount)}
                        note={`${assets.length} 个标的读取成功`}
                      />
                      <Metric
                        label="异常观察"
                        value={String(snapshot.signalCount)}
                        note={`放量阈值 ${threshold}× · 固定规则`}
                        color="up"
                      />
                      <Metric
                        label="趋势向上"
                        value={String(
                          assets.filter((a) => a.metrics.trend === '趋势向上')
                            .length,
                        )}
                        note="收盘 > MA5 > MA20"
                      />
                      <Metric
                        label="数据检查"
                        value={String(
                          assets.filter((a) => a.metrics.warnings.length)
                            .length,
                        )}
                        note="存在缺失或连续合约切换的标的"
                      />
                    </div>
                    <div className="overview-insight">
                      <div>
                        <Activity size={20} />
                        <strong>量价持仓联合发现</strong>
                      </div>
                      <p>
                        {assets
                          .filter((a) =>
                            a.metrics.signals.includes('趋势增强且放量增仓'),
                          )
                          .map(
                            (a) =>
                              `${a.name}：量能${fmt(a.metrics.volumeRatio)}倍，持仓增长${fmt(a.metrics.oiChange)}%`,
                          )
                          .join('；') ||
                          '当前观察池尚未同时满足趋势增强、成交放量与持仓增长条件。'}
                      </p>
                    </div>
                    <div className="overview-insight">
                      <div>
                        <Radar size={20} />
                        <strong>优先关注</strong>
                      </div>
                      <p>
                        {assets
                          .filter((a) => a.metrics.signals.length)
                          .slice(0, 3)
                          .map(
                            (a) =>
                              `${a.name} · ${a.metrics.signals.join(' / ')}`,
                          )
                          .join('　　') ||
                          '观察池内当前没有触发异常规则的标的。'}
                      </p>
                      <Button variant="ghost" onClick={() => setPage(2)}>
                        查看信号
                        <ArrowRight size={15} />
                      </Button>
                    </div>
                    <Panel
                      title="市场观察列表"
                      subtitle="勾选最多3个标的比较，点击名称进入专题分析"
                      action={
                        <Button variant="outline" onClick={exportCSV}>
                          <Download size={14} />
                          导出当前列表
                        </Button>
                      }
                    >
                      <Tabs
                        value={market}
                        onValueChange={(v) => setMarket(String(v))}
                      >
                        <TabsList variant="line" className="market-tabs">
                          {['全部市场', ...MARKETS].map((m) => (
                            <TabsTrigger value={m} key={m}>
                              {m}
                            </TabsTrigger>
                          ))}
                        </TabsList>
                      </Tabs>
                      <div className="table-tools">
                        <div className="search-box">
                          <Search size={15} />
                          <Input
                            aria-label="搜索观察标的"
                            placeholder="搜索名称或代码"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                          />
                        </div>
                        <Choice
                          label="排序"
                          value={sort}
                          onChange={setSort}
                          items={[
                            { value: 'signal', label: '异常优先' },
                            { value: 'change', label: '单日涨幅排序' },
                            { value: 'volume', label: '成交量倍数排序' },
                          ]}
                        />
                        <Button
                          variant="outline"
                          disabled={compareAssets.length < 2}
                          onClick={() => {
                            setSelected(compareAssets[0].id);
                            setPage(1);
                          }}
                        >
                          对比已选 {compareAssets.length} 项
                          <ChevronRight size={14} />
                        </Button>
                      </div>
                      {rows.length ? (
                        <DataTable
                          assets={rows}
                          onSelect={selectAsset}
                          selected={compare}
                          onCompare={toggleCompare}
                        />
                      ) : (
                        <Empty text="当前筛选没有观察标的" />
                      )}
                    </Panel>
                  </>
                )}

                {page === 1 && active && (
                  <>
                    <div className="research-toolbar">
                      <Choice
                        label="研究标的"
                        value={selected}
                        onChange={selectAsset}
                        items={assets.map((a) => ({
                          value: a.id,
                          label: `${a.name} / ${a.id}`,
                        }))}
                      />
                      <span className="subtle-tag">{active.market}</span>
                      <span className="muted">
                        数据截至 {active.metrics.date}
                      </span>
                      {compareAssets.length > 1 && (
                        <Button variant="ghost" onClick={() => setCompare([])}>
                          清除对比
                        </Button>
                      )}
                    </div>
                    <div className="metric-grid">
                      <Metric
                        label={`收盘 / ${active.unit}`}
                        value={fmt(active.metrics.close, 3)}
                        note={`单日变化 ${fmt(active.metrics.change)}%`}
                        color={tone(active.metrics.change)}
                      />
                      <Metric
                        label="此前20日量能倍数"
                        value={fmt(active.metrics.volumeRatio) + '×'}
                        note={`成交量阈值 ${threshold}×`}
                      />
                      <Metric
                        label="区间收益"
                        value={fmt(active.metrics.periodReturn) + '%'}
                        note={`最近 ${active.metrics.periodBars} 条日线 · 未复权`}
                        color={tone(active.metrics.periodReturn)}
                      />
                      <Metric
                        label="区间最大回撤"
                        value={fmt(active.metrics.maxDrawdown) + '%'}
                        note={`从 ${active.metrics.periodStart} 起 · 收盘序列`}
                        color="down"
                      />
                    </div>
                    <div className="two-col">
                      <Panel
                        title={
                          compareAssets.length > 1
                            ? '多标的相对表现'
                            : '行情与趋势'
                        }
                        subtitle={
                          compareAssets.length > 1
                            ? '共同日期对齐，起点归零'
                            : active.name
                        }
                      >
                        <PriceChart asset={active} compare={compareAssets} />
                      </Panel>
                      <Panel
                        title="规则依据"
                        subtitle="程序计算 · 无模型参与数值判断"
                      >
                        <div className="panel-body">
                          <div className="rule-status">
                            <ShieldCheck size={19} />
                            {active.metrics.signals.join(' · ') ||
                              active.metrics.trend}
                          </div>
                          <dl className="facts-list">
                            {[
                              ['此前20日最高', fmt(active.metrics.priorHigh)],
                              ['此前20日最低', fmt(active.metrics.priorLow)],
                              [
                                'MA5 / MA20',
                                `${fmt(active.metrics.ma5)} / ${fmt(active.metrics.ma20)}`,
                              ],
                              [
                                '此前20日均量',
                                fmt(active.metrics.avgVolume, 0),
                              ],
                              [
                                '日收益波动率',
                                `${fmt(active.metrics.dailyVol)}%`,
                              ],
                              [
                                '日线持仓变化',
                                `${fmt(active.metrics.oiChange)}%`,
                              ],
                              [
                                '趋势增强',
                                active.metrics.trendStrengthening ? '是' : '否',
                              ],
                              [
                                '放量增仓',
                                active.metrics.volumeInterestExpansion
                                  ? '是'
                                  : '否',
                              ],
                            ].map(([k, v]) => (
                              <div key={k}>
                                <dt>{k}</dt>
                                <dd className="numeric">{v}</dd>
                              </div>
                            ))}
                          </dl>
                          <p className="footnote">
                            放量突破需同时满足收盘高于此前20日最高价、成交量倍数达到阈值。日收益波动率按最近最多59个对数收益计算，不作年化。
                            趋势增强要求均线向上排列、MA20上升及均线偏离扩大；放量增仓要求量能达标且持仓增长。
                          </p>
                          {active.metrics.warnings.map((w) => (
                            <p className="data-warning" key={w}>
                              {w}
                            </p>
                          ))}
                          <p className="footnote">
                            {active.source === 'demo'
                              ? '演示日历仅去除周末，不代表交易所日历。'
                              : `数据来源：${sourceLabel(active.source)}。`}
                          </p>
                        </div>
                      </Panel>
                    </div>
                    <Panel
                      title="市场特色数据"
                      subtitle="仅呈现当前接口实际提供的字段"
                    >
                      {detailError ? (
                        <div className="error-box">{detailError}</div>
                      ) : !detail ? (
                        <div className="panel-body">
                          <Skeleton className="h-28" />
                        </div>
                      ) : (
                        <Extras detail={detail} />
                      )}
                    </Panel>
                    <div className="two-col">
                      <Panel
                        title="AI 分析解释"
                        subtitle="仅依据当前标的的计算结果，支持限定范围追问"
                        action={<span className="subtle-tag">qwen35:9b</span>}
                      >
                        <div className="panel-body">
                          <div className="ask-row">
                            <Input
                              aria-label="分析追问"
                              value={question}
                              onChange={(e) => setQuestion(e.target.value)}
                              maxLength={800}
                            />
                            <Button disabled={asking} onClick={ask}>
                              <Sparkles size={15} />
                              {asking ? '分析中…' : '解释结果'}
                            </Button>
                          </div>
                          {answer ? (
                            <>
                              <div className="answer-label">
                                {answer.kind === 'llm'
                                  ? '模型解读'
                                  : answer.kind === 'template'
                                    ? '规则摘要'
                                    : '请求失败'}{' '}
                                · {answer.note}
                              </div>
                              <p className="summary-text">{answer.text}</p>
                            </>
                          ) : (
                            <p className="muted section-gap">
                              可询问触发条件、当前状态与数据缺口。数值以规则依据为准，模型不会执行交易。
                            </p>
                          )}
                        </div>
                      </Panel>
                      <Panel
                        title="条件情景试算"
                        subtitle="替换当前观察值，保持历史窗口不变"
                      >
                        <div className="panel-body">
                          <div className="slider-label">
                            当前价格调整{' '}
                            <strong>
                              {priceShift > 0 ? '+' : ''}
                              {priceShift}%
                            </strong>
                          </div>
                          <Slider
                            aria-label="价格调整百分比"
                            min={-10}
                            max={10}
                            step={0.5}
                            value={[priceShift]}
                            onValueChange={(v) =>
                              setPriceShift(Array.isArray(v) ? v[0] : v)
                            }
                          />
                          <div className="slider-label">
                            当前成交量调整 <strong>{volumeFactor}×</strong>
                          </div>
                          <Slider
                            aria-label="成交量调整倍数"
                            min={0}
                            max={3}
                            step={0.1}
                            value={[volumeFactor]}
                            onValueChange={(v) =>
                              setVolumeFactor(Array.isArray(v) ? v[0] : v)
                            }
                          />
                          <div className="scenario-result">
                            试算收盘 {fmt(scenarioResult?.close)} · 量能{' '}
                            {fmt(scenarioResult?.volumeRatio)}×
                            <strong>
                              {scenarioResult?.breakout
                                ? '达到放量突破条件'
                                : '未达到放量突破条件'}
                            </strong>
                          </div>
                          <p className="footnote">
                            调整当前价格和成交量，保持此前20日窗口固定。
                          </p>
                        </div>
                      </Panel>
                    </div>
                    {detail && (
                      <Panel
                        title="历史信号回放"
                        subtitle="同一标的、相同放量突破规则，观察后续5条日线表现"
                      >
                        <div className="panel-body">
                          <div className="history-summary">
                            <span>
                              完整样本 <strong>{detail.history.count}</strong>
                            </span>
                            <span>
                              正收益样本{' '}
                              <strong>{detail.history.positiveCount}</strong>
                            </span>
                            <span>
                              平均后续收益{' '}
                              <strong className={tone(detail.history.average)}>
                                {fmt(detail.history.average)}%
                              </strong>
                            </span>
                            <span className="subtle-tag">
                              后5条日线收益统计
                            </span>
                          </div>
                          <p className="footnote">
                            {detail.history.note}{' '}
                            {detail.history.count < 30
                              ? '样本少于30条，仅作案例观察。'
                              : ''}
                          </p>
                          {detail.history.samples.length > 0 && (
                            <Table>
                              <TableHeader>
                                <TableRow>
                                  <TableHead>触发日期</TableHead>
                                  <TableHead>观察结束</TableHead>
                                  <TableHead>后续5条日线收益</TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {detail.history.samples.map((s) => (
                                  <TableRow key={s.date}>
                                    <TableCell>{s.date}</TableCell>
                                    <TableCell>{s.endDate}</TableCell>
                                    <TableCell className={tone(s.return5)}>
                                      {fmt(s.return5)}%
                                    </TableCell>
                                  </TableRow>
                                ))}
                              </TableBody>
                            </Table>
                          )}
                        </div>
                      </Panel>
                    )}
                    <details className="evidence">
                      <summary>查看原始数值与来源记录</summary>
                      <p className="footnote">
                        {active.endpoint} · {active.bars.length} 条有效日线 ·
                        剔除无效记录 {active.rejected} 条 · 合并重复日期{' '}
                        {active.duplicates} 条
                      </p>
                      <pre>
                        {JSON.stringify(active.bars.slice(-5), null, 2)}
                      </pre>
                    </details>
                  </>
                )}

                {page === 2 && (
                  <>
                    <div className="monitor-config">
                      <div>
                        <h2>监测设置</h2>
                        <p className="muted">
                          本地数据服务运行期间每5分钟检查；同一日期、规则、阈值的信号只记录一次。
                        </p>
                      </div>
                      <div className="toolbar">
                        <div className="form-label">
                          放量阈值
                          <Choice
                            label="放量阈值"
                            value={String(threshold)}
                            onChange={(v) => setThreshold(Number(v))}
                            items={[1.2, 1.5, 2, 2.5, 3].map((v) => ({
                              value: String(v),
                              label: v + '×',
                            }))}
                          />
                        </div>
                        <label className="switch-label" htmlFor="follow-latest">
                          <Switch
                            id="follow-latest"
                            checked={followLatest}
                            disabled={source === 'demo'}
                            onCheckedChange={setFollowLatest}
                          />
                          按今日日期监测
                        </label>
                        <Button
                          variant="outline"
                          disabled={monitorBusy}
                          onClick={() =>
                            monitorAction(monitor?.enabled || false, true)
                          }
                        >
                          立即检查
                        </Button>
                        <Button
                          disabled={monitorBusy}
                          onClick={() => monitorAction(!monitor?.enabled, true)}
                        >
                          {monitor?.enabled ? '停止监测' : '启动监测'}
                        </Button>
                      </div>
                    </div>
                    {monitorError && (
                      <div className="error-box">{monitorError}</div>
                    )}
                    <div className="monitor-status">
                      <span
                        className={
                          monitor?.enabled ? 'running-dot' : 'paused-dot'
                        }
                      />
                      {monitor?.enabled ? '监测运行中' : '监测未启动'}
                      <span>最近检查 {time(monitor?.lastRun)}</span>
                      <span>本次启动检查 {monitor?.runs || 0} 次</span>
                      {monitor && (
                        <span>
                          当前任务：
                          {sourceLabel(monitor.source)} ·{' '}
                          {monitor.followLatest ? '今日' : monitor.date} ·{' '}
                          {monitor.threshold}×
                        </span>
                      )}
                    </div>
                    {monitor?.lastError && (
                      <div className="error-box">{monitor.lastError}</div>
                    )}
                    <Panel
                      title="当前异常信号"
                      subtitle={`${date} 回放 · ${rows.filter((a) => a.metrics.signals.length).length} 个标的触发`}
                    >
                      <div className="signal-list">
                        {rows
                          .filter((a) => a.metrics.signals.length)
                          .map((a) => (
                            <button
                              className="signal-card"
                              key={a.id}
                              onClick={() => selectAsset(a.id)}
                            >
                              <div>
                                <span className="signal-icon">
                                  <Radar size={20} />
                                </span>
                                <div>
                                  <strong>{a.name}</strong>
                                  <small>
                                    {a.market} · {a.metrics.date}
                                  </small>
                                </div>
                                <ArrowRight size={16} />
                              </div>
                              <p>
                                {a.metrics.signals.map((s) => (
                                  <span
                                    className="signal-tag signal-alert"
                                    key={s}
                                  >
                                    {s}
                                  </span>
                                ))}
                              </p>
                              <footer>
                                日变动{' '}
                                <b className={tone(a.metrics.change)}>
                                  {fmt(a.metrics.change)}%
                                </b>{' '}
                                · 量能 {fmt(a.metrics.volumeRatio)}×
                              </footer>
                            </button>
                          ))}
                      </div>
                      {!rows.some((a) => a.metrics.signals.length) && (
                        <Empty text="当前观察池没有异常信号；可调整日期或阈值。" />
                      )}
                    </Panel>
                    <Panel
                      title="触发记录"
                      subtitle="记录保存在本机，重启后保留；重启不会自动启动监测"
                    >
                      {monitor?.records.length ? (
                        <Table>
                          <TableHeader>
                            <TableRow>
                              {[
                                '标的',
                                '信号',
                                '数据日期',
                                '模式',
                                '阈值',
                                '记录时间',
                              ].map((s) => (
                                <TableHead key={s}>{s}</TableHead>
                              ))}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {monitor.records.slice(0, 30).map((r) => (
                              <TableRow key={r.key}>
                                <TableCell>{r.name}</TableCell>
                                <TableCell>{r.signal}</TableCell>
                                <TableCell>{r.date}</TableCell>
                                <TableCell>{sourceLabel(r.source)}</TableCell>
                                <TableCell>{r.threshold}×</TableCell>
                                <TableCell>
                                  {new Date(r.createdAt).toLocaleString(
                                    'zh-CN',
                                  )}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      ) : (
                        <Empty text="尚无记录。点击立即检查可验证触发与去重流程。" />
                      )}
                    </Panel>
                  </>
                )}

                {page === 3 && (
                  <>
                    <div className="news-intro">
                      <Clock size={19} />
                      <div>
                        <strong>同期资讯时间线</strong>
                        <p>
                          最多读取截止日前3日至截止日的40条资讯，按内容去重并展示股票、板块关联。
                        </p>
                      </div>
                    </div>
                    <Panel
                      title="资讯检索"
                      subtitle={news?.scope || '从公司资讯接口读取'}
                      action={
                        <div className="search-box">
                          <Search size={15} />
                          <Input
                            aria-label="筛选当前资讯"
                            placeholder="在已读取资讯中筛选"
                            value={newsSearch}
                            onChange={(e) => setNewsSearch(e.target.value)}
                          />
                        </div>
                      }
                    >
                      {newsError ? (
                        <div className="error-box">{newsError}</div>
                      ) : !news ? (
                        <div className="panel-body">
                          <Skeleton className="h-32" />
                        </div>
                      ) : news.items.filter((n) =>
                          `${n.content}${n.stock}${n.plate}`.includes(
                            newsSearch,
                          ),
                        ).length ? (
                        <div className="news-list">
                          {news.items
                            .filter((n) =>
                              `${n.content}${n.stock}${n.plate}`.includes(
                                newsSearch,
                              ),
                            )
                            .map((n, i) => (
                              <article key={i}>
                                <div className="news-time">
                                  <span>{n.date}</span>
                                  <small>{n.source}</small>
                                </div>
                                <div>
                                  <p>{n.content}</p>
                                  <div className="news-tags">
                                    {n.stock && <span>{n.stock}</span>}
                                    {n.plate && <span>{n.plate}</span>}
                                    <span>时间：{String(n.time)}</span>
                                  </div>
                                </div>
                              </article>
                            ))}
                        </div>
                      ) : (
                        <Empty
                          text={
                            source === 'akshare'
                              ? 'AKShare模式当前提供期货日线。查看历史资讯请切换公司数据模式。'
                              : '当前查询没有匹配资讯，可调整筛选条件或查询日期。'
                          }
                        />
                      )}
                    </Panel>
                    <Panel title="资讯查询范围">
                      <div className="panel-body summary-text">
                        当前读取第一页40条资讯，展示事件时间、来源、相关股票与板块。搜索框筛选已读取的内容。
                      </div>
                    </Panel>
                  </>
                )}

                {page === 4 && (
                  <>
                    <div className="report-toolbar">
                      <div>
                        <strong>{date} 市场观察报告</strong>
                        <p className="muted">
                          固定模板从当前观察池生成，数值与规则可复算。
                        </p>
                      </div>
                      <div className="toolbar">
                        <Button variant="outline" onClick={exportCSV}>
                          <Download size={15} />
                          导出观察表
                        </Button>
                        <Button
                          disabled={!report}
                          onClick={() =>
                            download(
                              `市场观察报告_${source}_${date}.md`,
                              report,
                            )
                          }
                        >
                          <Download size={15} />
                          导出报告
                        </Button>
                      </div>
                    </div>
                    {reportError ? (
                      <div className="error-box">{reportError}</div>
                    ) : report ? (
                      <article className="report-paper">
                        <div className="report-masthead">
                          <Activity size={22} />
                          <span>
                            新AI平台<span>市场数据研究</span>
                          </span>
                          <time>{date}</time>
                        </div>
                        <h2>市场观察报告</h2>
                        <p className="report-source">
                          {sourceLabel(source)} · {assets.length}个预设观察标的
                        </p>
                        <h3>观察结果</h3>
                        <Table>
                          <TableHeader>
                            <TableRow>
                              {[
                                '标的',
                                '数据日期',
                                '涨跌幅',
                                '量能',
                                '规则状态',
                              ].map((t) => (
                                <TableHead key={t}>{t}</TableHead>
                              ))}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {assets.map((a) => (
                              <TableRow key={a.id}>
                                <TableCell>{a.name}</TableCell>
                                <TableCell>{a.metrics.date}</TableCell>
                                <TableCell className={tone(a.metrics.change)}>
                                  {fmt(a.metrics.change)}%
                                </TableCell>
                                <TableCell>
                                  {fmt(a.metrics.volumeRatio)}×
                                </TableCell>
                                <TableCell>
                                  {a.metrics.signals.join('、') ||
                                    a.metrics.trend}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                        <h3>计算口径与依据</h3>
                        <p>
                          放量突破采用此前20条有效日线，不含观察日；成交量倍数阈值为{' '}
                          {threshold}。趋势向上采用收盘价 &gt; MA5 &gt;
                          MA20。日涨跌按昨收或前一有效收盘计算。
                        </p>
                        <p>
                          覆盖范围是预设观察池，非全市场扫描。股票和ETF序列未复权，期货连续序列可能存在换月影响；市场间日期和单位不能直接混用。缺失值显示为“—”，不视作零。
                        </p>
                        <h3>数据来源</h3>
                        {[...new Set(assets.map((a) => a.endpoint))].map(
                          (e) => (
                            <p className="report-endpoint" key={e}>
                              {e}
                            </p>
                          ),
                        )}
                        <p className="footnote">
                          完整导出报告包含各标的数据日期、有效记录数、计算规则和数据检查结果。
                        </p>
                      </article>
                    ) : (
                      <Skeleton className="h-96" />
                    )}
                  </>
                )}
              </>
            )
          )}
          <footer className="app-footer">
            <span>新AI平台 · 本地功能验证</span>
            <span>数据计算 → 规则识别 → 证据解释</span>
          </footer>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}

type Raw = Record<string, unknown>;
function Extras({ detail }: { detail: Detail }) {
  const { asset, extras } = detail,
    last = asset.bars.at(-1)!;
  const n = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
  const dated = (value: unknown) =>
    new Date(value as string | number).toLocaleDateString('en-CA', {
      timeZone: 'Asia/Shanghai',
    });
  if (asset.source === 'demo')
    return (
      <div className="panel-body muted">
        当前使用虚构演示日线。资金流、真实T型报价、期货分时持仓和价差不以模拟值补齐；切换公司数据查看。
      </div>
    );
  if (asset.source === 'akshare')
    return (
      <div className="panel-body">
        <div className="facts-inline">
          <span>
            最新日线持仓 <b>{fmt(last.openInterest, 0)}</b>
          </span>
          <span>
            日线持仓变化 <b>{fmt(asset.metrics.oiChange)}%</b>
          </span>
          <span>
            历史日线 <b>{asset.bars.length}条</b>
          </span>
        </div>
        <p className="footnote">
          价格、成交量和持仓来自同一份新浪日线序列。数据接口：{asset.endpoint}。
        </p>
      </div>
    );
  if (asset.market === 'ETF')
    return (
      <div className="panel-body">
        <div className="extra-grid">
          <Metric
            label="单位净值"
            value={fmt(last.nav, 4)}
            note={`净值日期 ${last.navDate || '缺失'}`}
          />
          <Metric
            label="接口溢价率"
            value={fmt(last.premium, 4)}
            note="原字段值，单位口径尚待确认"
          />
        </div>
        <p className="footnote">
          净值与行情日期需要一致才能比较。本页展示接口原字段，不据此推导申赎资金流。
        </p>
      </div>
    );
  if (asset.market === '贵金属' || asset.market === '外盘')
    return (
      <div className="panel-body muted">
        支持区间表现、波动与回撤对比。价格单位：{asset.unit}
        。不同市场收盘时点可能不同，图表按返回日期对齐。
        {asset.bars.some((b) => b.volume === null)
          ? '当前标的存在成交量缺失，放量规则不判定。'
          : ''}
      </div>
    );
  return (
    <div className="panel-body">
      {Object.entries(extras).map(([key, value]) => {
        if (value.error)
          return (
            <p className="data-warning" key={key}>
              {value.endpoint}：{value.error}
            </p>
          );
        if (key === 'options') {
          const rows = Array.isArray(value.data) ? (value.data as Raw[]) : [];
          return (
            <div key={key}>
              <div className="extra-heading">
                <h3>沪深300 2026年9月期权 T型报价</h3>
                <span className="subtle-tag">
                  {rows.length}档行权价 · 日线报价
                </span>
              </div>
              {rows.length ? (
                <div className="options-scroll">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {[
                          '认购成交量',
                          '认购持仓',
                          '认购收盘',
                          '行权价',
                          '认沽收盘',
                          '认沽持仓',
                          '认沽成交量',
                        ].map((k) => (
                          <TableHead key={k}>{k}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((r, i) => {
                        const c = (r.C as { dayInfo?: Raw })?.dayInfo || {},
                          p = (r.P as { dayInfo?: Raw })?.dayInfo || {};
                        return (
                          <TableRow key={i}>
                            <TableCell>{fmt(n(c.volume), 0)}</TableCell>
                            <TableCell>{fmt(n(c.openInterest), 0)}</TableCell>
                            <TableCell className="up">
                              {fmt(n(c.close))}
                            </TableCell>
                            <TableCell className="strike-cell">
                              {fmt(n(r.price), 0)}
                            </TableCell>
                            <TableCell className="down">
                              {fmt(n(p.close))}
                            </TableCell>
                            <TableCell>{fmt(n(p.openInterest), 0)}</TableCell>
                            <TableCell>{fmt(n(p.volume), 0)}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <Empty text="该日无T型报价" />
              )}
              <p className="footnote">
                数据来源 {value.endpoint}
                ；缺失报价显示“—”。未计算隐含波动率和Greeks。
              </p>
            </div>
          );
        }
        if (key === 'funds') {
          const rows = (Array.isArray(value.data) ? (value.data as Raw[]) : [])
            .filter((r) => dated(r.dealDate) <= asset.metrics.date)
            .sort((a, b) => Number(a.dealDate) - Number(b.dealDate));
          return (
            <div key={key}>
              <h3>资金流结构</h3>
              <p className="footnote">
                大单与超大单净流入，单位万元；只展示接口明确定义的净流入字段。
              </p>
              {rows.length ? (
                <div className="fund-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={rows.map((r) => ({
                        ...r,
                        date: dated(r.dealDate),
                      }))}
                    >
                      <CartesianGrid vertical={false} stroke="#e7edf4" />
                      <XAxis
                        dataKey="date"
                        tickFormatter={(v) => String(v).slice(5)}
                        tick={{ fontSize: 12 }}
                      />
                      <YAxis tick={{ fontSize: 12 }} width={65} />
                      <Tooltip formatter={(v: unknown) => fmt(Number(v))} />
                      <ReferenceLine y={0} stroke="#8997ad" />
                      <Bar
                        dataKey="largeAmount"
                        name="大单净流入（万元）"
                        fill="#4777dd"
                      />
                      <Bar
                        dataKey="superLargeAmount"
                        name="超大单净流入（万元）"
                        fill="#83aac7"
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <Empty text="当前区间没有资金数据" />
              )}
              <p className="footnote">数据来源 {value.endpoint}</p>
            </div>
          );
        }
        if (key === 'spread') {
          const groups =
            value.data && typeof value.data === 'object'
              ? Object.entries(value.data as Record<string, unknown>)
              : [];
          return (
            <div key={key}>
              {groups.map(([name, raw]) => {
                const rows = (Array.isArray(raw) ? (raw as Raw[]) : [])
                  .filter(
                    (r) =>
                      n(r.differ) !== null &&
                      dated(r.dealDate) <= asset.metrics.date,
                  )
                  .sort((a, b) => Number(a.dealDate) - Number(b.dealDate));
                const current = n(rows.at(-1)?.differ);
                const rank =
                  rows.length && current !== null
                    ? (rows.filter((r) => Number(r.differ) <= current).length /
                        rows.length) *
                      100
                    : null;
                return (
                  <div key={name}>
                    <div className="extra-heading">
                      <h3>{name}</h3>
                      <span>
                        最新差值{' '}
                        <strong className="numeric">{fmt(current)}</strong> ·
                        区间经验分位 {fmt(rank)}%
                      </span>
                    </div>
                    <p className="footnote">
                      最近30个自然日返回样本，分位为样本中不大于最新值的占比。
                    </p>
                  </div>
                );
              })}
              {!groups.length && <Empty text="未返回对应价差序列" />}
            </div>
          );
        }
        if (key === 'intraday') {
          const rows = (Array.isArray(value.data) ? (value.data as Raw[]) : [])
            .filter(
              (r) =>
                r.openInterest != null &&
                dated(r.dealDate) === asset.metrics.date,
            )
            .sort((a, b) => Number(a.dealDate) - Number(b.dealDate));
          const first = n(rows[0]?.openInterest),
            end = n(rows.at(-1)?.openInterest);
          return (
            <div className="intraday-section" key={key}>
              <h3>分时持仓观察</h3>
              <div className="facts-inline">
                <span>
                  首个有效值 <b>{fmt(first, 0)}</b>
                </span>
                <span>
                  末个有效值 <b>{fmt(end, 0)}</b>
                </span>
                <span>
                  当日首尾变化{' '}
                  <b>
                    {first && end !== null
                      ? fmt((end / first - 1) * 100) + '%'
                      : '—'}
                  </b>
                </span>
              </div>
              <p className="footnote">
                {rows.length}
                条有效持仓记录；变化基准为当日首个有效值。日线持仓字段缺失，当前日线规则仅使用量价数据。
              </p>
            </div>
          );
        }
        return null;
      })}
    </div>
  );
}
