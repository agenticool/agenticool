// Repository-file sync. `sync` writes the repository templates, the shared
// AGENTICOOL.md rules, the agent-local `.gitignore` entries, and optionally
// the browser MCP configuration into a consumer repository; `syncCheck` lists
// the files that differ from what `sync` would write.
//
// Tool pointer files preserve repository text. In `.gitignore` and
// `.codex/config.toml`, sync owns only the lines between its markers, and
// every other line stays the repository's own.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { binding, loadPolicy } from '@agenticool/core';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { renderTemplate, TEMPLATES } from './templates.mjs';
import { include, substitute } from './generate.mjs';

/** @typedef {Record<string, any>} Policy */

// The shared rule sections, in reading order.
export const AGENTS_SECTIONS = [
  'checks',
  'delivery',
  'code',
  'workflows',
  'binding',
  'branches',
];
export const AGENT_LOCAL_FILES = [
  '.claude/worktrees/',
  '.codex/worktrees/',
  'CLAUDE.local.md',
  '.claude/settings.local.json',
  '.claude/scheduled_tasks.lock',
];
// Both tools start the same stdio servers through `npx -y`.
export const BROWSER_MCP = {
  playwright: ['-y', '@playwright/mcp@latest', '--headless'],
  playwriter: ['-y', 'playwriter@latest'],
};

const { version } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);

const AGENTS_TEMPLATES = new URL('../templates/agents-md/', import.meta.url);

/**
 * The begin and end lines of one marked block.
 * @param {string} name
 * @param {(text: string) => string} comment
 */
const markers = (name, comment) => [
  comment(`agenticool-agents sync: begin ${name}`),
  comment(`agenticool-agents sync: end ${name}`),
];
/** @param {string} text */
const html = (text) => `<!-- ${text} -->`;
/** @param {string} text */
const hash = (text) => `# ${text}`;

/**
 * Replaces the marked block `name` in `text` with `content`, or appends the
 * block at the end when the file has no such block yet.
 * @param {string} text
 * @param {string} name
 * @param {string} content without a trailing newline
 * @param {(text: string) => string} comment
 * @param {string} path for error messages
 */
export function replaceBlock(text, name, content, comment, path) {
  const [begin, end] = markers(name, comment);
  const block = `${begin}\n${content}\n${end}`;
  const lines = text.split('\n');
  const start = lines.indexOf(begin);
  const stop = lines.indexOf(end);
  if (start === -1 && stop === -1) {
    const kept = text.replace(/\n*$/, '');
    return kept ? `${kept}\n\n${block}\n` : `${block}\n`;
  }
  if (start === -1 || stop < start)
    throw new Error(`${path}: unbalanced sync markers for ${name}`);
  return [...lines.slice(0, start), block, ...lines.slice(stop + 1)].join('\n');
}

// Prettier keeps an array of short strings on one line, so the JSON sync
// writes passes a consumer's format check.
/** @param {unknown} value */
function json(value) {
  return `${JSON.stringify(value, null, 2).replace(
    /\[\n\s*((?:"(?:[^"\\\n]|\\.)*",?\s*)+)\]/g,
    (_, items) =>
      `[${JSON.parse(`[${items}]`)
        .map((/** @type {string} */ item) => JSON.stringify(item))
        .join(', ')}]`,
  )}\n`;
}

/**
 * @param {string} base
 * @param {string} path
 */
function read(base, path) {
  const target = join(base, path);
  return existsSync(target) ? readFileSync(target, 'utf8') : undefined;
}

/** @param {Policy} policy */
function labels(policy) {
  const catalog = JSON.parse(renderTemplate('labels.json', policy));
  /** @type {Map<string, { name: string }>} */
  const byName = new Map();
  for (const label of [...catalog.labels, ...(policy.labels?.extra ?? [])])
    byName.set(label.name, label);
  // Code point order, so the catalog does not depend on the locale.
  catalog.labels = [...byName.values()].sort((a, b) =>
    a.name < b.name ? -1 : 1,
  );
  return json(catalog);
}

/** @param {string} directory under the repository templates */
const templates = (directory) =>
  readdirSync(new URL(`${directory}/`, TEMPLATES))
    .filter((name) => name.endsWith('.yml'))
    .sort();

