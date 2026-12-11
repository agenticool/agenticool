import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderTemplate } from '../src/templates.mjs';
import { other } from './helpers.mjs';

test('the base catalog contains unique classification labels', () => {
  const { labels } = JSON.parse(renderTemplate('labels.json', other));
  const names = labels.map((/** @type {any} */ label) => label.name);
  assert.equal(new Set(names).size, names.length);
  for (const priority of ['P0', 'P1', 'P2', 'P3'])
    assert.ok(names.includes(`priority: ${priority}`));
  for (const size of ['XS', 'S', 'M', 'L'])
    assert.ok(names.includes(`size: ${size}`));
  for (const severity of ['critical', 'high', 'medium', 'low', 'none'])
    assert.ok(names.includes(`severity: ${severity}`));
});

test('an unknown template placeholder fails before publishing', () => {
  assert.throws(
    () => renderTemplate('../test/fixtures/templates/unknown.md', other),
    /Unknown placeholder/,
  );
});
