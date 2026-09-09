import { execFile } from 'node:child_process';
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSupportedSymbol } from '../lib/futures-supplement.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cacheFile = resolve(root, '.cache/akshare/supplements.json');
let queue = Promise.resolve();
const cacheDuration = 5 * 60 * 1000;

async function fetchDaily(symbols, force) {
  let cache = { series: {} };
  try {
    cache = JSON.parse(await readFile(cacheFile, 'utf8'));
  } catch {}
  const missing = symbols.filter(
    (symbol) =>
      force ||
      !Array.isArray(cache.series?.[symbol]?.rows) ||
      Date.now() - cache.series[symbol].time >= cacheDuration,
  );
  if (!missing.length)
    return {
      series: Object.fromEntries(symbols.map((s) => [s, cache.series[s].rows])),
      errors: {},
    };
  // The public-data worker does not receive company tokens or LLM credentials.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^(DJDATA_|LLM_)/i.test(key),
    ),
  );
  const result = await new Promise((resolveResult, reject) => {
    const child = execFile(
      process.env.AKSHARE_PYTHON || 'python',
      [resolve(root, 'scripts/akshare-worker.py')],
      {
        cwd: root,
        env: { ...env, PYTHONIOENCODING: 'utf-8' },
        windowsHide: true,
        timeout: 120000,
        maxBuffer: 12 * 1024 * 1024,
      },
      (error, stdout) => {
        if (error)
          return reject(
            Error(
              error.killed
                ? 'AKShare取数超时，请重试'
                : 'AKShare启动失败，请检查Python路径并安装requirements-akshare.txt',
            ),
          );
        try {
          const data = JSON.parse(stdout);
          if (!data.series || !data.errors) throw Error('invalid response');
          resolveResult(data);
        } catch {
          reject(Error('AKShare返回格式错误'));
        }
      },
    );
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(missing));
  });
  cache.series ??= {};
  for (const [symbol, rows] of Object.entries(result.series))
    cache.series[symbol] = { rows, time: Date.now() };
  await mkdir(dirname(cacheFile), { recursive: true });
  const temporary = cacheFile + '.tmp';
  await writeFile(temporary, JSON.stringify(cache));
  await rename(temporary, cacheFile);
  return {
    series: Object.fromEntries(
      symbols
        .filter((s) => !result.errors[s] && cache.series[s])
        .map((s) => [s, cache.series[s].rows]),
    ),
    errors: result.errors,
  };
}

export function loadAkshareSeries(symbols, force = false) {
  if (
    !Array.isArray(symbols) ||
    !symbols.length ||
    symbols.length > 24 ||
    symbols.some((s) => !isSupportedSymbol(s))
  )
    return Promise.reject(Error('无效的期货补充合约'));
  const task = queue.then(() =>
    fetchDaily(
      [...new Set(symbols)].sort((a, b) => a.localeCompare(b)),
      force,
    ),
  );
  queue = task.catch(() => {});
  return task;
}
