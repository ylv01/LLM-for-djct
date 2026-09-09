export const MARKETS = [
  'A股',
  '板块',
  'ETF',
  '商品期货',
  '股指期货',
  '期权',
  '外盘',
  '贵金属',
];
export const DEFAULT_DATE = '2026-07-23';
export const sourceLabel = (source) =>
  ({
    company: '公司接口真实返回数据',
    akshare: 'AKShare · 新浪期货',
    demo: '虚构演示数据',
  })[source] || source;
export const WATCHLIST = [
  { id: '000001', name: '平安银行', market: 'A股', base: 12, unit: '元' },
  { id: '600519', name: '贵州茅台', market: 'A股', base: 1500, unit: '元' },
  {
    id: '801780.SL',
    name: '银行（申万一级）',
    market: '板块',
    base: 4100,
    unit: '点',
  },
  {
    id: '801050.SL',
    name: '有色金属（申万一级）',
    market: '板块',
    base: 7200,
    unit: '点',
  },
  { id: '510300', name: '沪深300ETF', market: 'ETF', base: 4.5, unit: '元' },
  { id: '510050', name: '上证50ETF', market: 'ETF', base: 2.8, unit: '元' },
  {
    id: 'CUZL.SHF',
    name: '沪铜主连',
    market: '商品期货',
    base: 78000,
    unit: '元/吨',
  },
  {
    id: 'RBZL.SHF',
    name: '螺纹钢主连',
    market: '商品期货',
    base: 3500,
    unit: '元/吨',
  },
  {
    id: 'IF00.CFE',
    name: '沪深300当月连续',
    market: '股指期货',
    base: 4300,
    unit: '点',
  },
  {
    id: 'IFZL.CFE',
    name: '沪深300主连',
    market: '股指期货',
    base: 4320,
    unit: '点',
  },
  {
    id: 'IO2609-C-4000.CFE',
    name: '沪深300 2609购4000',
    market: '期权',
    base: 200,
    unit: '点',
  },
  {
    id: 'IO2609-P-4000.CFE',
    name: '沪深300 2609沽4000',
    market: '期权',
    base: 120,
    unit: '点',
  },
  { id: 'SPX.GI', name: '标普500', market: '外盘', base: 5900, unit: '点' },
  { id: 'N225.GI', name: '日经225', market: '外盘', base: 39000, unit: '点' },
  {
    id: '@GC0W.CMX',
    name: '纽约金主连',
    market: '贵金属',
    base: 3200,
    unit: '美元/盎司',
  },
  {
    id: '@SI0W.CMX',
    name: '纽约银主连',
    market: '贵金属',
    base: 35,
    unit: '美元/盎司',
  },
];
export const finite = (value) =>
  value === null || value === undefined || value === ''
    ? null
    : Number.isFinite(Number(value))
      ? Number(value)
      : null;
