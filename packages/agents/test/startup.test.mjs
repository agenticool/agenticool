import assert from 'node:assert/strict';
import test from 'node:test';
import { render } from '@agenticool/agents';
import { FIXTURE, inBoth, section } from './helpers.mjs';

const rendered = render(FIXTURE);
const paths = inBoth('ac-implement/references/delivery.md');

test('both tools share the startup checklist and role direction', () => {
  assert.equal(
    section(rendered.get(paths[0]), 'Startup checklist'),
    section(rendered.get(paths[1]), 'Startup checklist'),
  );
  for (const path of [
    '.claude/agents/ac-implementer.md',
    '.codex/agents/ac-implementer.toml',
  ]) {
    const role = rendered.get(path);
    assert.ok(role);
    assert.match(role, /Use the startup checklist in delivery.md/);
    assert.match(
      role,
      /Read missing acceptance criteria and accepted decisions/,
    );
    assert.doesNotMatch(role, /Read your own issue for acceptance criteria/);
  }
});

for (const path of paths) {
  test(`${path}: complete handoffs reuse relationships and verified prerequisites`, () => {
    const startup = section(rendered.get(path), 'Startup checklist');
    assert.match(startup, /explicit parent and sub-issue relationships/);
    assert.match(startup, /verified leaf classification/);
    assert.match(
      startup,
      /`dispatch.dependencies` supplies the blocked-by edges/,
    );
    assert.match(startup, /`dispatch.prerequisites` supplies each blocker's/);
    assert.match(
      startup,
      /`met`.*head, approval base \(`base`\), and `stackReady`/,
    );
    assert.match(startup, /`dispatch.base` branch\/SHA/);
    assert.match(
      startup,
      /one Claim check when current and scoped to the target/,
    );
  });

  test(`${path}: incomplete or conflicting handoffs cannot bypass Gate`, () => {
    const startup = section(rendered.get(path), 'Startup checklist');
    assert.match(startup, /omitted field is unknown/);
    assert.match(
      startup,
      /`PR=none` means it found no qualifying PR that closes the issue/,
    );
    assert.match(
      startup,
      /If intake did not check PRs by the target head branch, make that targeted lookup/,
    );
    assert.match(
      startup,
      /Read the issue body or relevant comments for anything missing/,
    );
    assert.match(
      startup,
      /`ready` ledger row alone supplies neither criteria nor decisions/,
    );
    assert.match(
      startup,
      /Resolve inconsistent facts against their current source/,
    );
    assert.match(startup, /inaccessible.*return BLOCKED/);
    assert.match(startup, /Run Gate with the reconciled facts/);
    assert.match(
      startup,
      /fresh competing claim or overlapping ownership blocks delivery/,
    );
  });

  test(`${path}: a moved prerequisite requires renewed eligibility`, () => {
    const startup = section(rendered.get(path), 'Startup checklist');
    assert.match(startup, /confirm its current remote head before claiming/);
    assert.match(
      startup,
      /Reuse approval and checks only for the same verified head/,
    );
    assert.match(
      startup,
      /head moved, refresh the PR's open\/ready state, checks, approval pair, and ancestry/,
    );
    assert.match(
      startup,
      /Confirm the new eligible base with the dispatcher or return BLOCKED/,
    );
    assert.match(
      startup,
      /supplied SHA alone does not prove stacking eligibility/,
    );
    assert.match(startup, /after a delay or intervening delivery/);
  });
}
