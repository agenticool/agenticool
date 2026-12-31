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
    assert.match(startup, /`dispatch.dependencies` for blocked-by edges/);
    assert.match(
      startup,
      /`dispatch.prerequisites` for each blocker's tracker status/,
    );
    assert.match(
      startup,
      /PR, branch, head, approval base \(`base`\), and `stackReady`/,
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

  test(`${path}: a met edge still requires evidence of a merge, deployment, or apply when required`, () => {
    const startup = section(rendered.get(path), 'Startup checklist');
    assert.match(
      startup,
      /`met: true` satisfies the blocked-by edge in the tracker/,
    );
    assert.match(
      startup,
      /If delivery requires a merge, deployment, or infrastructure apply, verify that outcome separately before passing Gate/,
    );
  });

  test(`${path}: a same-head prerequisite still needs current eligibility evidence`, () => {
    const startup = section(rendered.get(path), 'Startup checklist');
    assert.match(
      startup,
      /Before claiming, confirm the remote head matches the current PR head and verify the PR is open and ready for review, its checks pass, and its approval record covers that head/,
    );
    assert.match(
      startup,
      /Verify these facts even if the head SHA matches the assignment/,
    );
    assert.match(
      startup,
      /Apply the queue's closing PR rule to the current PR/,
    );
    assert.match(
      startup,
      /author association must be `OWNER`, `MEMBER`, or `COLLABORATOR`/,
    );
    assert.match(
      startup,
      /closing keyword reference that `closingIssues` recognizes for the specific blocker in this repository/,
    );
    assert.match(
      startup,
      /If the closing reference was removed or points to another issue, the PR fails Gate for that blocker/,
    );
    assert.match(startup, /Return BLOCKED if the prerequisite fails Gate/);
  });

  test(`${path}: a moved prerequisite requires renewed ancestry and base confirmation`, () => {
    const startup = section(rendered.get(path), 'Startup checklist');
    assert.match(
      startup,
      /Reuse verified ancestry for an unchanged approval pair and verify ancestry again if either SHA in the pair changed/,
    );
    assert.match(
      startup,
      /If the prerequisite head moved, confirm the new eligible base with the dispatcher/,
    );
    assert.match(
      startup,
      /Return BLOCKED.*cannot confirm the new eligible base/,
    );
    assert.match(startup, /after a delay or intervening delivery/);
  });
}
