import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../lib/market-engine.mjs';
import {
  assessRisk,
  continuationStudy,
  simulatePath,
  alertStates,
  trackOutcomes,
} from '../lib/research-analytics.mjs';
import { buildResearch } from '../lib/research-engine.mjs';
import {
  validateResearchSelection,
  structuredSelection,
} from '../server/research-model.mjs';
import {
  associateEvents,
  normalizeFunds,
} from '../server/research-context.mjs';

function bars(n = 500) {
  return Array.from({ length: n }, (_, i) => ({
    date: new Date(Date.UTC(2023, 0, i + 1)).toISOString().slice(0, 10),
    open: 100 + i,
    close: 100 + i,
    high: 101 + i,
    low: 99 + i,
    preClose: i ? 99 + i : null,
    volume: 100,
    openInterest: 1000,
    symbol: 'M2609',
  }));
}

test('local model channel adapter accepts only finished schema-shaped JSON and never reasoning prose', () => {
  const result = structuredSelection({
    finish_reason: 'stop',
    message: { content: null, reasoning: '{"observation_ids":["joint:M"]}' },
  });
  assert.equal(result.channel, 'local-structured-json');
  assert.throws(() =>
    structuredSelection({
      finish_reason: 'length',
      message: { reasoning: '{"observation_ids":["joint:M"]}' },
    }),
  );
  assert.throws(() =>
    structuredSelection({
      finish_reason: 'stop',
      message: { reasoning: 'Let me think. {"observation_ids":["joint:M"]}' },
    }),
  );
  assert.throws(() =>
    structuredSelection({
      finish_reason: 'stop',
      message: { reasoning: '{"observation_ids":["joint:M"],"text":"99%"}' },
    }),
  );
});
function snapshot(series = bars(30)) {
  return {
    date: series.at(-1).date,
    threshold: 1.5,
    errors: [],
    assets: [
      {
        id: 'M',
        name: '豆粕',
        market: '商品期货',
        unit: '元',
        endpoint: '/test',
        bars: series,
        metrics: analyze(series),
      },
    ],
  };
}

test('probability separates full-path continuation from positive terminal return and has no lookahead', () => {
  const source = bars();
  const result = continuationStudy(source);
  assert.equal(result.estimate, 100);
  assert.equal(result.positiveEstimate, 100);
  assert.ok(result.validation.trainEnd < result.validation.testStart);
  assert.ok(result.interval95[0] < 100);
  assert.equal(result.interval95[1], 100);
  for (let i = 1; i < result.samples.length; i++)
    assert.ok(result.samples[i].date > result.samples[i - 1].endDate);
  const cutoff = source[300].date;
  const changedFuture = source.map((b, i) =>
    i > 300 ? { ...b, close: 1, volume: 999999 } : b,
  );
  assert.deepEqual(
    continuationStudy(changedFuture, 1.5, cutoff),
    continuationStudy(source.slice(0, 301)),
  );
  const falling = bars().map((b, i) => ({
    ...b,
    close: 1000 - i,
    open: 1000 - i,
    high: 1001 - i,
    low: 999 - i,
    preClose: 1001 - i,
  }));
  const down = continuationStudy(falling);
  assert.equal(down.estimate, 100);
  assert.equal(down.positiveEstimate, 0);
  const sparse = continuationStudy(bars(35));
  assert.equal(sparse.estimate, null);
  assert.equal(sparse.status, '样本不足');
});

test('probability excludes explicit contract-roll windows and counts only completed outcomes', () => {
  const source = bars(80),
    cut = source[60].date;
  source.forEach((b, i) => (b.symbol = i < 45 ? 'M2609' : 'M2701'));
  const result = continuationStudy(source, 1.5, cut);
  assert.ok(result.excludedRolls > 0);
  assert.ok(result.samples.every((s) => s.endDate <= cut));
});

test('risk uses market references, preserves missingness and scores opportunity independently', () => {
  const base = snapshot().assets[0];
  const m = {
    ...base.metrics,
    dailyVol: 10,
    maxDrawdown: -30,
    change: 0,
    signals: [],
  };
  const stock = assessRisk({ ...base, market: 'A股', metrics: m });
  const option = assessRisk({ ...base, market: '期权', metrics: m });
  assert.ok(stock.score > option.score);
  assert.equal(
    assessRisk({ ...base, metrics: { ...m, dailyVol: null } }).score,
    null,
  );
  assert.ok(stock.opportunityScore >= 0 && stock.opportunityScore <= 100);
});

test('multi-step scenarios roll the windows, retain absent fields and never mutate real bars', () => {
  const source = bars(30),
    original = structuredClone(source);
  source.at(-1).openInterest = null;
  original.at(-1).openInterest = null;
  const result = simulatePath(
    source,
    1.5,
    Array.from({ length: 5 }, () => ({
      priceChange: 1,
      volumeFactor: 1.2,
      interestChange: 1,
    })),
  );
  assert.deepEqual(source, original);
  assert.notEqual(result.path[0].ma5, result.path[4].ma5);
  assert.equal(result.path[4].oiChange, null);
  assert.equal(result.probability, null);
  assert.ok(Math.abs(result.path[4].close - 129 * 1.01 ** 5) < 0.001);
  assert.throws(() =>
    simulatePath(source, 1.5, [
      { priceChange: 99, volumeFactor: 1, interestChange: 1 },
    ]),
  );
});

