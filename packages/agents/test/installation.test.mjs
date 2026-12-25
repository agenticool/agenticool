import assert from 'node:assert/strict';
import test from 'node:test';
import { render } from '@agenticool/agents';
import { renderTemplate } from '../src/templates.mjs';
import { FIXTURE, other, section } from './helpers.mjs';

const shared = renderTemplate('agents-md/delivery.md', other);
const rendered = render(FIXTURE);

test('available tools run without fetching and installs require specific consent', () => {
  assert.match(shared, /Check for and use installed tools first/);
  assert.match(
    shared,
    /use an installed executable or a verified local package without fetching/,
  );
  assert.match(
    shared,
    /name what you would install and where, ask the user, and wait for their response/,
  );
  assert.match(
    shared,
    /general implementation request or an existing tool approval does not grant consent/,
  );
  assert.match(
    shared,
    /explicit authorization already given for the specific install does/,
  );
  assert.match(
    shared,
    /system packages, CLI tools or extensions, or project dependencies/,
  );
  assert.match(shared, /Automated CI setup is outside this rule/);
});

test('package runners and worktree dependencies follow the shared rule in both tools', () => {
  assert.match(
    shared,
    /commands that implicitly fetch executable packages, including `npx`, `npm exec`, and `npm ci`/,
  );
  assert.match(
    shared,
    /These rules apply to setup commands in skills and guides/,
  );
  const isolation = rendered.get('.agents/worktree-isolation.md');
  assert.ok(isolation);
  assert.match(isolation, /check the worktree's existing install first/);
  assert.match(
    isolation,
    /Before running `npm ci`, name the project dependencies and this worktree's location, ask for explicit user permission, and wait/,
  );
  assert.match(isolation, /unless that specific install is already authorized/);
  for (const prefix of ['.agents/skills', '.claude/skills']) {
    const delivery = rendered.get(
      `${prefix}/ac-implement/references/delivery.md`,
    );
    assert.ok(delivery);
    const setup = section(delivery, 'Worktree');
    assert.match(
      setup,
      /including `npx` commands that can fetch missing packages/,
    );
    assert.match(
      setup,
      /Check for installed tools first and use them without fetching/,
    );
    assert.match(setup, /obtain explicit permission.*before running `npm ci`/);
    assert.match(setup, /unless that specific install is already authorized/);
  }
});

test('missing stack extensions retain the stricter user-installation restriction', () => {
  assert.match(
    shared,
    /Stricter restrictions on extension installation still apply/,
  );
  for (const prefix of ['.agents/skills', '.claude/skills']) {
    const stack = rendered.get(`${prefix}/ac-stack/SKILL.md`);
    assert.ok(stack);
    assert.match(stack, /never run the install yourself/);
    assert.match(stack, /BLOCKED: gh stack not installed/);
  }
});
