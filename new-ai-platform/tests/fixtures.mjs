import {
  DEFAULT_DATE,
  WATCHLIST,
  normalizeBars,
} from '../lib/market-engine.mjs';
export function generateFixture(cutoff = DEFAULT_DATE) {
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
      name: asset.name,
      source: 'test-fixture',
      endpoint: 'unit-test-fixture',
      ...normalizeBars(raw, cutoff),
    };
  });
}