test('availability recovery retains last valid facts and publishes an explicit recovery event', () => {
  const s = snapshot(),
    first = buildResearch(s);
  const unavailable = buildResearch(
    {
      ...s,
      assets: [],
      errors: [{ id: 'M', name: '豆粕', message: 'missing' }],
    },
    { ...first, errors: [] },
  );
  const recovered = buildResearch(s, {
    ...unavailable,
    errors: [{ id: 'M', name: '豆粕', message: 'missing' }],
  });
  assert.equal(recovered.cards[0].changeLabel, '数据恢复');
  assert.equal(recovered.changes[0].availability, '数据恢复');
  assert.equal(recovered.alerts[0].reason, '数据恢复');
});

test('alerts upgrade, release, deduplicate and do not release on incomplete fields', () => {
  const card = {
    id: 'M',
    name: '豆粕',
    signals: [],
    assessment: { level: '低' },
  };
  const initial = alertStates([card], {}, [], '2026-07-20');
  const up = alertStates(
    [{ ...card, signals: ['放量突破'], assessment: { level: '高' } }],
    initial.ledger,
    [],
    '2026-07-21',
  );
  assert.equal(up.events[0].reason, '预警升级');
  const incomplete = alertStates(
    [{ ...card, unassessed: ['放量突破'] }],
    up.ledger,
    [],
    '2026-07-22',
  );
  assert.equal(incomplete.events[0].state, '待补数据');
  const down = alertStates([card], up.ledger, [], '2026-07-22');
  assert.equal(down.events[0].reason, '预警解除');
  assert.equal(
    alertStates([card], down.ledger, [], '2026-07-23').events.length,
    0,
  );
});

test('AI cannot introduce incorrect numbers, probabilities or unsupported themes using a valid asset ID', () => {
  const run = buildResearch(snapshot());
  assert.throws(() =>
    validateResearchSelection(
      {
        summary: '上涨概率99%',
        observations: [{ kind: 'state', evidence_ids: ['M'] }],
      },
      run,
    ),
  );
  assert.throws(() =>
    validateResearchSelection(
      {
        observations: [{ kind: 'state', evidence_ids: ['M'], text: '持仓99%' }],
      },
      run,
    ),
  );
  assert.throws(() =>
    validateResearchSelection(
      { observations: [{ kind: 'probability', evidence_ids: ['M'] }] },
      run,
    ),
  );
  const valid = validateResearchSelection(
    { observations: [{ kind: 'state', evidence_ids: ['M'] }] },
    run,
  );
  assert.match(valid.observations[0].text, /趋势向上/);
});

test('event and fund associations exclude future records and empty turnover placeholders', () => {
  const assets = snapshot().assets;
  const events = associateEvents(
    [
      {
        time: '2023-01-30',
        date: '2023-01-30',
        content: '豆粕库存下降',
        source: 'test',
      },
      {
        time: '2023-01-31',
        date: '2023-01-31',
        content: '豆粕库存下降',
        source: 'test',
      },
    ],
    assets,
  );
  assert.equal(events[0].category, '供需');
  assert.equal(events[0].links.length, 1);
  assert.equal(events[1].links.length, 0);
  assert.equal(
    normalizeFunds(
      [{ dealDate: '2023-01-30', amount: 0, mainAmount: 0 }],
      '2023-01-30',
    ).status,
    '数据不足',
  );
  const funds = normalizeFunds(
    [
      { dealDate: '2023-01-30', amount: 100, mainAmount: -2 },
      { dealDate: '2023-01-31', amount: 100, mainAmount: 999 },
    ],
    '2023-01-30',
  );
  assert.equal(funds.direction, '净流出');
  assert.equal(funds.main, -2);
  assert.equal(funds.fiveDayMain, null);
});

test('signal follow-up waits for five real observations and preserves its original entry price', () => {
  const initial = snapshot(bars(30)),
    card = {
      id: 'M',
      name: '豆粕',
      date: initial.date,
      close: 129,
      signals: ['趋势增强'],
      assessment: { score: 20, level: '低' },
    };
  const tracking = trackOutcomes(initial, [card]);
  assert.equal(tracking[0].outcome, null);
  assert.equal(
    trackOutcomes(snapshot(bars(34)), [], tracking)[0].outcome,
    null,
  );
  const completed = trackOutcomes(snapshot(bars(35)), [], tracking)[0];
  assert.equal(completed.startPrice, 129);
  assert.equal(completed.outcome.endDate, bars(35).at(-1).date);
  assert.equal(completed.outcome.returnPercent, 3.88);
  assert.equal(tracking[0].outcome, null);
});

test('repeated missing interest stays unassessed until comparable data actually returns', () => {
  const source = bars(30);
  source.at(-1).close += 8;
  source.at(-1).volume = 200;
  source.at(-1).openInterest = 1100;
  const complete = snapshot(source),
    initial = { ...buildResearch(complete), errors: [] };
  const absent = structuredClone(source);
  absent.at(-1).openInterest = null;
  const one = { ...buildResearch(snapshot(absent), initial), errors: [] };
  const two = { ...buildResearch(snapshot(absent), one), errors: [] };
  assert.ok(two.cards[0].unassessed.includes('放量增仓'));
  assert.equal(two.alertLedger.M.state, '待补数据');
  assert.ok(
    !two.alerts.some((a) => a.reason === '预警解除' || a.reason === '数据恢复'),
  );
  const recovered = buildResearch(complete, two);
  assert.equal(recovered.cards[0].unassessed.length, 0);
  assert.equal(recovered.alerts[0].reason, '数据恢复');
});
