import { resolve, supportedEfforts } from './resolve.mjs';

/** @typedef {import('./policy.mjs').Policy} Policy */
/** @typedef {{slug: string, efforts: string[]}} Model */
/** @typedef {{source: 'list_agent_models', models: Model[]}} RuntimeCatalog */

/**
 * Resolve against the spawning session's catalog. A separate CLI process may
 * have different authentication, configuration, or cached fallback metadata.
 * @param {Policy} policy
 * @param {{tool?: string, role?: string, capability?: string, model?: string, effort?: string}} request
 * @param {() => RuntimeCatalog} [catalog]
 */
export function resolveDispatch(policy, request, catalog) {
  const configured = resolve(policy, request);
  if (request.tool !== 'codex') {
    return {
      ...configured,
      limitation:
        'Claude Code resolves aliases at spawn time. Active availability and effort support cannot be verified here; policy validation rejects known incompatible combinations, but provider aliases and organization effort caps may differ. No fallback is configured.',
    };
  }
  let models;
  try {
    if (!catalog)
      throw new Error(
        'The active session must supply list_agent_models through --catalog; codex debug models is not proof of active-session availability',
      );
    const data = catalog();
    models = data.models;
    if (
      data.source !== 'list_agent_models' ||
      !Array.isArray(models) ||
      models.some(
        (m) =>
          !m ||
          typeof m.slug !== 'string' ||
          !m.slug ||
          !Array.isArray(m.efforts) ||
          !m.efforts.length ||
          m.efforts.some((effort) => typeof effort !== 'string' || !effort),
      ) ||
      new Set(models.map((m) => m.slug)).size !== models.length
    )
      throw new Error('Invalid active-session model catalog');
  } catch (error) {
    throw new Error(
      `Cannot resolve Codex dispatch: ${/** @type {Error} */ (error).message}. Runtime availability and effort information are required; no fallback is configured.`,
      { cause: error },
    );
  }
  const family = configured.model.startsWith('latest:')
    ? configured.model.slice(7)
    : null;
  const eligible = models.filter((m) => {
    const match = m.slug.match(/^gpt-(\d+(?:\.\d+)*)-([a-z]+)$/);
    return (
      (family ? match?.[2] === family : m.slug === configured.model) &&
      m.efforts.includes(configured.effort) &&
      supportedEfforts(policy, 'codex', m.slug)?.includes(configured.effort)
    );
  });
  eligible.sort((a, b) =>
    b.slug.localeCompare(a.slug, 'en', { numeric: true }),
  );
  const selected = eligible[0];
  if (!selected)
    throw new Error(
      `No available Codex model for "${configured.model}" supports effort "${configured.effort}" within repository restrictions. No other family or lower effort will be substituted; no fallback is configured.`,
    );
  const resolved = resolve(policy, { ...request, model: selected.slug });
  resolved.source.model = family
    ? `active session list_agent_models (${request.model ? 'override' : 'policy'}: ${configured.model})`
    : configured.source.model;
  return resolved;
}
