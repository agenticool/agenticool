import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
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
  } finally {
    process.env.PATH = savedPath;
  }
  const bundle = fileURLToPath(
    new URL('../../../freshness/dist/check.mjs', import.meta.url),
  );
  /** @type {[string, number, string][]} */
  const cases = [
    [fresh, 0, ''],
    [generated, 1, 'Generated agent definitions'],
    [synced, 1, 'Synced repository files'],
  ];
  for (const [sha, expected, message] of cases) {
    const result = spawnSync(process.execPath, [bundle], {
      env: { ...env, GITHUB_SHA: sha },
      cwd: bin,
      encoding: 'utf8',
    });
    assert.equal(result.status, expected, result.stderr);
    assert.ok(result.stderr.includes(message));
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