/**
 * Removes the `[mcp_servers.<name>]` tables sync is about to own, with their
 * subtables, so the file never defines one twice.
 * @param {string} text
 */
function withoutBrowserTables(text) {
  const owned = Object.keys(BROWSER_MCP);
  let skipping = false;
  return text
    .split('\n')
    .filter((line) => {
      const header = line.match(/^\s*\[\[?\s*([^\]]+?)\s*\]\]?/);
      if (header)
        skipping = owned.some(
          (name) =>
            header[1] === `mcp_servers.${name}` ||
            header[1].startsWith(`mcp_servers.${name}.`),
        );
      return !skipping;
    })
    .join('\n');
}

/**
 * @param {Policy} policy
 */
function agenticoolMd(policy) {
  let text =
    '# Agenticool rules\n\n<!-- Generated by agenticool-agents sync. Edit .agents/policy.json or the package templates. -->\n';
  for (const name of AGENTS_SECTIONS) {
    const source = readFileSync(
      new URL(`${name}.md`, AGENTS_TEMPLATES),
      'utf8',
    );
    text = replaceBlock(
      text,
      name,
      // Blank lines keep each heading apart from the HTML comment markers.
      `\n${substitute(include(source), policy).trimEnd()}\n`,
      html,
      'AGENTICOOL.md',
    );
  }
  return text;
}

export const POINTERS = {
  'CLAUDE.md': '@AGENTICOOL.md',
  'AGENTS.md': 'Read and follow [AGENTICOOL.md](AGENTICOOL.md).',
};

/**
 * @param {string} text
 * @param {string} pointer
 */
function markdownPointer(text, pointer) {
  const candidates = [...text.matchAll(/[^\r\n]+/g)]
    .filter(([line]) => line.trim() === pointer)
    .map((match) => match.index + match[0].indexOf(pointer));
  if (candidates.length) {
    /** @type {import('mdast').Nodes[]} */
    const nodes = [fromMarkdown(text)];
    /** @type {Array<{ start: number, end: number }>} */
    const code = [];
    for (const node of nodes) {
      if ('children' in node) {
        for (const child of node.children) nodes.push(child);
      }
      if (node.type === 'code' || node.type === 'inlineCode') {
        const start = node.position?.start.offset;
        const end = node.position?.end.offset;
        if (start !== undefined && end !== undefined) code.push({ start, end });
      }
    }
    if (
      candidates.some(
        (offset) =>
          !code.some(({ start, end }) => start <= offset && offset < end),
      )
    )
      return text;
  }
  return `${pointer}\n${text ? `\n${text}` : ''}`;
}

/** @param {string} text */
function opencodePointer(text) {
  const config = JSON.parse(text);
  if (!config || typeof config !== 'object' || Array.isArray(config))
    throw new Error('opencode.json must contain an object');
  if (
    config.instructions !== undefined &&
    (!Array.isArray(config.instructions) ||
      config.instructions.some(
        (/** @type {unknown} */ item) => typeof item !== 'string',
      ))
  )
    throw new Error('opencode.json instructions must be an array of strings');
  if (config.instructions?.includes('AGENTICOOL.md')) return text;
  // Insert only the missing pointer, keeping every existing byte of config.
  if (config.instructions !== undefined) {
    const tokens = [...text.matchAll(/"(?:\\.|[^"\\])*"|[{}[\]:,]/g)];
    let depth = 0;
    let offset = 0;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i][0];
      if (
        depth === 1 &&
        token.startsWith('"') &&
        JSON.parse(token) === 'instructions' &&
        tokens[i + 1]?.[0] === ':'
      ) {
        offset = /** @type {number} */ (tokens[i + 2].index) + 1;
      }
      if (token === '{' || token === '[') depth++;
      if (token === '}' || token === ']') depth--;
    }
    return `${text.slice(0, offset)}"AGENTICOOL.md"${config.instructions.length ? ', ' : ''}${text.slice(offset)}`;
  }
  const offset = text.indexOf('{') + 1;
  return `${text.slice(0, offset)}\n  "instructions": ["AGENTICOOL.md"]${Object.keys(config).length ? ',' : ''}${text.slice(offset)}`;
}

