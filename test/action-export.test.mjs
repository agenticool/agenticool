import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parse } from 'yaml';
import { exportAction, releaseTarget } from '../scripts/export-action.mjs';

/** @param {string} cwd @param {string[]} args */
const git = (cwd, ...args) =>
  execFileSync(
    'git',
    ['-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args],
    {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  ).trim();

test('release tags select fixed repositories and reject prereleases and arbitrary refs', () => {
  assert.deepEqual(releaseTarget('dispatch-v1.2.3'), {
    action: 'containers',
    repository: 'containers-action',
    version: 'v1.2.3',
    major: 'v1',
  });
  assert.equal(releaseTarget('agents-v0.3.0').repository, 'freshness-action');
  for (const tag of [
    'main',
    'core-v1.2.3',
    'dispatch-v01.2.3',
    'agents-v1.2.3-beta',
    'agents-v1.2.3\n',
  ])
    assert.throws(() => releaseTarget(tag), /Expected a stable/);
});

test('built release artifacts export into isolated repositories with retryable immutable and major tags', () => {
  const base = mkdtempSync(join(tmpdir(), 'export-test-'));
  const source = join(base, 'source');
  const remote = join(base, 'target.git');
  mkdirSync(source);
  git(source, 'init', '--quiet');
  git(source, 'config', 'user.name', 'Fixture');
  git(source, 'config', 'user.email', 'fixture@example.test');
  for (const file of [
    'action.yml',
    'README.md',
    'LICENSE',
    'packages/core/src/defaults.json',
    'packages/core/src/policy.schema.json',
    'packages/dispatch/src/container-action.mjs',
    'packages/agents/src/freshness-entry.mjs',
    'packages/agents/package.json',
    'packages/agents/sources/fixture.md',
    'packages/agents/templates/fixture.md',
    'freshness/action.yml',
    'freshness/README.md',
  ]) {
    mkdirSync(join(source, file, '..'), { recursive: true });
    writeFileSync(
      join(source, file),
      file.endsWith('.json')
        ? '{}\n'
        : file.endsWith('.mjs')
          ? 'console.log("released fixture");\n'
          : `fixture ${file}\n`,
    );
  }
  mkdirSync(join(source, 'docs'));
  const containerReadme = readFileSync(
    new URL('../docs/containers-action.md', import.meta.url),
    'utf8',
  );
  writeFileSync(join(source, 'docs/containers-action.md'), containerReadme);
  for (const name of [
    'build-containers-action.mjs',
    'build-freshness-action.mjs',
  ]) {
    const built = spawnSync(
      process.execPath,
      [fileURLToPath(new URL(`../scripts/${name}`, import.meta.url))],
      { cwd: source, encoding: 'utf8' },
    );
    assert.equal(built.status, 0, built.stderr);
  }
  git(source, 'add', '.');
  git(source, 'commit', '--quiet', '-m', 'released source');
  for (const tag of [
    'dispatch-v1.2.3',
    'dispatch-v1.3.0',
    'dispatch-v1.3.1',
    'dispatch-v1.3.2',
    'agents-v0.3.0',
  ])
    git(source, 'tag', tag);
  git(source, 'init', '--bare', '--quiet', remote);
  try {
    assert.throws(() =>
      exportAction({ tag: 'dispatch-v1.2.3', remote, source: base }),
    );
    const first = exportAction({ tag: 'dispatch-v1.2.3', remote, source });
    assert.equal(git(remote, 'rev-parse', 'v1.2.3'), first.commit);
    assert.equal(git(remote, 'rev-parse', 'v1'), first.commit);
    assert.match(
      git(remote, 'show', 'v1:dist/containers.mjs'),
      /released fixture/,
    );
    assert.deepEqual(git(remote, 'ls-tree', '--name-only', 'v1').split('\n'), [
      'LICENSE',
      'README.md',
      'action.yml',
      'dist',
    ]);
    const exportedReadme = git(remote, 'show', 'v1:README.md');
    assert.equal(exportedReadme, containerReadme.trim());
    assert.match(exportedReadme, /uses: agenticool\/containers-action@v1/);
    assert.match(
      exportedReadme,
      /https:\/\/github.com\/agenticool\/agenticool#development/,
    );
    assert.match(
      exportedReadme,
      /https:\/\/github.com\/agenticool\/agenticool\/blob\/main\/docs\/action-releases.md/,
    );
    assert.doesNotMatch(exportedReadme, /\]\((?!https:\/\/)|npm (?:ci|run)/);
    assert.equal(
      exportAction({ tag: 'dispatch-v1.2.3', remote, source }).commit,
      first.commit,
    );
    git(remote, 'tag', '-d', 'v1');
    assert.equal(
      exportAction({ tag: 'dispatch-v1.2.3', remote, source }).commit,
      first.commit,
    );
    const newer = exportAction({ tag: 'dispatch-v1.3.0', remote, source });
    assert.equal(git(remote, 'rev-parse', 'v1'), newer.commit);
    exportAction({ tag: 'dispatch-v1.2.3', remote, source });
    assert.equal(
      git(remote, 'rev-parse', 'v1'),
      newer.commit,
      'old retries cannot roll back the major tag',
    );
    const patch = exportAction({ tag: 'dispatch-v1.3.1', remote, source });
    assert.equal(git(remote, 'rev-parse', 'v1'), patch.commit);
    git(remote, 'tag', '-d', 'v1.3.1');
    assert.equal(
      exportAction({ tag: 'dispatch-v1.3.1', remote, source }).commit,
      patch.commit,
    );
    const fresh = exportAction({ tag: 'agents-v0.3.0', remote, source });
    assert.deepEqual(git(remote, 'ls-tree', '--name-only', 'v0').split('\n'), [
      'LICENSE',
      'README.md',
      'action.yml',
      'dist',
      'package.json',
      'sources',
      'templates',
    ]);
    assert.match(git(remote, 'show', 'v0:dist/check.mjs'), /released fixture/);
    assert.match(git(remote, 'show', 'v0:sources/fixture.md'), /fixture/);
    assert.equal(git(remote, 'rev-parse', 'v0.3.0'), fresh.commit);
    writeFileSync(
      join(source, 'docs/containers-action.md'),
      'different contents',
    );
    assert.throws(
      () => exportAction({ tag: 'dispatch-v1.2.3', remote, source }),
      /Immutable tag/,
    );
    git(remote, 'update-ref', 'refs/tags/v1', fresh.commit);
    assert.throws(
      () => exportAction({ tag: 'dispatch-v1.3.2', remote, source }),
      /Unrecognized v1/,
    );
    git(remote, 'update-ref', 'refs/tags/v1', patch.commit);
    assert.throws(
      () => exportAction({ tag: 'dispatch-v1.3.1', remote, source }),
      /Immutable tag/,
    );
    git(remote, 'tag', '-d', 'v1.3.1');
    assert.throws(
      () => exportAction({ tag: 'dispatch-v1.3.1', remote, source }),
      /conflicting contents/,
    );
    git(source, 'add', 'docs/containers-action.md');
    git(source, 'commit', '--quiet', '-m', 'later source');
    assert.throws(
      () => exportAction({ tag: 'dispatch-v1.2.3', remote, source }),
      /Check out the released tag/,
    );
    const cli = fileURLToPath(
      new URL('../scripts/export-action.mjs', import.meta.url),
    );
    assert.match(
      spawnSync(process.execPath, [cli], { encoding: 'utf8' }).stderr,
      /Usage:/,
    );
    git(source, 'tag', 'dispatch-v2.0.0');
    const result = spawnSync(
      process.execPath,
      [cli, 'dispatch-v2.0.0', remote],
      { cwd: source, encoding: 'utf8' },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).major, 'v2');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('export workflow waits for activation, builds the selected released source, and scopes app tokens', () => {
  const workflow = parse(
    readFileSync(
      new URL('../.github/workflows/release-actions.yml', import.meta.url),
      'utf8',
    ),
  );
  const job = workflow.jobs['export-action'];
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.deepEqual(workflow.on.release.types, ['published']);
  assert.match(job.if, /vars.ACTION_EXPORT_ENABLED == 'true'/);
  const checkout = job.steps.find((/** @type {any} */ s) =>
    s.uses?.startsWith('actions/checkout@'),
  );
  assert.equal(
    checkout.with.ref,
    '${{ github.event.release.tag_name || inputs.tag }}',
  );
  assert.equal(checkout.with['persist-credentials'], false);
  const token = job.steps.find(
    (/** @type {any} */ s) => s.id === 'export-token',
  );
  assert.equal(token.with.owner, 'agenticool');
  assert.equal(
    token.with.repositories,
    '${{ steps.target.outputs.repository }}',
  );
  assert.equal(token.with['permission-contents'], 'write');
  assert.ok(
    job.steps.find((/** @type {any} */ s) => s.run === 'npm run action:build'),
  );
  assert.equal(workflow.concurrency['cancel-in-progress'], false);
  assert.equal(workflow.concurrency.queue, 'max');
});
