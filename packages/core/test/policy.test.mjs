import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  binding,
  DEFAULTS,
  loadPolicy,
  originRepository,
  repository,
  validatePolicy,
  withDefaults,
} from '@agenticool/core';

/** @param {string} name */
const fixture = (name) =>
  fileURLToPath(new URL(`fixtures/${name}`, import.meta.url));
/** @param {string} name */
const read = (name) => loadPolicy(fixture(name));

/**
 * A git repository whose origin remote is `url`.
 * @param {string} url
 */
const clone = (url) => {
  const directory = mkdtempSync(join(tmpdir(), 'policy-origin-'));
  execFileSync('git', ['init', '-q', directory]);
  execFileSync('git', ['-C', directory, 'remote', 'add', 'origin', url]);
  return directory;
};

// Every optional field a consumer may add next to its current keys.
/**
 * @param {Record<string, any>} policy
 * @returns {Record<string, any>}
 */
const withNewFields = (policy) => ({
  ...policy,
  binding: {
    ...policy.binding,
    infrastructure: { accountChecks: ['scripts/app.mjs'] },
    features: {
      ...policy.binding.features,
      browserMcp: true,
    },
  },
  labels: {
    extra: [{ name: 'area: infra', color: '0e8a16', description: 'Infra' }],
  },
});

test('both consumer policies validate as they are and with the optional fields', () => {
  for (const name of ['widgets', 'gadgets']) {
    const policy = read(name);
    const full = withNewFields(structuredClone(policy));
    assert.equal(validatePolicy(full), full, name);
    const sections = [
      'binding',
      'binding.docs',
      'capabilities',
      'roles',
      'supported',
      'implementationEffort',
      'labels.extra',
    ];
    validatePolicy(full, { sections });
    full.repository = 'example/notes';
    binding(full);
  }
});

test('a policy with only features fills in every default', () => {
  const policy = validatePolicy({
    binding: {
      features: {},
    },
  });
  policy.repository = 'acme/widgets';
  assert.deepEqual(binding(policy), {
    label: 'widgets',
    repository: 'acme/widgets',
    docs: {
      triage: 'ISSUE_TRIAGE.md',
      workflow: 'AGENTS.md',
      guides: ['AGENTS.md'],
    },
    features: {
      infrastructure: false,
      browserMcp: false,
    },
  });
});

test('removed keys fail with what replaced them', () => {
  /** @type {[Record<string, any>, RegExp][]} */
  const cases = [
    [
      { binding: { namespace: 'acme' } },
      /binding.namespace is no longer read: generated agents and skills have no repository prefix/,
    ],
    [
      { binding: { repository: 'acme/widgets' } },
      /binding.repository is no longer read: the repository comes from the origin remote/,
    ],
    [
      { binding: { tokenEnv: 'ACME_TOKEN' } },
      /binding.tokenEnv is no longer read: projects are managed per repository/,
    ],
    [
      { local: { roles: 'roles' } },
      /local is no longer read: repository-only sources always live in .agents\/local\/roles/,
    ],
  ];
  for (const [policy, error] of cases)
    assert.throws(() => validatePolicy(policy), error);
});

test('the repository comes from the origin remote of the policy directory', () => {
  for (const url of [
    'https://github.com/acme/widgets.git',
    'git@github.com:acme/widgets.git',
    'https://github.com/acme/widgets',
  ]) {
    const directory = clone(url);
    cpSync(join(fixture('widgets'), '.agents'), join(directory, '.agents'), {
      recursive: true,
    });
    const policy = loadPolicy(directory);
    assert.equal(repository(policy), 'acme/widgets', url);
    assert.equal(policy.repository, 'acme/widgets');
    assert.equal(originRepository(directory), 'acme/widgets');
  }
  // A known repository is never read again.
  assert.equal(repository({ repository: 'acme/known' }), 'acme/known');
  assert.throws(
    () => originRepository(clone('https://gitlab.com/acme/widgets.git')),
    /is not a GitHub repository/,
  );
  assert.throws(
    () => originRepository(mkdtempSync(join(tmpdir(), 'policy-none-'))),
    /Cannot read the origin remote/,
  );
});

test('loading fills in defaults for the new optional fields', () => {
  const policy = read('widgets');
  assert.deepEqual(policy.binding.features, {
    infrastructure: false,
    browserMcp: false,
  });
});

test('callers require only the sections they declare', () => {
  // A spec user configures only repository facts.
  const minimal = { binding: { label: 'Spec' } };
  assert.equal(
    validatePolicy(minimal, { sections: ['binding.label'] }),
    minimal,
  );
  assert.throws(
    () => validatePolicy({ binding: {} }, { sections: ['binding.label'] }),
    /policy.json is missing binding.label/,
  );
  assert.throws(
    () => validatePolicy({}, { sections: ['binding.docs.triage'] }),
    /policy.json is missing binding.docs.triage/,
  );
  assert.throws(
    () => validatePolicy({}, { sections: ['bindings'] }),
    /Unknown policy section: bindings/,
  );
  assert.throws(
    () => validatePolicy({}, { sections: ['binding.unknown'] }),
    /Unknown policy section: binding.unknown/,
  );
  assert.throws(
    () => loadPolicy(fixture('widgets'), { sections: ['labels'] }),
    /missing labels/,
  );
  assert.throws(
    () => loadPolicy(mkdtempSync(join(tmpdir(), 'policy-'))),
    /ENOENT/,
  );
});

