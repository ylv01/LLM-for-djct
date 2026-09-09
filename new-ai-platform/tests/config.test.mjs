import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { loadConfig } from '../scripts/config.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'new-ai-config-test-'));
  assert.equal(dirname(resolve(root)), resolve(tmpdir()));
  assert.ok(basename(root).startsWith('new-ai-config-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'secrets'));
  writeFileSync(
    join(root, '.env'),
    'LLM_MODEL=shared-model\nLLM_API_KEY=shared-test-key\nDJDATA_BASE_URL=https://example.invalid\n',
  );
  return root;
}
test('shared defaults work without any personal credentials', (t) => {
  const env = loadConfig(fixture(t), {});
  assert.equal(env.LLM_MODEL, 'shared-model');
  assert.equal(env.DJDATA_ACCESS_TOKEN, undefined);
});
test('personal token file and shell overrides load without changing shared config', (t) => {
  const root = fixture(t);
  writeFileSync(join(root, '.env.local'), 'LLM_MODEL=local-model\n');
  writeFileSync(
    join(root, 'secrets/djdata.env'),
    'DJDATA_ACCESS_TOKEN=test-access\nDJDATA_REFRESH_TOKEN=test-refresh\n',
  );
  const env = loadConfig(root, {
    LLM_MODEL: 'shell-model',
    DJDATA_ACCESS_TOKEN: 'shell-access',
  });
  assert.equal(env.LLM_MODEL, 'shell-model');
  assert.equal(env.DJDATA_ACCESS_TOKEN, 'shell-access');
  assert.equal(env.DJDATA_REFRESH_TOKEN, 'test-refresh');
  assert.equal(loadConfig(root, {}).LLM_MODEL, 'local-model');
});
test('personal tokens are rejected in tracked shared env', (t) => {
  const root = fixture(t);
  writeFileSync(join(root, '.env'), 'DJDATA_ACCESS_TOKEN=test-access\n');
  assert.throws(() => loadConfig(root, {}), /个人DJDATA令牌/);
});
test('personal token file cannot override unrelated shared settings', (t) => {
  const root = fixture(t);
  writeFileSync(join(root, 'secrets/djdata.env'), 'LLM_MODEL=wrong-file\n');
  assert.throws(() => loadConfig(root, {}), /仅接受/);
});
