import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
const cwd = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const children = [];
function launch(args) {
  const p = spawn(process.execPath, args, {
    cwd,
    stdio: 'inherit',
    windowsHide: true,
  });
  children.push(p);
  p.on('exit', (code) => {
    if (code && !stopping) {
      console.error('服务异常退出', code);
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
launch(['scripts/start-api.mjs']);
launch([
  'node_modules/vinext/dist/cli.js',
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
