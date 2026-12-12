import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { check, init, POINTERS, syncCheck } from '@agenticool/agents';
import { clone, consumer, other } from './helpers.mjs';

const BIN = fileURLToPath(
  new URL('../bin/agenticool-agents.mjs', import.meta.url),
);

test('init in an empty clone creates pointers, defaults, and current generated files', () => {
  const base = clone('example/empty');
  const result = spawnSync(process.execPath, [BIN, 'init'], {
    cwd: base,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const paths = result.stdout.trim().split('\n');
  for (const path of [
    'AGENTICOOL.md',
    'CLAUDE.md',
    'AGENTS.md',
    'opencode.json',
    '.agents/policy.json',
    '.claude/agents/ac-implementer.md',
    '.codex/agents/ac-implementer.toml',
  ])
    assert.ok(paths.includes(path), path);
  for (const [path, pointer] of Object.entries(POINTERS))
    assert.equal(readFileSync(join(base, path), 'utf8'), `${pointer}\n`);
  assert.deepEqual(
    JSON.parse(readFileSync(join(base, 'opencode.json'), 'utf8')),
    { instructions: ['AGENTICOOL.md'] },
  );
  assert.deepEqual(
    JSON.parse(readFileSync(join(base, '.agents/policy.json'), 'utf8')),
    { binding: { features: {} } },
  );
  assert.deepEqual(check(base), []);
  assert.deepEqual(syncCheck(base), []);
  const checked = spawnSync(process.execPath, [BIN, 'check'], {
    cwd: base,
    encoding: 'utf8',
  });
  assert.equal(checked.status, 0, checked.stderr);
});

test('init refuses each existing instruction file without writing anything', () => {
  for (const path of [
    'CLAUDE.md',
    'AGENTS.md',
    'opencode.json',
    'AGENTICOOL.md',
  ]) {
    const base = clone('example/empty');
    writeFileSync(join(base, path), 'own content');
    const before = readdirSync(base);
    const result = spawnSync(process.execPath, [BIN, 'init'], {
      cwd: base,
      encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(`${path} already exists`));
    assert.match(result.stderr, /ac-migrate skill/);
    assert.match(result.stderr, /migration guide/);
    assert.deepEqual(readdirSync(base), before);
    assert.equal(readFileSync(join(base, path), 'utf8'), 'own content');
    assert.equal(existsSync(join(base, '.agents')), false);
  }
});

test('init refuses dangling instruction symlinks before creating any outputs', () => {
  for (const path of [
    'CLAUDE.md',
    'AGENTS.md',
    'opencode.json',
    'AGENTICOOL.md',
  ]) {
    const base = clone('example/empty');
    const target = 'missing-instructions';
    symlinkSync(target, join(base, path));
    const before = readdirSync(base);
    const result = spawnSync(process.execPath, [BIN, 'init'], {
      cwd: base,
      encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(`${path} already exists`));
    assert.match(result.stderr, /ac-migrate skill/);
    assert.match(result.stderr, /migration guide/);
    assert.deepEqual(readdirSync(base), before);
    assert.equal(readlinkSync(join(base, path)), target);
    assert.equal(existsSync(join(base, target)), false);
    for (const output of ['.agents', '.claude', '.codex'])
      assert.equal(existsSync(join(base, output)), false, output);
  }
});

test('init preserves a configured policy', () => {
  const base = consumer(other);
  const before = readFileSync(join(base, '.agents/policy.json'), 'utf8');
  init(base);
  assert.equal(readFileSync(join(base, '.agents/policy.json'), 'utf8'), before);
  assert.deepEqual(syncCheck(base), []);
});