export const mean = (xs) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
export function dateKey(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value))
    return value;
  // Company news uses Unix milliseconds encoded as a JSON string.
  const input =
    typeof value === 'string' && /^\d{13}$/.test(value.trim())
      ? Number(value)
      : value;
  const d = new Date(typeof input === 'number' ? input : String(input));
  if (!Number.isFinite(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}
export function validateDate(s) {
  if (
    typeof s !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
    new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) !== s
  )
    throw Error('日期格式无效');
  if (s < '2020-01-01' || s > dateKey(Date.now()))
    throw Error('日期需在2020年至今天之间');
  return s;
}
export function normalizeBars(raw, cutoff) {
  if (!Array.isArray(raw)) throw Error('行情响应不是记录数组');
  const map = new Map();
  let rejected = 0,
    duplicates = 0;
  for (const r of raw) {
    const date = dateKey(r.dealDate ?? r.tradeDate ?? r.date),
      close = finite(r.close);
    if (!date || close === null || close <= 0) {
      rejected++;
      continue;
    }
    if (date > cutoff) continue;
    if (map.has(date)) duplicates++;
    map.set(date, {
      date,
      open: finite(r.open),
      high: finite(r.high),
      low: finite(r.low),
      close,
      preClose: finite(r.preClose),
      volume: finite(r.volume),
      amount: finite(r.amount),
      openInterest: finite(r.openInterest),
      symbol: r.symbol ?? null,
      premium: finite(r.thsEtfPremiumRateFund),
      nav: finite(r.thsUnitNvFund),
      navDate: dateKey(r.thsNvDateFund),
    });
  }
  return {
    bars: [...map.values()].sort((a, b) => a.date.localeCompare(b.date)),
    rejected,
    duplicates,
  };
}
export function analyze(bars, threshold = 1.5) {
  if (!Number.isFinite(threshold) || threshold < 1 || threshold > 5)
    throw Error('成交量阈值需在1到5倍之间');
  if (!bars.length) return null;
  const last = bars.at(-1),
    previous = bars.at(-2),
    prior = bars.slice(-21, -1),
    recent = bars.slice(-60);
  const pclose = last.preClose > 0 ? last.preClose : previous?.close;
  const change = pclose > 0 ? (last.close / pclose - 1) * 100 : null;
  const full = prior.length === 20;
  const volumes = prior.map((b) => b.volume);
  const validVolumes = full && volumes.every((v) => v !== null && v >= 0);
  const avgVolume = validVolumes ? mean(volumes) : null;
  const volumeRatio =
    avgVolume > 0 && last.volume !== null && last.volume >= 0
      ? last.volume / avgVolume
      : null;
  const priorHigh =
    full && prior.every((b) => b.high !== null)
      ? Math.max(...prior.map((b) => b.high))
      : null;
  const priorLow =
    full && prior.every((b) => b.low !== null)
      ? Math.min(...prior.map((b) => b.low))
      : null;
  const ma5 =
    bars.length >= 5 ? mean(bars.slice(-5).map((b) => b.close)) : null;
  const ma20 =
    bars.length >= 20 ? mean(bars.slice(-20).map((b) => b.close)) : null;
  let peak = recent[0].close,
    maxDrawdown = 0;
  for (const b of recent) {
    peak = Math.max(peak, b.close);
    maxDrawdown = Math.min(maxDrawdown, (b.close / peak - 1) * 100);
  }
  const returns = recent
    .slice(1)
    .map((b, i) => Math.log(b.close / recent[i].close));
  const avg = mean(returns);
  const dailyVol =
    returns.length >= 20
      ? Math.sqrt(
          returns.reduce((s, v) => s + (v - avg) ** 2, 0) /
            (returns.length - 1),
        ) * 100
      : null;
  const signals = [];
  if (
    priorHigh !== null &&
    last.close > priorHigh &&
    volumeRatio !== null &&
    volumeRatio >= threshold
  )
    signals.push('放量突破');
  if (priorLow !== null && last.close < priorLow) signals.push('跌破区间');
  if (
    volumeRatio !== null &&
    volumeRatio >= threshold &&
    !signals.includes('放量突破')
  )
    signals.push('成交放量');
  if (change !== null && Math.abs(change) >= 3) signals.push('价格异动');
  const trend =
    ma5 === null || ma20 === null
      ? '数据不足'
      : last.close > ma5 && ma5 > ma20
        ? '趋势向上'
        : last.close < ma5 && ma5 < ma20
          ? '趋势向下'
          : '区间整理';
  const oiChange =
    last.openInterest !== null && previous?.openInterest > 0
      ? (last.openInterest / previous.openInterest - 1) * 100
      : null;
  const previousMa5 = full
    ? mean(bars.slice(-6, -1).map((b) => b.close))
    : null;
  const previousMa20 = full ? mean(prior.map((b) => b.close)) : null;
  const trendGap = ma20 > 0 ? (ma5 / ma20 - 1) * 100 : null;
  const previousGap =
    previousMa20 > 0 ? (previousMa5 / previousMa20 - 1) * 100 : null;
  const trendStrengthening =
    trend === '趋势向上' &&
    previousGap !== null &&
    ma20 > previousMa20 &&
    trendGap > previousGap;
  if (trendStrengthening) signals.push('趋势增强');
  const volumeInterestExpansion =
    volumeRatio !== null &&
    volumeRatio >= threshold &&
    oiChange !== null &&
    oiChange > 0;
  if (volumeInterestExpansion) signals.push('放量增仓');
  if (trendStrengthening && volumeInterestExpansion)
    signals.push('趋势增强且放量增仓');
  const warnings = [];
  if (!full) warnings.push('不足21条日线，无法计算完整20日规则');
  if (full && !validVolumes)
    warnings.push('成交量历史字段缺失，放量规则不判定');
  if (last.volume === null) warnings.push('当前成交量缺失，放量规则不判定');
  if (
    bars.some(
      (b, i) =>
        i > 0 &&
        b.symbol &&
        bars[i - 1].symbol &&
        b.symbol !== bars[i - 1].symbol,
    )
  )
    warnings.push('区间内存在合约切换，收益与突破仅反映连续序列');
  return {
    date: last.date,
    close: last.close,
    change,
    volumeRatio,
    avgVolume,
    priorHigh,
    priorLow,
    ma5,
    ma20,
    maxDrawdown,
    dailyVol,
    oiChange,
    trendGap,
    trendStrengthening,
    volumeInterestExpansion,
    trend,
    signals,
    warnings,
    observations: bars.length,
    periodReturn: (recent.at(-1).close / recent[0].close - 1) * 100,
    periodStart: recent[0].date,
    periodBars: recent.length,
    threshold,
  };
}
export function historicalSignals(bars, threshold = 1.5) {
  const samples = [];
  let lastAccepted = -6;
  for (let i = 20; i + 5 < bars.length; i++) {
    if (i - lastAccepted <= 5) continue;
    const a = analyze(bars.slice(0, i + 1), threshold);
    if (a?.signals.includes('放量突破')) {
      samples.push({
        date: bars[i].date,
        endDate: bars[i + 5].date,
        return5: (bars[i + 5].close / bars[i].close - 1) * 100,
      });
      lastAccepted = i;
    }
  }
  return {
    samples,
    count: samples.length,
    positiveCount: samples.filter((x) => x.return5 > 0).length,
    average: mean(samples.map((x) => x.return5)),
    note: '统计截至回放日期、后续5条日线已完整的非重叠样本。',
  };
}
export function scenario(metrics, priceChange, volumeFactor) {
  if (
    !metrics ||
    !Number.isFinite(priceChange) ||
    Math.abs(priceChange) > 20 ||
    !Number.isFinite(volumeFactor) ||
    volumeFactor < 0 ||
    volumeFactor > 5
  )
    throw Error('情景参数超出范围');
  const close = metrics.close * (1 + priceChange / 100),
    ratio =
      metrics.volumeRatio === null ? null : metrics.volumeRatio * volumeFactor;
  return {
    close,
    volumeRatio: ratio,
    breakout:
      metrics.priorHigh !== null &&
      close > metrics.priorHigh &&
      ratio !== null &&
      ratio >= metrics.threshold,
    note: '替换当前观察日价格和成交量，保持此前20日窗口固定，重新计算触发条件。',
  };
}
export function generateDemo(cutoff = DEFAULT_DATE) {
  const end = new Date(DEFAULT_DATE + 'T00:00:00Z');
  const days = [];
  for (let i = 240; i >= 0; i--) {
    const d = new Date(end);
    d.setUTCDate(d.getUTCDate() - i);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6)
      days.push(d.toISOString().slice(0, 10));
  }
  return WATCHLIST.map((asset, index) => {
    let seed = index + 101,
      close = asset.base;
    const rand = () => {
      seed = (1664525 * seed + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const raw = days.map((date, i) => {
      const old = close;
      const jump =
        i % 33 === (index % 7) + 26 ||
        (i === days.length - 1 && index % 4 === 0);
      close *= 1 + (rand() - 0.48) * 0.025 + (jump ? 0.045 : 0);
      return {
        date,
        open: old,
        high: Math.max(old, close) * 1.003,
        low: Math.min(old, close) * 0.997,
        close,
        preClose: old,
        volume: Math.round(
          (10000 + index * 1100) * (jump ? 2.4 : 0.8 + rand() * 0.4),
        ),
        amount: null,
        openInterest:
          asset.market === '期权' ? Math.round(6000 + rand() * 2000) : null,
        premium: asset.market === 'ETF' ? (rand() - 0.5) * 0.2 : null,
      };
    });
    return {
      ...asset,
      name: asset.name + ' · 演示',
      source: 'demo',
      endpoint: '固定种子生成的虚构日线',
      ...normalizeBars(raw, cutoff),
    };
  });
}
export function factsFor(asset, threshold = 1.5) {
  const m = analyze(asset.bars, threshold);
  if (!m) return null;
  return {
    name: asset.name,
    code: asset.id,
    market: asset.market,
    source: sourceLabel(asset.source),
    asOf: m.date,
    unit: asset.unit,
    close: m.close,
    dayChangePercent: m.change,
    volumeRatio: m.volumeRatio,
    prior20High: m.priorHigh,
    prior20Low: m.priorLow,
    volumeThreshold: threshold,
    priceChangeThresholdPercent: 3,
    trend: m.trend,
    oiChange: m.oiChange,
    trendStrengthening: m.trendStrengthening,
    signals: m.signals,
    missing:
      ['商品期货', '股指期货', '期权'].includes(asset.market) &&
      asset.bars.at(-1).openInterest === null
        ? ['当前日线未提供持仓量']
        : [],
    warnings: [...m.warnings, ...(asset.notes || [])],
    scope: '基于日线量价指标和当前触发规则生成分析摘要',
  };
}
export function evidenceStatements(f) {
  const n = (v, d = 2) => (v === null ? '缺失' : Number(v).toFixed(d));
  return {
    overview: `${f.name}，数据截至${f.asOf}，收盘${n(f.close)}${f.unit}；来源为${f.source}。`,
    price: `单日变化${n(f.dayChangePercent)}%。价格异动规则的阈值是涨跌幅绝对值达到${f.priceChangeThresholdPercent}%。`,
    volume:
      f.volumeRatio === null
        ? '成交量字段或完整历史均量缺失，未作放量判定。'
        : `成交量相对此前20条日线均量为${n(f.volumeRatio)}倍，放量阈值是${f.volumeThreshold}倍；${f.volumeRatio >= f.volumeThreshold ? '达到' : '未达到'}该量能条件。`,
    trend: `当前规则状态为“${f.trend}”；趋势向上的定义是收盘价高于MA5且MA5高于MA20，趋势向下反向判断。`,
    interest:
      f.oiChange === null
        ? ''
        : `日线持仓相对上一条日线变化${n(f.oiChange)}%。放量增仓要求成交量倍数达到${f.volumeThreshold}倍且持仓变化为正。`,
    strength: `趋势增强条件${f.trendStrengthening ? '已达到' : '未达到'}：均线向上排列，MA20上升，MA5相对MA20的偏离较上一条日线扩大。`,
    signal: `已触发：${f.signals.join('、') || '无异常规则'}。放量突破还要求收盘高于此前20条日线最高价${n(f.prior20High)}${f.unit}，历史窗口不含观察日。`,
    limits: [...f.missing, ...f.warnings].length
      ? `数据检查：${[...f.missing, ...f.warnings].join('；')}。`
      : '',
  };
}
export function composeEvidence(statements, ids) {
  if (
    !Array.isArray(ids) ||
    ids.length < 1 ||
    ids.length > 6 ||
    ids.some((id) => typeof id !== 'string' || !Object.hasOwn(statements, id))
  )
    throw Error('模型选择了无效的证据');
  const selected = [...new Set(['overview', ...ids, 'limits'])].filter(
    (id) => statements[id],
  );
  return {
    text: selected.map((id) => statements[id]).join('\n\n'),
    evidenceIds: selected,
  };
}
export function reportMarkdown(assets, asOf, threshold = 1.5, source = 'demo') {
  const f = (n) => (n === null ? '缺失' : n.toFixed(2));
  const rows = assets
    .map((a) => ({ a, m: analyze(a.bars, threshold) }))
    .filter((x) => x.m);
  return [
    '# 新AI平台市场观察报告',
    '',
    `数据模式：${sourceLabel(source)}`,
    `回放截止日期：${asOf}`,
    `观察范围：${rows.length}个预设标的，非全市场扫描。`,
    '',
    '## 观察结果',
    '',
    '| 标的 | 数据日期 | 单日涨跌 | 成交量倍数 | 状态 |',
    '| --- | --- | --- | --- | --- |',
    ...rows.map(
      ({ a, m }) =>
        `| ${a.name} | ${m.date} | ${f(m.change)}% | ${f(m.volumeRatio)} | ${m.signals.join('、') || m.trend} |`,
    ),
    '',
    '## 规则和数据边界',
    '',
    `放量突破：收盘价高于此前20条有效日线最高价，且当日成交量/此前20条日线均量 ≥ ${threshold}。历史窗口不包含观察日。`,
    '趋势向上：收盘价 > MA5 > MA20；趋势向下反向判断。价格异动：单日收盘变化绝对值 ≥ 3%。',
    '趋势增强：向上排列、MA20上升且MA5/MA20偏离扩大。放量增仓：量能达到阈值且日线持仓增长；两者同时成立产生联合信号。',
    '成交量倍数由同一标的同一接口计算，不跨市场比较绝对成交量。股票和ETF收益未复权；期货连续序列可能包含换月跳变。',
    '真实数据取接口返回的最后一个不晚于截止日期的观测值，缺失字段不补零；部分市场数据日期可能不同。',
    '历史回放统计同条件信号后5条日线的收益；情景分析替换当前价格和成交量，保持历史窗口固定。',
    '',
    '## 数据来源',
    '',
    ...rows.map(
      ({ a, m }) =>
        `- ${a.name}：${a.endpoint}；${m.observations}条有效日线；数据截至${m.date}。${m.warnings.join('；')}`,
    ),
    '',
  ].join('\n');
}
