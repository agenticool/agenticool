import assert from 'node:assert/strict';
import test from 'node:test';
import { render } from '@agenticool/agents';
import { FIXTURE, section } from './helpers.mjs';

const rendered = render(FIXTURE);

test('worktree isolation accepts verified tool checkouts and preserves delivery safety', () => {
  const isolation = rendered.get('.agents/worktree-isolation.md');
  assert.ok(isolation);
  for (const rule of [
    'Use the isolated worktree the tool provides',
    '`pwd` and `git rev-parse --show-toplevel`',
    '`git worktree list --porcelain`',
    '`git status --porcelain`',
    "counts as the writer's own worktree",
    'Never infer ownership from a directory name alone',
    'isolated writable location',
    'fresh `origin/main`',
    'a tool-provided checkout does not establish freshness',
    'Never edit, stage, stash, reset, switch branches, install, or build in the human checkout',
    'Never add, remove, prune, move, or edit a worktree you do not own',
    'Leave existing worktrees in place',
    "stop and report that worktree's path",
    "Install each worktree's own `node_modules` with `npm ci`",
    'Never share or symlink dependency installs',
    'changes you did not make, stop and report',
  ])
    assert.ok(isolation.includes(rule), rule);
  assert.doesNotMatch(isolation, /create worktrees only under/);
});

test('Codex CLI delivery uses the managed checkout and falls back without relocating it', () => {
  const isolation = rendered.get('.agents/worktree-isolation.md');
  assert.ok(isolation);
  for (const rule of [
    '`codex --worktree`',
    '`codex exec --worktree`',
    '`/worktree`',
    'respect its configured root',
    '`$CODEX_HOME/worktrees`',
    'Do not create a second worktree',
    'leaves cleanup to the user, including for managed worktrees',
    'automatic cleanup is disabled in CLI 0.175.0',
  ])
    assert.ok(isolation.includes(rule), rule);
  for (const path of [
    '.agents/skills/ac-implement/references/delivery.md',
    '.claude/skills/ac-implement/references/delivery.md',
  ]) {
    const delivery = rendered.get(path);
    assert.ok(delivery);
    const worktree = section(delivery, 'Worktree');
    const rework = section(delivery, 'Rework');
    assert.match(worktree, /clean owned/);
    assert.match(worktree, /git switch -c <branch> <base-SHA>/);
    assert.match(worktree, /git worktree add -b <branch> <path> <base-SHA>/);
    assert.match(worktree, /\.agents\/worktree-isolation\.md/);
    assert.match(rework, /clean owned worktree supplied for this delivery/);
    assert.match(
      rework,
      /writable fallback when the runner cannot provision one/,
    );
    assert.doesNotMatch(
      delivery,
      /\.codex\/worktrees|under your tool's worktree directory/,
    );
  }
});

test('stack, routing, and resume use verified ownership for both tools', () => {
  for (const prefix of ['.agents/skills', '.claude/skills']) {
    const stack = rendered.get(`${prefix}/ac-stack/SKILL.md`);
    assert.ok(stack);
    assert.match(
      stack,
      /Verify ownership under `\.agents\/worktree-isolation\.md`/,
    );
    assert.match(
      stack,
      /including for a tool-provided checkout created for this writer/,
    );
    assert.match(stack, /never run it in a worktree you do not own/);
    // Worktree ownership never expands authority over another writer's branch.
    assert.match(
      stack,
      /A command could move a branch that another worktree has checked out, or a branch you do not own/,
    );
    assert.match(stack, /You own a branch in two cases/);
    for (const path of [
      `${prefix}/ac-stack/SKILL.md`,
      `${prefix}/ac-implement/SKILL.md`,
      `${prefix}/ac-implement/references/delivery.md`,
      `${prefix}/ac-implement/references/queue.md`,
    ]) {
      const content = rendered.get(path);
      assert.ok(content);
      assert.match(content, /\.agents\/worktree-isolation\.md/);
      assert.doesNotMatch(
        content,
        /worktree you created|worktree you did not create|worktree this delivery created|creates and owns the worktree|agent that created the worktree/,
      );
    }
    assert.match(
      section(
        rendered.get(`${prefix}/ac-implement/references/delivery.md`),
        'Stack',
      ),
      /worktree you own under/,
    );
  }
});
