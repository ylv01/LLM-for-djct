import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dateKey } from '../lib/market-engine.mjs';
import { normalizeNews } from '../server/company.mjs';

test('company millisecond timestamp strings use Shanghai calendar dates', () => {
  const ms = Date.parse('2026-07-19T16:30:00Z');
  assert.equal(dateKey(String(ms)), '2026-07-20');
  assert.equal(dateKey(ms), '2026-07-20');
  assert.equal(dateKey('invalid'), null);
});

test('news retains valid timestamp strings and associations, filters dates and deduplicates', () => {
  const item = (content, time) => ({
    content,
    ctime: String(Date.parse(time)),
    source: '测试来源',
    stock: '测试股票',
    plate: '测试板块',
    stockCode: 'TEST',
  });
  const rows = [
    item('相同内容', '2026-07-19T15:59:59Z'),
    item('相同内容', '2026-07-19T16:00:00Z'),
    item('相同内容', '2026-07-20T00:00:00Z'),
    item('<b>截止日内容</b>', '2026-07-23T15:59:59Z'),
    item('次日内容', '2026-07-23T16:00:00Z'),
    { content: '无效日期', ctime: 'invalid' },
  ];
  const result = normalizeNews(rows, '2026-07-20', '2026-07-23');
  assert.equal(result.length, 2);
  assert.equal(result[0].time, '2026-07-20 00:00:00 +08:00');
  assert.equal(result[0].stock, '测试股票');
  assert.equal(result[0].plate, '测试板块');
  assert.equal(result[0].code, 'TEST');
  assert.equal(result[1].date, '2026-07-23');
  assert.equal(result[1].content, '截止日内容');
});
