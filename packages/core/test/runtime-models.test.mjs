import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULTS, resolveDispatch } from '@agenticool/core';

const request = { tool: 'codex', role: 'ac-implementer' };
/** @param {string} slug @param {string[]} [efforts] */
const model = (slug, efforts = ['medium', 'high']) => ({
  slug,
  visibility: 'list',
  supported_in_api: true,
  supported_reasoning_levels: efforts.map((effort) => ({ effort })),
});
const catalog = () => ({
  models: [
    model('gpt-6-sol'),
    model('gpt-6.2-sol'),
    model('gpt-6.10-sol'),
    model('gpt-7-astra'),
  ],
});

test('fresh dispatch selects newest compatible family version and reports its source', () => {
  const first = resolveDispatch(DEFAULTS, request, catalog);
  assert.equal(first.model, 'gpt-6.10-sol');
  assert.equal(first.spawn.model, first.model);
  assert.equal(first.source.model, 'runtime catalog (policy: latest:sol)');
  assert.equal(first.effort, 'medium');
  assert.equal(
    resolveDispatch(DEFAULTS, request, () => ({
      models: [...catalog().models, model('gpt-7-sol')],
    })).model,
    'gpt-7-sol',
  );
});

test('unavailable models and models without requested effort are ineligible', () => {
  const models = [
    model('gpt-6-sol'),
    model('gpt-8-sol', ['low']),
    { ...model('gpt-9-sol'), visibility: 'hide' },
    { ...model('gpt-10-sol'), supported_in_api: false },
  ];
  assert.equal(
    resolveDispatch(DEFAULTS, request, () => ({ models })).model,
    'gpt-6-sol',
  );
  assert.throws(
    () => resolveDispatch(DEFAULTS, { ...request, effort: 'ultra' }, catalog),
    /No available Codex model.*effort "ultra"/,
  );
  assert.throws(
    () =>
      resolveDispatch(DEFAULTS, { ...request, model: 'gpt-9-sol' }, () => ({
        models,
      })),
    /No available Codex model/,
  );
  assert.throws(
    () =>
      resolveDispatch(DEFAULTS, { ...request, model: 'latest:terra' }, catalog),
    /No available Codex model/,
  );
});

test('explicit repository pins and per-request model and effort overrides win', () => {
  const pinned = structuredClone(DEFAULTS);
  pinned.capabilities.implementation.codex.model = 'gpt-6-sol';
  assert.equal(resolveDispatch(pinned, request, catalog).model, 'gpt-6-sol');
  const override = resolveDispatch(
    pinned,
    { ...request, model: 'gpt-6.2-sol', effort: 'high' },
    catalog,
  );
  assert.equal(override.model, 'gpt-6.2-sol');
  assert.deepEqual(override.source, { model: 'override', effort: 'override' });
  assert.equal(
    resolveDispatch(pinned, { ...request, model: 'latest:sol' }, catalog).source
      .model,
    'runtime catalog (override: latest:sol)',
  );
  assert.equal(
    resolveDispatch(
      DEFAULTS,
      { tool: 'codex', capability: 'implementation' },
      catalog,
    ).spawn.agent_type,
    null,
  );
});

test('missing or malformed runtime catalogs fail with an explicit no-fallback limitation', () => {
  for (const read of [
    () => {
      throw new Error('runtime missing');
    },
    () => JSON.parse('{}'),
    () => JSON.parse('{"models":[{}]}'),
  ])
    assert.throws(
      () => resolveDispatch(DEFAULTS, request, read),
      /Runtime availability and effort information are required; no fallback is configured/,
    );
});

test('Claude rolling aliases and version pins preserve effort validation and disclose catalog limitations', () => {
  const result = resolveDispatch(DEFAULTS, {
    tool: 'claude',
    role: 'ac-implementer',
  });
  assert.equal(result.model, 'opus');
  assert.ok('limitation' in result);
  assert.match(result.limitation, /availability at spawn time/);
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
