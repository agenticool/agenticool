import { originRepository } from '@agenticool/core';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';

/** @param {string[]} argv @param {{base?: string, api?: (repo: string, number: string) => any}} options */
export function runWorktree(
  argv,
  {
    base = process.cwd(),
    api = (repo, number) =>
      JSON.parse(
        execFileSync('gh', ['api', `repos/${repo}/pulls/${number}`], {
          encoding: 'utf8',
        }),
      ),
  } = {},
) {
  const [command, ...args] = argv;
  const usage =
    'worktree create <path> <branch> <base> --owner <id> | register <path> --owner <id> --received-from <claude|codex> | handoff <run> --pr <url> --branch <branch> --head <sha> | cleanup <run> [--keep] [--dry-run]';
  if (command === '--help' || command === '-h') return usage;
  /** @param {string[]} args */
  const git = (args) =>
    execFileSync('git', args, { cwd: base, encoding: 'utf8' }).trim();
  const common = realpathSync(
    resolve(base, git(['rev-parse', '--git-common-dir'])),
  );
  const root = join(common, 'agenticool-worktrees');
  mkdirSync(root, { recursive: true });
  const lock = join(root, 'lock');
  try {
    mkdirSync(lock);
  } catch {
    return 'Skipped: another worktree operation is active';
  }
  try {
    /** @param {string} name */
    const option = (name) => {
      const i = args.indexOf(name);
      if (i < 0 || !args[i + 1] || args[i + 1].startsWith('--'))
        throw new Error(`Missing ${name}`);
      return args[i + 1];
    };
    /** @param {string} id */
    const recordPath = (id) => {
      if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid run ID');
      return join(root, `${id}.json`);
    };
    /** @param {any} record */
    const save = (record) =>
      writeFileSync(recordPath(record.run), `${JSON.stringify(record)}\n`);
    /** @param {string} path */
    const identity = (path) => {
      const dir = realpathSync(resolve(base, path));
      const gitdir = realpathSync(
        execFileSync('git', ['-C', dir, 'rev-parse', '--absolute-git-dir'], {
          encoding: 'utf8',
        }).trim(),
      );
      if (
        gitdir === common ||
        !gitdir.startsWith(`${join(common, 'worktrees')}/`)
      )
        throw new Error('Not a linked worktree of this clone');
      if (
        realpathSync(readFileSync(join(gitdir, 'gitdir'), 'utf8').trim()) !==
        join(dir, '.git')
      )
        throw new Error('Worktree registration does not match Git');
      return { path: dir, gitdir, inode: statSync(dir).ino };
    };
    if (command === 'create' || command === 'register') {
      const owner = option('--owner');
      const source =
        command === 'create' ? 'agenticool' : option('--received-from');
      if (!['agenticool', 'claude', 'codex'].includes(source))
        throw new Error('Unknown ownership source');
      if (command === 'create')
        git(['worktree', 'add', '-b', args[1], args[0], args[2]]);
      const current = identity(args[0]);
      const record = {
        run: randomUUID(),
        ...current,
        owner,
        source,
        active: true,
      };
      const records = git(['worktree', 'list', '--porcelain']);
      if (!records.includes(`worktree ${record.path}\n`))
        throw new Error('Worktree is not registered with Git');
      // One record per worktree prevents another delivery from releasing its lease.
      const marker = join(record.gitdir, 'agenticool-run');
      if (existsSync(marker)) {
        const previous = JSON.parse(
          readFileSync(recordPath(readFileSync(marker, 'utf8')), 'utf8'),
        );
        if (previous.active) {
          if (
            previous.owner === owner &&
            previous.inode === record.inode &&
            previous.path === record.path
          )
            return JSON.stringify(previous);
          throw new Error(
            'Worktree already has an active delivery registration',
          );
        }
      }
      save(record);
      writeFileSync(marker, record.run);
      return JSON.stringify(record);
    }
    if (!['handoff', 'cleanup'].includes(command)) throw new Error(usage);
    const file = recordPath(args[0]);
    if (!existsSync(file)) throw new Error('Unknown worktree run');
    const record = JSON.parse(readFileSync(file, 'utf8'));
    if (record.removed) return 'Already removed';
    if (command === 'handoff') {
      if (!record.active) throw new Error('Handoff already recorded');
      record.handoff = {
        pr: option('--pr'),
        branch: option('--branch'),
        head: option('--head'),
      };
      record.keep = args.includes('--keep');
      record.active = false;
      save(record);
      return 'Handoff recorded';
    }
    const skip = (/** @type {string} */ reason) => `Skipped: ${reason}`;
    if (args.includes('--keep') || record.keep)
      return skip('delivery keep option');
    let enabled = '';
    try {
      enabled = git([
        'config',
        '--local',
        '--get',
        'agenticool.worktreeCleanup',
      ]);
    } catch {
      /* Off by default. */
    }
    if (enabled !== 'true') return skip('cleanup is not enabled locally');
    if (record.active || !record.handoff)
      return skip('delivery is active or has no successful handoff');
    const inside = relative(record.path, realpathSync(base));
    if (
      inside === '' ||
      (inside !== '..' && !inside.startsWith(`..${sep}`) && !isAbsolute(inside))
    )
      return skip('cleanup must run outside the worktree');
    if (!existsSync(record.path)) {
      if (!existsSync(record.gitdir)) {
        record.removed = true;
        save(record);
        return 'Already removed';
      }
      return skip(
        'registered path is missing; Git registration needs inspection',
      );
    }
    const current = identity(record.path);
    if (
      current.gitdir !== record.gitdir ||
      current.inode !== record.inode ||
      readFileSync(join(current.gitdir, 'agenticool-run'), 'utf8') !==
        record.run
    )
      return skip('worktree identity changed');
    const local = (/** @type {string[]} */ args) =>
      execFileSync('git', ['-C', record.path, ...args], {
        encoding: 'utf8',
      }).trim();
    if (local(['status', '--porcelain', '--untracked-files=all']))
      return skip('worktree has modified or untracked files');
    const ignored = execFileSync(
      'git',
      [
        '-C',
        record.path,
        'ls-files',
        '--others',
        '--ignored',
        '--exclude-standard',
        '--directory',
        '-z',
      ],
      { encoding: 'utf8' },
    )
      .split('\0')
      .filter(Boolean);
    if (ignored.some((path) => !path.startsWith('node_modules/')))
      return skip('ignored files outside disposable node_modules paths');
    const { pr, branch, head } = record.handoff;
    const match = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)$/.exec(
      pr,
    );
    if (
      !match ||
      !/^[a-f0-9]{40}$/.test(head) ||
      match[1] !== originRepository(base)
    )
      return skip('invalid handoff');
    const remote = api(match[1], match[2]);
    if (
      remote.state !== 'open' ||
      remote.draft !== false ||
      remote.head?.ref !== branch ||
      remote.head?.sha !== head ||
      remote.head?.repo?.full_name !== match[1] ||
      remote.base?.repo?.full_name !== match[1]
    )
      return skip('PR is not ready or its remote head changed');
    if (local(['rev-parse', 'HEAD']) !== head)
      return skip('local HEAD differs from pushed handoff');
    if (args.includes('--dry-run')) return `Would remove ${record.path}`;
    git(['worktree', 'remove', record.path]);
    record.removed = true;
    save(record);
    return `Removed ${record.path}; branch kept`;
  } finally {
    rmdirSync(lock);
  }
}
