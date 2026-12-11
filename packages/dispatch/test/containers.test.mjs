import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { reconcileContainers, runContainers } from '@agenticool/dispatch';

const repository = 'acme/widgets';
/** @param {number} number @param {string} state @param {number[]} [children] @param {number} [parent] */
const issue = (number, state, children = [], parent) => ({
  number,
  state,
  children,
  parent,
  url: `https://api.github.com/repos/${repository}/issues/${number}`,
  html_url: `https://github.com/${repository}/issues/${number}`,
});

// This function also runs as a fake gh executable in the CLI test.
/** @param {Record<string, any>} db @param {string[]} args */
function respond(db, args) {
  const path = args.find((arg) => arg.startsWith('repos/'));
  if (!path || path.includes('projects'))
    throw new Error(`Unexpected request ${args}`);
  const match = path.match(/issues(?:\/(\d+))?(?:\/(parent|sub_issues))?/);
  if (!match) throw new Error(path);
  const [, number, relation] = match;
  const found = db[number];
  if (!number)
    return {
      body: Object.values(db).filter((value) => value.state === 'open'),
    };
  if (args.includes('PATCH')) {
    found.state = args.find((arg) => arg.startsWith('state='))?.split('=')[1];
    found.reason = args.find((arg) => arg.startsWith('state_reason='));
    return { body: found };
  }
  if (relation === 'parent')
    return found.parent
      ? { body: db[found.parent] }
      : { status: 404, body: { message: 'No parent issue found' } };
  if (relation === 'sub_issues')
    return {
      body: found.children.map((/** @type {number} */ child) => db[child]),
    };
  return { body: found };
}

/** @param {any[]} issues */
function fake(issues) {
  const db = Object.fromEntries(issues.map((value) => [value.number, value]));
  /** @type {string[][]} */
  const calls = [];
  const run = (/** @type {string} */ command, /** @type {string[]} */ args) => {
    assert.equal(command, 'gh');
    assert.equal(args[0], 'api');
    calls.push(args);
    const { status = 200, body } = respond(db, args);
    const stdout = `HTTP/2 ${status} OK\n\n${JSON.stringify(body)}`;
    if (status >= 400)
      throw Object.assign(new Error('gh failed'), { stdout, status: 1 });
    return stdout;
  };
  return { db, calls, run };
}

test('closing the last leaf closes every ancestor with completed reason', () => {
  const gh = fake([
    issue(1, 'closed', [], 2),
    issue(2, 'open', [1], 3),
    issue(3, 'open', [2]),
  ]);
  const changes = reconcileContainers({ repository, issue: 1, run: gh.run });
  assert.equal(changes.length, 2);
  for (const number of [2, 3]) {
    assert.equal(gh.db[number].state, 'closed');
    assert.equal(gh.db[number].reason, 'state_reason=completed');
  }
});

test('reopening a leaf reopens all closed ancestors', () => {
  const gh = fake([
    issue(1, 'open', [], 2),
    issue(2, 'closed', [1], 3),
    issue(3, 'closed', [2]),
  ]);
  assert.equal(
    runContainers(['1', '--repo', repository], { run: gh.run }).length,
    2,
  );
  assert.equal(gh.db[2].state, 'open');
  assert.equal(gh.db[3].state, 'open');
  assert.equal(gh.db[2].reason, undefined);
});

test('mixed child states leave open containers open and still visit ancestors', () => {
  const gh = fake([
    issue(1, 'closed', [], 2),
    issue(2, 'open', [1, 4], 3),
    issue(3, 'closed', [2]),
    issue(4, 'open'),
  ]);
  assert.equal(
    reconcileContainers({ repository, issue: 1, run: gh.run }).length,
    1,
  );
  assert.equal(gh.db[2].state, 'open');
  assert.equal(gh.db[3].state, 'open');
});

test('a sweep closes nested containers in any list order and skips leaves and PRs', () => {
  const gh = fake([
    issue(1, 'open', [2]),
    issue(2, 'open', [3], 1),
    issue(3, 'closed', [], 2),
    issue(4, 'open'),
    { ...issue(5, 'open'), pull_request: {} },
  ]);
  assert.equal(
    runContainers(['--sweep', '--repo', repository], { run: gh.run }).length,
    2,
  );
  assert.equal(gh.db[1].state, 'closed');
  assert.equal(gh.db[2].state, 'closed');
  assert.equal(gh.db[4].state, 'open');
  assert.ok(
    !gh.calls.some((args) => args.includes('repos/acme/widgets/issues/5')),
  );
});

test('a sweep repairs closed ancestors of open leaves', () => {
  const gh = fake([issue(1, 'open', [], 2), issue(2, 'closed', [1])]);
  assert.equal(
    reconcileContainers({ repository, sweep: true, run: gh.run }).length,
    1,
  );
  assert.equal(gh.db[2].state, 'open');
});

