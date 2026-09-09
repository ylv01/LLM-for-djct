import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

export const PERSONAL_KEYS = ['DJDATA_ACCESS_TOKEN', 'DJDATA_REFRESH_TOKEN'];

/** Shared defaults < machine overrides < personal token file < shell environment. */
export function loadConfig(root, target = process.env) {
  const combined = {};
  for (const filename of ['.env', '.env.local', 'secrets/djdata.env']) {
    let text;
    try {
      text = readFileSync(resolve(root, filename), 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT' && filename !== '.env') continue;
      throw error;
    }
    const values = parseEnv(text.replace(/^\uFEFF/, ''));
    if (
      filename === '.env' &&
      PERSONAL_KEYS.some((key) => Object.hasOwn(values, key))
    ) {
      throw new Error(
        '个人DJDATA令牌只能填写在 secrets/djdata.env 中，不能放在共享 .env 中',
      );
    }
    if (
      filename === 'secrets/djdata.env' &&
      Object.keys(values).some((key) => !PERSONAL_KEYS.includes(key))
    ) {
      throw new Error(
        'secrets/djdata.env 仅接受 DJDATA_ACCESS_TOKEN 和 DJDATA_REFRESH_TOKEN',
      );
    }
    Object.assign(combined, values);
  }
  for (const [key, value] of Object.entries(combined)) {
    if (target[key] === undefined) target[key] = value;
  }
  return target;
}
