import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { loadMarket } from './market-data.mjs';
import { companyGet, companyExtras, normalizeNews } from './company.mjs';
import { dateKey, finite } from '../lib/market-engine.mjs';
import { continuationStudy } from '../lib/research-analytics.mjs';

const categories = [
  ['政策', /政策|央行|降息|加息|监管|关税/],
  ['供需', /产量|库存|需求|供应|减产|增产|进出口/],
  ['业绩', /业绩|营收|利润|财报|分红/],
  ['资金', /资金|流入|流出|增持|减持/],
];
const aliases = {
  'MZL.DCE': ['豆粕', '大豆'],
  'IZL.DCE': ['铁矿石'],
  'RBZL.SHF': ['螺纹钢'],
  'CUZL.SHF': ['铜'],
  'ALZL.SHF': ['铝'],
  'ZNZL.SHF': ['锌'],
  'AUZL.SHF': ['黄金', '沪金'],
  'AGZL.SHF': ['白银', '沪银'],
};
export function associateEvents(items, assets) {
  return items.map((item) => {
    const text = [item.content, item.stock, item.plate, item.code].join(' ');
    const links = assets
      .filter(
        (a) =>
          item.date <= a.metrics.date &&
          [
            a.id,
            a.name.replace(/主连|（申万一级）/g, ''),
            ...(aliases[a.id] || []),
          ].some((word) => word && text.includes(word)),
      )
      .map((a) => ({ id: a.id, method: '代码、名称或品种词匹配' }));
    return {
      ...item,
      id: createHash('sha256')
        .update(item.time + item.content)
        .digest('hex')
        .slice(0, 16),
      category:
        categories.find(([, re]) => re.test(item.content))?.[0] || '市场动态',
      links,
    };
  });
}
export function normalizeFunds(data, cutoff) {
  const rows = (Array.isArray(data) ? data : [])
    .map((r) => ({
      date: dateKey(r.dealDate),
      main: finite(r.mainAmount),
      mainRatio: finite(r.mainAmountProportion),
      large: finite(r.largeAmount),
      superLarge: finite(r.superLargeAmount),
      amount: finite(r.amount),
    }))
    .filter((r) => r.date && r.date <= cutoff)
    .sort((a, b) => a.date.localeCompare(b.date));
  const unique = [...new Map(rows.map((r) => [r.date, r])).values()];
  const last = unique.at(-1);
  if (!last || last.main === null || !(last.amount > 0))
    return { status: '数据不足', date: last?.date || null };
  const recent = unique.slice(-5);
  return {
    status: '可用',
    ...last,
    fiveDayMain:
      recent.length === 5 &&
      recent.every((r) => r.main !== null && r.amount > 0)
        ? recent.reduce((s, r) => s + r.main, 0)
        : null,
    observations: recent.length,
    direction: last.main > 0 ? '净流入' : last.main < 0 ? '净流出' : '持平',
    unit: '接口原始金额单位',
  };
}
export async function collectResearchContext(snapshot, signal) {
  const cutoff = snapshot.date,
    errors = [];
  const start = new Date(cutoff + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() - 3);
  const startDate = start.toISOString().slice(0, 10);
  const news = [];
  let pages = 0,
    truncated = false;
  try {
    const seenPages = new Set();
    for (let page = 1; page <= 3 && !signal.aborted; page++) {
      const r = await companyGet('/djData/news/getNewsByStockOrPlateKeyWord', {
        startDate,
        endDate: cutoff,
        stockKeyWord: '',
        pageNum: page,
        pageSize: 40,
      });
      if (!Array.isArray(r.data)) throw Error('资讯响应不是记录数组');
      const key = JSON.stringify(r.data);
      if (seenPages.has(key)) {
        truncated = true;
        break;
      }
      seenPages.add(key);
      pages++;
      news.push(...r.data);
      if (r.data.length < 40) break;
      if (page === 3) truncated = true;
    }
  } catch (e) {
    errors.push({ kind: 'news', message: e.message });
  }
  const events = associateEvents(
    normalizeNews(news, startDate, cutoff),
    snapshot.assets,
  );
  const funds = {};
  for (const a of snapshot.assets.filter((a) =>
    ['A股', '板块'].includes(a.market),
  )) {
    if (signal.aborted) break;
    const extra = await companyExtras(a, a.metrics.date);
    funds[a.id] = {
      ...normalizeFunds(extra.funds?.data, a.metrics.date),
      endpoint: extra.funds?.endpoint,
      error: extra.funds?.error || null,
    };
  }
  return {
    events,
    funds,
    errors,
    coverage: {
      startDate,
      endDate: cutoff,
      pages,
      pageSize: 40,
      truncated,
      count: events.length,
    },
    fetchedAt: new Date().toISOString(),
  };
}

export async function enrichResearch(run, snapshot, signal, force = false) {
  const directory = '.cache/research-history';
  await mkdir(directory, { recursive: true });
  const file = `${directory}/${snapshot.date}.json`;
  let history;
  try {
    const saved = JSON.parse(await readFile(file, 'utf8'));
    if (!force && saved.version === 1 && Date.now() - saved.savedAt < 300000)
      history = saved.data;
  } catch {
    /* Fetch company history when a cached file is missing or invalid. */
  }
  if (!history) {
    history = await loadMarket(snapshot.date, false, 1096);
    if (!signal.aborted) {
      await writeFile(
        file + '.tmp',
        JSON.stringify({ version: 1, savedAt: Date.now(), data: history }),
      );
      await rename(file + '.tmp', file);
    }
  }
  if (signal.aborted) throw Error('研究已取消');
  for (const card of run.cards) {
    const asset = history.assets.find((a) => a.id === card.id);
    const currentBars = snapshot.assets.find((a) => a.id === card.id).bars;
    const aligned = asset
      ? [
          ...new Map(
            [...asset.bars, ...currentBars].map((b) => [b.date, b]),
          ).values(),
        ].sort((a, b) => a.date.localeCompare(b.date))
      : [];
    const probability = asset
      ? continuationStudy(aligned, snapshot.threshold, card.date)
      : {
          status: '数据不足',
          estimate: null,
          positiveEstimate: null,
          count: 0,
          note:
            history.errors.find((e) => e.id === card.id)?.message ||
            '公司历史读取失败',
        };
    card.probability = probability;
    const fact = run.facts.find((f) => f.id === card.id);
    fact.probability = probability;
  }
  run.historyErrors = history.errors;
  if (history.errors.length)
    run.enrichmentError = `${history.errors.length}个标的历史读取失败，下轮重试`;
}
