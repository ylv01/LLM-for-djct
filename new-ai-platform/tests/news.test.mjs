import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dateKey } from '../lib/market-engine.mjs';
import { companyNews, normalizeNews } from '../server/company.mjs';

test('company millisecond timestamp strings use Shanghai calendar dates', () => {
  const ms = Date.parse('2026-07-19T16:30:00Z');
  assert.equal(dateKey(String(ms)), '2026-07-20');
  assert.equal(dateKey(ms), '2026-07-20');
  assert.equal(dateKey('invalid'), null);
});

const newsRow = (content, time) => ({
  content,
  ctime: String(Date.parse(time)),
  source: 2,
});

test('latest news reads all daily pages before sorting and keeps the newest duplicate', async () => {
  const calls = [];
  const result = await companyNews('2026-09-11', '', async (_path, params) => {
    calls.push(params);
    if (params.pageNum === 1)
      return {
        data: Array.from({ length: 1000 }, (_, i) =>
          newsRow(`早间资讯${i}`, '2026-09-11T01:00:00+08:00'),
        ),
      };
    return {
      data: [
        newsRow('最新资讯', '2026-09-11T23:59:59+08:00'),
        newsRow('早间资讯0', '2026-09-11T20:00:00+08:00'),
        newsRow('次日边界', '2026-09-12T00:00:00+08:00'),
      ],
    };
  });
  assert.equal(calls.length, 2);
  assert.ok(
    calls.every(
      (p) => p.startDate === '2026-09-11' && p.endDate === '2026-09-12',
    ),
  );
  assert.equal(result.items.length, 40);
  assert.equal(result.items[0].content, '最新资讯');
  assert.equal(result.items[1].content, '早间资讯0');
  assert.equal(result.items[1].time, '2026-09-11 20:00:00 +08:00');
  assert.ok(!result.items.some((n) => n.content === '次日边界'));
  assert.deepEqual(result.actualRange, {
    startDate: '2026-09-11',
    endDate: '2026-09-11',
  });
});

test('latest news skips empty days and fills the remaining places from preceding days', async () => {
  const calls = [];
  const result = await companyNews(
    '2026-09-11',
    '银行',
    async (_path, params) => {
      calls.push(params);
      if (params.startDate === '2026-09-11') return { data: [] };
      if (params.startDate === '2026-09-10')
        return { data: [newsRow('重复消息', '2026-09-10T13:00:00+08:00')] };
      return {
        data: [
          newsRow('重复消息', '2026-09-09T21:00:00+08:00'),
          ...Array.from({ length: 50 }, (_, i) =>
            newsRow(
              `往日消息${i}`,
              `2026-09-09T12:${String(i).padStart(2, '0')}:00+08:00`,
            ),
          ),
        ],
      };
    },
  );
  assert.deepEqual(
    calls.map((p) => p.startDate),
    ['2026-09-11', '2026-09-10', '2026-09-09'],
  );
  assert.ok(calls.every((p) => p.stockKeyWord === '银行'));
  assert.equal(result.items.length, 40);
  assert.equal(result.items[0].date, '2026-09-10');
  assert.equal(result.items[1].content, '往日消息49');
  assert.equal(result.items.filter((n) => n.content === '重复消息').length, 1);
  assert.deepEqual(result.actualRange, {
    startDate: '2026-09-09',
    endDate: '2026-09-10',
  });
  assert.match(result.scope, /2026-09-09 至 2026-09-10/);
});

test('an empty four-day window has no invented actual date range', async () => {
  const calls = [];
  const result = await companyNews('2026-03-02', '', async (_path, params) => {
    calls.push(params.startDate);
    return { data: [] };
  });
  assert.deepEqual(calls, [
    '2026-03-02',
    '2026-03-01',
    '2026-02-28',
    '2026-02-27',
  ]);
  assert.equal(result.actualRange, null);
  assert.deepEqual(result.items, []);
  assert.match(result.scope, /暂无资讯/);
});

test('repeated or failed pages never masquerade as the latest forty news items', async () => {
  const data = Array.from({ length: 1000 }, (_, i) =>
    newsRow(`资讯${i}`, '2026-09-11T12:00:00+08:00'),
  );
  await assert.rejects(
    companyNews('2026-09-11', '', async () => ({ data })),
    /分页重复/,
  );
  await assert.rejects(
    companyNews('2026-09-11', '', async (_path, params) => {
      if (params.pageNum === 1) return { data };
      throw Error('接口暂不可用');
    }),
    /接口暂不可用/,
  );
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
