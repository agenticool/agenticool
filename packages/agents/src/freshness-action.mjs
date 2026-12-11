import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { loadPolicy } from '@agenticool/core';
import { main } from './main.mjs';

/**
 * Check the workflow revision using only the shipped runtime and data.
 * @param {NodeJS.ProcessEnv} [env]
 */
export function runFreshness(env = process.env) {
  const repository = env.GITHUB_REPOSITORY ?? '';
  const sha = env.GITHUB_SHA ?? '';
  if (
    !['pull_request', 'push', 'workflow_dispatch'].includes(
      env.GITHUB_EVENT_NAME ?? '',
    )
  )
    throw new Error('Use pull_request, push, or workflow_dispatch');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !/^[a-f0-9]{40}$/.test(sha))
    throw new Error('A GitHub repository and workflow commit SHA are required');
  if (env.GITHUB_SERVER_URL !== 'https://github.com')
    throw new Error('Only https://github.com is supported');
  const token = env.INPUT_TOKEN;
  if (!token) throw new Error('The token input is required');
  const base = mkdtempSync(join(tmpdir(), 'agenticool-freshness-'));
  // Never inherit Git configuration, credentials, filters, or hooks from a checkout.
  const gitEnv = {
    PATH: env.PATH,
    HOME: base,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0',
  };
  /** @param {string[]} args @param {NodeJS.ProcessEnv} [environment] */
  const git = (args, environment = gitEnv) => {
    try {
      execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
        cwd: base,
        env: environment,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch {
      throw new Error(
        `Git ${args[0]} failed while preparing the workflow revision`,
      );
    }
  };
  try {
    git(['init', '--template=']);
    git(['remote', 'add', 'origin', `https://github.com/${repository}.git`]);
    git(['fetch', '--no-tags', '--depth=1', 'origin', sha], {
      ...gitEnv,
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`,
    });
    git(['checkout', '--detach', 'FETCH_HEAD']);
    try {
      const root = realpathSync(base);
      /** @param {string} path */
      const contained = (path) => {
        const local = relative(root, path);
        if (isAbsolute(local) || local === '..' || local.startsWith(`..${sep}`))
          throw new Error('Path escapes checkout');
      };
      const inspected = new Set();
      /** @param {string} path @param {Set<string>} parents */
      const inspect = (path, parents) => {
        const target = realpathSync(path);
        contained(target);
        if (!statSync(target).isDirectory()) return;
        if (parents.has(target)) throw new Error('Cyclic checkout path');
        if (inspected.has(target)) return;
        const next = new Set([...parents, target]);
        for (const name of readdirSync(path)) inspect(join(path, name), next);
        inspected.add(target);
      };
      // Inspect links before loading even the policy; never traverse Git metadata.
      for (const name of readdirSync(base))
        if (name !== '.git') inspect(join(base, name), new Set([root]));
      const policy = loadPolicy(base);
      const docs = policy.binding?.docs;
      for (const path of [
        docs?.triage,
        docs?.workflow,
        ...(docs?.guides ?? []),
        ...(policy.binding?.infrastructure?.accountChecks ?? []),
      ]) {
        if (path === undefined) continue;
        if (isAbsolute(path) || path.split(sep).includes('..'))
          throw new Error('Unsafe policy path');
        contained(resolve(root, path));
      }
      return main(['check'], base);
    } catch {
      // Parser and filesystem errors can contain untrusted file contents.
      throw new Error(
        'Freshness check failed: invalid or unsafe checkout data',
      );
    }
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}
