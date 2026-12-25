import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { generate, render, sync, syncCheck, check } from '@agenticool/agents';
import { consumer, inBoth, other, section } from './helpers.mjs';

test('migration skill renders discovery, conflict gate, preservation, and PR audit for both tools', () => {
  const files = render(consumer(other));
  for (const path of inBoth('ac-migrate/SKILL.md')) {
    const content = files.get(path);
    assert.ok(content, path);
    assert.match(content, /^name: ac-migrate$/m);
    assert.match(content, /existing agent instruction files in example\/other/);
    const inventory = section(content, 'Establish the branch and inventory');
    assert.match(
      inventory,
      /isolated owned worktree and branch from fresh trunk/,
    );
    assert.match(inventory, /rg --files --hidden --no-ignore/);
    for (const name of [
      'CLAUDE.local.md',
      'AGENTS.override.md',
      'opencode.json',
    ])
      assert.ok(inventory.includes(name), name);
    assert.match(inventory, /paths, globs, and imports/);
    assert.match(inventory, /original checkout/);
    assert.match(inventory, /read-only/);
    const compare = section(content, 'Compare and ask');
    assert.match(compare, /renderSync.*without writing/);
    assert.match(compare, /minimal policy/);
    assert.match(compare, /full meaning and scope/);
    assert.match(compare, /before writing any migration edits/);
    assert.match(compare, /Wait for explicit answers; silence is not consent/);
    assert.match(compare, /Never silently choose precedence or delete/);
    assert.match(compare, /Uncertain coverage counts as repository-specific/);
    assert.match(compare, /templates, workflows, and triage docs/);
    const write = section(content, 'Write and verify');
    assert.match(write, /Create `.agents\/policy.json` only if missing/);
    assert.match(write, /relative path from that file to the root document/);
    assert.match(write, /Keep all existing OpenCode `instructions` entries/);
    assert.match(write, /generate.*sync/);
    assert.match(write, /Every repository-specific rule must still be present/);
    assert.match(write, /npx agenticool-agents check/);
    const pr = section(content, 'Open the pull request');
    assert.match(pr, /ready-for-review PR/);
    assert.match(pr, /what moved.*what stayed.*every covered removal/);
    assert.match(pr, /person's explicit decision/);
    assert.match(pr, /private files.*only paths and counts/);
  }
  assert.match(
    files.get('.agents/skills/ac-migrate/agents/openai.yaml') ?? '',
    /default_prompt: .*\$ac-migrate/,
  );
});

test('generate and sync publish the migration skill while preserving prepared repository rules', () => {
  const instructions = '# Local rules\n\nRun npm run local-check.\n';
  const nested =
    'Read and follow [AGENTICOOL.md](../AGENTICOOL.md).\n\nUse the service fixture.\n';
  const base = consumer(other, {
    'AGENTS.md': instructions,
    'services/AGENTS.md': nested,
    'opencode.json': '{"instructions":["rules.md"],"model":"local-model"}\n',
    'rules.md': 'Keep fixture data offline.\n',
  });
  generate(base);
  sync(base);
  for (const path of inBoth('ac-migrate/SKILL.md'))
    assert.match(
      readFileSync(join(base, path), 'utf8'),
      /# Other migrate instructions/,
    );
  assert.equal(
    readFileSync(join(base, 'AGENTS.md'), 'utf8'),
    `Read and follow [AGENTICOOL.md](AGENTICOOL.md).\n\n${instructions}`,
  );
  assert.equal(
    readFileSync(join(base, 'CLAUDE.md'), 'utf8'),
    '@AGENTICOOL.md\n',
  );
  assert.equal(readFileSync(join(base, 'services/AGENTS.md'), 'utf8'), nested);
  assert.equal(
    readFileSync(join(base, 'rules.md'), 'utf8'),
    'Keep fixture data offline.\n',
  );
  assert.deepEqual(
    JSON.parse(readFileSync(join(base, 'opencode.json'), 'utf8')),
    {
      instructions: ['AGENTICOOL.md', 'rules.md'],
      model: 'local-model',
    },
  );
  assert.deepEqual(check(base), []);
  assert.deepEqual(syncCheck(base), []);
});
