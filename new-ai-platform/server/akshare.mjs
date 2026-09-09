import { execFile } from 'node:child_process';
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AKSHARE_WATCHLIST, normalizeAkshare } from '../lib/akshare-data.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cacheFile = resolve(root, '.cache/akshare/daily.json');
let pending;
const cacheDuration = 5 * 60 * 1000;

async function fetchDaily(force) {
  if (!force) {
    try {
      const cache = JSON.parse(await readFile(cacheFile, 'utf8'));
      if (
        cache.schema === 1 &&
        Date.now() - cache.time < cacheDuration &&
        Object.keys(cache.errors).length === 0
      )
        return { ...cache, cache: true };
    } catch {}
  }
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
    child.stdin.end(JSON.stringify(AKSHARE_WATCHLIST.map((a) => a.id)));
  });
  const data = { ...result, schema: 1, time: Date.now(), cache: false };
  await mkdir(dirname(cacheFile), { recursive: true });
  const temporary = cacheFile + '.tmp';
  await writeFile(temporary, JSON.stringify(data));
  await rename(temporary, cacheFile);
  return data;
}

export async function loadAkshare(cutoff, force = false) {
  if (!pending)
    pending = fetchDaily(force).finally(() => {
      pending = null;
    });
  const raw = await pending;
  const assets = [],
    errors = [];
  for (const asset of AKSHARE_WATCHLIST) {
    try {
      if (raw.errors[asset.id])
        throw Error(`AKShare请求失败（${raw.errors[asset.id]}）`);
      assets.push({
        ...normalizeAkshare(asset, raw.series[asset.id], cutoff),
        fetchedAt: new Date(raw.time).toISOString(),
        cache: raw.cache,
        providerVersion: raw.version,
      });
    } catch (error) {
      errors.push({
        ...asset,
        message: error.message,
        endpoint: 'AKShare/futures_zh_daily_sina',
      });
    }
  }
  return { assets, errors };
}
