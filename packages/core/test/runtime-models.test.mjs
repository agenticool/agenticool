import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULTS,
  resolve,
  resolveDispatch,
  withDefaults,
} from '@agenticool/core';

const request = { tool: 'codex', role: 'ac-implementer' };
/** @param {string} slug @param {string[]} [efforts] */
const model = (slug, efforts = ['medium', 'high']) => ({ slug, efforts });
/** @param {import('@agenticool/core').Model[]} models */
const catalog =
  (
    models = [
      model('gpt-6-sol'),
      model('gpt-6.2-sol'),
      model('gpt-6.10-sol'),
      model('gpt-7-astra'),
    ],
  ) =>
  () => ({ source: /** @type {const} */ ('list_agent_models'), models });

test('fresh dispatch selects newest compatible active-session version and reports its source', () => {
  const first = resolveDispatch(DEFAULTS, request, catalog());
  assert.equal(first.model, 'gpt-6.10-sol');
  assert.equal(first.spawn.model, first.model);
  assert.equal(
    first.source.model,
    'active session list_agent_models (policy: latest:sol)',
  );
  assert.equal(first.effort, 'medium');
  assert.equal(
    resolveDispatch(DEFAULTS, request, catalog([model('gpt-7-sol')])).model,
    'gpt-7-sol',
  );
});

test('active catalog controls eligibility regardless of API-only metadata', () => {
  const models = [
    model('gpt-6-sol'),
    model('gpt-8-sol', ['low']),
    { ...model('gpt-9-sol'), supported_in_api: false },
  ];
  assert.equal(
    resolveDispatch(DEFAULTS, request, catalog(models)).model,
    'gpt-9-sol',
  );
  assert.throws(
    () =>
      resolveDispatch(
        DEFAULTS,
        { ...request, model: 'gpt-10-sol' },
        catalog(models),
      ),
    /No available Codex model/,
  );
  assert.throws(
    () =>
      resolveDispatch(
        DEFAULTS,
        { ...request, effort: 'high' },
        catalog([model('gpt-8-sol', ['low'])]),
      ),
    /No available Codex model.*effort "high"/,
  );
  assert.throws(
    () =>
      resolveDispatch(
        DEFAULTS,
        { ...request, effort: 'unsupported' },
        catalog(),
      ),
    /Unsupported codex effort/,
  );
});

test('explicit repository pins and per-request overrides retain precedence', () => {
  const pinned = structuredClone(DEFAULTS);
  pinned.capabilities.implementation.codex.model = 'gpt-6-sol';
  assert.equal(resolveDispatch(pinned, request, catalog()).model, 'gpt-6-sol');
  const override = resolveDispatch(
    pinned,
    { ...request, model: 'gpt-6.2-sol', effort: 'high' },
    catalog(),
  );
  assert.deepEqual(override.source, { model: 'override', effort: 'override' });
  assert.equal(
    resolveDispatch(pinned, { ...request, model: 'latest:sol' }, catalog())
      .source.model,
    'active session list_agent_models (override: latest:sol)',
  );
  assert.equal(
    resolveDispatch(
      DEFAULTS,
      { tool: 'codex', capability: 'implementation' },
      catalog(),
    ).spawn.agent_type,
    null,
  );
});

test('pattern-authorized Codex pins and overrides work without a family entry', () => {
  const pinned = withDefaults({
    capabilities: {
      implementation: { codex: { model: 'gpt-6.2-sol', effort: 'medium' } },
    },
    supported: {
      codex: {
        modelIdPattern: '^gpt-[0-9.]+-sol$',
        models: { 'gpt-6-sol': ['medium'] },
      },
    },
  });
  const pin = resolveDispatch(pinned, request, catalog());
  assert.equal(pin.model, 'gpt-6.2-sol');
  assert.equal(pin.source.model, 'policy');
  const override = resolveDispatch(
    pinned,
    { ...request, model: 'gpt-6.10-sol' },
    catalog(),
  );
  assert.equal(override.model, 'gpt-6.10-sol');
  assert.equal(override.source.model, 'override');
  assert.throws(
    () => resolveDispatch(pinned, request, catalog([model('gpt-6-sol')])),
    /No available Codex model/,
  );
  assert.throws(
    () =>
      resolveDispatch(
        pinned,
        request,
        catalog([model('gpt-6.2-sol', ['high'])]),
      ),
    /No available Codex model/,
  );
  assert.throws(
    () => resolveDispatch(pinned, { ...request, effort: 'high' }, catalog()),
    /Unsupported codex effort/,
  );
  assert.throws(
    () =>
      resolveDispatch(pinned, { ...request, model: 'gpt-7-astra' }, catalog()),
    /Unsupported codex model/,
  );
});

