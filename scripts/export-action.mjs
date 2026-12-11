import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** @param {string} tag */
export function releaseTarget(tag) {
  const match =
    /^(dispatch|agents)-v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(tag);
  if (!match)
    throw new Error(
      'Expected a stable dispatch-vX.Y.Z or agents-vX.Y.Z release tag',
    );
  return {
    action: match[1] === 'dispatch' ? 'containers' : 'freshness',
    repository:
      match[1] === 'dispatch' ? 'containers-action' : 'freshness-action',
    version: `v${match[2]}.${match[3]}.${match[4]}`,
    major: `v${match[2]}`,
  };
}

/**
 * Export only built action files. Version commits have no parent so retries
 * produce the same object even when a previous push wrote only one tag.
 * @param {{tag: string, remote: string, source?: string}} options
 */
export function exportAction({ tag, remote, source = process.cwd() }) {
  const target = releaseTarget(tag);
  source = resolve(source);
  /** @param {string} cwd @param {string[]} args @param {Record<string, string>} [env] */
  function git(cwd, args, env = {}) {
    return execFileSync(
      'git',
      ['-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args],
      {
        cwd,
        env: { ...process.env, ...env },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    ).trim();
  }
  const sha = git(source, ['rev-parse', 'HEAD']);
  if (git(source, ['rev-parse', `refs/tags/${tag}^{commit}`]) !== sha)
    throw new Error('Check out the released tag before exporting');
  const date = git(source, ['show', '-s', '--format=%cI', sha]);
  const directory = mkdtempSync(join(tmpdir(), 'agenticool-export-'));
  try {
    git(directory, ['init', '--quiet']);
    const root =
      target.action === 'containers' ? source : join(source, 'freshness');
    const files =
      target.action === 'containers'
        ? ['action.yml', 'dist', 'README.md']
        : [
            'action.yml',
            'dist',
            'README.md',
            'sources',
            'templates',
            'package.json',
          ];
    for (const file of files) {
      const input =
        target.action === 'containers' && file === 'README.md'
          ? join(source, 'docs/containers-action.md')
          : join(root, file);
      cpSync(input, join(directory, file), { recursive: true });
    }
    cpSync(join(source, 'LICENSE'), join(directory, 'LICENSE'));
    git(directory, ['add', '--force', '--', ...files, 'LICENSE']);
    const tree = git(directory, ['write-tree']);
    const commit = git(
      directory,
      [
        'commit-tree',
        tree,
        '-m',
        `Export ${target.action} ${target.version}\n\nSource: ${sha}\nRelease: ${tag}`,
      ],
      {
        GIT_AUTHOR_NAME: 'Agenticool releases',
        GIT_AUTHOR_EMAIL: 'releases@users.noreply.github.com',
        GIT_COMMITTER_NAME: 'Agenticool releases',
        GIT_COMMITTER_EMAIL: 'releases@users.noreply.github.com',
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_DATE: date,
      },
    );
    const refs = git(directory, ['ls-remote', '--tags', remote]);
    /** @param {string} name */
    const head = (name) =>
      refs
        .split('\n')
        .find((line) => line.endsWith(`\trefs/tags/${name}`))
        ?.split('\t')[0];
    const versionHead = head(target.version);
    if (versionHead && versionHead !== commit)
      throw new Error(
        `Immutable tag ${target.version} already has different contents`,
      );
    const majorHead = head(target.major);
    let advance = majorHead !== commit;
    if (majorHead && advance) {
      git(directory, ['fetch', '--quiet', remote, `refs/tags/${target.major}`]);
      const message = git(directory, [
        'show',
        '-s',
        '--format=%s',
        'FETCH_HEAD',
      ]);
      const previous = new RegExp(
        `^Export ${target.action} v(\\d+)\\.(\\d+)\\.(\\d+)$`,
      ).exec(message);
      if (!previous || `v${previous[1]}` !== target.major)
        throw new Error(
          `Unrecognized ${target.major} tag; refusing to overwrite`,
        );
      const [, minor, patch] = target.version.slice(1).split('.').map(Number);
      const older =
        Number(previous[2]) > minor ||
        (Number(previous[2]) === minor && Number(previous[3]) > patch);
      if (
        !older &&
        Number(previous[2]) === minor &&
        Number(previous[3]) === patch
      )
        throw new Error(`Major tag ${target.major} has conflicting contents`);
      advance = !older;
    }
    if (!versionHead)
      git(directory, [
        'push',
        '--quiet',
        remote,
        `${commit}:refs/tags/${target.version}`,
      ]);
    if (advance)
      git(directory, [
        'push',
        '--quiet',
        `--force-with-lease=refs/tags/${target.major}:${majorHead ?? ''}`,
        remote,
        `${commit}:refs/tags/${target.major}`,
      ]);
    return { ...target, commit };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [tag, remote] = process.argv.slice(2);
  if (!tag || !remote)
    throw new Error(
      'Usage: node scripts/export-action.mjs <release-tag> <target-url>',
    );
  console.log(JSON.stringify(exportAction({ tag, remote })));
}
