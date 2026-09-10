'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Download,
  Pause,
  Play,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type {
  ResearchRun,
  ResearchState,
  ResearchAIStatus,
} from '@/lib/research-types';
import { ResearchAnalysis } from './research-analysis';

const aiLabel: Record<ResearchAIStatus, string> = {
  pending: '等待AI归纳',
  running: 'AI正在归纳',
  complete: 'AI归纳完成',
  fallback: '规则结果已保留',
};
const dateTime = (value?: string | null) =>
  value
    ? new Date(value).toLocaleString('zh-CN', { hour12: false })
    : '等待首次扫描';
const time = (value?: string | null) =>
  value ? new Date(value).toLocaleTimeString('zh-CN', { hour12: false }) : '—';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) throw Error(data.error || '研究服务暂不可用');
  return data;
}

export function ResearchFeed({
  date,
  threshold,
  refresh,
  followLatest,
  onSelect,
}: {
  date: string;
  threshold: number;
  refresh: number;
  followLatest: boolean;
  onSelect: (id: string) => void;
}) {
  const [state, setState] = useState<ResearchState | null>(null);
  const [error, setError] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [historyId, setHistoryId] = useState('');
  const [historical, setHistorical] = useState<ResearchRun | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [ranking, setRanking] = useState('signal');
  const epoch = useRef(0);
  const lastRefresh = useRef(refresh);
  const previousScope = useRef(`${date}|${threshold}|${followLatest}`);
  const params = new URLSearchParams({
    date,
    threshold: String(threshold),
  }).toString();

  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    epoch.current++;
    const force = lastRefresh.current !== refresh;
    const scope = `${date}|${threshold}|${followLatest}`;
    const scopeChanged = previousScope.current !== scope;
    previousScope.current = scope;
    lastRefresh.current = refresh;
    const poll = async () => {
      try {
        const next = await request<ResearchState>('/api/research?' + params, {
          signal: abort.signal,
        });
        if (!abort.signal.aborted) {
          setState(next);
          setError('');
        }
      } catch (e) {
        if (!abort.signal.aborted) setError((e as Error).message);
      } finally {
        if (!abort.signal.aborted) timer = setTimeout(poll, 4000);
      }
    };
    void (async () => {
      setState(null);
      setHistoryId('');
      setHistorical(null);
      setShowAll(false);
      setError('');
      setActionBusy(false);
      if (!scopeChanged && !force) {
        void poll();
        return;
      }
      try {
        const next = await request<ResearchState>('/api/research', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: abort.signal,
          body: JSON.stringify({
            date,
            threshold,
            action: force ? 'refresh' : 'watch',
            followLatest,
          }),
        });
        if (!abort.signal.aborted) setState(next);
      } catch (e) {
        if (!abort.signal.aborted) setError((e as Error).message);
      }
      if (!abort.signal.aborted) void poll();
    })();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [date, threshold, params, refresh, followLatest]);

  useEffect(() => {
    if (!historyId) return;
    const abort = new AbortController();
    setHistorical(null);
    void request<ResearchState>(
      '/api/research?' + params + '&id=' + encodeURIComponent(historyId),
      { signal: abort.signal },
    )
      .then((data) => {
        if (!abort.signal.aborted) setHistorical(data.latest);
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, [historyId, params]);

  async function action(action: 'refresh' | 'pause' | 'resume') {
    const version = epoch.current;
    setActionBusy(true);
    setError('');
    try {
      const next = await request<ResearchState>('/api/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, threshold, action, followLatest }),
      });
      if (version === epoch.current) {
        setState(next);
        setHistoryId('');
      }
    } catch (e) {
      if (version === epoch.current) setError((e as Error).message);
    } finally {
      if (version === epoch.current) setActionBusy(false);
    }
  }
  async function exportReport() {
    const version = epoch.current;
    setActionBusy(true);
    setError('');
    try {
      const data = await request<{ markdown: string }>(
        '/api/research/report?' +
          params +
          (run ? '&id=' + encodeURIComponent(run.id) : ''),
      );
      if (version !== epoch.current) return;
      const url = URL.createObjectURL(
        new Blob(['\ufeff', data.markdown], {
          type: 'text/markdown;charset=utf-8',
        }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = `自动研究_${date}_${run?.id.slice(0, 8)}.md`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      if (version === epoch.current) setError((e as Error).message);
    } finally {
      if (version === epoch.current) setActionBusy(false);
    }
  }

  const candidate = historyId ? historical : state?.latest;
  const run =
    candidate?.date === date && candidate.threshold === threshold
      ? candidate
      : null;
  const working = Boolean(state?.job || state?.queued);
  const orderedCards = [...(run?.cards || [])].sort((a, b) =>
    ranking === 'risk'
      ? (b.assessment?.score ?? -1) - (a.assessment?.score ?? -1)
      : ranking === 'opportunity'
        ? (b.assessment?.opportunityScore ?? -1) -
          (a.assessment?.opportunityScore ?? -1)
        : 0,
  );
  const visibleCards = showAll ? orderedCards : orderedCards.slice(0, 6);
  return (
    <section className="research-feed panel" aria-label="自动市场研究">
      <div className="panel-heading research-heading">
        <div>
          <p className="research-eyebrow">
            <Sparkles size={15} /> 自动市场研究
          </p>
          <h2>市场正在发生什么</h2>
          <p className="muted">扫描观察池，记录变化，自动归纳共性与分歧。</p>
        </div>
        <div className="toolbar research-controls">
          <Button
            variant="outline"
            disabled={actionBusy || !state}
            onClick={() =>
              void action(state?.config.enabled ? 'pause' : 'resume')
            }
          >
            {state?.config.enabled ? <Pause size={14} /> : <Play size={14} />}
            {state?.config.enabled ? '暂停自动扫描' : '开启自动扫描'}
          </Button>
          <Button
            variant="outline"
            disabled={actionBusy || working}
            onClick={() => void action('refresh')}
          >
            <RefreshCw size={14} className={working ? 'spin' : ''} />
            重新研究
          </Button>
          <Button
            variant="outline"
            disabled={actionBusy || !run}
            onClick={() => void exportReport()}
          >
            <Download size={14} />
            导出研究
          </Button>
          {state && !state.active && (
            <Button disabled={actionBusy} onClick={() => void action('resume')}>
              监控当前范围
            </Button>
          )}
        </div>
      </div>
      <div className="research-status" role="status" aria-live="polite">
        <span className={`research-dot ${working ? 'working' : ''}`} />
        <strong>
          {state?.job?.phase === 'scanning'
            ? '正在扫描行情'
            : state?.job?.phase === 'enriching'
              ? '卡片已生成，正在计算历史概率'
              : state?.job?.phase === 'summarizing'
                ? '规则卡片已生成，AI正在归纳'
                : state?.queued
                  ? '等待当前任务结束后扫描'
                  : !state
                    ? '正在连接研究服务'
                    : !state.active
                      ? '当前显示历史范围'
                      : state.config.enabled
                        ? '自动扫描已开启'
                        : '自动扫描已暂停'}
        </strong>
        <span>
          截止 {date} · 量能阈值 {threshold} 倍
        </span>
        <span>
          <Clock size={13} />
          最近检查 {time(state?.lastCheck?.at)}
        </span>
        {state?.nextRunAt && <span>下次 {time(state.nextRunAt)}</span>}
        {state?.lastCheck?.unchanged && !working && (
          <span>数据未变，沿用本轮结论</span>
        )}
      </div>
      {(error || state?.lastCheck?.error || state?.storageError) && (
        <div className="error-box" role="alert">
          {error || state?.lastCheck?.error || state?.storageError}
        </div>
      )}
      {state && state.history.length > 0 && (
        <div className="research-history">
          <label htmlFor="research-history-select">研究记录</label>
          <select
            id="research-history-select"
            value={historyId}
            onChange={(event) => setHistoryId(event.target.value)}
          >
            <option value="">最新结果</option>
            {state.history
              .filter((r) => r.id !== state.latest?.id)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {dateTime(r.createdAt)} · {r.signalCount}个信号标的 ·{' '}
                  {r.changeCount}个状态变化 · {aiLabel[r.status]}
                </option>
              ))}
          </select>
          {run && (
            <span className="muted">生成于 {dateTime(run.createdAt)}</span>
          )}
        </div>
      )}
      {!run ? (
        <div className="research-empty">
          <Sparkles size={26} />
          <p>
            {historyId
              ? '正在读取研究记录…'
              : state?.config.enabled === false
                ? '开启自动扫描，或点击重新研究，生成当前日期的研究卡片。'
                : '后台正在准备本轮研究。行情计算完成后先展示卡片，AI归纳随后更新。'}
          </p>
        </div>
      ) : (
        <>
          <div className="research-summary">
            <p>{run.summary}</p>
            <div className="research-market-grid">
              {run.groups.map((g) => (
                <div key={`${g.market}|${g.date}`}>
                  <strong>{g.market}</strong>
                  <small>
                    {g.date} · {g.count}个标的
                  </small>
                  <span>
                    向上 {g.up} · 向下 {g.down} · 整理 {g.range}
                    {g.insufficient ? ` · 数据不足 ${g.insufficient}` : ''}
                  </span>
                </div>
              ))}
            </div>
            {run.errors.length > 0 && (
              <p className="muted">
                本轮未取得：{run.errors.map((e) => e.name).join('、')}
              </p>
            )}
          </div>
          <div className="research-ai">
            <div className="research-section-title">
              <Sparkles size={16} />
              <h3>AI市场归纳</h3>
              <span className={`research-ai-label ${run.ai.status}`}>
                {aiLabel[run.ai.status]}
              </span>
              {run.ai.status === 'complete' && run.ai.elapsedMs !== null && (
                <small>{(run.ai.elapsedMs / 1000).toFixed(1)}秒</small>
              )}
            </div>
            {run.ai.status === 'complete' ? (
              <>
                <p className="research-ai-summary">{run.ai.summary}</p>
                <div className="research-observations">
                  {run.ai.observations.map((o, index) => (
                    <article key={index}>
                      <h4>{o.title}</h4>
                      <p>{o.text}</p>
                      <div className="research-citations">
                        {o.evidenceIds.map((id) => {
                          const fact = run.facts.find((f) => f.id === id);
                          return (
                            <button
                              type="button"
                              key={id}
                              onClick={() => {
                                setShowAll(true);
                                setTimeout(
                                  () =>
                                    document
                                      .getElementById(`research-card-${id}`)
                                      ?.scrollIntoView({
                                        behavior: 'smooth',
                                        block: 'center',
                                      }),
                                  0,
                                );
                              }}
                            >
                              {fact?.name || id} · {fact?.date}
                            </button>
                          );
                        })}
                      </div>
                    </article>
                  ))}
                </div>
              </>
            ) : (
              <p className="muted">
                {run.ai.error ||
                  '正在基于本轮指标和信号归纳，下面的规则卡片已可查看。'}
              </p>
            )}
          </div>
          <div className="research-section-title research-cards-title">
            <h3>研究卡片</h3>
            <select
              aria-label="研究卡片排序"
              value={ranking}
              onChange={(e) => setRanking(e.target.value)}
            >
              <option value="signal">信号优先</option>
              <option value="opportunity">多头机会分</option>
              <option value="risk">风险从高到低</option>
            </select>
            <span className="muted">
              联合信号 → 区间跌破 → 放量突破 → 其他状态
            </span>
          </div>
          <div className="research-cards">
            {visibleCards.map((card) => (
              <article
                id={`research-card-${card.id}`}
                key={card.id}
                className={`research-card priority-${card.priority}`}
              >
                <div className="research-card-heading">
                  <span>
                    {card.market} · {card.date}
                  </span>
                  <span className="research-change">{card.changeLabel}</span>
                </div>
                <h4>
                  <button type="button" onClick={() => onSelect(card.id)}>
                    {card.name}
                    <ArrowRight size={15} />
                  </button>
                </h4>
                <p className="research-headline">{card.headline}</p>
                <ul className="research-evidence">
                  {card.evidence.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
                {(card.added.length > 0 ||
                  card.removed.length > 0 ||
                  Boolean(card.unassessed?.length) ||
                  (card.previousTrend &&
                    card.previousTrend !== card.trend)) && (
                  <div className="research-delta">
                    {card.previousTrend &&
                      card.previousTrend !== card.trend && (
                        <p>
                          {card.previousTrend} → {card.trend}
                        </p>
                      )}
                    {card.added.length > 0 && (
                      <p>新增：{card.added.join('、')}</p>
                    )}
                    {card.removed.length > 0 && (
                      <p>解除：{card.removed.join('、')}</p>
                    )}
                    {!!card.unassessed?.length && (
                      <p>待补数据：{card.unassessed.join('、')}</p>
                    )}
                  </div>
                )}
                <details>
                  <summary>风险与后续跟踪</summary>
                  <ul>
                    {card.risks.map((text, i) => (
                      <li key={`risk-${i}`}>{text}</li>
                    ))}
                  </ul>
                  <p className="research-mini-title">后续跟踪</p>
                  <ul>
                    {card.followUp.map((text, i) => (
                      <li key={`follow-${i}`}>{text}</li>
                    ))}
                  </ul>
                </details>
                <ResearchAnalysis
                  key={`${run.id}-${card.id}`}
                  card={card}
                  date={date}
                  threshold={threshold}
                />
                {card.missing.length > 0 && (
                  <details className="research-data-notes">
                    <summary>数据检查 · {card.missing.length}项</summary>
                    <ul>
                      {card.missing.map((text, i) => (
                        <li key={i}>{text}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </article>
            ))}
          </div>
          {run.cards.length > 6 && (
            <div className="research-more">
              <Button variant="ghost" onClick={() => setShowAll(!showAll)}>
                {showAll ? '收起卡片' : `查看全部 ${run.cards.length} 张卡片`}
              </Button>
            </div>
          )}
          <details className="research-changes">
            <summary>本轮状态变化 · {run.changes.length}个标的</summary>
            {run.changes.length ? (
              run.changes.map((c) => (
                <p key={c.id}>
                  <strong>{c.name}</strong>：{c.previousTrend} → {c.trend}
                  {c.added.length > 0 && `；新增 ${c.added.join('、')}`}
                  {c.removed.length > 0 && `；解除 ${c.removed.join('、')}`}
                  {!!c.unassessed?.length &&
                    `；待补数据 ${c.unassessed.join('、')}`}
                </p>
              ))
            ) : (
              <p>
                {run.previousId
                  ? '相较上次研究，信号和趋势状态保持不变。'
                  : '首轮记录，下一轮出现状态变化时在此更新。'}
              </p>
            )}
          </details>
          <details className="research-changes" open>
            <summary>预警变化 · {run.alerts?.length || 0}项</summary>
            {(run.alerts || []).map((a, i) => (
              <p key={`${a.id}-${i}`}>
                <strong>{a.name}</strong>：{a.previous} → {a.state} · {a.reason}
              </p>
            ))}
            {!run.alerts?.length && <p>本轮没有预警等级或信号变化。</p>}
          </details>
          <details className="research-changes">
            <summary>
              事件监控 · {run.context?.events.length || 0}条 · 新增
              {run.context?.newEventIds?.length || 0}条
            </summary>
            {run.context?.coverage && (
              <p>
                {run.context.coverage.startDate} 至{' '}
                {run.context.coverage.endDate}，读取{run.context.coverage.pages}
                页。
                {run.context.coverage.truncated
                  ? '已到分页上限或重复页，覆盖尚不完整。'
                  : ''}
              </p>
            )}
            {run.context?.errors.map((e, i) => (
              <p key={i}>{e.message}</p>
            ))}
            {run.context?.events.map((e) => (
              <p key={e.id}>
                <strong>{e.category}</strong> · {e.time} · {e.source}
                <br />
                {e.content}
                <br />
                关联：
                {e.links
                  .map((l) => run.facts.find((f) => f.id === l.id)?.name)
                  .join('、') || '未匹配观察池'}
              </p>
            ))}
          </details>
          <details className="research-changes">
            <summary>信号后续表现 · {run.tracking?.length || 0}条</summary>
            {run.tracking?.map((t) => (
              <p key={`${t.id}-${t.startDate}`}>
                {t.name} · 触发{t.startDate} · 起始风险{t.riskAtStart || '待补'}
                ：
                {t.outcome
                  ? `${t.outcome.status}，${t.outcome.endDate || ''}，5日收益${t.outcome.returnPercent ?? '缺失'}%`
                  : '等待5条后续日线'}
              </p>
            ))}
          </details>
          {run.enrichmentError && (
            <p className="error-box">历史统计未完成：{run.enrichmentError}</p>
          )}
        </>
      )}
    </section>
  );
}
