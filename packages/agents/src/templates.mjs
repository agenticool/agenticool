// Repository templates: labels, issue forms, the pull request template, and triage rules.
import { readFileSync } from 'node:fs';
import { placeholders } from '@agenticool/core';

export const TEMPLATES = new URL('../templates/', import.meta.url);

/**
 * @param {string} name Path under templates/, such as `ISSUE_TRIAGE.md`
 * @param {Record<string, any>} policy
 */
export function renderTemplate(name, policy) {
  /** @type {Record<string, string>} */
  const values = placeholders(policy);
  return readFileSync(new URL(name, TEMPLATES), 'utf8').replace(
    /(?<!\$)\{\{([a-zA-Z.]+)\}\}/g,
    (_, key) => {
      if (!Object.hasOwn(values, key))
        throw new Error(`Unknown placeholder {{${key}}} in ${name}`);
      return values[key];
    },
  );
}
