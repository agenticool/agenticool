import {
  cliError,
  defineCli,
  ghRest,
  ghRestPages,
  originRepository,
  parseCli,
} from '@agenticool/core';

/** @typedef {(command: string, args: string[], options: import('node:child_process').ExecFileSyncOptionsWithStringEncoding) => string} Run */

const CLI = defineCli(
  'Usage: agenticool-dispatch containers <issue> | --sweep [--repo <owner/repo>]',
  {
    sweep: { type: 'boolean', description: 'Check every open container' },
    repo: {
      type: 'string',
      description: 'Repository (default: origin remote)',
    },
  },
);

/**
 * Reconcile containers and walk each changed issue's entire parent chain.
 * No project or policy is read. Every list follows GitHub's pagination.
 * @param {{ repository: string, issue?: number, sweep?: boolean, run?: Run }} options
 */
export function reconcileContainers({ repository, issue, sweep = false, run }) {
  const root = `repos/${repository}/issues`;
  const request = (/** @type {string} */ path) =>
    JSON.parse(ghRest([path], { run }));
  const list = (/** @type {string} */ path) =>
    ghRestPages(`${path}${path.includes('?') ? '&' : '?'}per_page=100`, {
      run,
    }).flat();
  /** @type {string[]} */
  const changes = [];

  /** @param {any} container */
  function reconcile(container) {
    const children = list(
      `${container.url.replace('https://api.github.com/', '')}/sub_issues`,
    );
    if (!children.length) return;
    const state = children.every((child) => child.state === 'closed')
      ? 'closed'
      : 'open';
    if (container.state === state) return;
    const path = container.url.replace('https://api.github.com/', '');
    ghRest(
      [
        '-X',
        'PATCH',
        path,
        '-f',
        `state=${state}`,
        ...(state === 'closed' ? ['-f', 'state_reason=completed'] : []),
      ],
      { run },
    );
    changes.push(`${container.html_url}: ${state}`);
  }

  /** @param {any} changed */
  function ancestors(changed) {
    const seen = new Set([changed.url]);
    while (true) {
      let parent;
      try {
        parent = request(
          `${changed.url.replace('https://api.github.com/', '')}/parent`,
        );
      } catch (/** @type {any} */ error) {
        if (error.httpStatus === 404) return;
        throw error;
      }
      if (seen.has(parent.url))
        throw new Error('Container parent chain contains a cycle');
      seen.add(parent.url);
      reconcile(parent);
      changed = parent;
    }
  }

  if (sweep) {
    for (const open of list(`${root}?state=open`)) {
      if (open.pull_request) continue;
      // Refresh because an earlier descendant may have changed this issue.
      const current = request(`${root}/${open.number}`);
      reconcile(current);
      ancestors(current);
    }
  } else {
    const changed = request(`${root}/${issue}`);
    if (changed.pull_request)
      throw new Error(`#${issue} is a pull request, not an issue`);
    ancestors(changed);
  }
  return changes;
}

/**
 * @param {string[]} argv
 * @param {{ base?: string, run?: Run }} [options]
 */
export function runContainers(argv, { base, run } = {}) {
  const { options, positionals } = parseCli(argv, CLI);
  const value = positionals[0];
  if (positionals.length > 1 || Boolean(options.sweep) === Boolean(value))
    throw cliError(CLI, 'Give one issue number or --sweep');
  if (
    value &&
    (!/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(Number(value)))
  )
    throw cliError(CLI, 'Issue must be a positive safe integer');
  const repository = /** @type {string} */ (
    options.repo ?? originRepository(base)
  );
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository))
    throw cliError(CLI, '--repo must be owner/repo');
  return reconcileContainers({
    repository,
    issue: value ? Number(value) : undefined,
    sweep: Boolean(options.sweep),
    run,
  });
}
