import { createHash } from 'node:crypto';
import {
  assessRisk,
  scenarioPaths,
  alertStates,
  trackOutcomes,
} from './research-analytics.mjs';

const number = (value, digits = 2) =>
  Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
const show = (value, suffix = '') =>
  value === null ? '缺失' : `${value}${suffix}`;
const futures = (market) => ['商品期货', '股指期货'].includes(market);

/** Keep the research input compact, reproducible, and independent of model output. */
export function researchFacts(snapshot) {
  return snapshot.assets.map((asset) => {
    const m = asset.metrics;
    const trendReady =
      m.ma5 !== null && m.ma20 !== null && m.observations >= 21;
    const volumeReady = m.volumeRatio !== null;
    const interestReady = m.oiChange !== null;
    const unavailableSignals = Object.entries({
      放量突破: m.priorHigh !== null && volumeReady,
      跌破区间: m.priorLow !== null,
      成交放量: volumeReady,
      价格异动: m.change !== null,
      趋势增强: trendReady,
      放量增仓: volumeReady && interestReady,
      趋势增强且放量增仓: trendReady && volumeReady && interestReady,
    })
      .filter(([, ready]) => !ready)
      .map(([name]) => name);
    const missing = [...new Set(m.warnings)];
    if (futures(asset.market) && m.oiChange === null)
      missing.push('缺少可比的相邻日线持仓，量价持仓联合条件尚不完整');
    const risks = [];
    if (m.dailyVol !== null)
      risks.push(`日收益波动率 ${show(number(m.dailyVol), '%')}`);
    risks.push(
      `最近${m.periodBars}条日线最大回撤 ${show(number(m.maxDrawdown), '%')}`,
    );
    if (m.signals.includes('跌破区间'))
      risks.unshift('收盘已跌破此前20条日线最低价');
    if (m.change !== null && Math.abs(m.change) >= 3)
      risks.unshift(
        `单日涨跌 ${show(number(m.change), '%')}，达到价格异动条件`,
      );
    const followUp = [];
    if (m.trend === '趋势向上' && m.ma5 !== null)
      followUp.push(
        `观察收盘是否仍高于滚动MA5（本次 ${show(number(m.ma5))}${asset.unit}），并保持MA5高于MA20`,
      );
    if (m.trend === '趋势向下' && m.ma5 !== null)
      followUp.push(
        `观察收盘是否重新站上滚动MA5（本次 ${show(number(m.ma5))}${asset.unit}），及均线排列是否改变`,
      );
    if (m.signals.includes('放量突破'))
      followUp.push(
        `跟踪前20条日线高点 ${show(number(m.priorHigh))}${asset.unit} 及量能是否保持 ${snapshot.threshold} 倍以上`,
      );
    if (m.volumeInterestExpansion)
      followUp.push('后续量能低于阈值或持仓不再增长时，解除放量增仓状态');
    if (!followUp.length)
      followUp.push('继续跟踪均线状态、量能和区间边界的变化');
    return {
      id: asset.id,
      name: asset.name,
      market: asset.market,
      date: m.date,
      unit: asset.unit,
      endpoint: asset.endpoint,
      close: number(m.close, 4),
      change: number(m.change),
      volumeRatio: number(m.volumeRatio),
      oiChange: number(m.oiChange),
      trend: m.trend,
      trendStrengthening: m.trendStrengthening,
      signals: [...m.signals],
      unavailableSignals,
      risks,
      followUp,
      missing,
      assessment: assessRisk(asset),
      // Raw metrics participate in the fingerprint so rounding never hides a change.
      fingerprint: createHash('sha256').update(JSON.stringify(m)).digest('hex'),
    };
  });
}

