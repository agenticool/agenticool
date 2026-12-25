import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { runWorktree } from '../src/worktrees.mjs';

/** @param {import('node:test').TestContext} t */
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'ac-cleanup-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, 'repo');
  mkdirSync(repo);
  /** @param {string[]} args */
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  git('init');
  git('remote', 'add', 'origin', 'https://github.com/owner/repo.git');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  writeFileSync(
    join(repo, '.gitignore'),
    'node_modules/\n.env\n node_modules/\n',
  );
  git('add', '.');
  git('commit', '-m', 'initial');
  const head = git('rev-parse', 'HEAD');
  const path = join(root, 'delivery');
  git('worktree', 'add', '-b', 'delivery', path);
  let moved = false;
  /** @param {string[]} args */
  const run = (...args) =>
    runWorktree(args, {
      base: repo,
      api: () => ({
        state: 'open',
        draft: false,
        head: {
          sha: moved ? 'a'.repeat(40) : head,
          ref: 'delivery',
          repo: { full_name: 'owner/repo' },
        },
        base: { repo: { full_name: 'owner/repo' } },
      }),
    });
  const register = (source = 'codex') =>
    JSON.parse(
      run('register', path, '--owner', 'test', '--received-from', source),
    );
  /** @param {string} id @param {string[]} args */
  const handoff = (id, ...args) =>
    run(
      'handoff',
      id,
      '--pr',
      'https://github.com/owner/repo/pull/1',
      '--branch',
      'delivery',
      '--head',
      head,
      ...args,
    );
  return {
    root,
    repo,
    path,
    head,
    git,
    run,
    register,
    handoff,
    moveHead: () => {
      moved = true;
    },
  };
}

for (const source of ['claude', 'codex'])
  test(`${source} handoff cleanup is opt-in, supports dry run and repeat`, (t) => {
    const f = fixture(t);
    const { run } = f;
    const { run: id } = f.register(source);
    assert.match(run('cleanup', id), /not enabled/);
    f.git('config', '--local', 'agenticool.worktreeCleanup', 'true');
    assert.match(run('cleanup', id), /active/);
    assert.equal(f.register().run, id);
    assert.throws(
      () =>
        run('register', f.path, '--owner', 'other', '--received-from', source),
      /active delivery/,
    );
    f.handoff(id);
    assert.match(run('cleanup', id, '--keep'), /keep/);
    assert.match(run('cleanup', id, '--dry-run'), /Would remove/);
    assert.ok(existsSync(f.path));
    assert.match(run('cleanup', id), /Removed/);
    assert.match(run('cleanup', id), /Already removed/);
    assert.equal(f.git('rev-parse', 'delivery'), f.head);
  });

for (const reason of [
  'keep',
  'moved',
  'untracked',
  'ignored',
  'unpushed',
  'dirty',
  'inside',
  'lock',
])
  test(`preserves ${reason} worktrees`, (t) => {
    const f = fixture(t);
    const { run: id } = f.register();
    f.git('config', '--local', 'agenticool.worktreeCleanup', 'true');
    f.handoff(id, ...(reason === 'keep' ? ['--keep'] : []));
    if (reason === 'moved') f.moveHead();
    if (reason === 'untracked') writeFileSync(join(f.path, 'notes'), 'keep');
    if (reason === 'ignored') writeFileSync(join(f.path, '.env'), 'secret');
    if (reason === 'dirty')
      writeFileSync(join(f.path, '.gitignore'), 'changed');
    if (reason === 'unpushed')
      execFileSync(
        'git',
        ['-C', f.path, 'commit', '--allow-empty', '-m', 'local'],
        { stdio: 'pipe' },
      );
    if (reason === 'lock')
      mkdirSync(join(f.repo, '.git', 'agenticool-worktrees', 'lock'));
    const result =
      reason === 'inside'
        ? runWorktree(['cleanup', id], { base: f.path })
        : f.run('cleanup', id);
    assert.match(result, /Skipped/);
    assert.ok(existsSync(f.path));
  });

