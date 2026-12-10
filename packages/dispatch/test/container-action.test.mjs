import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parse } from 'yaml';

const root = fileURLToPath(new URL('../../../', import.meta.url));

/** @param {string} event @param {any} payload @param {Record<string, string | undefined>} [overrides] @param {boolean} [source] */
function invoke(event, payload, overrides = {}, source = false) {
  const base = mkdtempSync(join(tmpdir(), 'container-action-'));
  const db = join(base, 'db.json');
  const eventPath = join(base, 'event.json');
  const state = payload.action === 'reopened' ? 'open' : 'closed';
  writeFileSync(
    db,
    JSON.stringify({
      1: { number: 1, state, parent: 2, children: [] },
      2: {
        number: 2,
        state: state === 'open' ? 'closed' : 'open',
        parent: 3,
        children: [1],
      },
      3: {
        number: 3,
        state: state === 'open' ? 'closed' : 'open',
        children: [2],
      },
      4: { number: 4, state: 'open', children: [] },
      5: { number: 5, state: 'open', children: [], pull_request: {} },
    }),
  );
  writeFileSync(eventPath, JSON.stringify(payload));
  const gh = join(base, 'gh');
  writeFileSync(
    gh,
    `#!${process.execPath}
const fs = require('node:fs');
if (process.env.GH_TOKEN !== 'fixture-token') throw new Error('Missing action token');
const args = process.argv.slice(2);
const path = args.find(arg => arg.startsWith('repos/'));
if (!path || !path.startsWith('repos/acme/widgets/issues')) throw new Error('Unexpected API request');
const db = JSON.parse(fs.readFileSync(process.env.FAKE_DB, 'utf8'));
const [, number, relation] = path.match(/issues(?:\\/(\\d+))?(?:\\/(parent|sub_issues))?/);
let body;
let status = process.env.FAIL_API ? 403 : 200;
const issue = n => ({...db[n], url: 'https://api.github.com/repos/acme/widgets/issues/' + n, html_url: 'https://github.com/acme/widgets/issues/' + n});
if (!number) body = Object.keys(db).filter(n => db[n].state === 'open').map(issue);
else if (args.includes('PATCH')) {
  db[number].state = args.find(arg => arg.startsWith('state=')).split('=')[1];
  db[number].reason = args.find(arg => arg.startsWith('state_reason='));
  body = issue(number);
} else if (relation === 'parent') {
  status = db[number].parent ? status : 404;
  body = db[number].parent ? issue(db[number].parent) : {};
} else if (relation === 'sub_issues') body = db[number].children.map(issue);
else body = issue(number);
fs.writeFileSync(process.env.FAKE_DB, JSON.stringify(db));
console.log('HTTP/2 ' + status + ' OK\\n\\n' + JSON.stringify(body));
process.exitCode = status >= 400 ? 1 : 0;
`,
  );
  chmodSync(gh, 0o755);
  const bundle = join(base, 'containers.mjs');
  for (const name of ['containers.mjs', 'defaults.json', 'policy.schema.json'])
    copyFileSync(join(root, 'dist', name), join(base, name));
  const result = spawnSync(
    process.execPath,
    [
      source
        ? join(root, 'packages/dispatch/src/container-action.mjs')
        : bundle,
    ],
    {
      cwd: base,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: base,
        INPUT_TOKEN: 'fixture-token',
        GH_TOKEN: 'wrong-token',
        GITHUB_EVENT_NAME: event,
        GITHUB_EVENT_PATH: eventPath,
        GITHUB_REPOSITORY: 'acme/widgets',
        FAKE_DB: db,
        ...overrides,
      },
    },
  );
  return { ...result, db: JSON.parse(readFileSync(db, 'utf8')) };
}

for (const source of [false, true]) {
  test(`${source ? 'source' : 'isolated bundle'} handles nested close/reopen and both sweeps`, () => {
    /** @type {[string, any, string][]} */
    const cases = [
      ['issues', { action: 'closed', issue: { number: 1 } }, 'closed'],
      ['issues', { action: 'reopened', issue: { number: 1 } }, 'open'],
      ['schedule', {}, 'closed'],
      ['workflow_dispatch', {}, 'closed'],
    ];
    for (const [event, payload, expected] of cases) {
      const result = invoke(event, payload, {}, source);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.db[2].state, expected);
      assert.equal(result.db[3].state, expected);
      assert.equal(result.db[4].state, 'open');
      assert.equal(result.db[5].state, 'open');
      assert.equal(
        result.db[2].reason,
        expected === 'closed' ? 'state_reason=completed' : undefined,
      );
    }
  });

  test(`${source ? 'source' : 'bundle'} rejects unsupported events, invalid input and API failures`, () => {
    /** @type {[string, any, Record<string, string | undefined>, RegExp][]} */
    const cases = [
      ['push', {}, {}, /Unsupported event/],
      ['issues', { action: 'opened' }, {}, /Only issues/],
      ['issues', { action: 'closed' }, {}, /issue number/],
      [
        'issues',
        { action: 'closed', issue: { number: 0 } },
        {},
        /issue number/,
      ],
      ['schedule', {}, { INPUT_TOKEN: '' }, /token input/],
      ['schedule', {}, { GITHUB_EVENT_PATH: undefined }, /request failed/],
      ['schedule', {}, { GITHUB_REPOSITORY: undefined }, /owner\/repo/],
      ['schedule', {}, { FAIL_API: '1' }, /HTTP 403/],
    ];
    for (const [event, payload, env, message] of cases) {
      const result = invoke(event, payload, env, source);
      assert.equal(result.status, 1);
      assert.match(result.stderr, message);
      assert.ok(!result.stderr.includes('fixture-token'));
    }
  });
}

test('action metadata selects the committed Node runtime bundle and built-in token', () => {
  const action = parse(readFileSync(join(root, 'action.yml'), 'utf8'));
  assert.deepEqual(action.runs, {
    using: 'node24',
    main: 'dist/containers.mjs',
  });
  assert.equal(action.inputs.token.default, '${{ github.token }}');
});
