#!/usr/bin/env node
import { CliHelp, failureMessage } from '@agenticool/core';
import {
  runBranchName,
  runContainers,
  runQueue,
  runWorktree,
} from '../src/index.mjs';

const USAGE = `Usage: agenticool-dispatch <command> [options]

Commands:
  worktree <create|register|handoff|cleanup> [options]
      Register owned worktrees and clean up verified PR handoffs
  queue <issue> [--next] [--resume <issue>] [--actor <delivery-agent>]
      Print the delivery ledger for an issue tree
  containers <issue> | --sweep [--repo <owner/repo>]
      Close completed containers and reopen ancestors with open children
  branch-name <issue> [--layer <n>] [--actor <login>]
      Print the canonical branch name for an issue

Run agenticool-dispatch <command> --help for its options.`;

const [command, ...argv] = process.argv.slice(2);
try {
  if (command === 'worktree') console.log(runWorktree(argv));
  else if (command === 'queue') {
    const { lines, errors } = runQueue(argv);
    for (const line of lines) console.log(line);
    for (const error of errors) console.error(error);
    if (errors.length) process.exitCode = 1;
  } else if (command === 'containers') {
    for (const line of runContainers(argv)) console.log(line);
  } else if (command === 'branch-name') console.log(runBranchName(argv));
  else if (command === '--help' || command === '-h') console.log(USAGE);
  else {
    console.error(
      `${command === undefined ? 'Give a command' : `Unknown command ${command}`}\n\n${USAGE}`,
    );
    process.exitCode = 1;
  }
} catch (error) {
  if (error instanceof CliHelp) console.log(error.message);
  else {
    console.error(
      command === 'queue'
        ? /** @type {Error} */ (error).message
        : failureMessage(error),
    );
    process.exitCode = 1;
  }
}
