import { readFileSync } from 'node:fs';
import { failureMessage } from '@agenticool/core';
import { runContainers } from './containers.mjs';

try {
  const token = process.env.INPUT_TOKEN;
  if (!token) throw new Error('The token input is required');
  process.env.GH_TOKEN = token;
  const event = process.env.GITHUB_EVENT_NAME;
  const payload = JSON.parse(
    readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8'),
  );
  let scope;
  if (event === 'issues') {
    if (!['closed', 'reopened'].includes(payload.action))
      throw new Error('Only issues.closed and issues.reopened are supported');
    const number = payload.issue?.number;
    if (!Number.isSafeInteger(number) || number <= 0)
      throw new Error('The event must contain an issue number');
    scope = [String(number)];
  } else if (event === 'schedule' || event === 'workflow_dispatch')
    scope = ['--sweep'];
  else throw new Error(`Unsupported event: ${event}`);
  for (const change of runContainers([
    ...scope,
    '--repo',
    process.env.GITHUB_REPOSITORY ?? '',
  ]))
    console.log(change);
} catch (error) {
  console.error(failureMessage(error));
  process.exitCode = 1;
}