test('the schema rejects unknown keys at every level', () => {
  const policy = withNewFields(read('gadgets'));
  /** @type {[string, (copy: Record<string, any>) => void, RegExp][]} */
  const cases = [
    ['root', (copy) => (copy.extra = 1), /root has unknown key extra/],
    [
      'workflowLint',
      (copy) => (copy.workflowLint = {}),
      /root has unknown key workflowLint/,
    ],
    [
      'binding',
      (copy) => (copy.binding.repo = 'x'),
      /binding has unknown key repo/,
    ],
    [
      'features',
      (copy) => (copy.binding.features.mcp = true),
      /binding.features has unknown key mcp/,
    ],
    [
      'capability setting',
      (copy) => (copy.capabilities['code-review'].claude.temperature = 1),
      /capabilities.code-review.claude has unknown key temperature/,
    ],
    [
      'label',
      (copy) => (copy.labels.extra[0].default = true),
      /labels.extra\[0\] has unknown key default/,
    ],
  ];
  for (const [name, change, error] of cases) {
    const copy = structuredClone(policy);
    change(copy);
    assert.throws(() => validatePolicy(copy), error, name);
  }
});

test('the schema rejects values of the wrong shape', () => {
  /** @type {[Record<string, any>, RegExp][]} */
  const cases = [
    [{ binding: [] }, /binding must be object/],
    [{ binding: { label: '' } }, /binding.label must not be empty/],
    [
      { binding: { features: { browserMcp: 'yes' } } },
      /browserMcp must be boolean/,
    ],
    [
      { binding: { docs: { triage: 'T.md', workflow: 'W.md', guides: [] } } },
      /binding.docs.guides needs at least 1 item/,
    ],
    [
      { binding: { docs: { triage: 'T.md', workflow: 'W.md', guides: [1] } } },
      /binding.docs.guides\[0\] must be string/,
    ],
    [
      { binding: { infrastructure: { accountChecks: 'scripts/app.mjs' } } },
      /binding.infrastructure.accountChecks must be array/,
    ],
    [
      { binding: { infrastructure: { accountChecks: [''] } } },
      /binding.infrastructure.accountChecks\[0\] must not be empty/,
    ],
    [
      { binding: { infrastructure: { paths: [] } } },
      /binding.infrastructure has unknown key paths/,
    ],
    [{ roles: { implementer: 3 } }, /roles.implementer must be string/],
    [{ supported: { claude: {} } }, /supported.claude is missing models/],
    [
      { labels: { extra: [{ name: 'x', color: 'red', description: '' }] } },
      /labels.extra\[0\].color must match/,
    ],
    [
      { implementationEffort: { default: 'medium' } },
      /implementationEffort is missing automaticMaximum/,
    ],
  ];
  for (const [policy, error] of cases)
    assert.throws(() => validatePolicy(policy), error);
});

test('binding helpers read repository facts and name what is missing', () => {
  const policy = withNewFields(read('widgets'));
  policy.repository = 'octo-user/widgets';
  assert.equal(binding(policy).label, 'Widgets');
  assert.equal(binding(policy).repository, 'octo-user/widgets');
  assert.throws(() => binding({}), /binding is missing binding/);
});

test('loading fills the model, effort, role, and rubric defaults, and a policy overrides them', () => {
  const directory = clone('https://github.com/acme/widgets.git');
  cpSync(join(fixture('widgets'), '.agents'), join(directory, '.agents'), {
    recursive: true,
  });
  assert.deepEqual(validatePolicy(DEFAULTS), DEFAULTS);
  const minimal = withDefaults({ binding: {} });
  for (const key of [
    'capabilities',
    'roles',
    'supported',
    'implementationEffort',
  ])
    assert.deepEqual(minimal[key], DEFAULTS[key], key);
  const override = withDefaults({
    capabilities: {
      'code-review': {
        claude: { model: 'sonnet', effort: 'low' },
        codex: { model: 'gpt-6-luna', effort: 'low' },
      },
    },
    roles: { auditor: 'code-review' },
    supported: { codex: { models: { 'gpt-7': ['low'] } } },
    implementationEffort: { ...DEFAULTS.implementationEffort, default: 'low' },
  });
  assert.equal(override.capabilities['code-review'].claude.model, 'sonnet');
  assert.deepEqual(
    override.capabilities.implementation,
    DEFAULTS.capabilities.implementation,
  );
  assert.equal(override.roles.auditor, 'code-review');
  assert.equal(
    override.roles['ac-implementer'],
    DEFAULTS.roles['ac-implementer'],
  );
  assert.deepEqual(override.supported.codex, { models: { 'gpt-7': ['low'] } });
  assert.deepEqual(override.supported.claude, DEFAULTS.supported.claude);
  assert.equal(override.implementationEffort.default, 'low');
  // Defaults never leak between policies.
  minimal.roles.implementer = 'changed';
  assert.equal(DEFAULTS.roles['ac-implementer'], 'implementation');
  // The widgets policy's own capabilities win over the defaults.
  const loaded = loadPolicy(directory);
  assert.deepEqual(loaded.capabilities, {
    ...DEFAULTS.capabilities,
    ...read('widgets').capabilities,
  });
});

test('a removed delivery binding fails with repository ownership guidance', () => {
  assert.throws(
    () => validatePolicy({ binding: { project: {} } }),
    /binding.project is no longer read: projects are managed per repository/,
  );
});
