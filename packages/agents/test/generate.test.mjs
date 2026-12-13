import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  check,
  generate,
  include,
  parseSource,
  render,
  renderBody,
  renderRole,
  renderWorkflow,
  SOURCES,
  substitute,
  sync,
  syncCheck,
} from '@agenticool/agents';
import { DEFAULTS, resolve } from '@agenticool/core';
import {
  consumer,
  FIXTURE,
  inBoth,
  other,
  policy,
  sourcePairs,
} from './helpers.mjs';

test('substitute resolves every placeholder and feature section', () => {
  const text =
    'Spawn implementer in {{repository}}{{#infrastructure}} (infra){{/infrastructure}}.';
  assert.equal(
    substitute(text, policy),
    `Spawn implementer in ${policy.repository}${
      policy.binding.features.infrastructure ? ' (infra)' : ''
    }.`,
  );
  assert.equal(
    substitute(text, {
      ...other,
      binding: { ...other.binding, features: { infrastructure: true } },
    }),
    'Spawn implementer in example/other (infra).',
  );
  assert.equal(substitute(text, other), 'Spawn implementer in example/other.');
  // Feature flags with camelCase names work as sections too.
  assert.equal(
    substitute('a{{#browserMcp}} b{{/browserMcp}}', {
      ...other,
      binding: {
        ...other.binding,
        features: { infrastructure: false, browserMcp: true },
      },
    }),
    'a b',
  );
  assert.throws(
    () => substitute('{{nope}}', policy),
    /Unknown placeholder: nope/,
  );
  assert.equal(substitute('a \\{{label}} b', policy), 'a {{label}} b');
  // The ac- prefix is part of each shared source name, not a placeholder.
  assert.throws(
    () => substitute('{{prefix}}implement', policy),
    /Unknown placeholder: prefix/,
  );
  assert.throws(
    () => substitute('{{project.restPath}}', other),
    /Unknown placeholder/,
  );
  assert.throws(
    () => substitute('{{#magic}}x{{/magic}}', policy),
    /Unknown feature section: magic/,
  );
  assert.throws(
    () => substitute('{{#infrastructure}}x', policy),
    /Unbalanced feature section/,
  );
});

test('the security reviewer names the account checks the binding lists', () => {
  const source = readFileSync(
    join(SOURCES, 'roles/ac-security-reviewer.md'),
    'utf8',
  );
  /** @param {Record<string, any>} extra */
  const rendered = (extra) =>
    renderRole(
      { ...other, binding: { ...other.binding, ...extra } },
      'ac-security-reviewer',
      source,
      'claude',
    );
  const infrastructure = { features: { infrastructure: true } };
  assert.match(
    rendered({
      ...infrastructure,
      infrastructure: {
        accountChecks: ['scripts/app.mjs', 'packages/config'],
      },
    }),
    /OpenTofu, or CDK are in scope.*environment isolation, and the account checks in `scripts\/app\.mjs` and `packages\/config`\. /,
  );
  for (const extra of [
    { ...infrastructure, infrastructure: { accountChecks: [] } },
    infrastructure,
  ])
    assert.match(
      rendered(extra),
      /OpenTofu, or CDK are in scope.*environment isolation\. /,
    );
  const without = rendered({
    infrastructure: { accountChecks: ['scripts/app.mjs'] },
  });
  assert.match(without, /environment isolation\. /);
  assert.doesNotMatch(without, /OpenTofu|account checks/);
});

test('placeholder sections keep their content only for a non-empty value', () => {
  const text =
    '{{#infrastructure}}infra{{#infrastructure.accountChecks}} in {{infrastructure.accountChecks}}{{/infrastructure.accountChecks}}{{/infrastructure}}.';
  /** @param {string[]} accountChecks */
  const bound = (accountChecks) => ({
    ...other,
    binding: {
      ...other.binding,
      infrastructure: { accountChecks },
      features: { infrastructure: true },
    },
  });
  assert.equal(substitute(text, bound(['a'])), 'infra in `a`.');
  assert.equal(
    substitute(text, bound(['a', 'b', 'c'])),
    'infra in `a`, `b`, and `c`.',
  );
  assert.equal(substitute(text, bound([])), 'infra.');
  assert.equal(substitute(text, other), '.');
});

