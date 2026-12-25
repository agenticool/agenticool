# Standalone action releases

The `Release: standalone actions` workflow exports stable package releases from their tagged source. `dispatch-vX.Y.Z` exports the container action to `agenticool/containers-action`; `agents-vX.Y.Z` exports freshness to `agenticool/freshness-action`. Other package releases and prereleases do not export actions. The package versions supply the action versions independently.

The workflow checks out the release tag, installs its locked dependencies, and runs `npm run action:build`. Each target has a root `action.yml`, bundled `dist/`, README, and license. Freshness also includes its source templates and package metadata, which its generator reads at runtime. Existing monorepo action paths and consumers remain usable before and after an export.

The freshness manifest contains only the module type and agents version. Release Please updates that version with the agents package through its configured JSON extra file. Dependency version changes stay in the workspace manifests and lockfile; `npm run action:check` compares the runtime metadata, bundle, and resources exactly.

## Activation and credentials

Exports run only when the monorepo variable `ACTION_EXPORT_ENABLED` is `true`. Before activating, create the two target repositories and install a GitHub App on only those repositories with Contents read/write permission. Set its ID as the monorepo variable `ACTION_EXPORT_APP_ID` and its private key as the secret `ACTION_EXPORT_APP_PRIVATE_KEY`. The workflow requests an installation token for only the selected target repository. The monorepo `GITHUB_TOKEN` has only Contents read permission and is never used to push exports. Missing credentials or an inaccessible target fail the activated job.

Target repositories must permit this App to create immutable `vX.Y.Z` tags and update `vX` tags. No branch push, GitHub release, npm publication, or repository settings change is part of export. The target names are fixed in `scripts/export-action.mjs`; activating the workflow is separate from creating repositories, credentials, and permissions.

## Tags and retries

The exporter creates a deterministic, parentless commit containing the action artifacts and the source SHA in its commit message. `vX.Y.Z` is immutable: a retry verifies that an existing version tag points to exactly the same commit. `vX` advances to that commit with an explicit lease on the previously observed tag. An older release retry leaves a newer major tag in place. Concurrent updates fail the lease and can be retried. A conflicting or unrecognized tag fails instead of overwriting it.

Retry an interrupted export with the `release-actions.yml` manual workflow, setting `tag` to the original package release tag, for example `dispatch-v1.2.3`. This rebuilds that release's source and repairs either missing tag. The same exporter can run against an isolated Git repository for validation:

```sh
git init --bare /tmp/container-export-fixture.git
node scripts/export-action.mjs dispatch-v1.2.3 /tmp/container-export-fixture.git
```

Run it from a worktree checked out at that exact release tag after `npm ci` and `npm run action:build`. Consumers can pin `agenticool/containers-action@<reviewed SHA>` or `agenticool/freshness-action@<reviewed SHA>` after the first export; `vX.Y.Z` and `vX` are also available.