/**
 * Every synced file with the content `sync` writes, keyed by consumer-relative
 * path.
 * @param {string} [base] the consumer repository root
 */
export function renderSync(base = process.cwd()) {
  const policy = loadPolicy(base);
  const { docs, features, repository } = binding(policy);
  /** @type {Map<string, string>} */
  const files = new Map();
  files.set('.github/labels.json', labels(policy));
  for (const name of templates('ISSUE_TEMPLATE'))
    files.set(
      `.github/ISSUE_TEMPLATE/${name}`,
      renderTemplate(`ISSUE_TEMPLATE/${name}`, policy),
    );
  files.set(
    '.github/pull_request_template.md',
    renderTemplate('pull_request_template.md', policy),
  );
  files.set(docs.triage, renderTemplate('ISSUE_TRIAGE.md', policy));
  // The repository that hosts the reusable workflows calls them from its own
  // checkout, at the caller's commit.
  const hosted = new RegExp(
    `uses: ${repository.replaceAll('.', '\\.')}/(\\.github/workflows/_[a-z0-9-]+\\.yml)@\\S+`,
    'g',
  );
  const containers = readFileSync(
    new URL('../templates/workflows/dispatch-containers.yml', import.meta.url),
    'utf8',
  )
    .replaceAll('{{repository}}', repository)
    .replaceAll('{{version}}', version);
  const localContainers = containers.replace(hosted, 'uses: ./$1');
  files.set(
    '.github/workflows/dispatch-containers.yml',
    localContainers === containers
      ? containers
      : localContainers.replace(
          /(dispatch_version: )'[^']*'/g,
          "$1'workspace'",
        ),
  );
  files.set('AGENTICOOL.md', agenticoolMd(policy));
  for (const [path, pointer] of Object.entries(POINTERS))
    files.set(path, markdownPointer(read(base, path) ?? '', pointer));
  files.set(
    'opencode.json',
    opencodePointer(read(base, 'opencode.json') ?? '{\n}\n'),
  );
  files.set(
    '.gitignore',
    replaceBlock(
      read(base, '.gitignore') ?? '',
      'agent-local',
      // Playwright MCP writes snapshots and screenshots to `.playwright-mcp/`.
      [
        ...AGENT_LOCAL_FILES,
        ...(features.browserMcp ? ['.playwright-mcp/'] : []),
      ].join('\n'),
      hash,
      '.gitignore',
    ),
  );
  if (features.browserMcp) {
    const mcp = JSON.parse(read(base, '.mcp.json') ?? '{}');
    mcp.mcpServers = { ...mcp.mcpServers };
    for (const [name, args] of Object.entries(BROWSER_MCP))
      mcp.mcpServers[name] = { type: 'stdio', command: 'npx', args };
    files.set('.mcp.json', json(mcp));
    const config = read(base, '.codex/config.toml') ?? '';
    const [begin] = markers('browser-mcp', hash);
    files.set(
      '.codex/config.toml',
      replaceBlock(
        config.split('\n').includes(begin)
          ? config
          : withoutBrowserTables(config),
        'browser-mcp',
        Object.entries(BROWSER_MCP)
          .map(
            ([name, args]) =>
              `[mcp_servers.${name}]\ncommand = "npx"\nargs = ${JSON.stringify(args).replaceAll('","', '", "')}`,
          )
          .join('\n\n'),
        hash,
        '.codex/config.toml',
      ),
    );
  }
  return files;
}

/**
 * Writes every synced file whose content differs and returns the sorted
 * paths of every synced file.
 * @param {string} [base]
 */
export function sync(base = process.cwd()) {
  const files = renderSync(base);
  for (const [path, content] of files) {
    if (read(base, path) === content) continue;
    mkdirSync(dirname(join(base, path)), { recursive: true });
    writeFileSync(join(base, path), content);
  }
  return [...files.keys()].sort();
}

/**
 * The sorted paths of synced files that are missing or differ from what
 * `sync` would write.
 * @param {string} [base]
 */
export function syncCheck(base = process.cwd()) {
  return [...renderSync(base)]
    .filter(([path, content]) => read(base, path) !== content)
    .map(([path]) => path)
    .sort();
}