export function researchFingerprint(facts, errors, threshold, context = null) {
  return createHash('sha256')
    .update(
      JSON.stringify({
        analysisVersion: 'research-v2.1',
        threshold,
        context: context
          ? {
              events: context.events,
              funds: context.funds,
              coverage: context.coverage,
              errors: context.errors,
            }
          : null,
        facts: [...facts].sort((a, b) => a.id.localeCompare(b.id)),
        errors: [...errors].sort((a, b) => a.id.localeCompare(b.id)),
      }),
    )
    .digest('hex');
}

export function buildResearch(snapshot, previous) {
  const facts = researchFacts(snapshot);
  const prior = new Map(
    (previous?.rememberedFacts || previous?.facts || []).map((f) => [f.id, f]),
  );
  const changes = [];
  const cards = facts
    .map((fact) => {
      const old = prior.get(fact.id);
      const oldSignals = [
        ...new Set([...(old?.signals || []), ...(old?.pendingSignals || [])]),
      ];
      const comparable = old && old.date <= fact.date;
      const recovered =
        comparable && previous?.errors?.some((e) => e.id === fact.id);
      const added = comparable
        ? fact.signals.filter((s) => !old.signals.includes(s))
        : [];
      const removed = comparable
        ? oldSignals.filter(
            (s) =>
              !fact.signals.includes(s) && !fact.unavailableSignals.includes(s),
          )
        : [];
      const unassessed = comparable
        ? oldSignals.filter(
            (s) =>
              !fact.signals.includes(s) && fact.unavailableSignals.includes(s),
          )
        : [];
      const trendChanged = comparable && old.trend !== fact.trend;
      fact.pendingSignals = unassessed;
      let changeLabel = comparable ? '状态延续' : '首次记录';
      if (unassessed.length) changeLabel = '待补数据';
      else if (trendChanged || added.length || removed.length)
        changeLabel = '状态变化';
      else if (comparable && old.fingerprint !== fact.fingerprint)
        changeLabel = '指标更新';
      if (recovered) changeLabel = '数据恢复';
      if (
        comparable &&
        (recovered ||
          trendChanged ||
          added.length ||
          removed.length ||
          unassessed.length)
      ) {
        changes.push({
          id: fact.id,
          name: fact.name,
          date: fact.date,
          previousDate: old.date,
          previousTrend: old.trend,
          trend: fact.trend,
          added,
          removed,
          unassessed,
          availability: recovered ? '数据恢复' : null,
        });
      }
      const joint = fact.signals.includes('趋势增强且放量增仓');
      const headline = joint
        ? '趋势增强且放量增仓'
        : fact.signals.includes('跌破区间')
          ? '跌破前期区间'
          : fact.signals.includes('放量突破')
            ? '放量突破前期高点'
            : fact.signals.join(' · ') || fact.trend;
      const priority = joint
        ? 5
        : fact.signals.includes('跌破区间')
          ? 4
          : fact.signals.includes('放量突破')
            ? 3
            : fact.signals.length
              ? 2
              : 1;
      return {
        ...fact,
        headline,
        priority,
        changeLabel,
        added,
        removed,
        unassessed,
        previousTrend: comparable ? old.trend : null,
        scenarios:
          snapshot.assets.find((a) => a.id === fact.id).bars.length >= 21
            ? scenarioPaths(
                snapshot.assets.find((a) => a.id === fact.id),
                snapshot.threshold,
              )
            : [],
        evidence: [
          `数据日期 ${fact.date}，收盘 ${show(fact.close)}${fact.unit}，单日涨跌 ${show(fact.change, '%')}`,
          `均线状态：${fact.trend}；趋势增强条件${fact.trendStrengthening ? '已达到' : '未达到'}`,
          `成交量为此前20条日线均量的 ${show(fact.volumeRatio, '倍')}，阈值 ${snapshot.threshold} 倍`,
          ...(futures(fact.market)
            ? [`可比日线持仓变化 ${show(fact.oiChange, '%')}`]
            : []),
        ],
      };
    })
    .sort(
      (a, b) =>
        b.priority - a.priority ||
        a.market.localeCompare(b.market) ||
        a.id.localeCompare(b.id),
    );
  for (const old of prior.values()) {
    if (
      !facts.some((f) => f.id === old.id) &&
      !previous?.errors?.some((e) => e.id === old.id)
    )
      changes.push({
        id: old.id,
        name: old.name,
        date: snapshot.date,
        previousDate: old.date,
        previousTrend: old.trend,
        trend: '本次数据不可用',
        added: [],
        removed: [],
      });
  }
  const groups = new Map();
  for (const fact of facts) {
    const key = `${fact.market}|${fact.date}`;
    if (!groups.has(key))
      groups.set(key, {
        market: fact.market,
        date: fact.date,
        count: 0,
        up: 0,
        down: 0,
        range: 0,
        insufficient: 0,
        jointIds: [],
        signalCount: 0,
      });
    const group = groups.get(key);
    group.count++;
    if (fact.trend === '趋势向上') group.up++;
    else if (fact.trend === '趋势向下') group.down++;
    else if (fact.trend === '区间整理') group.range++;
    else group.insufficient++;
    if (fact.signals.length) group.signalCount++;
    if (fact.signals.includes('趋势增强且放量增仓'))
      group.jointIds.push(fact.id);
  }
  const jointCount = cards.filter((c) => c.priority === 5).length;
  const signalCount = facts.filter((f) => f.signals.length).length;
  const remembered = new Map(prior);
  for (const fact of facts) remembered.set(fact.id, fact);
  const alerts = alertStates(
    cards,
    previous?.alertLedger,
    snapshot.errors,
    snapshot.date,
  );
  const context = snapshot.context || {
    events: [],
    funds: {},
    coverage: null,
    errors: [],
  };
  const previousEvents = new Set(
    previous?.context?.events?.map((e) => e.id) || [],
  );
  context.newEventIds = context.events
    .filter((e) => !previousEvents.has(e.id))
    .map((e) => e.id);
  for (const fact of facts) {
    fact.events = context.events.filter((e) =>
      e.links.some((link) => link.id === fact.id),
    );
    fact.funds = context.funds[fact.id] || null;
    const card = cards.find((c) => c.id === fact.id);
    card.events = fact.events;
    card.funds = fact.funds;
  }
  return {
    facts,
    rememberedFacts: [...remembered.values()],
    alertLedger: alerts.ledger,
    alerts: alerts.events,
    tracking: trackOutcomes(snapshot, cards, previous?.tracking),
    context,
    cards,
    changes,
    groups: [...groups.values()],
    fingerprint: researchFingerprint(
      facts,
      snapshot.errors,
      snapshot.threshold,
      context,
    ),
    summary: `本次取得${facts.length}个标的，${signalCount}个触发观察规则，${jointCount}个满足趋势增强且放量增仓。${previous ? `相比上次记录，${changes.length}个标的状态或可用性发生变化。` : '已建立首轮研究记录。'}`,
  };
}

