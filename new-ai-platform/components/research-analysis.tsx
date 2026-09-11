'use client';
import { useState } from 'react';
import { Button } from './ui/button';
import type { ResearchCard, PathScenario } from '@/lib/research-types';
const percent = (n?: number | null) =>
  n === null || n === undefined ? '待验证' : `${n}%`;

function PathTable({ scenario }: { scenario: PathScenario }) {
  return (
    <div className="research-path">
      <p>
        {scenario.name || '自定义情景'} · {scenario.horizon}步 · 基准{' '}
        {scenario.basisDate}
      </p>
      <p className="muted">
        每步假设：价格{scenario.path[0].assumptions.priceChange}%、成交量×
        {scenario.path[0].assumptions.volumeFactor}、持仓
        {scenario.path[0].assumptions.interestChange}%
      </p>
      <div className="research-table-scroll">
        <table>
          <thead>
            <tr>
              <th>交易步</th>
              <th>收盘</th>
              <th>MA5 / MA20</th>
              <th>量能 / 增仓</th>
              <th>状态与风险</th>
            </tr>
          </thead>
          <tbody>
            {scenario.path.map((p) => (
              <tr key={p.step}>
                <td>T+{p.step}</td>
                <td>{p.close}</td>
                <td>
                  {p.ma5} / {p.ma20}
                </td>
                <td>
                  {p.volumeRatio ?? '缺失'}倍 / {percent(p.oiChange)}
                </td>
                <td>
                  {p.trend} · {p.risk.level}
                  <br />
                  {p.signals.join('、')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">{scenario.note}</p>
    </div>
  );
}
export function ResearchAnalysis({
  card,
  date,
  threshold,
}: {
  card: ResearchCard;
  date: string;
  threshold: number;
}) {
  const [price, setPrice] = useState('1'),
    [volume, setVolume] = useState('1.1'),
    [interest, setInterest] = useState('1');
  const [custom, setCustom] = useState<PathScenario | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function simulate() {
    setBusy(true);
    setError('');
    setCustom(null);
    try {
      if (
        [price, volume, interest].some(
          (s) => !s.trim() || !Number.isFinite(Number(s)),
        )
      )
        throw Error('请填写完整的数值假设');
      const r = await fetch('/api/scenario/path', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: card.id,
          date,
          threshold,
          steps: Array.from({ length: 5 }, () => ({
            priceChange: Number(price),
            volumeFactor: Number(volume),
            interestChange: Number(interest),
          })),
        }),
      });
      const data = (await r.json()) as PathScenario & { error?: string };
      if (!r.ok) throw Error(data.error);
      setCustom(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const a = card.assessment,
    p = card.probability;
  return (
    <div className="research-analysis">
      {a && (
        <details>
          <summary>
            风险{a.level} · {a.score ?? '待补'}分 / 机会
            {a.opportunityScore ?? '待补'}分
          </summary>
          <p>风险与机会独立计算，参数按{card.market}设定。</p>
          <ul>
            {a.factors.map((f) => (
              <li key={f.name}>
                {f.name}：{String(f.value ?? '缺失')}
                {f.reference ? `（基准${f.reference}%）` : ''}，贡献
                {f.points ?? '缺失'}分
              </li>
            ))}
          </ul>
          <p>
            机会构成：
            {a.opportunityFactors
              .map((f) => `${f.name}${f.points}分`)
              .join('；')}
          </p>
          <p>
            滚动失效参考：MA5 {a.invalidation.ma5 ?? '缺失'}；前20日低点{' '}
            {a.invalidation.priorLow ?? '缺失'}；量能阈值{' '}
            {a.invalidation.volumeThreshold}倍。
          </p>
        </details>
      )}
      <details>
        <summary>5日持续概率 · {p ? percent(p.estimate) : '统计中'}</summary>
        {p ? (
          <>
            <p>
              条件：{p.event || p.status}；{p.definition}
            </p>
            <p>
              持续 {percent(p.estimate)} / 期末正收益{' '}
              {percent(p.positiveEstimate)}；样本 {p.count}
            </p>
            {p.interval95 && (
              <p>
                持续频率95%区间 {p.interval95.join('–')}%；正收益区间{' '}
                {p.positiveInterval95?.join('–')}%
              </p>
            )}
            <p>
              历史 {p.historyStart || '缺失'} 至 {p.historyEnd || '缺失'}，
              {p.observations ?? 0}条日线。
            </p>
            <p>{p.note}</p>
            {p.baseline && (
              <p>
                另列趋势基线（不附带量价持仓联合条件）：持续
                {percent(p.baseline.estimate)}，正收益
                {percent(p.baseline.positiveEstimate)}，{p.baseline.count}
                个样本。两组事件分别统计。
              </p>
            )}
            {p.validation && (
              <>
                <p>
                  按时间训练 {p.validation.trainCount} / 留出{' '}
                  {p.validation.testCount} 个样本，训练结束
                  {p.validation.trainEnd}，验证开始{p.validation.testStart}。
                </p>
                <p>
                  持续：Brier {p.validation.sustained.brier}，固定50%对照{' '}
                  {p.validation.sustained.baselineBrier}；
                  {p.validation.sustained.betterThanHalf ? '优于' : '未优于'}
                  对照。
                </p>
                <p>
                  正收益：Brier {p.validation.positive.brier}，固定50%对照{' '}
                  {p.validation.positive.baselineBrier}；
                  {p.validation.positive.betterThanHalf ? '优于' : '未优于'}
                  对照。
                </p>
              </>
            )}
          </>
        ) : (
          <p>等待公司历史数据计算。</p>
        )}
      </details>
      {card.funds && (
        <details>
          <summary>资金 · {card.funds.direction || card.funds.status}</summary>
          <p>
            {card.funds.date}；主力净流入占比{percent(card.funds.mainRatio)}
            ；近5日净额{card.funds.fiveDayMain ?? '缺失'}（接口原始单位）。
          </p>
          {card.funds.error && <p>{card.funds.error}</p>}
        </details>
      )}
      {!!card.events?.length && (
        <details>
          <summary>关联事件 · {card.events.length}条</summary>
          {card.events.map((e) => (
            <p key={e.id}>
              {e.time} · {e.category} · {e.source}
              <br />
              {e.content}
              <br />
              按代码、名称或品种词关联。
            </p>
          ))}
        </details>
      )}
      <details>
        <summary>未来5步情景推演</summary>
        {(card.scenarios || []).map((s) => (
          <details key={s.name}>
            <summary>{s.name}假设</summary>
            <PathTable scenario={s} />
          </details>
        ))}
        <div className="research-path-inputs">
          <label>
            每步价格变化 %
            <input
              type="number"
              min="-20"
              max="20"
              step="0.1"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </label>
          <label>
            每步成交量倍数
            <input
              type="number"
              min="0"
              max="5"
              step="0.1"
              value={volume}
              onChange={(e) => setVolume(e.target.value)}
            />
          </label>
          <label>
            每步持仓变化 %
            <input
              type="number"
              min="-20"
              max="20"
              step="0.1"
              value={interest}
              onChange={(e) => setInterest(e.target.value)}
            />
          </label>
          <Button disabled={busy} onClick={() => void simulate()}>
            {busy ? '计算中' : '计算自定义5步'}
          </Button>
        </div>
        {error && <p role="alert">{error}</p>}
        {custom && <PathTable scenario={custom} />}
      </details>
    </div>
  );
}
