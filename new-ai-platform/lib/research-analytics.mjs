import { analyze } from './market-engine.mjs';

const round = (n, d = 2) => (Number.isFinite(n) ? Number(n.toFixed(d)) : null);
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export const RISK_REFERENCE = {
  A股: [2, 15],
  板块: [1.5, 12],
  ETF: [1.5, 12],
  商品期货: [2.5, 20],
  股指期货: [1.8, 15],
  期权: [15, 50],
  外盘: [1.5, 12],
  贵金属: [2.5, 20],
};

export function assessRisk(asset) {
  const m = asset.metrics || analyze(asset.bars);
  const [volReference, drawdownReference] = RISK_REFERENCE[asset.market] || [
    2, 15,
  ];
  const complete =
    m.dailyVol !== null &&
    m.observations >= 21 &&
    m.priorLow !== null &&
    m.change !== null;
  const factors = [
    {
      name: '波动',
      value: round(m.dailyVol),
      reference: volReference,
      points:
        m.dailyVol === null
          ? null
          : round((40 * clamp(m.dailyVol / volReference, 0, 1.5)) / 1.5),
    },
    {
      name: '回撤',
      value: round(Math.abs(m.maxDrawdown)),
      reference: drawdownReference,
      points: round(
        (35 * clamp(Math.abs(m.maxDrawdown) / drawdownReference, 0, 1.5)) / 1.5,
      ),
    },
    {
      name: '区间跌破',
      value: m.priorLow === null ? null : m.signals.includes('跌破区间'),
      points:
        m.priorLow === null ? null : m.signals.includes('跌破区间') ? 15 : 0,
    },
    {
      name: '单日异动',
      value: round(m.change),
      points: m.change !== null && Math.abs(m.change) >= 3 ? 10 : 0,
    },
  ];
  const score = complete
    ? round(factors.reduce((s, f) => s + (f.points || 0), 0))
    : null;
  const opportunityFactors = [
    { name: '均线向上', points: m.trend === '趋势向上' ? 20 : 0 },
    { name: '趋势增强', points: m.trendStrengthening ? 25 : 0 },
    { name: '放量突破', points: m.signals.includes('放量突破') ? 25 : 0 },
    { name: '放量增仓', points: m.volumeInterestExpansion ? 20 : 0 },
    {
      name: '低波动且回撤受控',
      points:
        complete &&
        m.dailyVol < volReference &&
        Math.abs(m.maxDrawdown) < drawdownReference
          ? 10
          : 0,
    },
  ];
  return {
    version: 'risk-v1',
    score,
    level:
      score === null
        ? '待补数据'
        : score >= 65
          ? '高'
          : score >= 35
            ? '中'
            : '低',
    factors,
    opportunityScore: complete
      ? opportunityFactors.reduce((s, f) => s + f.points, 0)
      : null,
    opportunityFactors,
    reference: { dailyVol: volReference, drawdown: drawdownReference },
    invalidation: {
      ma5: round(m.ma5, 4),
      priorLow: round(m.priorLow, 4),
      volumeThreshold: m.threshold,
    },
  };
}

function interval(wins, n) {
  if (!n) return null;
  const p = wins / n,
    z = 1.96,
    d = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [round((center - half) * 100), round((center + half) * 100)];
}
const switched = (bars) =>
  bars.some(
    (b, i) =>
      i > 0 &&
      b.symbol &&
      bars[i - 1].symbol &&
      b.symbol !== bars[i - 1].symbol,
  );

