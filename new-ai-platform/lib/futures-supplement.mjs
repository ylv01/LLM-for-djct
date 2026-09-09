import { dateKey, finite } from './market-engine.mjs';

const CONTINUOUS = {
  'CUZL.SHF': 'CU0',
  'RBZL.SHF': 'RB0',
  'ALZL.SHF': 'AL0',
  'ZNZL.SHF': 'ZN0',
  'AUZL.SHF': 'AU0',
  'AGZL.SHF': 'AG0',
  'IZL.DCE': 'I0',
  'MZL.DCE': 'M0',
  'IFZL.CFE': 'IF0',
};
export const isSupportedSymbol = (value) =>
  /^(CU|RB|AL|ZN|AU|AG|I|M|IF)(0|\d{4})$/.test(value);
const isFutures = (asset) => ['商品期货', '股指期货'].includes(asset.market);
const symbolFor = (asset, bar) => {
  const symbol = String(bar.symbol || '').toUpperCase();
  return isSupportedSymbol(symbol) ? symbol : CONTINUOUS[asset.id];
};
export function supplementSymbols(assets) {
  return [
    ...new Set(
      assets.filter(isFutures).flatMap((a) =>
        a.bars
          .filter((b) => b.volume === null || b.openInterest === null)
          .map((b) => symbolFor(a, b))
          .filter(Boolean),
      ),
    ),
  ].sort((a, b) => a.localeCompare(b));
}
const agrees = (a, b) =>
  a !== null &&
  b !== null &&
  Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(a));

export function supplementFutures(asset, series = {}, errors = {}) {
  if (!isFutures(asset)) return asset;
  const indexes = new Map();
  const stats = { volume: 0, openInterest: 0, conflicts: 0, unavailable: 0 };
  const bars = asset.bars.map((original) => {
    if (original.volume !== null && original.openInterest !== null)
      return original;
    const symbol = symbolFor(asset, original);
    if (!symbol || errors[symbol] || !Array.isArray(series[symbol])) {
      stats.unavailable++;
      return original;
    }
    if (!indexes.has(symbol))
      indexes.set(
        symbol,
        new Map(series[symbol].map((r) => [dateKey(r.date), r])),
      );
    const candidate = indexes.get(symbol).get(original.date);
    if (!candidate) {
      stats.unavailable++;
      return original;
    }
    const compatible =
      ['open', 'high', 'low', 'close'].every((field) =>
        agrees(original[field], finite(candidate[field])),
      ) &&
      (original.volume === null ||
        agrees(original.volume, finite(candidate.volume))) &&
      (original.openInterest === null ||
        agrees(original.openInterest, finite(candidate.hold)));
    if (!compatible) {
      stats.conflicts++;
      return original;
    }
    const bar = { ...original, fieldSources: { ...original.fieldSources } };
    for (const [field, incoming] of [
      ['volume', 'volume'],
      ['openInterest', 'hold'],
    ]) {
      const value = finite(candidate[incoming]);
      if (bar[field] === null && value !== null && value >= 0) {
        bar[field] = value;
        bar.fieldSources[field] =
          `AKShare/futures_zh_daily_sina?symbol=${symbol}`;
        if (field === 'openInterest')
          bar.openInterestBasis = `akshare:${symbol}`;
        stats[field]++;
      }
    }
    return bar;
  });
  const notes = [...(asset.notes || [])];
  if (stats.conflicts)
    notes.push(`${stats.conflicts}条期货日线的量价核对不一致，缺失字段待补`);
  if (stats.unavailable)
    notes.push(`${stats.unavailable}条期货日线没有匹配的补充数据`);
  return { ...asset, bars, notes, supplementation: stats };
}
