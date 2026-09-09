import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, normalizeBars } from '../lib/market-engine.mjs';
const records = () =>
  Array.from({ length: 30 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
    open: 100 + i,
    high: 101 + i,
    low: 99 + i,
    close: 100 + i,
    volume: i === 29 ? 200 : 100,
    hold: i === 29 ? 1100 : 1000,
  }));

test('joint signal requires strengthening trend, sufficient volume and increasing interest', () => {
  const a = normalizeBars(
    records().map((r) => ({ ...r, openInterest: r.hold })),
    '2026-01-30',
  );
  a.bars.at(-1).close += 8;
  const m = analyze(a.bars, 2);
  assert.equal(m.volumeRatio, 2);
  assert.ok(m.signals.includes('趋势增强且放量增仓'));
  a.bars.at(-1).openInterest = 1000;
  assert.ok(!analyze(a.bars, 2).volumeInterestExpansion);
  a.bars.at(-1).openInterest = null;
  assert.equal(analyze(a.bars, 2).oiChange, null);
  assert.ok(!analyze(a.bars, 2).signals.includes('趋势增强且放量增仓'));
  a.bars.at(-1).openInterest = 1100;
  assert.ok(!analyze(a.bars, 2.01).volumeInterestExpansion);
  a.bars.at(-1).close = 90;
  assert.ok(analyze(a.bars, 2).volumeInterestExpansion);
  assert.ok(!analyze(a.bars, 2).trendStrengthening);
});
