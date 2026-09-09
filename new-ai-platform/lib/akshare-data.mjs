import { normalizeBars } from './market-engine.mjs';

export const AKSHARE_WATCHLIST = [
  { id: 'CU0', name: '沪铜连续', unit: '元/吨' },
  { id: 'RB0', name: '螺纹钢连续', unit: '元/吨' },
  { id: 'AL0', name: '沪铝连续', unit: '元/吨' },
  { id: 'ZN0', name: '沪锌连续', unit: '元/吨' },
  { id: 'AU0', name: '沪金连续', unit: '元/克' },
  { id: 'AG0', name: '沪银连续', unit: '元/千克' },
  { id: 'I0', name: '铁矿石连续', unit: '元/吨' },
  { id: 'M0', name: '豆粕连续', unit: '元/吨' },
].map((asset) => ({ ...asset, market: '商品期货' }));

export function normalizeAkshare(asset, records, cutoff) {
  if (!Array.isArray(records)) throw Error('AKShare日线响应格式错误');
  const start = new Date(cutoff + 'T00:00:00Z');
  start.setUTCFullYear(start.getUTCFullYear() - 5);
  const normalized = normalizeBars(
    records.map((r) => ({
      ...r,
      openInterest: r.hold,
      symbol: asset.id,
    })),
    cutoff,
  );
  normalized.bars = normalized.bars.filter(
    (b) => b.date >= start.toISOString().slice(0, 10),
  );
  if (!normalized.bars.length) throw Error('所选区间没有AKShare日线');
  return {
    ...asset,
    ...normalized,
    source: 'akshare',
    endpoint: `AKShare/futures_zh_daily_sina?symbol=${asset.id}`,
    notes: ['新浪连续合约序列，换月可能影响价格和持仓变化'],
  };
}