/** Samples use only bars available at cutoff. Their five-bar outcome windows never overlap. */
export function continuationStudy(
  input,
  threshold = 1.5,
  cutoff = input.at(-1)?.date,
  horizon = 5,
  mode = 'signal',
) {
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > 10)
    throw Error('概率窗口需为1至10个交易观测日');
  const bars = input.filter((b) => b.date <= cutoff);
  const current = analyze(bars, threshold);
  const joint =
    mode !== 'trend' && current?.signals.includes('趋势增强且放量增仓');
  const direction = current?.trend;
  const event = joint ? '趋势增强且放量增仓' : direction;
  const result = {
    version: 'continuation-v1',
    horizon,
    event,
    direction,
    cutoff,
    historyStart: bars[0]?.date || null,
    historyEnd: bars.at(-1)?.date || null,
    observations: bars.length,
    definition: `信号出现后${horizon}条日线，每条均保持收盘、MA5、MA20的原方向排列；期末收益为正单独统计。`,
    count: 0,
    excludedRolls: 0,
    samples: [],
    status: '不适用',
    estimate: null,
    positiveEstimate: null,
    frequency: null,
    positiveFrequency: null,
    interval95: null,
    positiveInterval95: null,
    validation: null,
    note: '当前没有向上或向下趋势，不估计趋势持续概率。',
  };
  if (!['趋势向上', '趋势向下'].includes(direction)) return result;
  const metrics = bars.map((_, i) =>
    i >= 20 ? analyze(bars.slice(Math.max(0, i - 60), i + 1), threshold) : null,
  );
  let accepted = -horizon - 1;
  for (let i = 20; i + horizon < bars.length; i++) {
    if (i - accepted <= horizon) continue;
    const m = metrics[i];
    if (joint ? !m.signals.includes(event) : m.trend !== direction) continue;
    if (switched(bars.slice(i - 20, i + horizon + 1))) {
      result.excludedRolls++;
      continue;
    }
    const sustained = metrics
      .slice(i + 1, i + horizon + 1)
      .every((x) => x.trend === direction);
    const returnPercent = (bars[i + horizon].close / bars[i].close - 1) * 100;
    result.samples.push({
      date: bars[i].date,
      endDate: bars[i + horizon].date,
      sustained,
      positive: returnPercent > 0,
      returnPercent: round(returnPercent),
    });
    accepted = i;
  }
  result.count = result.samples.length;
  const summarize = (xs, key) => xs.filter((x) => x[key]).length;
  const n = result.count,
    wins = summarize(result.samples, 'sustained'),
    positives = summarize(result.samples, 'positive');
  result.frequency = n ? round((100 * wins) / n) : null;
  result.positiveFrequency = n ? round((100 * positives) / n) : null;
  result.interval95 = interval(wins, n);
  result.positiveInterval95 = interval(positives, n);
  const split = Math.floor(n * 0.7),
    train = result.samples.slice(0, split),
    test = result.samples.slice(split);
  if (train.length >= 20 && test.length >= 10) {
    const validation = (key) => {
      const p = summarize(train, key) / train.length;
      const brier =
        test.reduce((s, x) => s + (p - Number(x[key])) ** 2, 0) / test.length;
      return {
        trainingProbability: round(p * 100),
        observed: round((100 * summarize(test, key)) / test.length),
        brier: round(brier, 4),
        baselineBrier: 0.25,
        betterThanHalf: brier < 0.25,
      };
    };
    result.validation = {
      method: '按时间前70%训练、后30%留出；固定50%为对照',
      trainCount: train.length,
      testCount: test.length,
      trainEnd: train.at(-1).endDate,
      testStart: test[0].date,
      sustained: validation('sustained'),
      positive: validation('positive'),
    };
  }
  result.status = n >= 20 ? '历史条件估计' : '样本不足';
  result.estimate = n >= 20 ? result.frequency : null;
  result.positiveEstimate = n >= 20 ? result.positiveFrequency : null;
  result.note =
    n < 20
      ? `只有${n}个完整非重叠样本，至少20个才发布估计。`
      : result.validation
        ? '估计采用全部已知样本；留出验证单独展示，不预设优于对照。'
        : '已给出历史条件频率估计，训练或留出样本尚不足，未完成时间外验证。';
  if (joint)
    result.baseline = continuationStudy(
      input,
      threshold,
      cutoff,
      horizon,
      'trend',
    );
  return result;
}

/** Fill an episode's outcome only after five subsequent source bars exist. */
export function trackOutcomes(snapshot, cards, previous = []) {
  const episodes = structuredClone(previous);
  for (const episode of episodes) {
    if (episode.outcome) continue;
    const asset = snapshot.assets.find((a) => a.id === episode.id);
    if (!asset) continue;
    const start = asset.bars.findIndex((b) => b.date === episode.startDate);
    if (start < 0 || start + 5 >= asset.bars.length) continue;
    const window = asset.bars.slice(start, start + 6);
    if (switched(window)) {
      episode.outcome = { status: '合约切换，停止比较' };
      continue;
    }
    const end = window.at(-1);
    episode.outcome = {
      status: '完成5日跟踪',
      endDate: end.date,
      returnPercent: round((end.close / episode.startPrice - 1) * 100),
      maximumDecline: round(
        100 *
          (Math.min(...window.map((b) => b.close)) / episode.startPrice - 1),
      ),
    };
  }
  for (const card of cards) {
    if (
      !card.signals.length ||
      card.unassessed?.length ||
      card.assessment?.score === null
    )
      continue;
    if (
      episodes.some(
        (e) => e.id === card.id && (!e.outcome || e.startDate === card.date),
      )
    )
      continue;
    episodes.unshift({
      id: card.id,
      name: card.name,
      startDate: card.date,
      startPrice: card.close,
      signals: [...card.signals],
      riskAtStart: card.assessment?.level || null,
      outcome: null,
    });
  }
  return episodes.slice(0, 100);
}

