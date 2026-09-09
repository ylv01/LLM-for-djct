import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const base = 'http://127.0.0.1:8788';
const checks = [];
async function call(path, body) {
  const r = await fetch(
    base + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : undefined,
  );
  return { status: r.status, data: await r.json() };
}
async function check(name, fn) {
  const start = Date.now();
  try {
    const evidence = await fn();
    checks.push({
      name,
      status: 'pass',
      elapsedMs: Date.now() - start,
      evidence,
    });
  } catch (e) {
    checks.push({ name, status: 'fail', message: e.message });
  }
  console.log(name, checks.at(-1).status);
}
let company;
await check('公司真实行情覆盖8类16标的', async () => {
  const r = await call('/api/snapshot?source=company&date=2026-07-23');
  assert.equal(r.status, 200);
  company = r.data;
  assert.equal(company.assets.length, 16);
  assert.equal(company.marketCount, 8);
  assert.equal(company.errors.length, 0);
  return company.assets.map((a) => ({
    id: a.id,
    market: a.market,
    records: a.bars.length,
    lastDate: a.metrics.date,
  }));
});
await check('独立复算真实日涨跌和20日量能', async () => {
  const a = company.assets.find((x) => x.id === '000001'),
    last = a.bars.at(-1),
    prev = a.bars.at(-2),
    pct = (last.close / (last.preClose || prev.close) - 1) * 100;
  const avg = a.bars.slice(-21, -1).reduce((s, b) => s + b.volume, 0) / 20;
  assert.ok(Math.abs(pct - a.metrics.change) < 1e-10);
  assert.ok(Math.abs(last.volume / avg - a.metrics.volumeRatio) < 1e-10);
  return { id: a.id, pct, volumeRatio: last.volume / avg };
});
await check('真实成交量缺失不触发放量', async () => {
  const a = company.assets.find((x) => x.id === 'N225.GI');
  assert.equal(a.metrics.volumeRatio, null);
  assert.ok(!a.metrics.signals.includes('放量突破'));
  return a.metrics.warnings;
});
await check('历史回放不包含截止日以后数据', async () => {
  const r = await call('/api/snapshot?source=company&date=2026-06-01');
  assert.equal(r.status, 200);
  assert.ok(
    r.data.assets.every((a) => a.bars.every((b) => b.date <= '2026-06-01')),
  );
  return {
    assets: r.data.assets.length,
    maxDate: r.data.assets.reduce(
      (s, a) => (a.metrics.date > s ? a.metrics.date : s),
      '',
    ),
  };
});
await check('虚构数据模式标记与覆盖', async () => {
  const r = await call('/api/snapshot?source=demo&date=2026-07-23');
  assert.equal(r.data.assets.length, 16);
  assert.ok(
    r.data.assets.every((a) => a.source === 'demo' && a.name.includes('演示')),
  );
  return { assets: r.data.assets.length, markets: r.data.marketCount };
});
for (const [id, key] of [
  ['000001', 'funds'],
  ['801780.SL', 'funds'],
  ['IF00.CFE', 'intraday'],
  ['IO2609-C-4000.CFE', 'options'],
])
  await check('特色接口 ' + key + ' ' + id, async () => {
    const r = await call(
      '/api/detail?source=company&date=2026-07-23&id=' + encodeURIComponent(id),
    );
    assert.equal(r.status, 200);
    const x = r.data.extras[key];
    assert.ok(!x.error, x.error);
    assert.ok(Array.isArray(x.data) && x.data.length > 0);
    return { endpoint: x.endpoint, records: x.data.length };
  });
await check('价差接口返回实际序列', async () => {
  const r = await call(
    '/api/detail?source=company&date=2026-07-23&id=IF00.CFE',
  );
  const x = r.data.extras.spread;
  assert.ok(x.data && !x.error);
  const groups = Object.entries(x.data);
  assert.ok(groups.some(([, v]) => Array.isArray(v) && v.length));
  return {
    endpoint: x.endpoint,
    groups: groups.map(([name, v]) => ({ name, count: v.length })),
  };
});
await check('真实资讯时间戳解析及查询区间过滤', async () => {
  const r = await call('/api/news?source=company&date=2026-07-23');
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.data.items));
  assert.ok(r.data.items.length > 0);
  assert.ok(
    r.data.items.every((n) => n.date >= '2026-07-20' && n.date <= '2026-07-23'),
  );
  return { records: r.data.items.length, scope: r.data.scope };
});
await check('情景试算与数值边界', async () => {
  const r = await call('/api/scenario', {
    id: '000001',
    source: 'company',
    date: '2026-07-23',
    priceChange: 2,
    volumeFactor: 2,
  });
  assert.equal(r.status, 200);
  assert.ok(
    Math.abs(r.data.close - company.assets[0].metrics.close * 1.02) < 1e-10,
  );
  const invalid = await call('/api/scenario', {
    id: '000001',
    source: 'company',
    date: '2026-07-23',
    priceChange: 50,
    volumeFactor: 2,
  });
  assert.equal(invalid.status, 400);
  return r.data;
});
await check('报告包含来源模式和规则', async () => {
  const r = await call('/api/report?source=company&date=2026-07-23');
  assert.match(r.data.markdown, /公司接口真实返回/);
  assert.match(r.data.markdown, /此前20/);
  assert.match(r.data.markdown, /非全市场扫描/);
  return { characters: r.data.markdown.length };
});
await check('错误日期和模式拒绝', async () => {
  assert.equal((await call('/api/snapshot?date=2026-02-30')).status, 400);
  assert.equal((await call('/api/snapshot?source=unknown')).status, 400);
  return true;
});
await check('触发日志重复检查去重且最终停止监测', async () => {
  const b = {
    enabled: false,
    source: 'demo',
    date: '2026-07-23',
    threshold: 1.5,
    runNow: true,
  };
  const one = await call('/api/monitor', b),
    two = await call('/api/monitor', b);
  assert.equal(one.status, 200);
  assert.equal(two.status, 200);
  assert.equal(two.data.records.length, one.data.records.length);
  assert.equal(two.data.enabled, false);
  return { records: two.data.records.length, enabled: false };
});
await check('状态接口不泄露凭据', async () => {
  const r = await call('/api/status');
  const s = JSON.stringify(r.data);
  assert.ok(!/Access-Token|Refresh-Token|API_KEY|DJDATA_ACCESS_TOKEN/.test(s));
  return r.data;
});
await mkdir('outputs', { recursive: true });
await writeFile(
  'outputs/api-validation.json',
  JSON.stringify(
    {
      testedAt: new Date().toISOString(),
      checks,
      passed: checks.filter((x) => x.status === 'pass').length,
      total: checks.length,
    },
    null,
    2,
  ),
);
if (checks.some((x) => x.status === 'fail')) process.exitCode = 1;
