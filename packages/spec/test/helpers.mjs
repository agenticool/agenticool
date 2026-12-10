// A fake `gh api` that keeps issues and native relationships in memory.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPolicy } from '@agenticool/core';

/** @param {string} name */
export const fixture = (name) =>
  fileURLToPath(new URL(`fixtures/${name}`, import.meta.url));
// The repository each fixture policy belongs to.
const REPOSITORIES = /** @type {Record<string, string>} */ ({
  user: 'example/notes',
  organization: 'example-org/notes',
});
/** @param {string} name */
export const load = (name) =>
  Object.assign(loadPolicy(fixture(name)), {
    repository: REPOSITORIES[name],
  });
// A clone of the fixture's repository holding its policy.
/** @param {string} name */
export const clone = (name) => {
  const directory = mkdtempSync(join(tmpdir(), 'spec-clone-'));
  execFileSync('git', ['init', '-q', directory]);
  execFileSync('git', [
    '-C',
    directory,
    'remote',
    'add',
    'origin',
    `https://github.com/${REPOSITORIES[name]}.git`,
  ]);
  cpSync(join(fixture(name), '.agents'), join(directory, '.agents'), {
    recursive: true,
  });
  return directory;
};
export const SPEC = fileURLToPath(
  new URL('../fixtures/conforming-spec.md', import.meta.url),
);
export const LABELS = [
  ...['P0', 'P1', 'P2', 'P3'].map((value) => `priority: ${value}`),
  ...['XS', 'S', 'M', 'L'].map((value) => `size: ${value}`),
  'enhancement',
  'epic',
  'severity: none',
  'area: repository',
  'risk: data-contract',
  'risk: security',
];
export const temporary = () => mkdtempSync(join(tmpdir(), 'spec-to-issues-'));

/**
 * @param {number} status
 * @param {unknown} body
 * @param {Record<string, string>} [headers]
 */
const response = (status, body, headers = {}) =>
  `HTTP/2.0 ${status} Status\r\n${Object.entries(headers)
    .map(([name, value]) => `${name}: ${value}\r\n`)
    .join('')}\r\n${body === undefined ? '' : JSON.stringify(body)}`;

/** @param {string} stdout */
const failure = (stdout) =>
  Object.assign(new Error('Command failed: gh api'), { status: 1, stdout });

/**
 * @typedef {{
 *   number: number, id: number, node_id: string, title: string, body: string,
 *   labels: string[], assignees: string[], created_at: string, creator: string,
 *   pull_request?: object,
 * }} Issue
 * @typedef {{ method: string, path: string, fields: Record<string, string>, input?: any }} Call
 */

export class FakeGitHub {
  /**
   * @param {{
   *   repository?: string, labels?: string[], latest?: number,
   *   assignable?: string[], skip?: number[],
   * }} [options]
   */
  constructor({
    repository = 'example/notes',
    labels = LABELS,
    latest = 40,
    assignable = ['sam'],
    skip = [],
  } = {}) {
    this.repository = repository;
    this.labels = labels;
    this.next = latest + 1;
    this.assignable = assignable;
    this.skip = new Set(skip);
    this.time = Date.parse('2026-10-27T12:00:00.250Z');
    /** @type {Issue[]} */
    this.issues = [];
    /** @type {Map<number, number[]>} */
    this.subIssues = new Map();
    /** @type {Map<number, number[]>} */
    this.blockedBy = new Map();
    /** @type {Call[]} */
    this.calls = [];
    /** @type {number[]} */
    this.sleeps = [];
    /** Create the issue for this create count, then fail without a response. */
    this.stopAfterCreate = 0;
    /** @type {{ status: number, message: string, headers?: Record<string, string> }[]} */
    this.limits = [];
    /** @type {((call: Call) => void) | undefined} */
    this.beforeWrite = undefined;
    this.sleep = async (/** @type {number} */ ms) => {
      this.sleeps.push(ms);
      this.time += ms;
    };
    this.now = () => this.time;
    this.run = this.run.bind(this);
  }