test('generated output carries no unresolved placeholder and follows the binding', () => {
  for (const [path, content] of render(FIXTURE)) {
    // The maintainer skill documents the placeholders literally.
    if (!path.includes(`/ac-agent-config/`))
      assert.doesNotMatch(content, /\{\{/, path);
    if (!/^\.agents\/[^/]+\.md$/.test(path))
      assert.ok(path.includes(`/`), path);
  }
  const resolved = resolve(other, { tool: 'claude', role: 'ac-implementer' });
  assert.equal(resolved.spawn.subagent_type, 'ac-implementer');
});

const source = `---
name: sample
description: Sample role.
claude:
  tools: Read, Grep
  color: blue
codex:
  default_permissions: ":read-only"
---
Shared line.
<!-- claude-only -->
Claude line.
<!-- /claude-only -->
<!-- codex-only -->
Codex line.
<!-- /codex-only -->
Last shared line.
`;

test('tool-only blocks render for one tool and vanish for the other', () => {
  const { body } = parseSource(source);
  assert.equal(
    renderBody(body, 'claude'),
    'Shared line.\nClaude line.\nLast shared line.\n',
  );
  assert.equal(
    renderBody(body, 'codex'),
    'Shared line.\nCodex line.\nLast shared line.\n',
  );
});

test('a plain frontmatter value containing " #" is rejected, not truncated', () => {
  const truncated = `---
name: ac-implement
description: Use for "implement #N" or an issue URL.
---
Body
`;
  assert.throws(
    () => parseSource(truncated),
    /Quote the frontmatter value of description/,
  );
  const quoted = truncated.replace(
    'description: Use for "implement #N" or an issue URL.',
    'description: "Use for \\"implement #N\\" or an issue URL."',
  );
  assert.equal(
    parseSource(quoted).meta.description,
    'Use for "implement #N" or an issue URL.',
  );
  assert.equal(
    parseSource(`---\nname: x\nargument-hint: <#N | URL>\n---\nBody\n`).meta[
      'argument-hint'
    ],
    '<#N | URL>',
  );
  assert.throws(() => parseSource('Body\n'), /missing frontmatter/);
});

test('Claude agents pin the policy; Codex agents omit model and effort', () => {
  const sample = {
    ...policy,
    roles: { ...policy.roles, sample: 'code-review' },
  };
  const claude = renderRole(sample, 'sample', source, 'claude');
  assert.match(claude, new RegExp(`^name: sample$`, 'm'));
  assert.match(claude, /^tools: Read, Grep$/m);
  assert.match(
    claude,
    new RegExp(
      `^model: ${policy.capabilities['code-review'].claude.model}$`,
      'm',
    ),
  );
  assert.match(
    claude,
    new RegExp(
      `^effort: ${policy.capabilities['code-review'].claude.effort}$`,
      'm',
    ),
  );
  assert.match(claude, /Claude line\./);
  assert.doesNotMatch(claude, /Codex line\./);
  assert.match(
    claude,
    /<!-- Generated from @agenticool\/agents\/sources\/roles\/sample\.md by agenticool-agents\. Edit the source and run `npx agenticool-agents generate`\. -->/,
  );
  const codex = renderRole(sample, 'sample', source, 'codex');
  assert.match(codex, new RegExp(`^name = "sample"$`, 'm'));
  assert.match(codex, /^default_permissions = ":read-only"$/m);
  assert.doesNotMatch(codex, /^model/m);
  assert.doesNotMatch(codex, /^model_reasoning_effort/m);
  assert.match(codex, /Codex line\./);
  assert.doesNotMatch(codex, /Claude line\./);
  assert.match(codex, /developer_instructions = '''\n[\s\S]*'''\n$/);
  assert.throws(
    () => renderRole(sample, 'other', source, 'claude'),
    /Role other declares name sample/,
  );
  assert.throws(
    () => renderRole(sample, 'sample', `${source}Text '''.\n`, 'codex', 'x.md'),
    /cannot contain three quotes/,
  );
});

test('workflows become a Claude skill and a Codex skill with a manifest', () => {
  const workflow = `---
name: sample
description: Sample workflow.
argument-hint: "[target]"
capability: issue-creation
claude:
  disable-model-invocation: true
codex:
  display_name: "Widgets: Sample"
  allow_implicit_invocation: false
---
Body.
`;
  const claude = renderWorkflow(policy, 'sample', workflow, 'claude');
  assert.deepEqual(Object.keys(claude), ['SKILL.md']);
  assert.match(claude['SKILL.md'], new RegExp(`^name: sample$`, 'm'));
  assert.match(claude['SKILL.md'], /^argument-hint: '\[target\]'$/m);
  assert.match(claude['SKILL.md'], /^disable-model-invocation: true$/m);
  assert.match(
    claude['SKILL.md'],
    new RegExp(
      `^model: ${policy.capabilities['issue-creation'].claude.model}$`,
      'm',
    ),
  );
  const codex = renderWorkflow(policy, 'sample', workflow, 'codex');
  assert.deepEqual(Object.keys(codex).sort(), [
    'SKILL.md',
    'agents/openai.yaml',
  ]);
  assert.match(codex['SKILL.md'], new RegExp(`^name: sample$`, 'm'));
  assert.doesNotMatch(codex['SKILL.md'], /^model:/m);
  assert.match(codex['agents/openai.yaml'], /display_name: 'Widgets: Sample'/);
  assert.match(codex['agents/openai.yaml'], /allow_implicit_invocation: false/);
  assert.throws(
    () => renderWorkflow(policy, 'other', workflow, 'codex'),
    /Workflow other declares name sample/,
  );
});

test('every role and workflow renders for both tools with matching bodies', () => {
  const files = render(FIXTURE);
  const names = [...files.keys()];
  for (const role of Object.keys(policy.roles)) {
    assert.ok(names.includes(`.claude/agents/${role}.md`), role);
    assert.ok(names.includes(`.codex/agents/${role}.toml`), role);
  }
  for (const skill of [
    'ac-agent-config',
    'ac-implement',
    'ac-create-github-issue',
    'ac-spec-to-issues',
    'ac-review-code',
    'ac-review-security',
    'ac-plain-language',
    'ac-stack',
  ]) {
    assert.ok(names.includes(`.claude/skills/${skill}/SKILL.md`), skill);
    assert.ok(names.includes(`.agents/skills/${skill}/SKILL.md`), skill);
    assert.ok(
      names.includes(`.agents/skills/${skill}/agents/openai.yaml`),
      skill,
    );
  }
  // Shared references are copied into both skills byte for byte.
  assert.equal(
    files.get(
      `.claude/skills/ac-create-github-issue/references/github-operations.md`,
    ),
    files.get(
      `.agents/skills/ac-create-github-issue/references/github-operations.md`,
    ),
  );
  // Tool-only blocks aside, the two renderings of a source are the same text:
  // every shared line of every role, workflow, and Markdown reference appears
  // in both tools' output.
  for (const [path, outputs] of sourcePairs(files)) {
    const text = substitute(
      include(readFileSync(join(SOURCES, path), 'utf8')),
      policy,
    );
    const body = /^(roles|workflows)\/[^/]+\.md$/.test(path)
      ? parseSource(text).body
      : text;
    for (const line of sharedLines(body))
      for (const output of outputs)
        assert.ok(
          files.get(output)?.includes(line),
          `${output}: ${line.slice(0, 60)}`,
        );
  }
});

// The non-empty lines outside every tool-only block. Codex TOML keeps the
// text verbatim, so the same lines must appear in both renderings.
/** @param {string} body */
function sharedLines(body) {
  return body
    .replace(/<!-- (claude|codex)-only -->\n[\s\S]*?<!-- \/\1-only -->\n?/g, '')
    .split('\n')
    .filter((line) => line.trim());
}

test('shared agents and skills carry the ac- prefix and nothing routes to an unprefixed one', () => {
  const files = render(FIXTURE);
  const names = new Set();
  for (const path of files.keys()) {
    const match = path.match(
      /^\.(?:claude|codex)\/agents\/([^/.]+)\.|^\.(?:claude|agents)\/skills\/([^/]+)\//,
    );
    if (match) names.add(match[1] ?? match[2]);
  }
  assert.ok(names.size > 0);
  for (const name of names) assert.match(name, /^ac-/, name);
  const bare = [...names].map((name) => name.slice(3)).join('|');
  const route = new RegExp(
    `(?:[/$]|_type: |--role |role=)(?:${bare})(?![\\w-])|\`(?:${bare})\``,
  );
  // The synced files, such as the AGENTS.md routing table, route too.
  const base = consumer(policy);
  const output = [...files];
  for (const path of sync(base))
    output.push([path, readFileSync(join(base, path), 'utf8')]);
  assert.ok(output.some(([path]) => path === 'AGENTS.md'));
  // The request keyword `implementer` and the filing state directory are not routes.
  for (const [path, content] of output) {
    assert.doesNotMatch(
      content
        .replaceAll('`implementer` prefixes', '')
        .replaceAll('state}/spec-to-issues/', ''),
      route,
      path,
    );
    // The skill's old name, which Claude Code's built-in `/agents` shadowed.
    assert.doesNotMatch(content, /`agents` skill|[`\s][/$]agents\b/, path);
  }
});

test('include inserts a shared source and rejects an unknown one', () => {
  const includes = mkdtempSync(join(tmpdir(), 'agenticool-includes-'));
  writeFileSync(join(includes, 'shared-rule.md'), 'Rule.\n');
  assert.equal(include('A {{> shared-rule}} B', includes), 'A Rule. B');
  assert.equal(
    substitute(include('A \\{{> shared-rule}} B', includes), policy),
    'A {{> shared-rule}} B',
  );
  for (const tag of [
    '{{> missing}}',
    '{{>shared-rule}}',
    '{{> shared_rule}}',
    '{{> ../roles/x}}',
  ])
    assert.throws(
      () => include(`A ${tag} B`, includes),
      (/** @type {Error} */ error) =>
        error.message === `Unknown include: ${tag}`,
      tag,
    );
  for (const tag of ['{{> shared-rule}', '{{> a}b}}', '{{>']) {
    assert.throws(
      () => include(`A {{> shared-rule}} B ${tag}`, includes),
      /Malformed include in source/,
      tag,
    );
    assert.equal(
      substitute(include(`A \\${tag} B`, includes), policy),
      `A ${tag} B`,
      tag,
    );
  }
  writeFileSync(join(includes, 'nested.md'), '{{> shared-rule}}\n');
  assert.throws(
    () => include('A {{> nested}} B', includes),
    (/** @type {Error} */ error) =>
      error.message === 'Nested include in includes/nested.md',
  );
});

const packet = readFileSync(
  join(SOURCES, 'includes/review-packet.md'),
  'utf8',
).trimEnd();

test('render expands includes in skill references and leaves no tag behind', () => {
  const base = consumer(policy, {
    '.agents/local/workflows/flow.md':
      '---\nname: flow\ndescription: Flow.\n---\nBody.\n',
    '.agents/local/workflows/flow/references/guide.md':
      'A {{> review-packet}} B \\{{> review-packet}}\n',
  });
  const files = render(base);
  for (const target of inBoth('flow'))
    assert.equal(
      files.get(`${target}/references/guide.md`),
      `A ${packet} B {{> review-packet}}\n`,
      target,
    );
  writeFileSync(
    join(base, '.agents/local/workflows/flow/references/guide.md'),
    'A {{> missing}} B\n',
  );
  assert.throws(() => render(base), /Unknown include: \{\{> missing\}\}/);
});

test('the review packet has one source that the reviewer, the delivery procedure, and review-code carry', () => {
  const files = render(FIXTURE);
  for (const field of [
    '`review_mode=pre_pr|requested`',
    'the acceptance criteria',
    'the immediate base SHA, the pushed head SHA',
    "the reviewer's own resolved `Policy:` line",
    'the accepted decisions',
    'a changed-file summary',
    'the relevant validation results',
    'verified prerequisites',
    'A re-review packet adds the previous and current base/head SHAs',
    'reference to the complete previous report readable by both agents',
    'If that reference is unavailable, supply the complete report inline',
  ])
    assert.ok(packet.includes(field), field);
  for (const path of [
    `.claude/agents/ac-code-reviewer.md`,
    `.codex/agents/ac-code-reviewer.toml`,
    ...inBoth('ac-implement/references/delivery.md'),
    ...inBoth('ac-review-code/SKILL.md'),
  ])
    assert.ok(files.get(path)?.includes(packet), path);
  // No source restates the fields, so the copies cannot drift apart.
  for (const path of [
    'roles/ac-code-reviewer.md',
    'workflows/ac-implement/references/delivery.md',
    'workflows/ac-review-code.md',
  ]) {
    const text = readFileSync(join(SOURCES, path), 'utf8');
    assert.match(text, /\{\{> review-packet\}\}/, path);
    assert.doesNotMatch(text, /changed-file summary|immediate base SHA/, path);
  }
});

test('the fixture consumer output is current', () => {
  assert.deepEqual(check(FIXTURE), []);
});

const flow = '---\nname: flow\ndescription: Flow.\n---\nBody.\n';

test('generate writes every file and check reports stale or orphaned output', () => {
  const base = consumer(
    { ...policy, roles: { ...policy.roles, sample: 'code-review' } },
    {
      '.agents/local/roles/sample.md': source,
      '.agents/local/workflows/flow.md': flow,
    },
  );
  const written = generate(base);
  const local = written.filter((path) => /\/(sample|flow)[./]/.test(path));
  assert.deepEqual(local, [
    `.agents/skills/flow/SKILL.md`,
    `.agents/skills/flow/agents/openai.yaml`,
    `.claude/agents/sample.md`,
    `.claude/skills/flow/SKILL.md`,
    `.codex/agents/sample.toml`,
  ]);
  // The shared output is the fixture consumer's, byte for byte.
  for (const path of written.filter((path) => !local.includes(path)))
    assert.equal(
      readFileSync(join(base, path), 'utf8'),
      readFileSync(join(FIXTURE, path), 'utf8'),
      path,
    );
  assert.match(
    readFileSync(join(base, `.claude/agents/sample.md`), 'utf8'),
    /Generated from \.agents\/local\/roles\/sample\.md by agenticool-agents/,
  );
  assert.deepEqual(check(base), []);
  // A hand edit keeps the generated header, so generate still owns the file.
  writeFileSync(
    join(base, '.codex/agents/sample.toml'),
    `${readFileSync(join(base, '.codex/agents/sample.toml'), 'utf8')}edited\n`,
  );
  // Generated output whose source is gone is an orphan; a file without the
  // generated header is the repository's own.
  writeFileSync(
    join(base, '.claude/agents/orphan.md'),
    readFileSync(join(base, '.claude/agents/sample.md'), 'utf8'),
  );
  writeFileSync(join(base, '.claude/agents/personal.md'), 'not ours');
  mkdirSync(join(base, '.claude/skills/personal'));
  writeFileSync(join(base, '.claude/skills/personal/SKILL.md'), 'not ours');
  assert.deepEqual(check(base), [
    `.claude/agents/orphan.md`,
    `.codex/agents/sample.toml`,
  ]);
  generate(base);
  assert.deepEqual(check(base), []);
  assert.equal(
    readFileSync(join(base, '.claude/agents/personal.md'), 'utf8'),
    'not ours',
  );
  // Rebinding the same sources keeps the names and resolves the text.
  const { repository, ...rebound } = other;
  execFileSync('git', [
    '-C',
    base,
    'remote',
    'set-url',
    'origin',
    `https://github.com/${repository}.git`,
  ]);
  writeFileSync(
    join(base, '.agents/policy.json'),
    JSON.stringify({
      ...rebound,
      roles: { ...other.roles, sample: 'code-review' },
    }),
  );
  writeFileSync(
    join(base, '.agents/local/roles/sample.md'),
    source.replace('Shared line.', 'Shared {{label}} line in {{repository}}.'),
  );
  assert.deepEqual(
    generate(base).filter((path) => /\/(sample|flow)[./]/.test(path)),
    [
      '.agents/skills/flow/SKILL.md',
      '.agents/skills/flow/agents/openai.yaml',
      '.claude/agents/sample.md',
      '.claude/skills/flow/SKILL.md',
      '.codex/agents/sample.toml',
    ],
  );
  assert.match(
    readFileSync(join(base, '.claude/agents/sample.md'), 'utf8'),
    /Shared Other line in example\/other\./,
  );
  assert.match(
    readFileSync(join(base, '.agents/skills/flow/agents/openai.yaml'), 'utf8'),
    /display_name: 'Other: flow'/,
  );
});

test('a policy with only features generates and syncs a complete agent set', () => {
  const base = consumer({
    repository: 'acme/widgets',
    binding: {
      features: {},
    },
  });
  const written = generate(base);
  assert.deepEqual(written, [...render(FIXTURE).keys()].sort());
  sync(base);
  assert.deepEqual(check(base), []);
  assert.deepEqual(syncCheck(base), []);
  const implementer = readFileSync(
    join(base, '.claude/agents/ac-implementer.md'),
    'utf8',
  );
  assert.match(implementer, /^name: ac-implementer$/m);
  assert.match(
    implementer,
    new RegExp(
      `^model: ${DEFAULTS.capabilities.implementation.claude.model}$`,
      'm',
    ),
  );
  assert.match(implementer, /inside `acme\/widgets`/);
  assert.match(
    readFileSync(
      join(base, '.agents/skills/ac-implement/agents/openai.yaml'),
      'utf8',
    ),
    /display_name: 'widgets: Implement'/,
  );
});

test('a local role or workflow may take an unprefixed shared name but never the ac- prefix', () => {
  const role = consumer(
    { ...policy, roles: { ...policy.roles, 'ac-sample': 'code-review' } },
    {
      '.agents/local/roles/ac-sample.md': source.replace(
        'name: sample',
        'name: ac-sample',
      ),
    },
  );
  assert.throws(
    () => render(role),
    /Local role ac-sample in \.agents\/local\/roles uses the ac- prefix reserved for shared ones; rename it/,
  );
  const workflow = consumer(policy, {
    '.agents/local/workflows/ac-implement.md': flow.replace(
      'flow',
      'ac-implement',
    ),
  });
  assert.throws(
    () => generate(workflow),
    /Local workflow ac-implement in \.agents\/local\/workflows uses the ac- prefix/,
  );
  // Without the prefix, a local name beside a shared one is the repository's own.
  const files = render(
    consumer(
      { ...policy, roles: { ...policy.roles, implementer: 'code-review' } },
      {
        '.agents/local/roles/implementer.md': source.replace(
          'name: sample',
          'name: implementer',
        ),
        '.agents/local/workflows/implement.md': flow.replace(
          'flow',
          'implement',
        ),
      },
    ),
  );
  for (const path of [
    '.claude/agents/implementer.md',
    '.claude/agents/ac-implementer.md',
    '.claude/skills/implement/SKILL.md',
    '.claude/skills/ac-implement/SKILL.md',
  ])
    assert.ok(files.has(path), path);
  assert.match(
    files.get('.claude/skills/implement/SKILL.md') ?? '',
    /Generated from \.agents\/local\/workflows\/implement\.md/,
  );
});

test('a role without a policy entry or source is rejected', () => {
  const base = consumer({
    ...policy,
    roles: { ...policy.roles, missing: 'code-review' },
  });
  assert.throws(() => render(base), /Role missing has no source/);
  const extra = consumer(policy, {
    '.agents/local/roles/extra.md': source.replace(
      'name: sample',
      'name: extra',
    ),
  });
  assert.throws(() => render(extra), /Role extra has no entry/);
});

test('an incomplete binding fails before anything is generated', () => {
  const base = consumer({
    ...policy,
    binding: undefined,
  });
  assert.throws(() => generate(base), /binding is missing binding/);
});

test('the shared rules land in .agents with the binding resolved', () => {
  const files = render(consumer(other));
  const docs = [...files.keys()].filter((path) =>
    /^\.agents\/[^/]+\.md$/.test(path),
  );
  assert.deepEqual(docs, [
    '.agents/evidence.md',
    '.agents/independence-groups.md',
    '.agents/issue-creation.md',
    '.agents/review.md',
    '.agents/worktree-isolation.md',
  ]);
  const groups = String(files.get('.agents/independence-groups.md'));
  assert.match(groups, /^Only `ac-issue-triager` forms independence groups/m);
  assert.match(groups, /^<!-- independence-groups -->$/m);
  assert.match(
    String(files.get('.agents/issue-creation.md')),
    /^# Other issue creation\n[\s\S]*\[TRIAGE\.md\]\(\.\.\/TRIAGE\.md\)/,
  );
});

test('regenerating removes an old unprefixed skill so a local workflow can take its name', () => {
  const base = consumer(policy);
  generate(base);
  // Output from before the ac- prefix: the skill files carry the generated header.
  for (const tool of ['.claude', '.agents']) {
    const skill = join(base, tool, 'skills/implement');
    mkdirSync(join(skill, 'references'), { recursive: true });
    for (const file of ['SKILL.md', 'references/delivery.md'])
      writeFileSync(
        join(skill, file),
        readFileSync(join(base, tool, 'skills/ac-implement', file), 'utf8'),
      );
  }
  generate(base);
  for (const tool of ['.claude', '.agents'])
    assert.equal(existsSync(join(base, tool, 'skills/implement')), false, tool);
  mkdirSync(join(base, '.agents/local/workflows'), { recursive: true });
  writeFileSync(
    join(base, '.agents/local/workflows/implement.md'),
    flow.replace('flow', 'implement'),
  );
  assert.ok(generate(base).includes('.claude/skills/implement/SKILL.md'));
});

test('generate refuses to overwrite an agent or skill it did not generate', () => {
  for (const [path, target] of [
    ['.claude/agents/ac-implementer.md', '.claude/agents/ac-implementer.md'],
    ['.codex/agents/ac-implementer.toml', '.codex/agents/ac-implementer.toml'],
    ['.claude/skills/ac-implement/SKILL.md', '.claude/skills/ac-implement'],
    ['.agents/skills/ac-stack/SKILL.md', '.agents/skills/ac-stack'],
    // A skill directory without a SKILL.md is the repository's own too.
    ['.agents/skills/ac-review-code/notes.md', '.agents/skills/ac-review-code'],
  ]) {
    const base = consumer(policy, { [path]: 'mine' });
    assert.throws(
      () => generate(base),
      new RegExp(
        `^Error: ${target.replaceAll('.', '\\.')} exists and was not generated by agenticool-agents; rename it, or move its source into \\.agents/local/`,
      ),
      path,
    );
    assert.equal(readFileSync(join(base, path), 'utf8'), 'mine', path);
  }
  // Generated output at the same paths is regenerated in place.
  const base = consumer(policy);
  generate(base);
  assert.doesNotThrow(() => generate(base));
});

test('rolling policy generates aliases and dispatch-time discovery instructions for both tools', () => {
  const base = consumer({
    repository: 'acme/rolling',
    binding: { features: {} },
  });
  const files = render(base);
  assert.match(
    String(files.get('.claude/agents/ac-implementer.md')),
    /^model: opus$/m,
  );
  const codex = String(files.get('.codex/agents/ac-implementer.toml'));
  assert.match(codex, /latest:sol/);
  assert.doesNotMatch(codex, /^model\s*=/m);
  for (const path of inBoth('ac-implement/SKILL.md')) {
    assert.match(String(files.get(path)), /supplied active-session catalog/);
    assert.match(
      String(files.get(path)),
      /Pass only the concrete `spawn` values/,
    );
    assert.match(String(files.get(path)), /Inline policy stays advisory/);
  }
});
