import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { analyze, normalizeBars } from '../lib/market-engine.mjs';
import { buildResearch, researchMarkdown } from '../lib/research-engine.mjs';
import { createResearchService } from '../server/research.mjs';
import { summarizeResearch } from '../server/research-model.mjs';

const scope = { date: '2026-07-23', threshold: 1.5 };
const options = (p) => ({
  date: p.date || scope.date,
  threshold: Number(p.threshold ?? 1.5),
});
function fixture(date = scope.date, signaled = true) {
  const rows = Array.from({ length: 30 }, (_, i) => ({
    date: new Date(
      new Date(date + 'T00:00:00Z').getTime() - (29 - i) * 86400000,
    )
      .toISOString()
      .slice(0, 10),
    open: 100 + i,
    high: 101 + i,
    low: 99 + i,
    close: 100 + i + (i === 29 && signaled ? 8 : 0),
    volume: i === 29 && signaled ? 200 : 100,
    openInterest: i === 29 && signaled ? 1100 : 1000,
  }));
  const bars = normalizeBars(rows, date).bars;
  return {
    ...scope,
    date,
    fetchedAt: new Date().toISOString(),
    errors: [],
    assets: [
      {
        id: 'M',
        name: '测试豆粕',
        market: '商品期货',
        unit: '元/吨',
        endpoint: '/fixture',
        bars,
        metrics: analyze(bars),
      },
    ],
  };
}
const summary = async () => ({ summary: '测试归纳', observations: [] });
async function until(predicate) {
  for (let i = 0; i < 300; i++) {
    if (predicate()) return;
    await delay(10);
  }
  assert.fail('研究状态未在限定时间内完成');
}
async function setup(t, overrides = {}) {
  const base = resolve('.cache');
  await mkdir(base, { recursive: true });
  const stateDirectory = await mkdtemp(join(base, 'research-tests-'));
  const service = await createResearchService({
    snapshot: async (p) => fixture(p.date),
    options,
    summarize: summary,
    stateDirectory,
    ...overrides,
  });
  t.after(async () => {
    service.stop();
    await until(
      () =>
        !service.view(scope).job &&
        !service.view({ ...scope, date: '2026-07-24' }).job,
    );
    assert.ok(stateDirectory.startsWith(join(base, 'research-tests-')));
    await rm(stateDirectory, { recursive: true, force: true });
  });
  return { service, stateDirectory };
}

test('research distinguishes released signals from unavailable data and groups actual dates', () => {
  const s = fixture();
  const first = buildResearch(s);
  assert.equal(first.cards[0].headline, '趋势增强且放量增仓');
  const next = fixture(scope.date, false);
  const second = buildResearch(next, first);
  assert.ok(second.changes[0].removed.includes('放量增仓'));
  const missing = buildResearch(
    {
      ...s,
      assets: [],
      errors: [{ id: 'M', name: '测试豆粕', message: 'unavailable' }],
    },
    first,
  );
  assert.equal(missing.changes[0].trend, '本次数据不可用');
  assert.deepEqual(missing.changes[0].removed, []);
  const missingInterest = structuredClone(s);
  missingInterest.assets[0].bars.at(-1).openInterest = null;
  missingInterest.assets[0].metrics = analyze(missingInterest.assets[0].bars);
  const partial = buildResearch(missingInterest, first);
  assert.ok(!partial.changes[0].removed.includes('放量增仓'));
  assert.ok(partial.changes[0].unassessed.includes('放量增仓'));
  const other = structuredClone(s.assets[0]);
  other.id = 'C';
  other.metrics.date = '2026-07-22';
  assert.equal(
    buildResearch({ ...s, assets: [...s.assets, other] }).groups.length,
    2,
  );
  const noSignals = buildResearch(next);
  assert.equal(noSignals.cards.length, 1);
  const run = {
    ...scope,
    ...first,
    id: 'fixture',
    createdAt: 'fixture',
    checkedAt: 'fixture',
    errors: [],
    ai: {
      status: 'complete',
      model: 'fixture',
      summary: '测试归纳',
      observations: [],
    },
  };
  assert.match(researchMarkdown(run), /测试豆粕/);
});

test('background research publishes cards before the LLM and skips unchanged completed input', async (t) => {
  let release;
  let modelCalls = 0;
  const { service, stateDirectory } = await setup(t, {
    summarize: async () => {
      modelCalls++;
      await new Promise((r) => {
        release = r;
      });
      return summary();
    },
  });
  service.start();
  await until(() => Boolean(release));
  const reading = service.view(scope);
  assert.equal(reading.latest.cards.length, 1);
  assert.equal(reading.latest.ai.status, 'running');
  assert.equal(reading.job.phase, 'summarizing');
  release();
  await until(() => !service.view(scope).job);
  const firstId = service.view(scope).latest.id;
  service.onMonitor(scope);
  await until(() => !service.view(scope).job);
  assert.equal(modelCalls, 1);
  assert.equal(service.view(scope).latest.id, firstId);
  assert.equal(service.view(scope).latest.unchangedChecks, 1);
  const saved = JSON.parse(
    await readFile(join(stateDirectory, 'state.json'), 'utf8'),
  );
  assert.equal(saved.runs[0].ai.status, 'complete');
});

