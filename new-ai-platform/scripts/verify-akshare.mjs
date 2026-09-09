import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const base = 'http://127.0.0.1:8788';
const results = [];
async function call(path, body) {
  const response = await fetch(
    base + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : undefined,
  );
  const data = await response.json();
  assert.equal(response.status, 200, data.error);
  return data;
}
const query = '?source=akshare&date=2026-07-23';
const s = await call('/api/snapshot' + query);
assert.equal(s.assets.length, 8);
assert.equal(s.errors.length, 0);
assert.ok(
  s.assets.every(
    (a) =>
      a.source === 'akshare' &&
      a.bars.every((b) => b.date <= s.date) &&
      a.metrics.oiChange !== null,
  ),
);
results.push({
  name: '八品种真实日线与持仓',
  count: s.assets.length,
  observations: s.assets.map((a) => ({ id: a.id, count: a.bars.length })),
});
const d = await call('/api/detail' + query + '&id=M0');
assert.ok(d.asset.metrics.signals.includes('趋势增强且放量增仓'));
assert.ok(d.history.count > 3);
assert.ok(d.history.samples.every((sample) => sample.endDate <= s.date));
results.push({
  name: '豆粕联合信号和历史样本',
  metrics: d.asset.metrics,
  samples: d.history.count,
});
const earlier = await call('/api/snapshot?source=akshare&date=2024-07-23');
assert.equal(earlier.assets.length, 8);
assert.ok(
  earlier.assets.every((a) => a.bars.every((b) => b.date <= '2024-07-23')),
);
results.push({ name: '较早回放排除未来数据', date: earlier.date });
const report = await call('/api/report' + query);
assert.match(report.markdown, /AKShare/);
assert.match(report.markdown, /趋势增强且放量增仓/);
const news = await call('/api/news' + query);
assert.deepEqual(news.items, []);
assert.match(news.scope, /公司数据模式/);
results.push({ name: '报告保留来源、资讯不混入公司或演示数据' });
const scenario = await call('/api/scenario', {
  source: 'akshare',
  date: s.date,
  id: 'M0',
  priceChange: 0,
  volumeFactor: 1,
});
assert.equal(scenario.breakout, true);
results.push({ name: '原有情景试算可使用AKShare数据' });
const old = await call('/api/monitor');
try {
  const config = {
    source: 'akshare',
    date: s.date,
    threshold: 1.5,
    enabled: false,
    runNow: true,
  };
  const first = await call('/api/monitor', config);
  const second = await call('/api/monitor', config);
  assert.equal(second.records.length, first.records.length);
  assert.ok(
    second.records.some(
      (r) =>
        r.source === 'akshare' &&
        r.id === 'M0' &&
        r.signal === '趋势增强且放量增仓',
    ),
  );
  results.push({ name: '联合信号监测和去重', records: second.records.length });
} finally {
  await call('/api/monitor', {
    source: old.source,
    date: old.date,
    threshold: old.threshold,
    enabled: old.enabled,
    followLatest: old.followLatest,
    interval: old.interval,
  });
}
await mkdir('outputs', { recursive: true });
await writeFile(
  'outputs/akshare-validation.json',
  JSON.stringify({ validatedAt: new Date().toISOString(), results }, null, 2),
);
console.log(
  JSON.stringify({ passed: results.length, names: results.map((r) => r.name) }),
);