test('lists follow pagination, including a later open child and a later container', () => {
  const gh = fake([
    issue(1, 'closed', [], 2),
    issue(2, 'open', [1, 3]),
    issue(3, 'open'),
  ]);
  const run = (/** @type {string} */ cmd, /** @type {string[]} */ args) => {
    const path = args.find((arg) => arg.startsWith('repos/'));
    if (path === `repos/${repository}/issues?state=open&per_page=100`)
      return `HTTP/2 200 OK\nLink: <https://api.github.com/repos/${repository}/issues?state=open&page=2>; rel="next"\n\n[]`;
    if (path === `repos/${repository}/issues?state=open&page=2`)
      return `HTTP/2 200 OK\n\n${JSON.stringify([gh.db[2]])}`;
    if (path === `repos/${repository}/issues/2/sub_issues?per_page=100`)
      return `HTTP/2 200 OK\nLink: <https://api.github.com/repos/${repository}/issues/2/sub_issues?page=2>; rel="next"\n\n${JSON.stringify([gh.db[1]])}`;
    if (path === `repos/${repository}/issues/2/sub_issues?page=2`)
      return `HTTP/2 200 OK\n\n${JSON.stringify([gh.db[3]])}`;
    return gh.run(cmd, args);
  };
  assert.deepEqual(reconcileContainers({ repository, sweep: true, run }), []);
  assert.equal(gh.db[2].state, 'open');
});

test('unexpected API failures and parent cycles fail the command', () => {
  const run = () => {
    throw Object.assign(new Error('gh failed'), {
      stdout: 'HTTP/2 403 Forbidden\n\n{"message":"Forbidden"}',
      status: 1,
    });
  };
  assert.throws(
    () => reconcileContainers({ repository, issue: 1, run }),
    /HTTP 403/,
  );
  const gh = fake([issue(1, 'open', [], 2), issue(2, 'open', [1], 1)]);
  assert.throws(
    () => reconcileContainers({ repository, issue: 1, run: gh.run }),
    /cycle/,
  );
  const failingParent = (
    /** @type {string} */ cmd,
    /** @type {string[]} */ args,
  ) =>
    args.some((arg) => arg.endsWith('/parent')) ? run() : gh.run(cmd, args);
  assert.throws(
    () => reconcileContainers({ repository, issue: 1, run: failingParent }),
    /HTTP 403/,
  );
  const pr = fake([{ ...issue(1, 'open'), pull_request: {} }]);
  assert.throws(
    () => reconcileContainers({ repository, issue: 1, run: pr.run }),
    /pull request/,
  );
});

test('CLI rejects ambiguous scope and malformed issue/repository before calling gh', () => {
  for (const args of [
    [],
    ['1', '--sweep'],
    ['1', '2'],
    ['abc'],
    ['0'],
    ['9007199254740992'],
  ])
    assert.throws(
      () => runContainers(args),
      /Give one issue|positive safe integer/,
    );
  assert.throws(() => runContainers(['1', '--repo', 'bad']), /owner\/repo/);
});

test('CLI runs the sweep against a fake gh executable without policy or project secrets', () => {
  const base = mkdtempSync(join(tmpdir(), 'dispatch-containers-'));
  const db = join(base, 'db.json');
  writeFileSync(
    db,
    JSON.stringify({ 1: issue(1, 'closed', [], 2), 2: issue(2, 'open', [1]) }),
  );
  const gh = join(base, 'gh');
  writeFileSync(
    gh,
    `#!${process.execPath}\nconst fs = require('node:fs');\nconst db = JSON.parse(fs.readFileSync(process.env.FAKE_DB, 'utf8'));\nconst respond = ${respond.toString()};\nconst {status = 200, body} = respond(db, process.argv.slice(2));\nfs.writeFileSync(process.env.FAKE_DB, JSON.stringify(db));\nconsole.log('HTTP/2 ' + status + ' OK\\n\\n' + JSON.stringify(body));\nprocess.exitCode = status >= 400 ? 1 : 0;\n`,
  );
  chmodSync(gh, 0o755);
  const bin = fileURLToPath(
    new URL('../bin/agenticool-dispatch.mjs', import.meta.url),
  );
  const result = spawnSync(
    process.execPath,
    [bin, 'containers', '--sweep', '--repo', repository],
    {
      cwd: base,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${base}:${process.env.PATH}`, FAKE_DB: db },
    },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /issues\/2: closed/);
  assert.equal(JSON.parse(readFileSync(db, 'utf8'))[2].state, 'closed');
  const help = spawnSync(process.execPath, [bin, 'containers', '--help'], {
    encoding: 'utf8',
  });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--sweep/);
});
