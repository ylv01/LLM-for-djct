import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { DEFAULT_DATE, dateKey } from '../lib/market-engine.mjs';
import { buildResearch, researchMarkdown } from '../lib/research-engine.mjs';
import { summarizeResearch } from './research-model.mjs';
import { join } from 'node:path';

const now = () => new Date().toISOString();
const sameScope = (a, b) =>
  a?.date === b?.date && a?.threshold === b?.threshold;

/** One background worker; HTTP reads and market calculations never wait for the LLM. */
export async function createResearchService({
  snapshot,
  options,
  summarize = summarizeResearch,
  collectContext = async () => null,
  enrich = async () => {},
  stateDirectory = '.cache/research',
}) {
  const file = join(stateDirectory, 'state.json');
  let config = {
    enabled: true,
    date: DEFAULT_DATE,
    threshold: 1.5,
    followLatest: false,
    interval: 300,
  };
  let runs = [];
  let lastCheck = null;
  let storageError = null;
  let job = null;
  let pending = null;
  let controller = null;
  let timer = null;
  let stopped = false;
  let writes = Promise.resolve();
  await mkdir(stateDirectory, { recursive: true });
  try {
    const saved = JSON.parse(await readFile(file, 'utf8'));
    if (saved.version !== 1 || !Array.isArray(saved.runs))
      throw Error('invalid research state');
    const checked = options(saved.config || {});
    config = {
      ...config,
      date: checked.date,
      threshold: checked.threshold,
      enabled: saved.config.enabled !== false,
      followLatest: saved.config.followLatest === true,
    };
    runs = saved.runs
      .filter(
        (r) =>
          r &&
          Array.isArray(r.cards) &&
          Array.isArray(r.facts) &&
          Array.isArray(r.groups) &&
          Array.isArray(r.changes) &&
          Array.isArray(r.errors) &&
          r.ai &&
          Array.isArray(r.ai.observations),
      )
      .slice(0, 30);
    lastCheck = saved.lastCheck || null;
    for (const run of runs) {
      if (['pending', 'running'].includes(run.ai.status)) {
        run.ai.status = 'fallback';
        run.ai.error = '上次服务关闭时AI归纳尚未完成，将在下轮检查重新生成';
      }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') {
      // Retain an unreadable file for recovery before writing a fresh state.
      const backup = `${file}.unreadable-${Date.now()}`;
      await rename(file, backup);
      storageError = '历史研究文件无法读取，已保留原文件并重新建立记录';
    }
  }
  function persist() {
    const text = JSON.stringify(
      { version: 1, config, runs, lastCheck },
      null,
      2,
    );
    writes = writes
      .then(async () => {
        const temp = file + '.tmp';
        await writeFile(temp, text);
        await rename(temp, file);
        storageError = null;
      })
      .catch(() => {
        storageError = '研究结果暂未保存到磁盘，请检查本地目录权限或磁盘空间';
      });
    return writes;
  }
  const currentScope = () => ({
    date: config.followLatest ? dateKey(Date.now()) : config.date,
    threshold: config.threshold,
  });
  const latestFor = (scope) => runs.find((r) => sameScope(r, scope));

  function view(scope, id) {
    const matching = runs.filter((r) => sameScope(r, scope));
    const selected = id ? matching.find((r) => r.id === id) : matching[0];
    if (id && !selected) throw Error('当前日期和阈值下没有这条研究记录');
    const active = sameScope(currentScope(), scope);
    const check = sameScope(lastCheck, scope) ? lastCheck : null;
    return {
      config: { ...config, effectiveDate: currentScope().date },
      active,
      job: sameScope(job, scope) ? job : null,
      queued: sameScope(pending, scope),
      lastCheck: check,
      storageError,
      nextRunAt:
        active && config.enabled && !job
          ? new Date(
              (check ? new Date(check.at).getTime() : Date.now()) +
                config.interval * 1000,
            ).toISOString()
          : null,
      latest: selected || null,
      history: matching.map((r) => ({
        id: r.id,
        createdAt: r.createdAt,
        date: r.date,
        status: r.ai.status,
        signalCount: r.cards.filter((c) => c.signals.length).length,
        changeCount: r.changes.length,
      })),
    };
  }

  async function work(task) {
    const { date, threshold, reason, force } = task;
    const startedAt = now();
    const ownController = new AbortController();
    controller = ownController;
    job = { date, threshold, phase: 'scanning', startedAt, reason };
    let run;
    try {
      const s = await snapshot({
        date,
        threshold,
        ...(force ? { refresh: '1' } : {}),
      });
      try {
        s.context = await collectContext(s, ownController.signal);
      } catch {
        s.context = {
          events: [],
          funds: {},
          errors: [{ kind: 'context', message: '事件资金读取失败，下轮重试' }],
          coverage: null,
        };
      }
      if (ownController.signal.aborted) return;
      const previous =
        latestFor(task) ||
        runs
          .filter((r) => r.threshold === threshold && r.date < date)
          .sort((a, b) => b.date.localeCompare(a.date))[0] ||
        null;
      const result = buildResearch(s, previous);
      const unchanged =
        sameScope(previous, task) &&
        previous?.fingerprint === result.fingerprint;
      if (unchanged) {
        run = previous;
        run.checkedAt = now();
        run.unchangedChecks++;
        if (run.ai.status === 'complete' && !run.enrichmentError && !force) {
          lastCheck = {
            date,
            threshold,
            at: now(),
            unchanged: true,
            error: null,
          };
          await persist();
          return;
        }
      } else {
        run = {
          id: randomUUID(),
          date,
          threshold,
          followLatest: task.followLatest,
          createdAt: now(),
          checkedAt: now(),
          fetchedAt: s.fetchedAt,
          previousId: previous?.id || null,
          reason,
          unchangedChecks: 0,
          errors: s.errors,
          ...result,
          ai: {
            status: 'pending',
            model: process.env.LLM_MODEL || 'qwen35:9b',
            summary: '',
            observations: [],
            error: null,
            elapsedMs: null,
            attempts: 0,
          },
        };
        runs.unshift(run);
        runs = runs.slice(0, 30);
      }
      // The rule cards are immediately available while the model is working.
      job.phase = 'enriching';
      run.ai = {
        ...run.ai,
        status: 'running',
        error: null,
        attempts: run.ai.attempts + 1,
      };
      await persist();
      try {
        run.enrichmentError = null;
        await enrich(run, s, ownController.signal, force);
      } catch (error) {
        run.enrichmentError = ownController.signal.aborted
          ? '研究范围切换'
          : error.message;
      }
      if (ownController.signal.aborted) throw Error('研究范围切换');
      job.phase = 'summarizing';
      const modelStarted = Date.now();
      try {
        const summary = await summarize(run, ownController.signal);
        run.ai = {
          ...run.ai,
          ...summary,
          status: 'complete',
          error: null,
          elapsedMs: Date.now() - modelStarted,
        };
      } catch (error) {
        run.ai = {
          ...run.ai,
          status: 'fallback',
          summary: '',
          observations: [],
          elapsedMs: Date.now() - modelStarted,
          error: ownController.signal.aborted
            ? '研究范围已切换，保留本轮规则结果'
            : error.name === 'TimeoutError'
              ? 'AI归纳超时，已保留规则结果，下轮检查重试'
              : error.name === 'TypeError'
                ? 'AI服务暂时无法连接，已保留规则结果'
                : error.name === 'SyntaxError'
                  ? 'AI服务返回格式异常，已保留规则结果'
                  : error.message,
        };
      }
      run.completedAt = now();
      lastCheck = {
        date,
        threshold,
        at: now(),
        unchanged: Boolean(unchanged),
        error: null,
      };
    } catch {
      if (run && ownController.signal.aborted)
        run.ai = {
          ...run.ai,
          status: 'fallback',
          error: '研究范围切换，保留本轮规则结果',
          summary: '',
          observations: [],
        };
      if (!ownController.signal.aborted)
        lastCheck = {
          date,
          threshold,
          at: now(),
          unchanged: false,
          error:
            '本轮行情读取或计算失败，保留上一轮研究结果；请检查行情连接与日期',
        };
    } finally {
      await persist();
      job = null;
      controller = null;
      if (pending && !stopped) {
        const next = pending;
        pending = null;
        // Start without awaiting, so a queued model call cannot hold this one open.
        void work(next);
      }
    }
  }

  function enqueue(reason, force = false) {
    if (stopped) return;
    const task = {
      ...currentScope(),
      reason,
      force,
      followLatest: config.followLatest,
    };
    if (job) {
      if (!sameScope(job, task) || controller?.signal.aborted) {
        pending = task;
        controller?.abort();
      } else if (force) pending = task;
      return;
    }
    void work(task);
  }

  async function configure(input) {
    const action = input.action || 'watch';
    if (!['watch', 'refresh', 'pause', 'resume'].includes(action))
      throw Error('不支持的研究操作');
    const o = options(input);
    const changed =
      config.date !== o.date ||
      config.threshold !== o.threshold ||
      (typeof input.followLatest === 'boolean' &&
        input.followLatest !== config.followLatest);
    config = { ...config, date: o.date, threshold: o.threshold };
    if (typeof input.followLatest === 'boolean')
      config.followLatest = input.followLatest;
    if (action === 'pause') {
      config.enabled = false;
      pending = null;
    }
    if (action === 'resume') config.enabled = true;
    // No await before scheduling: closely spaced UI selections keep the latest scope.
    if (action === 'refresh') enqueue('manual', true);
    else if (
      config.enabled &&
      (changed || action === 'resume' || !latestFor(currentScope()))
    )
      enqueue('selection');
    await persist();
    return view(o);
  }
  return {
    view,
    configure,
    markdown(scope, id) {
      const run = view(scope, id).latest;
      if (!run) throw Error('当前日期和阈值尚未生成研究结果');
      return { markdown: researchMarkdown(run), id: run.id, date: run.date };
    },
    onMonitor(scope) {
      if (config.enabled && sameScope(scope, currentScope()))
        enqueue('monitor');
    },
    start() {
      if (timer) return;
      if (config.enabled) enqueue('startup');
      timer = setInterval(() => {
        if (!config.enabled || job) return;
        if (
          !sameScope(lastCheck, currentScope()) ||
          Date.now() - new Date(lastCheck.at).getTime() >=
            config.interval * 1000
        )
          enqueue('scheduled');
      }, 3000);
      timer.unref();
    },
    stop() {
      stopped = true;
      clearInterval(timer);
      pending = null;
      controller?.abort();
    },
  };
}
