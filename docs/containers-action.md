# Reconcile issue containers

`agenticool/containers-action` closes a native GitHub issue container when all its direct children are closed and reopens it when any child is open. Issue close and reopen events update every ancestor in the same run. Scheduled and manual runs sweep open issues and repair their ancestors, including closed containers with open descendants.

## Usage

Use a GitHub-hosted Ubuntu runner, which includes the GitHub CLI (`gh`). Self-hosted runners must provide `gh` on `PATH`. GitHub supplies the Node 24 action runtime. Consumers need no checkout, npm installation, Node setup, project board, or policy file.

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
      - uses: agenticool/containers-action@v1
```

Choose an available release tag, or pin `uses` to a reviewed commit SHA for production. The `token` input defaults to `${{ github.token }}` and requires `issues: write`. Changes made with this token do not trigger further issue workflows, so the action updates the full ancestor chain itself.

## Development and releases

This repository contains the released `action.yml`, bundled JavaScript and JSON resources under `dist/`, and the license. Source code, build commands, and tests live in the [Agenticool monorepo](https://github.com/agenticool/agenticool). Follow its [development instructions](https://github.com/agenticool/agenticool#development) to build and test the action, and its [action release instructions](https://github.com/agenticool/agenticool/blob/main/docs/action-releases.md) for version tags, scoped credentials, and export retries.
