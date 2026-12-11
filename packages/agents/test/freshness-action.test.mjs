import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { generate, sync } from '@agenticool/agents';
import { runFreshness } from '../src/freshness-action.mjs';
import { consumer, other } from './helpers.mjs';

test('source and standalone bundle check the PR merge SHA without running consumer code or persisting credentials', () => {
  const base = consumer(other, {
    'package.json': '{"scripts":{"postinstall":"touch SHOULD_NOT_RUN"}}',
    '.gitattributes': '* filter=evil',
    '.gitmodules':
      '[submodule "evil"]\npath = evil\nurl = https://attacker.invalid/x',
  });
  generate(base);
  sync(base);
  /** @param {string[]} args */
  const git = (...args) =>
    execFileSync('git', ['-C', base, ...args], { encoding: 'utf8' }).trim();
  git('add', '.');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'Fresh',
  );
  const fresh = git('rev-parse', 'HEAD');
  writeFileSync(join(base, '.agents/review.md'), 'stale generated');
  git('add', '.');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'Stale generated',
  );
  const generated = git('rev-parse', 'HEAD');
  generate(base);
  writeFileSync(join(base, '.github/labels.json'), '{}');
  git('add', '.');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'Stale sync',
  );
  const synced = git('rev-parse', 'HEAD');
  const outside = mkdtempSync(join(tmpdir(), 'freshness-outside-'));
  const secret = 'SYNTHETIC_EXTERNAL_CONTENT_DO_NOT_LOG';
  writeFileSync(join(outside, 'private.json'), secret);
  /** @type {string[]} */
  const unsafe = [];
  const commitUnsafe = () => {
    git('add', '.');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '-qm',
      'Unsafe checkout fixture',
    );
    unsafe.push(git('rev-parse', 'HEAD'));
  };
  for (const path of [
    '.agents/policy.json',
    '.agents',
    '.github',
    '.codex/agents',
  ]) {
    const target = join(base, path);
    const backup = join(outside, 'backup');
    cpSync(target, backup, { recursive: true });
    rmSync(target, { recursive: true });
    symlinkSync(
      path.endsWith('.json') ? join(outside, 'private.json') : outside,
      target,
    );
    commitUnsafe();
    rmSync(target);
    cpSync(backup, target, { recursive: true });
    rmSync(backup, { recursive: true });
  }
  const policyPath = join(base, '.agents/policy.json');
  const originalPolicy = readFileSync(policyPath, 'utf8');
  for (const path of [
    join(outside, 'private.json'),
    '../outside/private.json',
    'nested/link/../../private.json',
  ]) {
    const value = JSON.parse(originalPolicy);
    value.binding.docs.triage = path;
    writeFileSync(policyPath, JSON.stringify(value));
    commitUnsafe();
  }
  writeFileSync(policyPath, secret);
  commitUnsafe();
  writeFileSync(policyPath, originalPolicy);
  symlinkSync('.', join(base, 'cycle'));
  commitUnsafe();
  rmSync(join(base, 'cycle'));
  symlinkSync('missing', join(base, 'dangling'));
  commitUnsafe();
  rmSync(join(base, 'dangling'));
  sync(base);
  symlinkSync('AGENTS.md', join(base, 'internal-link'));
  mkdirSync(join(base, 'fixture-tree/nested'), { recursive: true });
  writeFileSync(join(base, 'fixture-tree/nested/data.txt'), 'ordinary fixture');
  symlinkSync('fixture-tree', join(base, 'alias-a'));
  symlinkSync('fixture-tree', join(base, 'alias-b'));
  git('add', '.');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'Contained link',
  );
  const contained = git('rev-parse', 'HEAD');
  const bin = mkdtempSync(join(tmpdir(), 'freshness-git-'));
  const log = join(bin, 'git-log');
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  const wrapper = join(bin, 'git');
  writeFileSync(
    wrapper,
    `#!${process.execPath}
const {spawnSync} = require('node:child_process');
const {appendFileSync, readFileSync} = require('node:fs');
let args = process.argv.slice(2);
appendFileSync(${JSON.stringify(log)}, JSON.stringify({args, cwd:process.cwd(), header:process.env.GIT_CONFIG_VALUE_0, config:args.includes('checkout') ? readFileSync('.git/config','utf8') : ''})+'\\n');
if (args.includes('fetch')) args[args.indexOf('origin')] = ${JSON.stringify(base)};
const r=spawnSync(${JSON.stringify(realGit)},args,{stdio:'inherit'});
process.exit(r.status ?? 1);
`,
  );
  chmodSync(wrapper, 0o755);
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    GITHUB_REPOSITORY: 'example/other',
    GITHUB_SHA: fresh,
    GITHUB_EVENT_NAME: 'pull_request',
    GITHUB_SERVER_URL: 'https://github.com',
    INPUT_TOKEN: 'test-token-not-a-secret',
    // Consumer-controlled payload destinations and hooks must not be consulted.
    GITHUB_EVENT_PATH: join(bin, 'does-not-exist'),
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'core.hooksPath',
    GIT_CONFIG_VALUE_0: '/attacker/hooks',
  };
  const savedPath = process.env.PATH;
  process.env.PATH = env.PATH;
  try {
    assert.equal(runFreshness(env), 0);
    assert.equal(runFreshness({ ...env, GITHUB_SHA: generated }), 1);
    assert.equal(runFreshness({ ...env, GITHUB_SHA: synced }), 1);
    assert.equal(runFreshness({ ...env, GITHUB_SHA: contained }), 0);
    for (const sha of unsafe)
      assert.throws(() => runFreshness({ ...env, GITHUB_SHA: sha }), {
        message: 'Freshness check failed: invalid or unsafe checkout data',
      });
  } finally {
    process.env.PATH = savedPath;
  }
  const bundle = fileURLToPath(
    new URL('../../../freshness/dist/check.mjs', import.meta.url),
  );
  const inspectedLog = join(bin, 'inspected-log');
  const preload = join(bin, 'count-inspections.mjs');
  writeFileSync(
    preload,
    `
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const original = fs.readdirSync;
fs.readdirSync = function (...args) {
  const target = fs.realpathSync(args[0]);
  if (/[/]fixture-tree([/]nested)?$/.test(target))
    fs.appendFileSync(${JSON.stringify(inspectedLog)}, target + '\\n');
  return original.apply(this, args);
};
syncBuiltinESMExports();
`,
  );
  const source = fileURLToPath(
    new URL('../src/freshness-entry.mjs', import.meta.url),
  );
  for (const entry of [source, bundle]) {
    writeFileSync(inspectedLog, '');
    const result = spawnSync(process.execPath, ['--import', preload, entry], {
      env: { ...env, GITHUB_SHA: contained },
      cwd: bin,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    const inspected = readFileSync(inspectedLog, 'utf8').trim().split('\n');
    assert.equal(
      inspected.length,
      2,
      'each canonical fixture directory is read once',
    );
    assert.equal(new Set(inspected).size, 2);
  }
  /** @type {[string, number, string][]} */
  const cases = [
    [fresh, 0, ''],
    [generated, 1, 'Generated agent definitions'],
    [synced, 1, 'Synced repository files'],
    [contained, 0, ''],
    ...unsafe.map(
      (sha) =>
        /** @type {[string, number, string]} */ ([
          sha,
          1,
          'Freshness action failed; check the workflow inputs and checkout data',
        ]),
    ),
  ];
  for (const [sha, expected, message] of cases) {
    const result = spawnSync(process.execPath, [bundle], {
      env: { ...env, GITHUB_SHA: sha },
      cwd: bin,
      encoding: 'utf8',
    });
    assert.equal(result.status, expected, result.stderr);
    assert.ok(result.stderr.includes(message));
    assert.ok(!`${result.stdout}${result.stderr}`.includes(secret));
    assert.ok(!`${result.stdout}${result.stderr}`.includes(outside));
  }
  const records = readFileSync(log, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  for (const record of records) {
    if (record.args.includes('-C')) continue;
    if (record.args.includes('fetch')) {
      assert.match(record.header, /^AUTHORIZATION: basic /);
      assert.equal(record.args.at(-1).length, 40);
    } else assert.equal(record.header, undefined);
    assert.ok(!record.config.includes('extraheader'));
    assert.ok(!existsSync(record.cwd), 'temporary checkout is removed');
  }
  assert.ok(!existsSync(join(base, 'SHOULD_NOT_RUN')));
  assert.throws(
    () => runFreshness({ ...env, PATH: '/does-not-exist', GITHUB_SHA: fresh }),
    /Git init failed/,
  );
});

test('invalid event, revision, host, and missing token fail before checkout', () => {
  const env = {
    GITHUB_EVENT_NAME: 'push',
    GITHUB_REPOSITORY: 'example/other',
    GITHUB_SHA: 'a'.repeat(40),
    GITHUB_SERVER_URL: 'https://github.com',
    INPUT_TOKEN: 'token',
  };
  for (const patch of [
    { GITHUB_EVENT_NAME: 'pull_request_target' },
    { GITHUB_EVENT_NAME: undefined },
    { GITHUB_SHA: '--upload-pack=evil' },
    { GITHUB_SHA: undefined },
    { GITHUB_REPOSITORY: undefined },
    { GITHUB_REPOSITORY: 'https://attacker.invalid/repo' },
    { GITHUB_SERVER_URL: 'https://attacker.invalid' },
    { INPUT_TOKEN: undefined },
  ])
    assert.throws(() => runFreshness({ ...env, ...patch }));
});