  /** @param {number} number */
  issue(number) {
    return /** @type {Issue} */ (this.issues.find((i) => i.number === number));
  }

  /** @param {number} id */
  byId(id) {
    return /** @type {Issue} */ (this.issues.find((i) => i.id === id));
  }

  get writes() {
    return this.calls.filter((call) => call.method !== 'GET');
  }

  /**
   * @param {string} _command
   * @param {string[]} args
   * @param {{ input?: unknown }} options
   */
  run(_command, args, options) {
    let method = 'GET';
    let path = '';
    /** @type {Record<string, string>} */
    const fields = {};
    let input;
    for (let index = 2; index < args.length; index++) {
      const arg = args[index];
      if (arg === '-X') method = args[++index];
      else if (arg === '-F' || arg === '-f') {
        const [key, ...value] = args[++index].split('=');
        fields[key] = value.join('=');
      } else if (arg === '--input') {
        const file = args[++index];
        input = JSON.parse(
          file === '-' ? String(options.input) : readFileSync(file, 'utf8'),
        );
      } else path = arg;
    }
    const call = { method, path, fields, input };
    if (method !== 'GET') {
      this.beforeWrite?.(call);
      this.calls.push(call);
      const limit = this.limits.shift();
      if (limit)
        throw failure(
          response(limit.status, { message: limit.message }, limit.headers),
        );
    } else this.calls.push(call);
    return this.answer(call);
  }

  /** @param {Call} call */
  answer({ method, path, fields, input }) {
    const repo = `repos/${this.repository}`;
    const [route, query = ''] = path.split('?');
    const params = new URLSearchParams(query);
    const ok = (/** @type {unknown} */ body) => response(200, body);
    if (route === 'user') return ok({ login: 'filer' });
    if (route === `${repo}/labels`)
      return ok(this.labels.map((name) => ({ name })));
    if (route.startsWith(`${repo}/assignees/`)) {
      if (this.assignable.includes(route.split('/').pop() ?? ''))
        return response(204, undefined);
      throw failure(response(404, { message: 'Not Found' }));
    }
    if (route === `${repo}/issues` && method === 'GET') {
      if (params.get('creator'))
        return ok(
          this.issues.filter(
            (issue) =>
              issue.creator === params.get('creator') &&
              Date.parse(issue.created_at) >=
                Date.parse(String(params.get('since'))),
          ),
        );
      return ok(this.next > 1 ? [{ number: this.next - 1 }] : []);
    }
    if (route === `${repo}/issues` && method === 'POST') {
      while (this.skip.has(this.next)) this.next++;
      const number = this.next++;
      const issue = {
        number,
        id: 5000 + number,
        node_id: `I_${number}`,
        title: input.title,
        body: input.body,
        labels: input.labels,
        assignees: input.assignees ?? [],
        created_at: new Date(this.time).toISOString().replace(/\.\d+Z$/, 'Z'),
        creator: 'filer',
      };
      this.issues.push(issue);
      if (--this.stopAfterCreate === 0)
        throw Object.assign(new Error('Command timed out'), { status: null });
      return ok({
        number,
        id: issue.id,
        node_id: issue.node_id,
        html_url: `https://github.com/${this.repository}/issues/${number}`,
      });
    }
    const issuePath = new RegExp(`^${repo}/issues/(\\d+)(/.*)?$`).exec(route);
    if (issuePath) {
      const number = Number(issuePath[1]);
      const rest = issuePath[2] ?? '';
      if (rest === '' && method === 'PATCH') {
        this.issue(number).body = input.body;
        return ok({ number });
      }
      const edges = rest === '/sub_issues' ? this.subIssues : this.blockedBy;
      const list = edges.get(number) ?? [];
      edges.set(number, list);
      if (method === 'GET')
        return ok(list.map((linked) => ({ number: linked })));
      list.push(
        this.byId(Number(fields.sub_issue_id ?? fields.issue_id)).number,
      );
      return ok({ number });
    }
    throw new Error(`Unexpected call ${method} ${path}`);
  }
}