export function simulatePath(bars, threshold, steps) {
  if (!Array.isArray(steps) || !steps.length || steps.length > 10)
    throw Error('情景需要1至10步');
  const series = bars.map((b) => ({ ...b }));
  if (series.length < 21) throw Error('至少21条历史日线才能推演');
  const path = [];
  for (const [i, step] of steps.entries()) {
    const { priceChange, volumeFactor, interestChange } = step;
    if (
      ![priceChange, volumeFactor, interestChange].every(Number.isFinite) ||
      Math.abs(priceChange) > 20 ||
      volumeFactor < 0 ||
      volumeFactor > 5 ||
      Math.abs(interestChange) > 20
    )
      throw Error('情景价格/持仓变化需在±20%，成交量倍数需在0至5');
    const prior = series.at(-1),
      close = prior.close * (1 + priceChange / 100);
    series.push({
      ...prior,
      date: `T+${i + 1}`,
      open: prior.close,
      high: Math.max(prior.close, close),
      low: Math.min(prior.close, close),
      close,
      preClose: prior.close,
      volume: prior.volume === null ? null : prior.volume * volumeFactor,
      openInterest:
        prior.openInterest === null
          ? null
          : prior.openInterest * (1 + interestChange / 100),
    });
    const metrics = analyze(series, threshold);
    path.push({
      step: i + 1,
      assumptions: { ...step },
      close: round(close, 4),
      ma5: round(metrics.ma5, 4),
      ma20: round(metrics.ma20, 4),
      volumeRatio: round(metrics.volumeRatio),
      oiChange: round(metrics.oiChange),
      trend: metrics.trend,
      signals: metrics.signals,
      metrics,
    });
  }
  return {
    basisDate: bars.at(-1).date,
    horizon: steps.length,
    assumed: true,
    probability: null,
    path,
    note: 'T+序号表示后续交易观测步；路径为输入假设。开盘取前收，高低取开收边界，每步重算均线、量能、持仓和风险；不写入真实行情。',
  };
}

export function scenarioPaths(asset, threshold = 1.5) {
  const m = asset.metrics || analyze(asset.bars, threshold);
  const magnitude = round(clamp(m.dailyVol ?? 1, 0.5, 3));
  const sign = m.trend === '趋势向下' ? -1 : 1;
  const configs = [
    ['趋势增强', sign * magnitude, 1.1, 1],
    ['区间整理', 0, 1, 0],
    ['方向反转', -sign * magnitude, 1.1, -1],
  ];
  return configs.map(([name, priceChange, volumeFactor, interestChange]) => {
    const result = simulatePath(
      asset.bars,
      threshold,
      Array.from({ length: 5 }, () => ({
        priceChange,
        volumeFactor,
        interestChange,
      })),
    );
    return {
      name,
      ...result,
      path: result.path.map((p) => ({
        ...p,
        risk: assessRisk({ ...asset, metrics: p.metrics }),
        metrics: undefined,
      })),
    };
  });
}

export function alertStates(cards, previous = {}, errors = [], date) {
  const ledger = structuredClone(previous),
    events = [];
  const publish = (card, state, reason) => {
    const old = ledger[card.id];
    if (!old || old.state !== state || old.signalKey !== card.signals.join('|'))
      events.push({
        id: card.id,
        name: card.name,
        date,
        previous: old?.state || '未观察',
        state,
        reason,
        risk: card.assessment?.level || null,
        evidence: card.signals,
      });
    ledger[card.id] = {
      state,
      signalKey: card.signals.join('|'),
      date,
      lastValid: {
        id: card.id,
        name: card.name,
        date: card.date,
        close: card.close,
        signals: card.signals,
        risk: card.assessment?.level,
      },
      lastSignalDate: card.signals.length ? date : old?.lastSignalDate || null,
    };
  };
  for (const card of cards) {
    const old = ledger[card.id];
    const incomplete =
      card.unassessed?.length || card.assessment?.level === '待补数据';
    const state = incomplete
      ? '待补数据'
      : card.assessment?.level === '高'
        ? '高风险'
        : card.signals.length
          ? '关注'
          : '平稳';
    const rank = { 平稳: 0, 关注: 1, 高风险: 2 };
    const reason = incomplete
      ? '部分条件无法判定'
      : !old
        ? '首次观察'
        : ['数据中断', '待补数据'].includes(old.state)
          ? '数据恢复'
          : rank[state] > rank[old.state]
            ? '预警升级'
            : rank[state] < rank[old.state]
              ? state === '平稳'
                ? '预警解除'
                : '预警降级'
              : '信号变化';
    publish(card, state, reason);
  }
  for (const error of errors) {
    const old = ledger[error.id];
    if (old?.state !== '数据中断')
      events.push({
        id: error.id,
        name: error.name,
        date,
        previous: old?.state || '未观察',
        state: '数据中断',
        reason: '等待数据恢复',
        evidence: [],
      });
    ledger[error.id] = { ...old, state: '数据中断', date };
  }
  return {
    ledger,
    events: events.filter(
      (e, i, all) =>
        all.findIndex((x) => x.id === e.id && x.reason === e.reason) === i,
    ),
  };
}
