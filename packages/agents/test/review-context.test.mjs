import assert from 'node:assert/strict';
import test from 'node:test';
import { render } from '@agenticool/agents';
import { FIXTURE, inBoth, section } from './helpers.mjs';

const files = render(FIXTURE);

for (const path of inBoth('ac-review-code/SKILL.md')) {
  test(`${path}: multiple closing issues and comment decisions retain attribution`, () => {
    const gather = section(files.get(path), 'Gather');
    assert.match(gather, /every issue the PR closes/);
    assert.match(gather, /under its own issue number/);
    assert.match(
      gather,
      /Read issue comments when needed to recover or resolve/,
    );
    assert.match(gather, /body or request that points to a comment/);
    assert.match(gather, /attributed to its issue and comment URL/);
    assert.match(
      gather,
      /Pass the resolved criteria, decisions, and relevant excerpts with source references/,
    );
    assert.doesNotMatch(gather, /comments --paginate/);
  });

  test(`${path}: long threads remain accessible without filling the assignment`, () => {
    const gather = section(files.get(path), 'Gather');
    assert.match(
      gather,
      /save the full paginated history outside tracked paths/,
    );
    assert.match(gather, /retain access through review/);
    assert.match(gather, /search it for the requirement or decision/);
    assert.match(gather, /relevant excerpts in bounded ranges/);
    assert.match(gather, /Follow replies and superseding decisions/);
    assert.match(gather, /without a fixed cutoff/);
    assert.match(gather, /requirement remains unresolved, return BLOCKED/);
    assert.match(
      section(files.get(path), 'Publish'),
      /complete output, unedited/,
    );
  });
}

test('re-review with a moved base or unavailable report preserves coverage', () => {
  const review = section(files.get('.agents/review.md'), 'Re-review');
  assert.match(review, /previous base\/head SHAs alongside the current pair/);
  assert.match(
    review,
    /every prior finding with its location and requested fix/,
  );
  assert.match(review, /updated changed-file and validation summaries/);
  assert.match(review, /location both agents can read/);
  assert.match(review, /including acceptance gaps and limits/);
  assert.match(
    review,
    /reference is unavailable, the dispatcher supplies the complete previous report inline/,
  );
  assert.match(
    review,
    /cannot be recovered, perform a complete initial review.*check every supplied prior finding/,
  );
  assert.match(
    review,
    /git range-diff <previous base>\.\.<previous head> <base>\.\.<head>/,
  );
  assert.match(review, /including changes introduced by a moved base/);
  assert.match(review, /exact reviewed base\/head pair/);
});

test('Codex depth fallback relays a compact result with complete findings recoverable', () => {
  const fallback = section(
    files.get('.agents/skills/ac-implement/SKILL.md'),
    'Review depth fallback',
  );
  assert.match(
    fallback,
    /return only the verdict, blockers, reviewed base\/head pair, report reference, and requested settings/,
  );
  assert.match(fallback, /implementer, which reads the complete findings/);
  assert.match(
    fallback,
    /runtime cannot write a report or the reference is unreadable/,
  );
  assert.match(fallback, /reviewer returns the complete report in its result/);
  assert.match(
    fallback,
    /no shared readable path is available, pass the complete report inline/,
  );
  assert.match(fallback, /Never truncate or omit findings/);
  for (const path of inBoth('ac-implement/references/delivery.md')) {
    const review = section(files.get(path), 'Pre-PR review');
    assert.match(review, /fresh ac-code-reviewer/);
    assert.match(
      review,
      /reference is unreadable, request a readable copy or the complete report inline before acting on its verdict/,
    );
    assert.match(review, /exact base\/head pair/);
  }
  for (const path of [
    '.claude/agents/ac-code-reviewer.md',
    '.codex/agents/ac-code-reviewer.toml',
  ]) {
    const role = files.get(path) ?? '';
    assert.match(role, /report artifact is the only permitted file write/);
    assert.match(role, /If writing fails, return the complete report/);
    assert.match(
      role,
      /Requested reviews always return the complete report for the existing publisher/,
    );
    assert.match(role, /inspect the diff independently/);
    assert.match(role, /full in-scope diff/);
  }
});