export function researchMarkdown(run) {
  if (!run) return '';
  const status = {
    pending: '等待AI归纳',
    running: 'AI归纳中',
    complete: 'AI归纳完成',
    fallback: '保留规则结果',
  };
  return [
    '# 自动市场研究报告',
    '',
    `回放截止：${run.date}；量能阈值：${run.threshold}倍`,
    `生成时间：${run.createdAt}；最近检查：${run.checkedAt}`,
    `研究编号：${run.id}；模型：${run.ai.model}；状态：${status[run.ai.status]}`,
    '',
    '## 市场状态',
    '',
    run.summary,
    ...run.groups.map(
      (g) =>
        `- ${g.market} · ${g.date}：${g.count}个标的，向上${g.up}、向下${g.down}、整理${g.range}、数据不足${g.insufficient}。`,
    ),
    '',
    '## AI归纳',
    '',
    run.ai.summary || run.ai.error || '归纳尚未完成。',
    ...run.ai.observations.flatMap((o) => [
      '',
      `### ${o.title}`,
      '',
      o.text,
      `依据：${o.evidenceIds
        .map((id) => {
          const f = run.facts.find((f) => f.id === id);
          return `${f.name}（${f.id}，${f.date}）`;
        })
        .join('、')}`,
    ]),
    '',
    '## 研究卡片',
    ...run.cards.flatMap((c) => [
      '',
      `### ${c.name} · ${c.headline}`,
      '',
      `记录变化：${c.changeLabel}`,
      ...c.evidence.map((e) => `- ${e}`),
      ...c.risks.map((e) => `- 风险观察：${e}`),
      ...c.followUp.map((e) => `- 后续跟踪：${e}`),
      ...c.missing.map((e) => `- 数据检查：${e}`),
      ...(c.assessment
        ? [
            `- 风险：${c.assessment.level}（${c.assessment.score ?? '待补'}分）；机会分 ${c.assessment.opportunityScore ?? '待补'}`,
            ...c.assessment.factors.map(
              (f) =>
                `- 风险因子 ${f.name}：${f.value ?? '缺失'}，贡献 ${f.points ?? '缺失'}分`,
            ),
          ]
        : []),
      ...(c.probability
        ? [
            `- 持续概率：${c.probability.estimate ?? '待验证'}%；期末正收益：${c.probability.positiveEstimate ?? '待验证'}%；事件 ${c.probability.event || '待定'}；样本 ${c.probability.count}。${c.probability.note}`,
            `- 概率验证：${JSON.stringify(c.probability.validation || null)}`,
          ]
        : []),
      ...(c.funds
        ? [
            `- 资金：${c.funds.date || ''} ${c.funds.direction || c.funds.status}；净流入占比 ${c.funds.mainRatio ?? '缺失'}%`,
          ]
        : []),
      ...(c.events || []).map(
        (e) =>
          `- 关联事件：${e.time} ${e.category} ${e.content}（${e.source}）`,
      ),
      ...(c.scenarios || []).map(
        (s) =>
          `- 假设路径 ${s.name}：${s.path.map((p) => `T+${p.step} 收盘${p.close} MA5=${p.ma5} MA20=${p.ma20} ${p.trend} 风险${p.risk.level}`).join('；')}；不配置情景概率`,
      ),
      `- 接口：${c.endpoint}`,
    ]),
    '',
    '## 本轮状态变化',
    '',
    ...(run.changes.length
      ? run.changes.map(
          (c) =>
            `- ${c.name}：${c.previousTrend} → ${c.trend}；新增 ${c.added.join('、') || '无'}；解除 ${c.removed.join('、') || '无'}${c.unassessed?.length ? `；待补数据 ${c.unassessed.join('、')}` : ''}`,
        )
      : [
          run.previousId
            ? '相比上次记录没有信号或状态变化。'
            : '首轮记录，尚无可比研究记录。',
        ]),
    ...run.errors.map((e) => `- 数据不可用：${e.name}，${e.message}`),
    '',
    '## 预警变化',
    '',
    ...(run.alerts || []).map(
      (e) => `- ${e.name}：${e.previous} → ${e.state}，${e.reason}`,
    ),
    '',
    '## 信号后续表现',
    '',
    ...(run.tracking || []).map(
      (t) =>
        `- ${t.name} ${t.startDate}：${t.outcome ? JSON.stringify(t.outcome) : '等待5条后续日线'}；起始风险${t.riskAtStart || '未计算'}`,
    ),
    '',
    '## 事件覆盖',
    '',
    ...(run.context?.coverage
      ? [
          `${run.context.coverage.startDate}至${run.context.coverage.endDate}，${run.context.coverage.pages}页，${run.context.coverage.count}条；${run.context.coverage.truncated ? '达到分页上限或遇到重复页，覆盖未完整' : '已读取返回页'}。`,
        ]
      : []),
    '',
    '卡片按联合信号、跌破区间、放量突破、其他信号、常规状态排列。风险观察沿用计算指标；均线和区间边界随新日线滚动更新。',
  ].join('\n');
}
