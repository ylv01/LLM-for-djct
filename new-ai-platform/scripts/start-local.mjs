import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
const cwd = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function portAvailable(port) {
  return new Promise((resolvePort, reject) => {
    const probe = createServer();
    probe.once('error', (error) => {
      if (error.code === 'EADDRINUSE') resolvePort(false);
      else reject(error);
    });
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolvePort(true)));
  });
}

// Check both ports before spawning either child or replacing runtime.json.
const [frontendFree, apiFree] = await Promise.all([
  portAvailable(3000),
  portAvailable(8788),
]);
if (!frontendFree || !apiFree) {
  console.log('检测到端口已被占用，本次未启动新服务。');
  if (!frontendFree && !apiFree) {
    console.log(
      '3000 和 8788 均已占用。如果是本项目，直接打开 http://127.0.0.1:3000/ 即可。',
    );
  } else if (!frontendFree) {
    console.log(
      '3000 已占用、8788 空闲。如果前端是本项目，在当前目录运行 npm run api 补启动后端。',
    );
  } else {
    console.log(
      '8788 已占用、3000 空闲。如果后端是本项目，在当前目录运行 npm run dev 补启动前端。',
    );
  }
  process.exit(0);
}
const children = [];
function launch(args) {
  const p = spawn(process.execPath, args, {
    cwd,
    stdio: 'inherit',
    windowsHide: true,
  });
  children.push(p);
  p.on('error', (error) => {
    console.error('服务启动失败', error.message);
    process.exitCode = 1;
    stop();
  });
  p.on('exit', (code) => {
    if (!stopping) {
      console.error('服务异常退出', code);
      process.exitCode = code || 1;
      stop();
    }
  });
  return p;
}
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
launch([resolve(cwd, 'scripts/start-api.mjs')]);
launch([
  resolve(cwd, 'node_modules/vinext/dist/cli.js'),
  'dev',
  '--host',
  '127.0.0.1',
  '--port',
  '3000',
]);
mkdirSync(resolve(cwd, '.cache'), { recursive: true });
writeFileSync(
  resolve(cwd, '.cache/runtime.json'),
  JSON.stringify(
    {
      pid: process.pid,
      children: children.map((c) => c.pid),
      startedAt: new Date().toISOString(),
      entry: resolve(cwd, 'scripts/start-local.mjs'),
    },
    null,
    2,
  ),
);