test('family restrictions take precedence over pattern authorization', () => {
  const restricted = withDefaults({
    supported: {
      codex: {
        modelIdPattern: '^gpt-[0-9.]+-sol$',
        models: { 'gpt-6-sol': ['high'], 'latest:sol': ['medium'] },
      },
    },
  });
  assert.throws(
    () =>
      resolveDispatch(
        restricted,
        { ...request, model: 'gpt-6.2-sol', effort: 'high' },
        catalog(),
      ),
    /Unsupported codex effort/,
  );
});

test('repository support restrictions intersect runtime capabilities including overrides', () => {
  const restricted = withDefaults({
    supported: {
      codex: { models: { 'latest:sol': ['medium'], 'gpt-6.10-sol': ['low'] } },
    },
  });
  assert.equal(
    resolveDispatch(restricted, request, catalog()).model,
    'gpt-6.2-sol',
  );
  assert.throws(
    () =>
      resolveDispatch(restricted, { ...request, effort: 'high' }, catalog()),
    /Unsupported codex effort/,
  );
  assert.throws(
    () =>
      resolveDispatch(
        restricted,
        { ...request, model: 'gpt-7-astra' },
        catalog(),
      ),
    /Unsupported codex model/,
  );
  assert.throws(
    () =>
      resolveDispatch(restricted, request, catalog([model('gpt-6.10-sol')])),
    /within repository restrictions/,
  );
});

test('legacy concrete support maps preserve inherited selectors without admitting unlisted versions', () => {
  const legacy = withDefaults({
    supported: {
      codex: { models: { 'gpt-6-sol': ['medium'], 'gpt-6.2-sol': ['high'] } },
    },
  });
  assert.equal(resolve(legacy, request).model, 'latest:sol');
  assert.equal(resolveDispatch(legacy, request, catalog()).model, 'gpt-6-sol');
  assert.equal(
    resolveDispatch(legacy, { ...request, effort: 'high' }, catalog()).model,
    'gpt-6.2-sol',
  );
  assert.throws(
    () => resolve(legacy, { ...request, model: 'latest:luna' }),
    /Unsupported codex model/,
  );
});

test('missing, fallback, and malformed catalogs fail with the no-fallback diagnostic', () => {
  assert.throws(
    () => resolveDispatch(DEFAULTS, request),
    /active session must supply list_agent_models.*no fallback/,
  );
  for (const data of [
    {},
    {
      models: [
        {
          slug: 'gpt-8-sol',
          visibility: 'list',
          supported_in_api: true,
          supported_reasoning_levels: [{ effort: 'medium' }],
        },
      ],
    },
    { source: 'codex debug models', models: [model('gpt-8-sol')] },
    { source: 'list_agent_models', models: [null] },
    { source: 'list_agent_models', models: [{}] },
    {
      source: 'list_agent_models',
      models: [{ slug: '', efforts: ['medium'] }],
    },
    {
      source: 'list_agent_models',
      models: [{ slug: 'gpt-8-sol', efforts: [] }],
    },
    {
      source: 'list_agent_models',
      models: [{ slug: 'gpt-8-sol', efforts: [null] }],
    },
    {
      source: 'list_agent_models',
      models: [model('gpt-8-sol'), model('gpt-8-sol')],
    },
  ])
    assert.throws(
      () =>
        resolveDispatch(DEFAULTS, request, () =>
          JSON.parse(JSON.stringify(data)),
        ),
      /Invalid active-session model catalog.*Runtime availability and effort information are required/,
    );
  assert.throws(
    () =>
      resolveDispatch(DEFAULTS, request, () => {
        throw new Error('reader failed');
      }),
    /reader failed.*no fallback/,
  );
});

test('Claude aliases and pins disclose unverified availability and effort support and reject known lowering', () => {
  const result = resolveDispatch(DEFAULTS, {
    tool: 'claude',
    role: 'ac-implementer',
  });
  assert.equal(result.model, 'opus');
  assert.ok('limitation' in result);
  assert.match(
    result.limitation,
    /availability and effort support cannot be verified/,
  );
  for (const family of ['opus', 'sonnet']) {
    assert.throws(
      () =>
        resolveDispatch(DEFAULTS, {
          tool: 'claude',
          role: 'ac-implementer',
          model: `claude-${family}-4-6`,
          effort: 'xhigh',
        }),
      /Unsupported claude effort/,
    );
    assert.equal(
      resolveDispatch(DEFAULTS, {
        tool: 'claude',
        role: 'ac-implementer',
        model: `claude-${family}-4-6`,
        effort: 'high',
      }).effort,
      'high',
    );
  }
  assert.equal(
    resolveDispatch(DEFAULTS, {
      tool: 'claude',
      role: 'ac-implementer',
      model: 'claude-opus-5-5',
    }).source.model,
    'override',
  );
  assert.throws(
    () =>
      resolveDispatch(DEFAULTS, {
        tool: 'claude',
        role: 'ac-implementer',
        effort: 'ultra',
      }),
    /Unsupported claude effort/,
  );
});
