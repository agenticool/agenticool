import assert from 'node:assert/strict';
import test from 'node:test';
import { render } from '@agenticool/agents';
import { consumer } from './helpers.mjs';

test('all Codex dispatchers require active-session evidence while inline advice avoids discovery', () => {
  const files = render(
    consumer({ repository: 'octo/widgets', binding: { features: {} } }),
  );
  for (const workflow of [
    'ac-implement',
    'ac-review-code',
    'ac-review-security',
    'ac-create-github-issue',
    'ac-spec-to-issues',
  ]) {
    const codex = String(files.get(`.agents/skills/${workflow}/SKILL.md`));
    assert.match(codex, /active session's `list_agent_models`/);
    assert.match(codex, /--catalog <file>/);
    assert.match(codex, /no fallback is configured/);
    const claude = String(files.get(`.claude/skills/${workflow}/SKILL.md`));
    assert.doesNotMatch(claude, /active session's `list_agent_models`/);
  }
  assert.match(
    String(files.get('.agents/skills/ac-implement/references/delivery.md')),
    /active session's `list_agent_models`/,
  );
  for (const workflow of [
    'ac-implement',
    'ac-create-github-issue',
    'ac-spec-to-issues',
  ])
    assert.match(
      String(files.get(`.agents/skills/${workflow}/SKILL.md`)),
      /--capability (?:implementation|issue-creation) --advisory/,
    );
});

test('issue and specification workflows resolve concrete Codex startup models', () => {
  const files = render(
    consumer({ repository: 'octo/widgets', binding: { features: {} } }),
  );
  for (const workflow of ['ac-create-github-issue', 'ac-spec-to-issues']) {
    const codex = String(files.get(`.agents/skills/${workflow}/SKILL.md`));
    assert.match(codex, /--capability issue-creation --catalog <file>/);
    assert.match(codex, /codex -m <concrete-model-id>/);
    assert.match(
      codex,
      /Never pass a `latest:<family>` selector to `codex -m`/,
    );
  }
});

test('an existing concrete support map generates inherited rolling defaults after upgrade', () => {
  const files = render(
    consumer({
      repository: 'octo/widgets',
      binding: { features: {} },
      supported: {
        codex: {
          models: {
            'gpt-6.1-sol': ['medium', 'high'],
            'gpt-6-astra': ['high'],
            'gpt-6-luna': ['low'],
          },
        },
      },
    }),
  );
  assert.match(
    String(files.get('.codex/agents/ac-implementer.toml')),
    /latest:sol/,
  );
  assert.match(
    String(files.get('.codex/agents/ac-security-reviewer.toml')),
    /latest:astra/,
  );
  assert.match(
    String(files.get('.codex/agents/ac-issue-triager.toml')),
    /latest:luna/,
  );
});
