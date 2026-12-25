import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { render } from '@agenticool/agents';
import { FIXTURE, inBoth, section } from './helpers.mjs';

const rendered = render(FIXTURE);
const roles = ['.claude/agents/ac-stacker.md', '.codex/agents/ac-stacker.toml'];

/** @param {string} cwd @param {...string} args */
function git(cwd, ...args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/** @param {string} repo @param {string} file */
function commit(repo, file) {
  writeFileSync(join(repo, file), file);
  git(repo, 'add', file);
  git(
    repo,
    '-c',
    'user.name=Stack test',
    '-c',
    'user.email=stack@example.org',
    'commit',
    '-qm',
    file,
  );
  return git(repo, 'rev-parse', 'HEAD');
}

for (const [index, path] of inBoth(
  'ac-stack/references/stateless.md',
).entries()) {
  const tool = index === 0 ? 'Claude' : 'Codex';
  const reference = rendered.get(path);
  const role = rendered.get(roles[index]);
  const delegate = section(
    rendered.get(path.replace('references/stateless.md', 'SKILL.md')),
    'Delegate a stateless operation',
  );
  assert.ok(reference);
  assert.ok(role);

  test(`${tool} delegates once and returns authority before the caller reconciles`, () => {
    assert.ok(role.includes(path));
    assert.match(delegate, /no write authority/);
    assert.match(delegate, /checked out in any worktree/);
    assert.match(delegate, /--role ac-stacker/);
    assert.match(
      delegate,
      index === 0 ? /subagent_type: ac-stacker/ : /agent_type: ac-stacker/,
    );
    assert.match(delegate, /confirming that the agent has stopped/);
    assert.match(delegate, /Write authority: released.*git update-ref/s);
    assert.match(delegate, /stop on an unaccounted-for head or base/);
    assert.match(
      reference,
      /Only change an existing open PR explicitly authorized by number, old base, and new base/,
    );
    assert.match(reference, /GitHub's base edit has no expected-head lease/);
  });

  for (const extension of ['available', 'unavailable']) {
    test(`${tool} can build and sync from explicit refs with gh stack ${extension}`, (t) => {
      const root = mkdtempSync(join(tmpdir(), 'agenticool-stack-'));
      t.after(() => rmSync(root, { recursive: true, force: true }));
      const remote = join(root, 'remote.git');
      const human = join(root, 'human');
      const owner = join(root, 'owner');
      const stacker = join(root, 'stacker');
      const other = join(root, 'other worktree');
      const upstream = join(root, 'upstream');
      const trunk = 'refs/heads/main';
      const first = 'refs/heads/agent/97-first';
      const second = 'refs/heads/agent/97-second';
      const blocked = 'refs/heads/agent/98-other';
      git(root, 'init', '-q', '--bare', '-b', 'main', remote);
      git(root, 'init', '-q', '-b', 'main', human);
      git(human, 'remote', 'add', 'origin', remote);
      const original = commit(human, 'trunk.txt');
      git(human, 'push', 'origin', 'main');

      git(human, 'worktree', 'add', '-b', 'agent/97-first', owner, original);
      const lower = commit(owner, 'lower.txt');
      git(owner, 'switch', '-c', 'agent/97-second');
      const upper = commit(owner, 'upper.txt');
      git(owner, 'branch', 'unrelated', upper);
      git(owner, 'worktree', 'add', '-b', 'agent/98-other', other, original);
      git(owner, 'push', 'origin', blocked);
      git(owner, 'config', 'rebase.updateRefs', 'true');
      git(owner, 'config', 'user.name', 'Stack test');
      git(owner, 'config', 'user.email', 'stack@example.org');
      git(owner, 'worktree', 'add', '--detach', stacker, original);
      assert.deepEqual(git(stacker, 'rev-parse', 'HEAD'), original);

      const sharedState = join(human, '.git', 'gh-stack.json');
      const otherState = join(
        git(other, 'rev-parse', '--absolute-git-dir'),
        'gh-stack-rebase-state',
      );
      const commands = [
        ...reference.matchAll(/^\x60\x60\x60bash\n([\s\S]*?)^\x60\x60\x60$/gm),
      ].map((match) => match[1].trim());
      const [checks, fetch, probe, rebase, push, patch] = commands;
      const apiCalls = join(root, 'api');
      const env = {
        ...process.env,
        remote_url: remote,
        trunk_ref: trunk,
        extension_status: extension === 'available' ? '0' : '1',
        api_calls: apiCalls,
      };
      // The fake CLI rejects every extension operation other than the probe.
      const fakeGh = `gh() {
        if [ "$*" = 'stack --help' ]; then
          return "$extension_status"
        fi
        printf '%s\\n' "$*" >> "$api_calls"
        [ "$*" = 'api --hostname github.com -X PATCH repos/octo-user/widgets/pulls/20 -f base=main' ]
      }`;
      /** @param {string} script @param {Record<string, string>} vars */
      const run = (script, vars = {}) =>
        spawnSync('bash', ['-ec', `${fakeGh}\n${checks}\n${script}`], {
          cwd: stacker,
          env: { ...env, ...vars },
          encoding: 'utf8',
        });
      /** @param {string} script @param {Record<string, string>} vars */
      function ok(script, vars = {}) {
        const result = run(script, vars);
        assert.equal(result.status, 0, result.stderr);
        return result.stdout.trim();
      }

      assert.equal(ok(probe), `gh stack ${extension}`);
      assert.match(
        run('verify_target', { branch_ref: trunk }).stderr,
        /Cannot write trunk/,
      );
      assert.ok(
        run('verify_target', { branch_ref: blocked }).stderr.includes(
          'other worktree',
        ),
      );
      assert.ok(
        run('verify_target', { branch_ref: second }).stderr.includes(owner),
      );
      git(owner, 'switch', '--detach', upper);
      const localRefs = git(owner, 'show-ref');
      const remoteHead = (/** @type {string} */ ref) =>
        git(remote, 'rev-parse', ref);

      // Build on a cold start. No registry file or prior stack identifier exists.
      for (const [branch, parent, head] of [
        [first, original, lower],
        [second, lower, upper],
      ]) {
        ok(
          `verify_target
            verify_remote "$branch_ref" "$expected_remote"
            git merge-base --is-ancestor "$parent" "$new_head"
            git switch --detach "$new_head"
            ${push}`,
          { branch_ref: branch, expected_remote: '', new_head: head, parent },
        );
        assert.equal(remoteHead(branch), head);
      }

      // GitHub can squash-merge the lower PR without changing local trunk.
      git(root, 'clone', '-q', remote, upstream);
      git(upstream, 'merge', '--squash', 'origin/agent/97-first');
      const nextTrunk = commit(upstream, 'squash.txt');
      git(upstream, 'push', 'origin', 'main');
      assert.notEqual(
        spawnSync('git', ['cat-file', '-e', nextTrunk], { cwd: stacker })
          .status,
        0,
      );
      writeFileSync(sharedState, 'existing stack metadata\n');
      writeFileSync(otherState, 'existing linked-worktree metadata\n');

      // Sync the surviving layer using the merged layer's old head as its boundary.
      ok(
        `verify_remote "$trunk_ref" "$new_parent"
          ${fetch}
          verify_target
          verify_remote "$branch_ref" "$expected_remote"
          git merge-base --is-ancestor "$old_parent" "$old_head"
          ${rebase}`,
        {
          source_ref: trunk,
          branch_ref: second,
          expected_remote: upper,
          old_head: upper,
          old_parent: lower,
          new_parent: nextTrunk,
        },
      );
      const synced = git(stacker, 'rev-parse', 'HEAD');
      assert.equal(git(stacker, 'rev-parse', 'HEAD^'), nextTrunk);
      assert.equal(git(stacker, 'show', 'HEAD:upper.txt'), 'upper.txt');
      ok(
        `verify_target
          verify_remote "$branch_ref" "$expected_remote"
          ${push}`,
        { branch_ref: second, expected_remote: upper, new_head: synced },
      );
      assert.equal(remoteHead(second), synced);
      ok(patch, { repo: 'octo-user/widgets', pr: '20', new_base: 'main' });
      assert.equal(
        readFileSync(apiCalls, 'utf8'),
        'api --hostname github.com -X PATCH repos/octo-user/widgets/pulls/20 -f base=main\n',
      );

      // A remote move after inspection must fail the original lease.
      ok('verify_remote "$branch_ref" "$expected_remote"', {
        branch_ref: second,
        expected_remote: synced,
      });
      git(
        upstream,
        'push',
        'origin',
        `${nextTrunk}:${second}`,
        `--force-with-lease=${second}:${synced}`,
      );
      const raced = run(push, {
        branch_ref: second,
        expected_remote: synced,
        new_head: upper,
      });
      assert.notEqual(raced.status, 0);
      assert.match(raced.stderr, /stale info/);
      assert.equal(remoteHead(second), nextTrunk);
      assert.equal(remoteHead(first), lower);
      assert.equal(remoteHead(blocked), original);
      assert.equal(git(owner, 'show-ref'), localRefs);
      assert.equal(git(owner, 'rev-parse', 'HEAD'), upper);
      assert.equal(git(human, 'symbolic-ref', 'HEAD'), trunk);
      assert.equal(git(human, 'rev-parse', 'HEAD'), original);
      assert.equal(git(other, 'symbolic-ref', 'HEAD'), blocked);
      assert.equal(git(other, 'rev-parse', 'HEAD'), original);
      assert.equal(git(human, 'status', '--porcelain'), '');
      assert.equal(git(other, 'status', '--porcelain'), '');
      assert.equal(
        readFileSync(sharedState, 'utf8'),
        'existing stack metadata\n',
      );
      assert.equal(
        readFileSync(otherState, 'utf8'),
        'existing linked-worktree metadata\n',
      );
    });
  }
}
