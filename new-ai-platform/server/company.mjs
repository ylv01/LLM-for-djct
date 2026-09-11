import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { WATCHLIST, normalizeBars, dateKey } from '../lib/market-engine.mjs';
const BASE = process.env.DJDATA_BASE_URL || 'https://dz.szdjct.com';
let token = process.env.DJDATA_ACCESS_TOKEN || '',
  refreshing = null;
const memory = new Map();
let nextRequestAt = 0;
async function pacedFetch(url, init) {
  const wait = Math.max(0, nextRequestAt - Date.now());
  nextRequestAt = Math.max(Date.now(), nextRequestAt) + 250;
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  return fetch(url, init);
}
export function clearCompanyCache() {
  memory.clear();
}
async function refresh() {
  if (!process.env.DJDATA_REFRESH_TOKEN)
    throw Error('公司认证失效，请更新本地凭据');
  if (!refreshing)
    refreshing = (async () => {
      const r = await fetch(BASE + '/djData/access/getAccessToken', {
        headers: { 'Refresh-Token': process.env.DJDATA_REFRESH_TOKEN },
        signal: AbortSignal.timeout(15000),
      });
      const j = await r.json();
      if (!r.ok || j.code !== 200 || !j.data?.['Access-Token'])
        throw Error('公司认证刷新失败');
      token = j.data['Access-Token'];
    })();
  try {
    await refreshing;
  } finally {
    refreshing = null;
  }
}
export async function companyGet(path, params = {}, retry = true, attempt = 0) {
  if (!token) await refresh();
  const u = new URL(path, BASE);
  for (const [k, v] of Object.entries(params))
    if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
  const key = u.pathname + u.search;
  const old = memory.get(key);
  if (old && Date.now() - old.time < 300000) return { ...old, cache: true };
  const r = await pacedFetch(u, {
    headers: { 'Access-Token': token },
    signal: AbortSignal.timeout(18000),
  });
  if (r.status === 429 && attempt < 2) {
    await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    return companyGet(path, params, retry, attempt + 1);
  }
  let j;
  try {
    j = await r.json();
  } catch {
    throw Error('公司接口返回了非JSON响应');
  }
  if (
    (j.code === 429 ||
      /频繁|限流|too many/i.test(String(j.msg ?? j.message ?? ''))) &&
    attempt < 2
  ) {
    await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    return companyGet(path, params, retry, attempt + 1);
  }
  if ((r.status === 401 || [401, 403].includes(j.code)) && retry) {
    await refresh();
    return companyGet(path, params, false);
  }
  if (!r.ok || ![0, 200].includes(j.code))
    throw Error(
      `公司接口调用失败（HTTP ${r.status} / 业务码 ${j.code ?? '未知'}）`,
    );
  const result = {
    data: j.data,
    time: Date.now(),
    endpoint: path,
    params,
    cache: false,
  };
  memory.set(key, result);
  // Keep source evidence locally. Tokens are never part of the cache key or value.
  await mkdir('.cache/responses', { recursive: true });
  await writeFile(
    '.cache/responses/' +
      createHash('sha256').update(key).digest('hex') +
      '.json',
    JSON.stringify(result),
  );
  return result;
}
export function seriesSpec(asset, cutoff, historyDays = 180) {
  const d = new Date(cutoff + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - historyDays);
  const common = { startDate: d.toISOString().slice(0, 10), endDate: cutoff };
  switch (asset.market) {
    case 'A股':
      return [
        '/djData/stock/getStockListByDateRangeAndFieldsAndCode',
        {
          ...common,
          stockCode: asset.id,
          fieldList:
            'stockCode,stockName,open,high,low,close,preClose,volume,amount,dealDate',
        },
      ];
    case '板块':
      return [
        '/djData/plate/getThsPlateKLineList',
        { ...common, plateCode: asset.id, period: 'day' },
      ];
    case 'ETF':
      return ['/djData/etf/getEtfDayList', { ...common, code: asset.id }];
    case '商品期货':
    case '股指期货':
      return [
        '/djData/futures/getFuturesDayListByCodes',
        { ...common, codes: asset.id },
      ];
    case '期权':
      return [
        '/djData/option/getOptionDayListByDateRange',
        { ...common, contract: asset.id },
      ];
    case '外盘':
      return [
        '/djData/foreignStock/getExponentGlobalDayListByCodes',
        { ...common, exponentCode: asset.id },
      ];
    case '贵金属':
      return [
        '/djData/nobleMetal/getNobleMetalKLineList',
        { ...common, contractCodeList: asset.id, periodType: 1 },
      ];
    default:
      throw Error('未支持的市场');
  }
}
export async function loadCompany(
  cutoff,
  watchlist = WATCHLIST,
  historyDays = 180,
) {
  const assets = [],
    errors = [];
  for (let i = 0; i < watchlist.length; i += 3) {
    await Promise.all(
      watchlist.slice(i, i + 3).map(async (asset) => {
        const [path, params] = seriesSpec(asset, cutoff, historyDays);
        try {
          const r = await companyGet(path, params);
          const normalized = normalizeBars(r.data, cutoff);
          if (!normalized.bars.length) throw Error('指定区间无有效日线');
          assets.push({
            ...asset,
            ...normalized,
            source: 'company',
            endpoint: path,
            fetchedAt: new Date(r.time).toISOString(),
            cache: r.cache,
          });
        } catch (e) {
          errors.push({
            id: asset.id,
            name: asset.name,
            market: asset.market,
            message: e.message,
            endpoint: path,
          });
        }
      }),
    );
  }
  assets.sort(
    (a, b) =>
      WATCHLIST.findIndex((x) => x.id === a.id) -
      WATCHLIST.findIndex((x) => x.id === b.id),
  );
  return { assets, errors };
}
export async function companyExtras(asset, cutoff) {
  const d = new Date(cutoff + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - 30);
  const common = { startDate: d.toISOString().slice(0, 10), endDate: cutoff };
  const parts = [];
  if (asset.market === 'A股' || asset.market === '板块')
    parts.push([
      'funds',
      asset.market === 'A股'
        ? '/djData/fund/getDayOneByDate'
        : '/djData/fund/getPlateAmountFlowDay',
      {
        ...common,
        ...(asset.market === 'A股'
          ? { stockCode: asset.id }
          : { plateCode: asset.id }),
      },
    ]);
  if (asset.market === '股指期货')
    parts.push([
      'spread',
      '/djData/futures/getDeadlineDifference',
      { ...common, nameOrCode: asset.id.split('.')[0] },
    ]);
  if (asset.market === '期权')
    parts.push([
      'options',
      '/djData/option/getTQuotes',
      {
        optionsWord: 'CFE.IO',
        contractDate: 'IO2609',
        dealDate: cutoff,
        algorithmType: 1,
      },
    ]);
  if (asset.market === '商品期货' || asset.market === '股指期货')
    parts.push([
      'intraday',
      '/djData/futures/getFuturesOneMinList',
      { startDate: cutoff, endDate: cutoff, code: asset.id.split('.')[0] },
    ]);
  const out = {};
  for (const [name, path, params] of parts) {
    try {
      const r = await companyGet(path, params);
      out[name] = { data: r.data, endpoint: path };
    } catch (e) {
      out[name] = { error: e.message, endpoint: path };
    }
  }
  return out;
}
export async function companyNews(cutoff, keyword = '') {
  const d = new Date(cutoff + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - 3);
  const startDate = d.toISOString().slice(0, 10);
  const r = await companyGet('/djData/news/getNewsByStockOrPlateKeyWord', {
    startDate,
    endDate: cutoff,
    stockKeyWord: keyword,
    pageNum: 1,
    pageSize: 40,
  });
  return {
    items: normalizeNews(r.data, startDate, cutoff),
    endpoint: r.endpoint,
    scope: '最多读取第一页40条，按内容去重；不表示完整资讯覆盖。',
  };
}

export function normalizeNews(records, startDate, cutoff) {
  const sourceNames = { 1: '同花顺财经', 2: '财联社资讯', 3: '东方财富新闻' };
  const seen = new Set(),
    items = [];
  for (const n of Array.isArray(records) ? records : []) {
    const content = String(n.content || '')
      .replace(/<[^>]*>/g, ' ')
      .trim();
    const key = content.replace(/\s/g, '');
    if (!key || seen.has(key)) continue;
    const dt = dateKey(n.ctime);
    if (!dt || dt < startDate || dt > cutoff) continue;
    seen.add(key);
    const timestamp = /^\d{13}$/.test(String(n.ctime).trim())
      ? Number(n.ctime)
      : n.ctime;
    items.push({
      content,
      time:
        new Intl.DateTimeFormat('sv-SE', {
          timeZone: 'Asia/Shanghai',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hourCycle: 'h23',
        }).format(new Date(timestamp)) + ' +08:00',
      date: dt,
      source: sourceNames[String(n.source)] || String(n.source || '来源未注明'),
      stock: n.stock || '',
      plate: n.plate || '',
      code: n.stockCode || '',
    });
  }
  return items;
}
