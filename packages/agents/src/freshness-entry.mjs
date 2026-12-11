import { runFreshness } from './freshness-action.mjs';

try {
  process.exitCode = runFreshness();
} catch {
  console.error(
    'Freshness action failed; check the workflow inputs and checkout data',
  );
  process.exitCode = 1;
}
