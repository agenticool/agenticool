# agenticool

Shared, deterministic workflow tooling for GitHub repositories that use Claude Code and Codex agents, published as standalone `@agenticool/*` npm packages. A repository installs only the packages it needs and keeps its own `.agents/policy.json`.

## Packages

| Package | What it does |
| --- | --- |
| [`@agenticool/agents`](packages/agents) | Shared agents and skills, the generator, the review publisher, and the repository-file sync |
| [`@agenticool/spec`](packages/spec) | Specification parsing, pre-flight rules, issue body rendering, and filing and resuming a plan as linked issues (`agenticool-spec`) |
| [`@agenticool/dispatch`](packages/dispatch) | Delivery queue and branch names (`agenticool-dispatch`) |
| [`@agenticool/core`](packages/core) | Internal: GitHub calls through `gh api`, argument parsing, and policy loading with the model, effort, role, and rubric defaults; no stable public API |

A repository's `.agents/policy.json` needs only `binding.features`. Model, effort, role, and rubric defaults ship with the packages, and a repository may override them there. The repository comes from the `origin` remote.

## Container reconciliation action

The root `action.yml` closes a native issue container when all its direct children are closed and reopens it when any child is open. Issue close and reopen events walk every ancestor in the same run. Scheduled and manual runs sweep open issues and repair their ancestors, including closed containers with open descendants. The action uses the same rules as `agenticool-dispatch containers` and needs no project board or policy file.

Use a GitHub-hosted Ubuntu runner, which includes the GitHub CLI (`gh`). Self-hosted runners must provide `gh` on `PATH`. GitHub supplies the Node 24 action runtime; consumers need no checkout, npm installation, or Node setup. The `token` input defaults to `${{ github.token }}` and requires `issues: write`. Changes made with this token do not trigger further issue workflows, so the action updates the full ancestor chain itself.

```yaml
name: Reconcile containers
on:
  issues:
    types: [closed, reopened]
  schedule:
    - cron: "17 * * * *"
  workflow_dispatch:
permissions:
  issues: write
concurrency:
  group: reconcile-containers
  cancel-in-progress: false
jobs:
  reconcile:
    runs-on: ubuntu-latest
    steps:
      - uses: agenticool/agenticool@main
```

Pin `uses` to a reviewed commit SHA for production. The action artifact is `action.yml` plus `dist/`, containing the bundled JavaScript dependencies and core JSON resources. Maintainers run `npm run action:build` after changing its source; `npm run check` verifies that the committed bundle matches. The dispatch CLI remains available as a separate caller.

## Agent file freshness action

[`freshness/action.yml`](freshness) checks generated and synced agent files at the consumer workflow revision with `contents: read`. It includes its own checkout and bundled Node 24 runtime, so one action step needs no caller setup. See the [workflow and artifact contract](freshness/README.md).

## Pull request checks

Besides `npm run check`, two workflows in `.github/workflows/` check this repository's own pull requests:

| Workflow | Job and check name |
| --- | --- |
| `ci-pr-title.yml` | `check-pr-title`: Check PR title follows Conventional Commits |
| `ci-secret-scan.yml` | `scan-secrets`: Scan commits for secrets, with Gitleaks |

The secret scan runs a pinned Gitleaks CLI release, checked against its SHA-256, and needs no secrets or license key. On a pull request it scans the pull request's commits; on a push it scans the pushed range; on a manual run or a new branch it scans the full history.

## Development

Node.js 24 (see `.tool-versions`) and npm.

```sh
npm ci
npm run check   # format, lint, typecheck, and tests with a 90% coverage gate
```

This repository consumes the workspace packages directly. Its generated shared rules live in `AGENTICOOL.md`; `CLAUDE.md`, `AGENTS.md`, and `opencode.json` load that file. Repository-specific checks, release rules, and package conventions stay below the pointer in `AGENTS.md`. Use the `ac-migrate` skill to preserve existing rules when consolidating instruction files.

Deliver issues through `ac-implement`, review changes through `ac-review-code`, and file issues through `ac-create-github-issue`. The generated skills and agents use this repository's `.agents/policy.json`. File a separate issue for a gap that blocks delivery.

After changing agent sources or policy, run `npx agenticool-agents generate` and `npx agenticool-agents sync`. `npm run check` checks generated and synced files against the workspace packages. Its tests also run the workspace CLI's `init` and then `check` in an empty temporary Git repository. The `CI: checks` workflow runs this command on every pull request.

## Releases

Standalone actions export to dedicated repositories through a separately activated workflow. See [action releases](docs/action-releases.md) for target names, scoped credentials, version tags, and retry instructions.

Each package has its own version, changelog, and tag (`<package>-vX.Y.Z`). release-please reads the Conventional Commit title of each squash-merged pull request and keeps one release pull request open for every package with pending changes. Its `node-workspace` plugin bumps a package whenever an internal dependency it uses is released. Merging the release pull request creates the releases, and the `Release: packages` workflow stages the released packages on npm with provenance. A maintainer approves each staged version with 2FA, in the Staged Packages tab on npmjs.com or with `npm stage list` and `npm stage approve <stage-id>`, before it is installable. To stage packages again without a new release, run the workflow by hand with `stage` set to their paths, such as `gh workflow run release-packages.yml -f stage='packages/core packages/agents'`.

Releases start once a release GitHub App is configured. Until then, the `Release: packages` workflow warns that `RELEASE_PLEASE_APP_ID` is not set and skips releases, because this organization does not let `GITHUB_TOKEN` create pull requests. Full releases need:

- A GitHub App that can write contents and pull requests, with its ID in the `RELEASE_PLEASE_APP_ID` variable and its private key in the `RELEASE_PLEASE_APP_PRIVATE_KEY` secret. With only the app, merging a release pull request creates tags and GitHub releases but publishes nothing.
- The `NPM_PUBLISH_ENABLED` variable set to `true`, and npm trusted publishing for each package, pointing at `release-packages.yml`. The workflow stages through trusted publishing alone; leave each trusted publisher's direct publish and dist-tag permissions off. npm accepts a trusted publisher only for a package that already exists, so a new package's first version is published by hand (`npm publish --workspace packages/<name> --access public --provenance=false`, since provenance works only in CI) before its trusted publisher is added.
