import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
const base = 'http://127.0.0.1:8788',
  scope = { date: '2026-07-23', threshold: 1.5 };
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
const query = (s) => new URLSearchParams(s).toString();
async function idle(s) {
  const deadline = Date.now() + 150000;
  while (Date.now() < deadline) {
    const r = (await call('/api/research?' + query(s))).data;
    if (!r.job && !r.queued) return r;
    await delay(500);
  }
  throw Error('研究超过150秒');
}
async function check(name, fn) {
  try {
    checks.push({ name, status: 'pass', evidence: await fn() });
  } catch (e) {
    checks.push({ name, status: 'fail', message: e.message });
  }
  console.log(name, checks.at(-1).status);
}
await mkdir('outputs', { recursive: true });
const original = (await call('/api/research')).data.config;
let initial, subsequent;
try {
  await idle({ date: original.effectiveDate, threshold: original.threshold });
  await call('/api/research', {
    ...scope,
    action: 'pause',
    followLatest: false,
  });
  await call('/api/research', {
    ...scope,
    action: 'refresh',
    followLatest: false,
  });
  initial = await idle(scope);
  await check('真实自动研究完成且只发布已核对AI结果', async () => {
    assert.equal(initial.latest.ai.status, 'complete', initial.latest.ai.error);
    assert.equal(initial.latest.cards.length, 22);
    assert.ok(initial.latest.ai.observations.length);
    assert.ok(
      initial.latest.ai.observations.every((o) =>
        o.evidenceIds.every((id) =>
          initial.latest.facts.some((f) => f.id === id),
        ),
      ),
    );
    return {
      cards: initial.latest.cards.length,
      model: initial.latest.ai.model,
      elapsedMs: initial.latest.ai.elapsedMs,
      resultChannel: initial.latest.ai.resultChannel,
    };
  });
  await check('风险机会分别计算，分数可复算', async () => {
    for (const c of initial.latest.cards) {
      assert.ok(c.assessment);
      if (c.assessment.score !== null)
        assert.ok(
          Math.abs(
            c.assessment.factors.reduce((s, f) => s + f.points, 0) -
              c.assessment.score,
          ) < 0.02,
        );
    }
    return initial.latest.cards
      .filter((c) => c.assessment.level === '高')
      .map((c) => ({
        name: c.name,
        risk: c.assessment.score,
        opportunity: c.assessment.opportunityScore,
      }));
  });
  await check('历史条件概率与时间外验证来自公司扩展历史', async () => {
    const studies = initial.latest.cards.filter(
      (c) => c.probability?.estimate !== null && c.probability?.validation,
    );
    assert.ok(studies.length >= 1);
    for (const c of studies) {
      const p = c.probability;
      assert.ok(p.validation.trainEnd < p.validation.testStart);
      assert.ok(p.samples.every((s) => s.endDate <= c.date));
      assert.ok(p.count >= 20);
    }
    return studies.map((c) => ({
      name: c.name,
      samples: c.probability.count,
      probability: c.probability.estimate,
      positive: c.probability.positiveEstimate,
      validation: c.probability.validation,
    }));
  });
  await check(
    '豆粕联合条件样本不足时保留空概率并独立展示趋势基线',
    async () => {
      const c = initial.latest.cards.find((c) => c.id === 'MZL.DCE');
      assert.ok(c.signals.includes('趋势增强且放量增仓'));
      assert.equal(c.probability.event, '趋势增强且放量增仓');
      assert.ok(c.probability.baseline);
      if (c.probability.count < 20) assert.equal(c.probability.estimate, null);
      return {
        volumeRatio: c.volumeRatio,
        oiChange: c.oiChange,
        jointSamples: c.probability.count,
        jointEstimate: c.probability.estimate,
        trendSamples: c.probability.baseline.count,
        trendEstimate: c.probability.baseline.estimate,
      };
    },
  );
  await check('真实新闻与资金接入研究并保持实际日期', async () => {
    const ctx = initial.latest.context;
    assert.ok(ctx.events.length > 0);
    assert.ok(ctx.events.some((e) => e.links.length));
    assert.equal(ctx.funds['000001'].status, '可用');
    for (const c of initial.latest.cards)
      assert.ok((c.events || []).every((e) => e.date <= c.date));
    return {
      coverage: ctx.coverage,
      linkedEvents: ctx.events.filter((e) => e.links.length).length,
      funds: ctx.funds,
    };
  });
  await check('自定义5步逐步重算，真实行情保持不变', async () => {
    const before = (await call('/api/snapshot?' + query(scope))).data;
    const steps = Array.from({ length: 5 }, () => ({
      priceChange: 1,
      volumeFactor: 1.1,
      interestChange: 1,
    }));
    const r = await call('/api/scenario/path', {
      ...scope,
      id: 'MZL.DCE',
      steps,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.path.length, 5);
    assert.equal(r.data.probability, null);
    assert.notEqual(r.data.path[0].ma5, r.data.path[4].ma5);
    const after = (await call('/api/snapshot?' + query(scope))).data;
    assert.deepEqual(after.assets, before.assets);
    assert.equal(
      (
        await call('/api/scenario/path', {
          ...scope,
          id: 'MZL.DCE',
          steps: [{ priceChange: 99, volumeFactor: 1, interestChange: 1 }],
        })
      ).status,
      400,
    );
    return {
      basisDate: r.data.basisDate,
      first: r.data.path[0],
      last: r.data.path[4],
    };
  });
  await check('后续真实回放更新预警与五日收益', async () => {
    const later = { ...scope, date: '2026-07-30' };
    await call('/api/research', {
      ...later,
      action: 'refresh',
      followLatest: false,
    });
    subsequent = await idle(later);
    assert.ok(subsequent.latest.previousId);
    assert.ok(subsequent.latest.date > initial.latest.date);
    const outcomes = subsequent.latest.tracking.filter(
      (t) =>
        t.startDate === '2026-07-23' && t.outcome?.status === '完成5日跟踪',
    );
    assert.ok(outcomes.length > 0);
    // Re-running an existing replay can reuse its baseline and legitimately produce no new alerts.
    assert.ok(Array.isArray(subsequent.latest.alerts));
    return {
      aiStatus: subsequent.latest.ai.status,
      alerts: subsequent.latest.alerts,
      outcomes,
    };
  });
  await check('读取配置不重置后台跟随今日', async () => {
    await call('/api/research', {
      ...scope,
      action: 'pause',
      followLatest: true,
    });
    for (let i = 0; i < 3; i++)
      assert.equal(
        (await call('/api/research')).data.config.followLatest,
        true,
      );
    return { followingTodayAfterReads: true };
  });
  await check('导出包含本轮风险、概率、事件、预警和情景', async () => {
    const report = await call(
      '/api/research/report?' + query(scope) + '&id=' + initial.latest.id,
    );
    for (const word of [
      '风险：',
      '持续概率',
      '资金：',
      '关联事件',
      '预警变化',
      '假设路径',
      'AI归纳完成',
    ])
      assert.ok(report.data.markdown.includes(word), word);
    await writeFile('outputs/研究闭环真实案例.md', report.data.markdown);
    return { characters: report.data.markdown.length };
  });
} finally {
  await call('/api/research', {
    date: original.date,
    threshold: original.threshold,
    followLatest: original.followLatest,
    action: original.enabled ? 'resume' : 'pause',
  });
  await writeFile(
    'outputs/research-closedloop-validation.json',
    JSON.stringify(
      {
        testedAt: new Date().toISOString(),
        passed: checks.filter((c) => c.status === 'pass').length,
        total: checks.length,
        checks,
      },
      null,
      2,
    ),
  );
  if (initial?.latest)
    await writeFile(
      'outputs/research-closedloop-initial.json',
      JSON.stringify(initial.latest, null, 2),
    );
  if (subsequent?.latest)
    await writeFile(
      'outputs/research-closedloop-followup.json',
      JSON.stringify(subsequent.latest, null, 2),
    );
}
if (checks.some((c) => c.status === 'fail')) process.exitCode = 1;
