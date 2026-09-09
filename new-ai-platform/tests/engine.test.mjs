import { generateFixture } from './fixtures.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyze,
  normalizeBars,
  historicalSignals,
  scenario,
  reportMarkdown,
  validateDate,
  dateKey,
  evidenceStatements,
  composeEvidence,
  factsFor,
} from '../lib/market-engine.mjs';
const bars = (n = 21) =>
  Array.from({ length: n }, (_, i) => ({
    date: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
    close: 100,
    high: 101,
    low: 99,
    volume: 100,
    preClose: 100,
    openInterest: null,
  }));
test('breakout uses prior 20 bars and excludes current high and volume', () => {
  const b = bars();
  b[20] = { ...b[20], close: 105, high: 200, volume: 160 };
  const a = analyze(b, 1.5);
  assert.equal(a.priorHigh, 101);
  assert.equal(a.avgVolume, 100);
  assert.equal(a.volumeRatio, 1.6);
  assert.ok(a.signals.includes('放量突破'));
});
test('strict price boundary and inclusive volume boundary', () => {
  const b = bars();
  b[20] = { ...b[20], close: 101, volume: 150 };
  assert.ok(!analyze(b).signals.includes('放量突破'));
  b[20].close = 102;
  assert.ok(analyze(b).signals.includes('放量突破'));
});
test('missing and zero mean volume are not converted to valid ratios', () => {
  const b = bars();
  b[2].volume = null;
  b[20].close = 110;
  assert.equal(analyze(b).volumeRatio, null);
  assert.ok(!analyze(b).signals.includes('放量突破'));
  b.forEach((x) => (x.volume = 0));
  assert.equal(analyze(b).volumeRatio, null);
});
test('less than 21 bars cannot trigger full lookback breakout', () => {
  const b = bars(20);
  b[19].close = 200;
  assert.equal(analyze(b).priorHigh, null);
  assert.ok(!analyze(b).signals.includes('放量突破'));
});
test('normalization rejects invalid closes, preserves missing values and filters future', () => {
  const raw = [
    { dealDate: '2026-01-01', close: 10, volume: null },
    { dealDate: '2026-01-02', close: 0 },
    { dealDate: '2026-01-03', close: 999 },
    { dealDate: '2026-01-01', close: 11, volume: null },
  ];
  const a = normalizeBars(raw, '2026-01-02');
  assert.equal(a.bars.length, 1);
  assert.equal(a.bars[0].close, 11);
  assert.equal(a.bars[0].volume, null);
  assert.equal(a.rejected, 1);
  assert.equal(a.duplicates, 1);
});
test('timestamp maps to China source date without UTC previous-day drift', () => {
  assert.equal(dateKey(1784736000000), '2026-07-23');
});
test('peak-to-trough drawdown uses preceding peaks only', () => {
  const b = bars(4);
  [100, 120, 90, 110].forEach((c, i) => (b[i].close = c));
  assert.equal(analyze(b).maxDrawdown, -25);
});
test('historical outcome requires all five later bars before cutoff', () => {
  const b = bars(30);
  b[20] = { ...b[20], close: 110, volume: 200 };
  const short = historicalSignals(b.slice(0, 25));
  assert.equal(short.count, 0);
  assert.equal(historicalSignals(b.slice(0, 26)).count, 1);
  assert.equal(
    historicalSignals(b.slice(0, 26)).samples[0].endDate,
    b[25].date,
  );
});
test('scenario changes current close and volume, not previous high', () => {
  const b = bars();
  const a = analyze(b);
  const s = scenario(a, 2, 2);
  assert.equal(s.close, 102);
  assert.equal(s.volumeRatio, 2);
  assert.equal(s.breakout, true);
  assert.equal(a.close, 100);
  assert.throws(() => scenario(a, 50, 2));
});
test('invalid thresholds and dates fail closed', () => {
  assert.throws(() => analyze(bars(), 0));
  assert.throws(() => validateDate('2026-02-30'));
  assert.throws(() => validateDate('no-date'));
});
test('fixture replay is deterministic and has no future bars', () => {
  const a = generateFixture('2026-05-20'),
    b = generateFixture('2026-05-20');
  assert.deepEqual(a, b);
  assert.equal(new Set(a.map((x) => x.market)).size, 8);
  assert.ok(a.every((x) => x.bars.every((r) => r.date <= '2026-05-20')));
});
test('report retains mode and missing-field distinction', () => {
  const a = generateFixture('2026-07-23');
  a[0].bars.at(-1).volume = null;
  const r = reportMarkdown(a, '2026-07-23', 1.5, 'test-fixture');
  assert.match(r, /test-fixture/);
  assert.match(r, /缺失/);
  assert.match(r, /非全市场扫描/);
});
test('LLM selects valid evidence and preserves source and actual missing-data results', () => {
  const asset = generateFixture()[0];
  asset.bars.at(-2).volume = null;
  const f = factsFor(asset),
    s = evidenceStatements(f);
  const r = composeEvidence(s, ['price', 'volume']);
  assert.match(r.text, /阈值是涨跌幅绝对值达到3%/);
  assert.match(r.text, /成交量字段或完整历史均量缺失/);
  assert.match(r.text, /test-fixture/);
  assert.ok(r.evidenceIds.includes('limits'));
  assert.match(r.text, /数据检查/);
  assert.throws(() => composeEvidence(s, ['invented_probability']));
  assert.throws(() => composeEvidence(s, ['__proto__']));
});