test('latest scope wins when selections change A to B to A during a model call', async (t) => {
  const seen = [];
  let active = 0;
  let maxActive = 0;
  const { service } = await setup(t, {
    summarize: async (run, signal) => {
      active++;
      maxActive = Math.max(maxActive, active);
      seen.push(run.date);
      try {
        if (seen.length === 1)
          await new Promise((_, reject) =>
            signal.addEventListener('abort', () => reject(Error('aborted')), {
              once: true,
            }),
          );
        return summary();
      } finally {
        active--;
      }
    },
  });
  service.start();
  await until(() => seen.length === 1);
  const b = service.configure({
    ...scope,
    date: '2026-07-24',
    action: 'watch',
  });
  const a = service.configure({ ...scope, action: 'watch' });
  await Promise.all([a, b]);
  await until(() => !service.view(scope).job && !service.view(scope).queued);
  assert.deepEqual(seen, [scope.date, scope.date]);
  assert.equal(maxActive, 1);
  assert.equal(service.view(scope).latest.ai.status, 'complete');
});

test('failed AI retries, pause persists, and failed data never replaces prior research', async (t) => {
  let modelCalls = 0;
  let failData = false;
  const { service, stateDirectory } = await setup(t, {
    snapshot: async (p) => {
      if (failData) throw Error('unavailable');
      return fixture(p.date);
    },
    summarize: async () => {
      if (++modelCalls === 1) throw Error('model unavailable');
      return summary();
    },
  });
  service.start();
  await until(() => !service.view(scope).job);
  assert.equal(service.view(scope).latest.ai.status, 'fallback');
  service.onMonitor(scope);
  await until(() => !service.view(scope).job);
  assert.equal(service.view(scope).latest.ai.status, 'complete');
  failData = true;
  service.onMonitor(scope);
  await until(() => !service.view(scope).job);
  assert.ok(service.view(scope).lastCheck.error);
  assert.equal(service.view(scope).latest.ai.status, 'complete');
  await service.configure({ ...scope, action: 'pause' });
  const restored = await createResearchService({
    snapshot: async () => {
      assert.fail('paused service fetched data');
    },
    options,
    summarize: summary,
    stateDirectory,
  });
  restored.start();
  assert.equal(restored.view(scope).config.enabled, false);
  assert.equal(restored.view(scope).latest.ai.status, 'complete');
  restored.stop();
});

test('a new cutoff with identical bars remains visible in its own research history', async (t) => {
  t.mock.timers.enable({
    apis: ['Date'],
    now: Date.parse('2026-07-23T12:00:00Z'),
  });
  const { service } = await setup(t, {
    snapshot: async (p) => ({ ...fixture(), date: p.date }),
  });
  await service.configure({ ...scope, action: 'resume', followLatest: true });
  await until(() => !service.view(scope).job && !service.view(scope).queued);
  const later = { date: '2026-07-24', threshold: 1.5 };
  t.mock.timers.tick(86400000);
  service.onMonitor(later);
  await until(() => !service.view(later).job);
  assert.equal(service.view(later).latest.date, later.date);
  assert.notEqual(service.view(later).latest.id, service.view(scope).latest.id);
  assert.throws(() => service.markdown(later, service.view(scope).latest.id));
});

test('LLM request uses compatible grammar and validates duplicate or cross-date references', async (t) => {
  const run = { ...scope, ...buildResearch(fixture()), errors: [] };
  let ids = ['M', 'M'];
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const payload = JSON.parse(init.body);
    assert.ok(!JSON.stringify(payload.response_format).includes('uniqueItems'));
    return Response.json({
      choices: [
        {
          finish_reason: 'stop',
          message: {
            content: JSON.stringify({
              summary: '市场归纳',
              observations: [
                { title: '联合信号', text: '量价持仓变化', evidence_ids: ids },
              ],
            }),
          },
        },
      ],
    });
  });
  await assert.rejects(
    summarizeResearch(run, new AbortController().signal),
    /无效依据/,
  );
  ids = ['M'];
  assert.equal(
    (await summarizeResearch(run, new AbortController().signal)).observations
      .length,
    1,
  );
  run.facts.push({ ...run.facts[0], id: 'C', date: '2026-07-22' });
  ids = ['M', 'C'];
  await assert.rejects(
    summarizeResearch(run, new AbortController().signal),
    /不同日期/,
  );
});
