import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { mock } from 'node:test';
import { fileURLToPath } from 'node:url';
import { renderTemplate, TEMPLATES } from '../src/templates.mjs';
import {
  AGENT_LOCAL_FILES,
  AGENTS_SECTIONS,
  POINTERS,
  generate,
  main,
  render,
  renderSync,
  replaceBlock,
  SOURCES,
  sync,
  syncCheck,
} from '@agenticool/agents';
import { consumer, other, policy, section } from './helpers.mjs';

/** @typedef {Record<string, any>} Policy */

const BIN = fileURLToPath(
  new URL('../bin/agenticool-agents.mjs', import.meta.url),
);

/**
 * The fixture policy with `features` overrides.
 * @param {Policy} value
 * @param {Record<string, boolean>} [features]
 * @returns {Policy}
 */
const bound = (value, features = {}) => ({
  ...value,
  binding: {
    ...value.binding,
    features: { ...value.binding.features, ...features },
  },
});

/**
 * @param {string} base
 * @param {string} path
 */
const read = (base, path) => readFileSync(join(base, path), 'utf8');

const SYNCED = [
  '.github/ISSUE_TEMPLATE/bug.yml',
  '.github/ISSUE_TEMPLATE/config.yml',
  '.github/ISSUE_TEMPLATE/container.yml',
  '.github/ISSUE_TEMPLATE/epic.yml',
  '.github/ISSUE_TEMPLATE/task.yml',
  '.github/labels.json',
  '.github/pull_request_template.md',
  '.github/workflows/dispatch-containers.yml',
  '.gitignore',
  'AGENTICOOL.md',
  'AGENTS.md',
  'CLAUDE.md',
  'opencode.json',
];

const gitignoreBlock = [
  '# agenticool-agents sync: begin agent-local',
  ...AGENT_LOCAL_FILES,
  '# agenticool-agents sync: end agent-local',
].join('\n');

// Runs `main` in this process and returns its exit code and printed lines.
/**
 * @param {string[]} args
 * @param {string} base
 */
function capture(args, base) {
  /** @type {string[]} */
  const out = [];
  /** @type {string[]} */
  const err = [];
  const log = mock.method(console, 'log', (/** @type {string} */ line) => {
    out.push(line);
  });
  const error = mock.method(console, 'error', (/** @type {string} */ line) => {
    err.push(line);
  });
  try {
    return {
      status: main(args, base),
      stdout: out.join('\n'),
      stderr: err.join('\n'),
    };
  } finally {
    log.mock.restore();
    error.mock.restore();
  }
}