test('validates registrations and commands, and creates an owned worktree', (t) => {
  const f = fixture(t);
  assert.match(f.run('--help'), /register/);
  assert.throws(() => f.run('unknown'), /worktree create/);
  assert.throws(() => f.run('cleanup', '../bad'), /Invalid run/);
  assert.throws(() => f.run('cleanup', 'a'.repeat(36)), /Unknown worktree/);
  assert.throws(
    () => f.run('register', f.repo, '--owner', 'x', '--received-from', 'codex'),
    /linked worktree/,
  );
  assert.throws(() => f.run('register', f.path), /Missing/);
  assert.throws(() => f.register('unknown'), /Unknown ownership/);
  const newPath = join(f.root, 'created');
  const record = JSON.parse(
    f.run('create', newPath, 'created', f.head, '--owner', 'x'),
  );
  assert.equal(record.source, 'agenticool');
  assert.ok(existsSync(newPath));
  f.git('config', '--local', 'agenticool.worktreeCleanup', 'true');
  assert.match(f.run('cleanup', record.run), /active/);
  assert.ok(existsSync(f.path));
});

test('allows rework registration while old handoff cannot remove it', (t) => {
  const f = fixture(t);
  f.git('config', '--local', 'agenticool.worktreeCleanup', 'true');
  const old = f.register();
  f.handoff(old.run);
  assert.throws(() => f.handoff(old.run), /already recorded/);
  const next = f.register();
  assert.notEqual(next.run, old.run);
  assert.match(f.run('cleanup', old.run), /identity changed/);
  assert.match(f.run('cleanup', next.run), /active/);
});

test('disposable dependencies may be removed, missing paths are safe', (t) => {
  const f = fixture(t);
  f.git('config', '--local', 'agenticool.worktreeCleanup', 'true');
  const record = f.register();
  f.handoff(record.run);
  mkdirSync(join(f.path, 'node_modules'));
  writeFileSync(join(f.path, 'node_modules', 'cache'), 'cache');
  assert.match(f.run('cleanup', record.run), /Removed/);
});

test('preserves ignored filenames with leading whitespace', (t) => {
  const f = fixture(t);
  f.git('config', '--local', 'agenticool.worktreeCleanup', 'true');
  const record = f.register();
  f.handoff(record.run);
  mkdirSync(join(f.path, ' node_modules'));
  const config = join(f.path, ' node_modules', 'config');
  writeFileSync(config, 'keep');
  assert.match(f.run('cleanup', record.run), /ignored files outside/);
  assert.ok(existsSync(config));
});

test('cleanup stays outside descendants whose name starts with two dots', (t) => {
  const f = fixture(t);
  f.git('config', '--local', 'agenticool.worktreeCleanup', 'true');
  const record = f.register();
  f.handoff(record.run);
  const base = join(f.path, '..scratch');
  mkdirSync(base);
  assert.match(
    runWorktree(['cleanup', record.run], {
      base,
      api: () => {
        throw new Error('Must skip before PR lookup');
      },
    }),
    /outside the worktree/,
  );
  assert.ok(existsSync(f.path));
});

test('collapses disposable dependency listings larger than the process output buffer', (t) => {
  const f = fixture(t);
  f.git('config', '--local', 'agenticool.worktreeCleanup', 'true');
  const record = f.register();
  f.handoff(record.run);
  const dependencies = join(f.path, 'node_modules');
  mkdirSync(dependencies);
  for (let i = 0; i < 9000; i++)
    writeFileSync(join(dependencies, `${i}-${'x'.repeat(120)}`), 'cache');
  const raw = execFileSync(
    'git',
    [
      '-C',
      f.path,
      'ls-files',
      '--others',
      '--ignored',
      '--exclude-standard',
      '-z',
    ],
    { maxBuffer: 4 * 1024 * 1024 },
  );
  assert.ok(raw.length > 1024 * 1024);
  assert.match(f.run('cleanup', record.run), /Removed/);
});
