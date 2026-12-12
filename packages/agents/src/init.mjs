// First-time setup refuses existing instruction files before writing anything.
import { existsSync, lstatSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { originRepository, POLICY_PATH } from '@agenticool/core';
import { generate } from './generate.mjs';
import { sync } from './sync.mjs';

/** @param {string} [base] the consumer repository root */
export function init(base = process.cwd()) {
  for (const path of [
    'CLAUDE.md',
    'AGENTS.md',
    'opencode.json',
    'AGENTICOOL.md',
  ])
    if (lstatSync(join(base, path), { throwIfNoEntry: false }))
      throw new Error(
        `${path} already exists. Use the ac-migrate skill (see @agenticool/agents README migration guide) to preserve existing rules and migrate onto AGENTICOOL.md.`,
      );
  // Resolve the origin before leaving any setup files in a non-repository.
  originRepository(base);
  if (!existsSync(join(base, POLICY_PATH))) {
    mkdirSync(join(base, '.agents'), { recursive: true });
    writeFileSync(
      join(base, POLICY_PATH),
      '{\n  "binding": { "features": {} }\n}\n',
    );
  }
  return [...new Set([POLICY_PATH, ...generate(base), ...sync(base)])].sort();
}