test('a first sync writes repository templates and AGENTICOOL.md rules, and the .gitignore block', () => {
  const value = bound(other);
  value.labels = {
    extra: [
      { name: 'area: web', color: '1d76db', description: 'The web app' },
      { name: 'bug', color: '000000', description: 'Repository wording' },
    ],
  };
  const base = consumer(value);
  assert.deepEqual(sync(base), [...SYNCED, 'TRIAGE.md'].sort());
  for (const name of ['bug', 'config', 'container', 'epic', 'task'])
    assert.equal(
      read(base, `.github/ISSUE_TEMPLATE/${name}.yml`),
      renderTemplate(`ISSUE_TEMPLATE/${name}.yml`, value),
    );
  assert.equal(
    read(base, '.github/pull_request_template.md'),
    renderTemplate('pull_request_template.md', value),
  );
  assert.equal(
    read(base, 'TRIAGE.md'),
    renderTemplate('ISSUE_TRIAGE.md', value),
  );
  // The base catalog plus labels.extra, sorted, with an extra label replacing
  // the base label of the same name.
  const catalog = JSON.parse(read(base, '.github/labels.json'));
  const base_ = JSON.parse(renderTemplate('labels.json', value));
  assert.equal(catalog.repository, 'example/other');
  const names = catalog.labels.map((/** @type {any} */ label) => label.name);
  assert.deepEqual(names, [...names].sort());
  assert.equal(names.length, base_.labels.length + 1);
  assert.deepEqual(
    catalog.labels.find((/** @type {any} */ label) => label.name === 'bug'),
    value.labels.extra[1],
  );
  assert.ok(names.includes('area: web'));

  const agents = read(base, 'AGENTICOOL.md');
  assert.ok(agents.startsWith('# Agenticool rules\n'));
  assert.doesNotMatch(agents, /\{\{/);
  const order = AGENTS_SECTIONS.map((name) =>
    agents.indexOf(`<!-- agenticool-agents sync: begin ${name} -->\n\n## `),
  );
  assert.ok(order.every((index) => index > 0));
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
  for (const heading of [
    'Checks',
    'Autonomous delivery',
    'Code and comments',
    'Repository agent workflows',
    'Delivery binding',
    'Branch names',
  ])
    section(agents, heading);
  assert.match(agents, /`\/ac-implement` \| `\$ac-implement` \|/);
  assert.match(agents, /^Repo `example\/other`, trunk `main`\.$/m);
  assert.match(agents, /as `TRIAGE\.md` defines/);
  assert.match(agents, /`npx agenticool-dispatch branch-name <issue>`/);
  // The infrastructure feature section follows the binding.
  assert.doesNotMatch(agents, /infrastructure applies/);
  const infra = consumer(bound(other, { infrastructure: true }));
  sync(infra);
  assert.match(
    read(infra, 'AGENTICOOL.md'),
    /Merges, deployments, infrastructure applies, destructive operations/,
  );

  assert.equal(read(base, '.gitignore'), `${gitignoreBlock}\n`);
  assert.deepEqual(syncCheck(base), []);
});

test('with features.browserMcp, the .gitignore block also ignores .playwright-mcp/', () => {
  const base = consumer(bound(policy, { browserMcp: true }));
  sync(base);
  assert.equal(
    read(base, '.gitignore'),
    `${gitignoreBlock.replace('\n# agenticool-agents sync: end', '\n.playwright-mcp/\n# agenticool-agents sync: end')}\n`,
  );
  const plain = consumer(bound(policy));
  sync(plain);
  assert.doesNotMatch(read(plain, '.gitignore'), /playwright/);
});

test('a second sync changes nothing', () => {
  const base = consumer(bound(policy, { browserMcp: true }), {
    'AGENTS.md': '# Rules\n\nOwn text.\n',
    '.gitignore': 'node_modules/\n',
    '.codex/config.toml': 'model = "x"\n',
    '.mcp.json': '{"mcpServers": {"other": {"command": "x"}}}\n',
  });
  const paths = sync(base);
  const first = new Map(paths.map((path) => [path, read(base, path)]));
  assert.deepEqual(sync(base), paths);
  for (const [path, content] of first)
    assert.equal(read(base, path), content, path);
  assert.deepEqual(syncCheck(base), []);
});

test('check reports every missing, edited, or outdated synced file', () => {
  const { repository, ...value } = bound(policy);
  const base = consumer({ ...value, repository });
  assert.deepEqual(syncCheck(base), [...SYNCED, 'ISSUE_TRIAGE.md'].sort());
  sync(base);
  rmSync(join(base, '.github/workflows/dispatch-containers.yml'));
  writeFileSync(
    join(base, 'AGENTICOOL.md'),
    read(base, 'AGENTICOOL.md').replace('## Branch names', '## Branches'),
  );
  writeFileSync(
    join(base, '.gitignore'),
    read(base, '.gitignore').replace('CLAUDE.local.md\n', ''),
  );
  // A policy change makes the labels catalog stale too.
  writeFileSync(
    join(base, '.agents/policy.json'),
    JSON.stringify({
      ...value,
      labels: { extra: [{ name: 'new', color: 'aaaaaa', description: '' }] },
    }),
  );
  const stale = [
    '.github/labels.json',
    '.github/workflows/dispatch-containers.yml',
    '.gitignore',
    'AGENTICOOL.md',
  ];
  assert.deepEqual(syncCheck(base), stale);

  generate(base);
  const result = capture(['check'], base);
  assert.equal(result.status, 1);
  assert.equal(
    result.stderr,
    `Synced repository files are out of date. Run \`npx agenticool-agents sync\` and commit:\n${stale.map((path) => `  ${path}`).join('\n')}`,
  );
  sync(base);
  assert.deepEqual(capture(['check'], base), {
    status: 0,
    stdout: '',
    stderr: '',
  });
  // Generated and synced staleness are reported together.
  rmSync(join(base, `.claude/agents/ac-implementer.md`));
  rmSync(join(base, '.github/pull_request_template.md'));
  const both = capture(['check'], base);
  assert.equal(both.status, 1);
  assert.match(
    both.stderr,
    /^Generated agent definitions are out of date\. Run `npx agenticool-agents generate` and commit:\n {2}\.claude\/agents\/ac-implementer\.md\nSynced repository files are out of date\. Run `npx agenticool-agents sync` and commit:\n {2}\.github\/pull_request_template\.md$/,
  );
});

test('sync restores pointers and preserves repository text byte for byte', () => {
  const own = '# Rules\r\n\r\nRepository checks: npm test.\r\n';
  const config =
    '{\n  "theme": "mine",\n  "instructions": ["own.md", "nested.md"],\n  "tools": {"instructions": ["nested"]}\n}\n';
  const base = consumer(bound(policy), {
    'AGENTS.md': own,
    'CLAUDE.md': own,
    'opencode.json': config,
    'AGENTICOOL.md': 'stale rules',
  });
  sync(base);
  for (const [path, pointer] of Object.entries(POINTERS))
    assert.equal(read(base, path), `${pointer}\n\n${own}`);
  assert.equal(
    read(base, 'opencode.json'),
    config.replace('["own.md"', '["AGENTICOOL.md", "own.md"'),
  );
  assert.doesNotMatch(read(base, 'AGENTICOOL.md'), /stale rules/);
  assert.deepEqual(syncCheck(base), []);
  // Existing pointers and their surrounding text need no formatting changes.
  for (const [path, pointer] of Object.entries(POINTERS))
    writeFileSync(join(base, path), `# Own\n  ${pointer}  \nOwn tail`);
  const first = new Map(
    [...Object.keys(POINTERS), 'opencode.json'].map((path) => [
      path,
      read(base, path),
    ]),
  );
  sync(base);
  for (const [path, text] of first) assert.equal(read(base, path), text);
  // Missing instructions are inserted without rewriting other properties.
  const missing = '{ "theme": "mine", "nested": {"instructions": []} }';
  writeFileSync(join(base, 'opencode.json'), missing);
  sync(base);
  assert.equal(
    read(base, 'opencode.json'),
    missing.replace('{', '{\n  "instructions": ["AGENTICOOL.md"],'),
  );
});

test('pointer examples in code do not replace active pointers', () => {
  for (const [path, pointer] of Object.entries(POINTERS)) {
    for (const example of [
      `# Example\n\n\`\`\`md\n${pointer}\n\`\`\`\n`,
      `~~~markdown\n${pointer}\n~~~\n`,
      `\`\`\`\`\n\`\`\`\n${pointer}\n\`\`\`\`\n`,
      `    ${pointer}\n`,
      `\t${pointer}\n`,
    ]) {
      const base = consumer(bound(policy), { [path]: example });
      assert.ok(syncCheck(base).includes(path));
      sync(base);
      assert.equal(read(base, path), `${pointer}\n\n${example}`);
      assert.deepEqual(syncCheck(base), []);
    }
    const outside = `\`\`\`bad\`info\n${pointer}\n`;
    const base = consumer(bound(policy), { [path]: outside });
    sync(base);
    assert.equal(read(base, path), outside);
  }
});

test('multiline code spans do not replace active pointers', () => {
  for (const [path, pointer] of Object.entries(POINTERS)) {
    for (const example of [
      `\`\n${pointer}\n\`\n`,
      `Example \`\n${pointer}\n\` text.\n`,
      `Example \`\` with a \`\n${pointer}\n\`\` text.\n`,
      `Example \`\n${pointer}\n\\\` text.\n`,
      `Example \`\n    continuation\n${pointer}\n\`\n`,
      `Example \`\r\n\tcontinuation\r\n${pointer}\r\n\`\r\n`,
    ]) {
      const base = consumer(bound(policy), { [path]: example });
      assert.ok(syncCheck(base).includes(path));
      sync(base);
      assert.equal(read(base, path), `${pointer}\n\n${example}`);
      assert.deepEqual(syncCheck(base), []);
    }
    for (const prose of [
      `Unclosed \`\n${pointer}\n`,
      `Escaped \\\`\n${pointer}\n\`\n`,
      `Paragraph \`\n\n${pointer}\n\`\n`,
      `Example \`code\`\n${pointer}\n`,
      `Example \`\ncode\n\`\n${pointer}\n`,
    ]) {
      const base = consumer(bound(policy), { [path]: prose });
      sync(base);
      assert.equal(read(base, path), prose);
    }
  }
});

test('OpenCode pointer insertion handles empty, nested, escaped, and duplicate keys', () => {
  for (const text of [
    '{"instructions": []}',
    '{"nested": {"instructions": ["x"]}, "instructions": []}',
    String.raw`{"instr\u0075ctions": ["a\\b\"c"]}`,
    '{"instructions": ["first"], "instructions": []}',
  ]) {
    const base = consumer(bound(policy), { 'opencode.json': text });
    sync(base);
    const parsed = JSON.parse(read(base, 'opencode.json'));
    assert.equal(parsed.instructions[0], 'AGENTICOOL.md');
    assert.deepEqual(
      parsed.instructions.slice(1),
      JSON.parse(text).instructions,
    );
    assert.deepEqual(syncCheck(base), []);
  }
});

test('invalid OpenCode config fails before sync writes anything', () => {
  for (const text of [
    'null',
    '[]',
    '{"instructions": "own.md"}',
    '{"instructions": [1]}',
    '{',
  ]) {
    const base = consumer(bound(policy), { 'opencode.json': text });
    assert.throws(() => sync(base));
    assert.throws(() => read(base, 'AGENTICOOL.md'), /ENOENT/);
    assert.equal(read(base, 'opencode.json'), text);
  }
});

test('unbalanced markers fail instead of rewriting the file', () => {
  const comment = (/** @type {string} */ text) => `# ${text}`;
  for (const text of [
    '# agenticool-agents sync: begin x\nkept\n',
    'kept\n# agenticool-agents sync: end x\n',
    '# agenticool-agents sync: end x\n# agenticool-agents sync: begin x\n',
  ])
    assert.throws(
      () => replaceBlock(text, 'x', 'new', comment, 'file'),
      /^Error: file: unbalanced sync markers for x$/,
    );
  assert.equal(
    replaceBlock('', 'x', 'new', comment, 'file'),
    '# agenticool-agents sync: begin x\nnew\n# agenticool-agents sync: end x\n',
  );
  const base = consumer(bound(policy), {
    '.gitignore': '# agenticool-agents sync: begin agent-local\n',
  });
  assert.throws(
    () => renderSync(base),
    /\.gitignore: unbalanced sync markers for agent-local/,
  );
});

const browserBlock = `# agenticool-agents sync: begin browser-mcp
[mcp_servers.playwright]
command = "npx"
args = ["-y", "@playwright/mcp@latest", "--headless"]

[mcp_servers.playwriter]
command = "npx"
args = ["-y", "playwriter@latest"]
# agenticool-agents sync: end browser-mcp
`;

test('with features.browserMcp, sync writes .mcp.json and merges the Codex MCP entries', () => {
  const config = `model = "gpt"\n\n[mcp_servers.playwright]\ncommand = "old"\n\n[mcp_servers.playwright.env]\nA = "1"\n\n[mcp_servers.docs]\ncommand = "docs"\n`;
  const base = consumer(bound(policy, { browserMcp: true }), {
    '.mcp.json': JSON.stringify({
      mcpServers: { docs: { command: 'docs', args: ['a, b', 'c'] } },
    }),
    '.codex/config.toml': config,
  });
  const paths = sync(base);
  assert.ok(paths.includes('.mcp.json'));
  assert.ok(paths.includes('.codex/config.toml'));
  assert.equal(
    read(base, '.mcp.json'),
    `{
  "mcpServers": {
    "docs": {
      "command": "docs",
      "args": ["a, b", "c"]
    },
    "playwright": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@playwright/mcp@latest", "--headless"]
    },
    "playwriter": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "playwriter@latest"]
    }
  }
}
`,
  );
  // The repository's own entries stay; its earlier playwright table moves
  // into the block so the file never defines it twice.
  assert.equal(
    read(base, '.codex/config.toml'),
    `model = "gpt"\n\n[mcp_servers.docs]\ncommand = "docs"\n\n${browserBlock}`,
  );
  // Once the block exists, sync rewrites only the block.
  writeFileSync(
    join(base, '.codex/config.toml'),
    `[mcp_servers.playwright.env]\nA = "1"\n\n${browserBlock.replace('--headless', '--headed')}\n[after]\nb = 2\n`,
  );
  sync(base);
  assert.equal(
    read(base, '.codex/config.toml'),
    `[mcp_servers.playwright.env]\nA = "1"\n\n${browserBlock}\n[after]\nb = 2\n`,
  );
  // A repository without either file gets both.
  const fresh = consumer(bound(policy, { browserMcp: true }));
  sync(fresh);
  assert.equal(read(fresh, '.codex/config.toml'), browserBlock);
  assert.deepEqual(
    Object.keys(JSON.parse(read(fresh, '.mcp.json')).mcpServers),
    ['playwright', 'playwriter'],
  );
});

test('without features.browserMcp, sync writes neither MCP file', () => {
  const base = consumer(bound(policy), {
    '.codex/config.toml': 'model = "gpt"\n',
  });
  const paths = sync(base);
  assert.ok(!paths.includes('.mcp.json'));
  assert.ok(!paths.includes('.codex/config.toml'));
  assert.equal(read(base, '.codex/config.toml'), 'model = "gpt"\n');
  assert.throws(() => read(base, '.mcp.json'), /ENOENT/);
  assert.deepEqual(syncCheck(base), []);
});

// A consumer repository after `generate` and `sync`; it is a git repository,
// so `git check-ignore` reads its .gitignore.
function synced() {
  const base = consumer(bound(policy, { browserMcp: true }));
  generate(base);
  sync(base);
  return base;
}

/**
 * The paths `git check-ignore` reports as ignored.
 * @param {string} base
 * @param {string[]} paths
 */
function ignored(base, paths) {
  const result = spawnSync('git', ['check-ignore', '--no-index', '--stdin'], {
    cwd: base,
    input: `${paths.join('\n')}\n`,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim().split('\n');
}

test('worktree ignores preserve tracked agent definitions and configuration', () => {
  const base = synced();
  const gitignore = read(base, '.gitignore').split(/\r?\n/);
  const worktrees = ['.claude/worktrees/', '.codex/worktrees/'];
  for (const path of worktrees)
    assert.ok(gitignore.includes(path), `missing .gitignore entry: ${path}`);

  const probes = worktrees.map((path) => `${path}ignore-probe`);
  const definitions = [...render(base).keys()].filter((path) =>
    /^\.(claude|codex)\//.test(path),
  );
  assert.deepEqual(
    ignored(base, [...probes, ...definitions, '.codex/config.toml']),
    probes,
  );
});

test('local agent files are ignored while tracked agent files stay tracked', () => {
  const base = synced();
  const local = [
    'CLAUDE.local.md',
    '.claude/scheduled_tasks.lock',
    '.claude/settings.local.json',
  ];
  const tracked = [
    'CLAUDE.md',
    'AGENTS.md',
    '.agents/policy.json',
    '.codex/config.toml',
    '.mcp.json',
    ...[...render(base).keys()].filter((path) =>
      /^\.(claude|codex|agents)\//.test(path),
    ),
  ];
  assert.deepEqual(ignored(base, [...local, ...tracked]), local);
});

test('AGENTICOOL.md names the review packet that leaf delivery carries', () => {
  const base = synced();
  const agents = read(base, 'AGENTICOOL.md');
  assert.match(
    agents,
    /A review handoff after the final push sends the review packet that leaf delivery defines, taking the base SHA from `git merge-base <base> HEAD`/,
  );
  const target = `.agents/skills/ac-implement/references/delivery.md`;
  assert.ok(agents.includes(`[Leaf delivery](${target})`));
  const packet = readFileSync(
    join(SOURCES, 'includes/review-packet.md'),
    'utf8',
  ).trimEnd();
  assert.ok(read(base, target).includes(packet));
});

test('the sync command prints every synced path', () => {
  const base = consumer(bound(policy));
  const result = spawnSync(process.execPath, [BIN, 'sync'], {
    cwd: base,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0);
  assert.deepEqual(
    result.stdout.trim().split('\n'),
    [...SYNCED, 'ISSUE_TRIAGE.md'].sort(),
  );
  assert.equal(result.stderr, '');
});

// CONTRIBUTING.md is a guide for people; agents load only the files below and
// what `binding.docs.guides` names.
test('no shared source, AGENTS.md section, repository template, or generated file names CONTRIBUTING.md', () => {
  const roots = [
    SOURCES,
    fileURLToPath(new URL('../templates/agents-md/', import.meta.url)),
    fileURLToPath(TEMPLATES),
  ];
  const files = roots.flatMap((root) =>
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name)),
  );
  assert.ok(files.some((path) => path.endsWith('ISSUE_TRIAGE.md')));
  for (const path of files)
    assert.doesNotMatch(readFileSync(path, 'utf8'), /CONTRIBUTING/, path);
  const base = synced();
  for (const [path, content] of [...render(base), ...renderSync(base)])
    assert.doesNotMatch(content, /CONTRIBUTING/, path);
});

test('the synced files carry classification and dependency rules, and no workflow naming rules', () => {
  const base = synced();
  assert.doesNotMatch(
    read(base, 'AGENTICOOL.md'),
    /workflow names|<area>-<purpose>/,
  );
  const triage = read(base, 'ISSUE_TRIAGE.md');
  assert.doesNotMatch(triage, /## Status/);
  assert.match(triage, /priority: P#/);
  assert.match(triage, /size: XS\|S\|M\|L/);
  const dependencies = section(triage, 'Dependencies');
  assert.match(dependencies, /blocked-by relationship on the issue that waits/);
  assert.ok(
    dependencies.includes(`.agents/skills/ac-implement/references/delivery.md`),
  );
});

test('container callers use only GITHUB_TOKEN and select hosted or pinned dispatch', () => {
  for (const repository of ['agenticool/agenticool', 'example/other']) {
    const base = consumer({ ...bound(other), repository });
    sync(base);
    const text = read(base, '.github/workflows/dispatch-containers.yml');
    assert.match(text, /types: \[closed, reopened\]/);
    assert.match(text, /issues: write/);
    assert.match(text, /group: dispatch-containers/);
    assert.match(text, /queue: max/);
    assert.doesNotMatch(text, /secrets:|project_token/);
    if (repository === 'agenticool/agenticool') {
      assert.match(
        text,
        /uses: \.\/\.github\/workflows\/_dispatch-containers\.yml/,
      );
      assert.match(text, /dispatch_version: 'workspace'/);
    } else {
      assert.match(text, /_dispatch-containers\.yml@agents-v/);
      assert.doesNotMatch(text, /workspace/);
      assert.match(text, /dispatch_version: 'latest'/);
    }
  }
});
