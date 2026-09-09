import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { loadConfig } from './config.mjs';
import { resolve } from 'node:path';

loadConfig(resolve('.'));
const { loadCompany } = await import('../server/company.mjs');
const query = '?date=2026-07-23';
async function call(path) {
  const response = await fetch('http://127.0.0.1:8788' + path);
  const data = await response.json();
  assert.equal(response.status, 200, data.error);
  return data;
}
const unified = await call('/api/snapshot' + query + '&refresh=1');
const original = await loadCompany('2026-07-23');
assert.equal(unified.source, 'unified');
assert.equal(unified.assets.length, 22);
assert.equal(unified.errors.length, 0);
assert.equal(original.errors.length, 0);
const checked = [];
for (const asset of unified.assets) {
  const baseline = original.assets.find((a) => a.id === asset.id);
  assert.ok(baseline);
  assert.equal(asset.bars.length, baseline.bars.length);
  for (let i = 0; i < baseline.bars.length; i++) {
    const a = baseline.bars[i],
      b = asset.bars[i];
    assert.equal(a.date, b.date);
    for (const field of [
      'open',
      'high',
      'low',
      'close',
      'preClose',
      'amount',
      'symbol',
    ])
      assert.equal(b[field], a[field]);
    for (const field of ['volume', 'openInterest']) {
      if (a[field] !== null || !['商品期货', '股指期货'].includes(asset.market))
        assert.equal(b[field], a[field]);
      else if (b[field] !== null)
        assert.match(b.fieldSources[field], /^AKShare\//);
    }
  }
  checked.push({
    id: asset.id,
    rows: asset.bars.length,
    supplement: asset.supplementation,
  });
}
const meal = unified.assets.find((a) => a.id === 'MZL.DCE');
assert.ok(meal.metrics.signals.includes('趋势增强且放量增仓'));
const news = await call('/api/news' + query);
assert.ok(news.items.length > 0);
assert.ok(
  news.items.every((n) => n.date >= '2026-07-20' && n.date <= '2026-07-23'),
);
const report = await call('/api/report' + query);
assert.match(report.markdown, /市场行情/);
assert.ok(!report.markdown.includes('虚构'));
const monitor = await call('/api/monitor');
assert.ok(monitor.records.every((r) => r.source === 'unified'));
await mkdir('outputs', { recursive: true });
await writeFile(
  'outputs/unified-validation.json',
  JSON.stringify(
    {
      checkedAt: new Date().toISOString(),
      checked,
      newsCount: news.items.length,
      jointCase: meal.metrics,
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({
    checkedAssets: checked.length,
    preservedCompanyFields: true,
    news: news.items.length,
    jointCase: meal.name,
  }),
);
