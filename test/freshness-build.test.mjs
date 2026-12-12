import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('freshness build includes runtime resources and rejects stale bundles and templates', () => {
  const base = mkdtempSync(join(tmpdir(), 'freshness-build-'));
  for (const directory of [
    'agents/src',
    'agents/sources/nested',
    'agents/templates',
    'core/src',
  ])
    mkdirSync(join(base, 'packages', directory), { recursive: true });
  const files = {
    'agents/src/freshness-entry.mjs': 'console.log("fixture");\n',
    'agents/sources/nested/check.md': 'Source',
    'agents/templates/template.md': 'Template',
    'agents/package.json':
      '{"version":"1.0.0","dependencies":{"@agenticool/core":"^1.0.0"}}',
    'core/src/defaults.json': '{}',
    'core/src/policy.schema.json': '{}',
  };
  for (const [path, content] of Object.entries(files))
    writeFileSync(join(base, 'packages', path), content);
  const script = fileURLToPath(
    new URL('../scripts/build-freshness-action.mjs', import.meta.url),
  );
  /** @param {string[]} args */
  const run = (...args) =>
    spawnSync(process.execPath, [script, ...args], {
      cwd: base,
      encoding: 'utf8',
    });
  assert.equal(run().status, 0);
  assert.match(
    readFileSync(join(base, 'freshness/dist/check.mjs'), 'utf8'),
    /fixture/,
  );
  for (const [path, content] of Object.entries(files).filter(
    ([path]) => !path.includes('/src/') && !path.endsWith('package.json'),
  ))
    assert.equal(
      readFileSync(join(base, path.replace('agents/', 'freshness/')), 'utf8'),
      content,
    );
  assert.equal(
    readFileSync(join(base, 'freshness/dist/defaults.json'), 'utf8'),
    '{}',
  );
  assert.equal(run('--check').status, 0);
  const metadata = join(base, 'freshness/package.json');
  assert.deepEqual(JSON.parse(readFileSync(metadata, 'utf8')), {
    type: 'module',
    version: '1.0.0',
  });
  writeFileSync(
    join(base, 'packages/agents/package.json'),
    '{"version":"2.0.0","dependencies":{"@agenticool/core":"^2.0.0"}}',
  );
  assert.equal(run('--check').status, 1, 'release metadata must stay current');
  const config = JSON.parse(
    readFileSync(
      new URL('../release-please-config.json', import.meta.url),
      'utf8',
    ),
  );
  const [extra] = config.packages['packages/agents']['extra-files'];
  assert.deepEqual(extra, {
    type: 'json',
    path: '/freshness/package.json',
    jsonpath: '$.version',
  });
  writeFileSync(
    join(base, extra.path.slice(1)),
    `${JSON.stringify({ ...JSON.parse(readFileSync(metadata, 'utf8')), version: '2.0.0' }, null, 2)}\n`,
  );
  assert.equal(run('--check').status, 0);
  renameSync(
    join(base, 'packages/agents/sources/nested/check.md'),
    join(base, 'packages/agents/sources/nested/renamed.md'),
  );
  renameSync(
    join(base, 'packages/agents/templates/template.md'),
    join(base, 'packages/agents/templates/renamed.md'),
  );
  const obsolete = run('--check');
  assert.equal(obsolete.status, 1);
  assert.match(obsolete.stderr, /Freshness artifact has obsolete files/);
  assert.equal(run().status, 0);
  assert.ok(!existsSync(join(base, 'freshness/sources/nested/check.md')));
  assert.ok(!existsSync(join(base, 'freshness/templates/template.md')));
  assert.equal(
    readFileSync(join(base, 'freshness/sources/nested/renamed.md'), 'utf8'),
    'Source',
  );
  assert.equal(
    readFileSync(join(base, 'freshness/templates/renamed.md'), 'utf8'),
    'Template',
  );
  assert.equal(run('--check').status, 0);
  for (const path of ['dist/check.mjs', 'templates/renamed.md']) {
    writeFileSync(join(base, 'freshness', path), 'stale');
    const result = run('--check');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Freshness artifact is stale/);
    assert.equal(run().status, 0);
  }
});
