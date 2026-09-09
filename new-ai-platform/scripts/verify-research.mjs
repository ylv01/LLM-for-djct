import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const base = 'http://127.0.0.1:8788';
const scope = { date: '2026-07-23', threshold: 1.5 };
const query = new URLSearchParams(scope).toString();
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
  try {
    const evidence = await fn();
    checks.push({ name, status: 'pass', evidence });
  } catch (e) {
    checks.push({ name, status: 'fail', message: e.message });
  }
  console.log(name, checks.at(-1).status);
}
const read = async () => (await call('/api/research?' + query)).data;
let initial = await read();
const initialDeadline = Date.now() + 150000;
while ((initial.job || initial.queued) && Date.now() < initialDeadline) {
  await delay(1000);
  initial = await read();
}
assert.ok(!initial.job && !initial.queued, '启动研究尚未完成');
let completed;
try {
  await check('暂停保留已有研究与卡片', async () => {
    const r = await call('/api/research', { ...scope, action: 'pause' });
    assert.equal(r.status, 202);
    assert.equal(r.data.config.enabled, false);
    assert.equal(r.data.latest.id, initial.latest.id);
    assert.equal(r.data.latest.cards.length, 22);
    return { id: r.data.latest.id, cards: 22 };
  });
  await check('重新研究立即返回并允许同时读取进度', async () => {
    const start = Date.now();
    const r = await call('/api/research', { ...scope, action: 'refresh' });
    const elapsedMs = Date.now() - start;
    assert.equal(r.status, 202);
    assert.ok(elapsedMs < 3000);
    const state = await read();
    assert.ok(state.job || state.queued);
    return { elapsedMs, phase: state.job?.phase };
  });
  await check('真实行情自动生成AI归纳及有效引用', async () => {
    const deadline = Date.now() + 150000;
    let phase;
    while (Date.now() < deadline) {
      const s = await read();
      if (s.job?.phase !== phase) {
        phase = s.job?.phase;
        console.log('research phase:', phase || 'finished');
      }
      if (!s.job && !s.queued) {
        completed = s;
        break;
      }
      await delay(1000);
    }
    assert.ok(completed, '研究等待超时');
    const r = completed.latest;
    assert.equal(completed.lastCheck.error, null);
    assert.equal(r.ai.status, 'complete', r.ai.error);
    assert.equal(r.cards.length, 22);
    assert.ok(r.ai.observations.length > 0);
    for (const o of r.ai.observations) {
      assert.ok(o.evidenceIds.every((id) => r.facts.some((f) => f.id === id)));
      assert.equal(
        new Set(
          o.evidenceIds.map((id) => r.facts.find((f) => f.id === id).date),
        ).size,
        1,
      );
    }
    return {
      id: r.id,
      model: r.ai.model,
      elapsedMs: r.ai.elapsedMs,
      observations: r.ai.observations.length,
      cards: r.cards.length,
    };
  });
  await check('研究报告包含AI结论与量价持仓依据', async () => {
    const r = await call('/api/research/report?' + query);
    assert.equal(r.status, 200);
    assert.match(r.data.markdown, /AI归纳完成/);
    assert.match(r.data.markdown, /趋势增强且放量增仓/);
    await mkdir('outputs', { recursive: true });
    await writeFile('outputs/自动研究实测报告.md', r.data.markdown);
    return { characters: r.data.markdown.length };
  });
  await check('历史记录按ID读取且不跨日期或阈值混用', async () => {
    assert.equal(
      (await call('/api/research?' + query + '&id=' + initial.latest.id))
        .status,
      200,
    );
    assert.equal(
      (
        await call(
          '/api/research?date=2026-07-22&threshold=1.5&id=' + initial.latest.id,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await call(
          '/api/research?date=2026-07-23&threshold=2&id=' + initial.latest.id,
        )
      ).status,
      400,
    );
    return { history: (await read()).history.length };
  });
  await check('非法日期、阈值和操作拒绝', async () => {
    assert.equal((await call('/api/research?date=2026-02-30')).status, 400);
    assert.equal((await call('/api/research?threshold=0')).status, 400);
    assert.equal(
      (await call('/api/research', { ...scope, action: 'unknown' })).status,
      400,
    );
    return true;
  });
  await check('暂停时切换日期不启动任务或显示旧结论', async () => {
    const r = await call('/api/research', {
      ...scope,
      date: '2026-07-22',
      action: 'watch',
    });
    assert.equal(r.data.config.enabled, false);
    assert.equal(r.data.latest, null);
    assert.equal(r.data.job, null);
    return true;
  });
} finally {
  await call('/api/research', {
    ...scope,
    action: 'resume',
    followLatest: false,
  });
  await mkdir('outputs', { recursive: true });
  await writeFile(
    'outputs/research-validation.json',
    JSON.stringify(
      {
        testedAt: new Date().toISOString(),
        checks,
        passed: checks.filter((c) => c.status === 'pass').length,
        total: checks.length,
      },
      null,
      2,
    ),
  );
}
if (checks.some((c) => c.status === 'fail')) process.exitCode = 1;
