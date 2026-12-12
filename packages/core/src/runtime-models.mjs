import { execFileSync } from 'node:child_process';
import { resolve } from './resolve.mjs';

/** @typedef {import('./policy.mjs').Policy} Policy */
/** @typedef {{slug: string, visibility: string, supported_in_api: boolean, supported_reasoning_levels: {effort: string}[]}} Model */

/**
 * Resolve a dispatch against the active runtime, without freezing discovery in
 * generated files. The caller may supply the catalog reader for an embedded runtime.
 * @param {Policy} policy
 * @param {{tool?: string, role?: string, capability?: string, model?: string, effort?: string}} request
 * @param {() => {models: Model[]}} [catalog]
 */
export function resolveDispatch(policy, request, catalog = codexModels) {
  const capability = request.capability ?? policy.roles[request.role ?? ''];
  const configured =
    request.model ??
    policy.capabilities[capability]?.[request.tool ?? '']?.model;
  if (request.tool !== 'codex') {
    return {
      ...resolve(policy, request),
      limitation:
        'Claude Code resolves aliases and availability at spawn time; no catalog was supplied. Efforts are validated against policy. No fallback is configured.',
    };
  }
  let models;
  try {
    models = catalog().models;
    if (
      !Array.isArray(models) ||
      models.some(
        (m) =>
          typeof m.slug !== 'string' ||
          !Array.isArray(m.supported_reasoning_levels),
      )
    )
      throw new Error('Invalid model catalog');
  } catch (error) {
    throw new Error(
      `Cannot resolve Codex dispatch: ${/** @type {Error} */ (error).message}. Runtime availability and effort information are required; no fallback is configured.`,
      { cause: error },
    );
  }
  const effort =
    request.effort ?? policy.capabilities[capability]?.codex.effort;
  const family = configured?.startsWith('latest:') ? configured.slice(7) : null;
  const available = models.filter(
    (m) => m.visibility === 'list' && m.supported_in_api === true,
  );
  const candidates = available.filter((m) => {
    const match = m.slug.match(/^gpt-(\d+(?:\.\d+)*)-([a-z]+)$/);
    return family ? match?.[2] === family : m.slug === configured;
  });
  const eligible = candidates.filter((m) =>
    m.supported_reasoning_levels.some((level) => level.effort === effort),
  );
  eligible.sort((a, b) =>
    b.slug.localeCompare(a.slug, 'en', { numeric: true }),
  );
  const selected = eligible[0];
  if (!selected)
    throw new Error(
      `No available Codex model for "${configured}" supports effort "${effort}". No other family or lower effort will be substituted; no fallback is configured.`,
    );
  const runtimePolicy = {
    ...policy,
    supported: {
      ...policy.supported,
      codex: {
        models: Object.fromEntries(
          available.map((m) => [
            m.slug,
            m.supported_reasoning_levels.map((level) => level.effort),
          ]),
        ),
      },
    },
  };
  const resolved = resolve(runtimePolicy, { ...request, model: selected.slug });
  resolved.source.model = family
    ? `runtime catalog (${request.model ? 'override' : 'policy'}: ${configured})`
    : request.model
      ? 'override'
      : 'policy';
  return resolved;
}

/** @returns {{models: Model[]}} */
function codexModels() {
  return JSON.parse(
    execFileSync('codex', ['debug', 'models'], {
      encoding: 'utf8',
      timeout: 15000,
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );
}
