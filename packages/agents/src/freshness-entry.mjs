import { runFreshness } from './freshness-action.mjs';

try {
  process.exitCode = runFreshness();
} catch (error) {
  console.error(/** @type {Error} */ (error).message);
  process.exitCode = 1;
}
