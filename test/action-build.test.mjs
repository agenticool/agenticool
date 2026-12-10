import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('action build emits runtime resources and rejects stale artifacts', () => {
  const base = mkdtempSync(join(tmpdir(), 'action-build-'));
  mkdirSync(join(base, 'packages/dispatch/src'), { recursive: true });
  mkdirSync(join(base, 'packages/core/src'), { recursive: true });
  writeFileSync(
    join(base, 'packages/dispatch/src/container-action.mjs'),
    'console.log("fixture");\n',
  );
  for (const name of ['defaults.json', 'policy.schema.json'])
    writeFileSync(join(base, 'packages/core/src', name), '{}\n');
  const script = fileURLToPath(
    new URL('../scripts/build-containers-action.mjs', import.meta.url),
  );
  /** @param {string[]} args */
  const run = (...args) =>
    spawnSync(process.execPath, [script, ...args], {
      cwd: base,
      encoding: 'utf8',
    });
  assert.equal(run().status, 0);
  assert.match(
    readFileSync(join(base, 'dist/containers.mjs'), 'utf8'),
    /fixture/,
  );
  assert.equal(readFileSync(join(base, 'dist/defaults.json'), 'utf8'), '{}\n');
  assert.equal(run('--check').status, 0);
  for (const name of ['containers.mjs', 'defaults.json']) {
    writeFileSync(join(base, 'dist', name), 'stale');
    const stale = run('--check');
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, /Action bundle is stale/);
    assert.equal(run().status, 0);
  }
});
