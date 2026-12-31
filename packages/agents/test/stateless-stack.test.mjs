import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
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
  const [reconcile, resume] = [
    ...delegate.matchAll(/^\x60\x60\x60bash\n([\s\S]*?)^\x60\x60\x60$/gm),
  ].map((match) => match[1].trim());
  assert.ok(reconcile);
  assert.ok(resume);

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
      const syncer = join(root, 'syncer');
      const otherRemote = join(root, 'wrong-remote.git');
      const other = join(root, 'other worktree');
      const held = join(root, 'held worktree');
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
      git(root, 'init', '-q', '--bare', '-b', 'main', otherRemote);
      git(owner, 'remote', 'set-url', '--push', 'origin', remote);
      git(owner, 'config', `url.${otherRemote}.pushInsteadOf`, remote);
      assert.equal(git(owner, 'remote', 'get-url', '--push', 'origin'), remote);

      const sharedState = join(human, '.git', 'gh-stack.json');
      const otherState = join(
        git(other, 'rev-parse', '--absolute-git-dir'),
        'gh-stack-rebase-state',
      );
      const commands = [
        ...reference.matchAll(/^\x60\x60\x60bash\n([\s\S]*?)^\x60\x60\x60$/gm),
      ].map((match) => match[1].trim());
      const [checks, bootstrap, probe, rebase, push, prChecks] = commands;
      const apiCalls = join(root, 'api');
      const prBase = join(root, 'pr-base');
      const prHead = join(root, 'pr-head');
      const env = {
        ...process.env,
        remote_url: remote,
        trunk_ref: trunk,
        extension_status: extension === 'available' ? '0' : '1',
        api_calls: apiCalls,
        pr_base: prBase,
        pr_head: prHead,
        repo: 'octo-user/widgets',
        pr: '20',
      };
      // Listing extensions never dispatches the installed command.
      const fakeGh = `gh() {
        if [ "$*" = 'extension list' ]; then
          if [ "$extension_status" = 0 ]; then
            printf 'gh stack\\tgithub/gh-stack\\tv0.2.1\\n'
          else
            printf 'gh stack\\tlocal\\tdev\\n'
            printf 'gh other\\tgithub/gh-stack\\tv0.2.1\\n'
          fi
          return
        fi
        printf '%s\\n' "$*" >> "$api_calls"
        case "$*" in
          'api --hostname github.com repos/octo-user/widgets/pulls/10 --jq '*)
            printf 'closed\\ttrue\\tocto-user/widgets\\tagent/97-first\\t%s\\tocto-user/widgets\\t%s\\t%s\\n' "$merged_head" "$merged_base" "$merged_commit"
            ;;
          'api --hostname github.com repos/octo-user/widgets/pulls/20 --jq '*)
            printf 'open\\tocto-user/widgets\\tagent/97-second\\t%s\\tocto-user/widgets\\t%s\\n' "$(cat "$pr_head")" "$(cat "$pr_base")"
            ;;
          'api --hostname github.com -X PATCH repos/octo-user/widgets/pulls/20 -f base=main')
            printf 'main' > "$pr_base"
            if [ -n "$move_ref" ]; then
              git --git-dir="$remote_url" update-ref "$move_ref" "$move_sha"
              if [ "$move_ref" = "$branch_ref" ]; then
                printf '%s' "$move_sha" > "$pr_head"
              fi
            fi
            ;;
          *) return 1 ;;
        esac
      }`;
      let writer = stacker;
      /** @param {string} script @param {Record<string, string>} vars */
      const run = (script, vars = {}, cwd = writer) =>
        spawnSync(
          'bash',
          ['-ec', `${fakeGh}\n${checks}\n${prChecks}\n${script}`],
          {
            cwd,
            env: { ...env, ...vars },
            encoding: 'utf8',
          },
        );
      /** @param {string} script @param {Record<string, string>} vars */
      function ok(script, vars = {}, cwd = writer) {
        const result = run(script, vars, cwd);
        assert.equal(result.status, 0, result.stderr);
        return result.stdout.trim();
      }

      git(owner, 'config', `url.${otherRemote}.insteadOf`, remote);
      const rewritten = run('verify_transport', {}, owner);
      assert.notEqual(rewritten.status, 0);
      assert.match(rewritten.stderr, /rewrote the stack transport destination/);
      git(owner, 'config', '--unset', `url.${otherRemote}.insteadOf`);
      ok(bootstrap, { stacker_path: stacker, trunk_sha: original }, owner);
      assert.equal(git(stacker, 'rev-parse', 'HEAD'), original);
      assert.equal(ok(probe), `gh stack ${extension}`);
      assert.equal(existsSync(apiCalls), false);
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
      git(owner, 'worktree', 'add', held, 'agent/97-second');
      const pausedRebase = spawnSync(
        'git',
        [
          '-c',
          'rebase.updateRefs=false',
          'rebase',
          '--exec',
          'false',
          '--onto',
          original,
          lower,
        ],
        { cwd: held, encoding: 'utf8' },
      );
      assert.notEqual(pausedRebase.status, 0);
      assert.match(pausedRebase.stderr, /execution failed/);
      assert.equal(git(held, 'branch', '--show-current'), '');
      const heldRef = {
        branch_ref: second,
        expected_remote: '',
        new_head: upper,
      };
      assert.match(run('verify_target', heldRef).stderr, /held by rebase/);
      assert.ok(run(push, heldRef).stderr.includes(held));
      assert.match(
        run(
          reconcile,
          { ...heldRef, recorded_local: upper, returned_head: lower },
          owner,
        ).stderr,
        /held by rebase/,
      );
      assert.equal(git(owner, 'rev-parse', second), upper);
      git(held, 'rebase', '--abort');

      git(held, 'bisect', 'start', upper, original);
      assert.equal(git(held, 'branch', '--show-current'), '');
      assert.match(
        run('verify_target', heldRef).stderr,
        /held by BISECT_START/,
      );
      ok('verify_target', { branch_ref: first });
      git(held, 'bisect', 'reset');
      git(held, 'switch', '-c', 'agent/97-rebase-holder');
      const pausedRefUpdate = spawnSync(
        'git',
        [
          'rebase',
          '--update-refs',
          '--exec',
          'false',
          '--onto',
          original,
          lower,
        ],
        { cwd: held, encoding: 'utf8' },
      );
      assert.notEqual(pausedRefUpdate.status, 0);
      assert.match(pausedRefUpdate.stderr, /execution failed/);
      assert.equal(git(held, 'branch', '--show-current'), '');
      assert.match(
        run('verify_target', heldRef).stderr,
        /held by rebase-merge\/update-refs/,
      );
      assert.ok(run(push, heldRef).stderr.includes(held));
      assert.match(
        run(
          reconcile,
          { ...heldRef, recorded_local: upper, returned_head: lower },
          owner,
        ).stderr,
        /held by rebase-merge\/update-refs/,
      );
      assert.equal(git(owner, 'rev-parse', second), upper);
      git(held, 'rebase', '--abort');
      git(held, 'switch', '--detach', upper);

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

      assert.equal(git(otherRemote, 'for-each-ref'), '');

      // GitHub can squash-merge a lower PR and delete its branch.
      git(root, 'clone', '-q', remote, upstream);
      git(upstream, 'merge', '--squash', 'origin/agent/97-first');
      const nextTrunk = commit(upstream, 'squash.txt');
      git(
        upstream,
        'push',
        'origin',
        'main',
        `${lower}:refs/pull/10/head`,
        `:${first}`,
      );
      assert.notEqual(
        spawnSync('git', ['cat-file', '-e', nextTrunk], { cwd: owner }).status,
        0,
      );
      writeFileSync(sharedState, 'existing stack metadata\n');
      writeFileSync(otherState, 'existing linked-worktree metadata\n');

      // A separate sync starts at the live trunk without a tracking ref update.
      ok(bootstrap, { stacker_path: syncer, trunk_sha: nextTrunk }, owner);
      writer = syncer;
      assert.equal(git(syncer, 'rev-parse', 'HEAD'), nextTrunk);
      assert.equal(git(owner, 'show-ref'), localRefs);
      ok('verify_remote "$branch_ref" ""', { branch_ref: first });
      assert.equal(remoteHead('refs/pull/10/head'), lower);

      const syncInputs = {
        branch_ref: second,
        expected_remote: upper,
        old_head: upper,
        old_parent: lower,
        old_parent_ref: first,
        new_parent: nextTrunk,
        merged_pr: '10',
        merged_head: lower,
        merged_base: 'main',
        merged_base_ref: trunk,
        trunk_sha: nextTrunk,
        merge_commit: nextTrunk,
        merged_commit: nextTrunk,
      };
      assert.match(
        run(rebase, { ...syncInputs, old_head: lower }).stderr,
        /does not contain the verified head/,
      );
      assert.match(
        run(rebase, {
          ...syncInputs,
          old_head: lower,
          unpublished_authorized: 'yes',
        }).stderr,
        /does not contain the verified head/,
      );
      assert.equal(git(syncer, 'rev-parse', 'HEAD'), nextTrunk);

      assert.match(
        run('verify_merged_anchor', { ...syncInputs, merged_head: original })
          .stderr,
        /Merged PR #10 verification failed/,
      );

      // A PR can merge into an intermediate base that later reaches trunk.
      const intermediateMerge = git(
        syncer,
        'commit-tree',
        `${lower}^{tree}`,
        '-p',
        original,
        '-p',
        lower,
        '-m',
        'Merge into stack base',
      );
      const trunkMerge = git(
        syncer,
        'commit-tree',
        `${nextTrunk}^{tree}`,
        '-p',
        nextTrunk,
        '-p',
        intermediateMerge,
        '-m',
        'Merge stack base into trunk',
      );
      const nestedMerge = {
        ...syncInputs,
        merged_base: 'agent/97-base',
        merged_base_ref: 'refs/heads/agent/97-base',
        merge_commit: intermediateMerge,
        merged_commit: intermediateMerge,
        new_parent: trunkMerge,
        trunk_sha: trunkMerge,
      };
      ok(
        `verify_merged_anchor
${rebase}`,
        nestedMerge,
      );
      assert.equal(git(syncer, 'rev-parse', 'HEAD^'), trunkMerge);
      assert.equal(git(syncer, 'show', 'HEAD:upper.txt'), 'upper.txt');
      assert.match(
        run('verify_merged_anchor', { ...nestedMerge, merged_base_ref: trunk })
          .stderr,
        /Merged PR #10 verification failed/,
      );
      assert.equal(
        run('verify_merged_anchor', { ...nestedMerge, trunk_sha: nextTrunk })
          .status,
        1,
      );
      git(syncer, 'switch', '--detach', nextTrunk);

      // Sync uses the merged PR's retained head as the boundary.
      ok(
        `verify_remote "$trunk_ref" "$new_parent"
          verify_merged_anchor
          verify_target
          verify_remote "$branch_ref" "$expected_remote"
          git merge-base --is-ancestor "$old_parent" "$old_head"
          ${rebase}`,
        syncInputs,
      );
      const synced = git(syncer, 'rev-parse', 'HEAD');
      assert.equal(git(syncer, 'rev-parse', 'HEAD^'), nextTrunk);
      assert.equal(git(syncer, 'show', 'HEAD:upper.txt'), 'upper.txt');
      ok(
        `verify_target
          verify_remote "$branch_ref" "$expected_remote"
          ${push}`,
        { branch_ref: second, expected_remote: upper, new_head: synced },
      );
      assert.equal(remoteHead(second), synced);

      const prInputs = {
        branch_ref: second,
        verified_head: synced,
        new_parent: nextTrunk,
        old_base: 'agent/97-first',
        new_base: 'main',
      };
      const returnInputs = {
        ...prInputs,
        returned_head: synced,
        recorded_local: upper,
        delivery_head: upper,
        accounted_head: upper,
      };
      const recover = `verify_target
        verify_remote "$branch_ref" "$returned_head"
        current_pr=$(read_pr_state)
        verify_pr "$current_pr" "$new_base"
        ${reconcile}
        ${resume}`;
      writeFileSync(prHead, synced);
      writeFileSync(prBase, 'unexpected-base');
      assert.match(
        run('change_pr_base', prInputs).stderr,
        /PR #20 verification failed/,
      );
      assert.equal(readFileSync(prBase, 'utf8'), 'unexpected-base');
      assert.doesNotMatch(readFileSync(apiCalls, 'utf8'), /-X PATCH/);
      // The push completed, but the unexpected PR base blocks local recovery.
      assert.match(
        run(recover, returnInputs, owner).stderr,
        /PR #20 verification failed/,
      );
      assert.equal(remoteHead(second), synced);
      assert.equal(git(owner, 'show-ref'), localRefs);
      for (const [ref, before, after] of [
        [trunk, nextTrunk, synced],
        [second, synced, nextTrunk],
      ]) {
        writeFileSync(prBase, prInputs.old_base);
        const movedWhileRetargeting = run('change_pr_base', {
          ...prInputs,
          move_ref: ref,
          move_sha: after,
        });
        assert.notEqual(movedWhileRetargeting.status, 0);
        assert.match(movedWhileRetargeting.stdout, /PR #20 now targets main/);
        assert.ok(
          movedWhileRetargeting.stderr.includes(
            `${ref} expected ${before}, found ${after}`,
          ),
        );
        assert.equal(readFileSync(prBase, 'utf8'), 'main');
        if (ref === second) {
          assert.equal(readFileSync(prHead, 'utf8'), after);
          assert.match(
            movedWhileRetargeting.stderr,
            /PR #20 verification failed/,
          );
        }
        git(remote, 'update-ref', ref, before, after);
        writeFileSync(prHead, synced);
      }
      writeFileSync(prBase, prInputs.old_base);
      ok('change_pr_base', prInputs);
      assert.equal(readFileSync(prBase, 'utf8'), 'main');
      const prCalls = readFileSync(apiCalls, 'utf8')
        .trim()
        .split('\n')
        .slice(-3);
      assert.match(
        prCalls[0],
        /^api --hostname github.com repos\/octo-user\/widgets\/pulls\/20 --jq /,
      );
      assert.equal(
        prCalls[1],
        'api --hostname github.com -X PATCH repos/octo-user/widgets/pulls/20 -f base=main',
      );
      assert.equal(prCalls[2], prCalls[0]);

      // The refs and PR base now account for the terminated stacker's writes.
      ok(recover, returnInputs, owner);
      assert.equal(git(owner, 'rev-parse', second), synced);
      assert.equal(git(owner, 'rev-parse', 'HEAD'), synced);
      assert.equal(git(owner, 'branch', '--show-current'), '');
      git(
        owner,
        'push',
        `--force-with-lease=${second}:${synced}`,
        'origin',
        `HEAD:${second}`,
      );
      assert.equal(remoteHead(second), synced);
      assert.notEqual(run(recover, returnInputs, owner).status, 0);

      const unpublished = commit(owner, 'unpublished.txt');
      const resumedInputs = { ...returnInputs, delivery_head: synced };
      assert.equal(git(owner, 'status', '--porcelain'), '');
      const movedCheckout = run(
        reconcile,
        { ...resumedInputs, recorded_local: synced },
        owner,
      );
      assert.notEqual(movedCheckout.status, 0);
      assert.match(movedCheckout.stderr, /Delivery checkout HEAD moved/);
      assert.match(
        run(resume, resumedInputs, owner).stderr,
        /Delivery checkout HEAD moved/,
      );
      assert.equal(git(owner, 'rev-parse', 'HEAD'), unpublished);
      const unpublishedInputs = {
        ...resumedInputs,
        delivery_head: unpublished,
        accounted_head: '',
      };
      const stranded = run(resume, unpublishedInputs, owner);
      assert.notEqual(stranded.status, 0);
      assert.ok(
        stranded.stderr.includes(
          `unpublished HEAD ${unpublished} without a branch`,
        ),
      );
      assert.equal(git(owner, 'rev-parse', 'HEAD'), unpublished);
      git(owner, 'switch', '-c', 'recovery/unpublished');
      assert.match(
        run(resume, unpublishedInputs, owner).stderr,
        /Delivery checkout HEAD is no longer detached/,
      );
      git(owner, 'switch', '--detach', unpublished);
      ok(resume, unpublishedInputs, owner);
      assert.equal(git(owner, 'rev-parse', 'HEAD'), synced);
      assert.equal(
        git(owner, 'rev-parse', 'recovery/unpublished'),
        unpublished,
      );

      // A detached rework of a published upper layer can resume on the lower layer.
      const publishedRef = 'refs/heads/agent/97-remote-upper';
      const publishedUpper = commit(owner, 'published-upper.txt');
      git(owner, 'push', 'origin', `HEAD:${publishedRef}`);
      assert.equal(git(owner, 'branch', '--show-current'), '');
      assert.equal(
        git(owner, 'for-each-ref', '--contains', publishedUpper, 'refs/heads/'),
        '',
      );
      const publishedInputs = {
        ...resumedInputs,
        delivery_head: publishedUpper,
        accounted_head: '',
        retaining_ref: publishedRef,
        retaining_sha: publishedUpper,
      };

      git(remote, 'update-ref', publishedRef, synced, publishedUpper);
      const movedRetention = run(resume, publishedInputs, owner);
      assert.notEqual(movedRetention.status, 0);
      assert.ok(
        movedRetention.stderr.includes(
          `${publishedRef} expected ${publishedUpper}, found ${synced}`,
        ),
      );
      assert.equal(
        git(owner, 'rev-parse', 'refs/remotes/origin/agent/97-remote-upper'),
        publishedUpper,
      );
      assert.equal(git(owner, 'rev-parse', 'HEAD'), publishedUpper);
      const unrelatedRetention = run(
        resume,
        { ...publishedInputs, retaining_sha: synced },
        owner,
      );
      assert.notEqual(unrelatedRetention.status, 0);
      assert.match(unrelatedRetention.stderr, /without a branch/);
      git(remote, 'update-ref', '-d', publishedRef, synced);
      const deletedRetention = run(resume, publishedInputs, owner);
      assert.notEqual(deletedRetention.status, 0);
      assert.match(deletedRetention.stderr, /found absent/);
      assert.equal(git(owner, 'rev-parse', 'HEAD'), publishedUpper);

      git(remote, 'update-ref', publishedRef, publishedUpper);
      ok(resume, publishedInputs, owner);
      assert.equal(git(owner, 'rev-parse', 'HEAD'), synced);
      assert.equal(remoteHead(publishedRef), publishedUpper);
      assert.equal(
        git(owner, 'for-each-ref', '--contains', publishedUpper, 'refs/heads/'),
        '',
      );

      const reconciledRefs = git(owner, 'show-ref');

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
      ok('verify_remote "$branch_ref" ""', { branch_ref: first });
      assert.equal(remoteHead(blocked), original);
      assert.match(
        run(recover, { ...returnInputs, recorded_local: synced }, owner).stderr,
        /expected.*found/,
      );
      assert.equal(git(owner, 'show-ref'), reconciledRefs);
      assert.equal(git(owner, 'rev-parse', 'unrelated'), upper);
      assert.equal(git(owner, 'rev-parse', 'HEAD'), synced);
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
