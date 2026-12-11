# Agent file freshness action

Check generated agents, skills, and synced repository files with the bundled `agenticool-agents check`. The artifact root contains `action.yml`, `dist/`, `sources/`, `templates/`, and `package.json`. Keep these files together when exporting the action.

```yaml
name: Agent file freshness
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  freshness:
    runs-on: ubuntu-latest
    steps:
      - uses: agenticool/agenticool/freshness@main
```

Pin `uses` to a reviewed commit SHA for production. The `token` input defaults to `${{ github.token }}`. Only `contents: read` is required, including for fork pull requests. No caller checkout, dependency installation, or Node setup is needed. GitHub supplies the Node 24 action runtime. The runner must provide Git, as GitHub-hosted Ubuntu runners do.

The action checks `GITHUB_SHA`. On `pull_request`, this is the consumer repository's pull request merge revision, including changes from the pull request. Push and manual runs check their workflow commit. `pull_request_target` is rejected because its workflow revision belongs to the base branch. GitHub.com repositories are supported.

The action fetches that exact commit into a temporary repository and removes it after checking. The token is available only to the authenticated fetch and is never stored in Git configuration. Repository scripts, hooks, submodules, dependencies, and JavaScript are not executed. Policy JSON and local Markdown sources are read as data. Shared sources and templates come from the action artifact. Checkout symlinks must resolve inside the temporary repository without directory cycles, and policy document paths must be relative, stay inside it, and contain no parent traversal components. Invalid checkout data fails with a fixed error message that omits file contents.

A stale check fails and lists the affected files. Run `npx agenticool-agents generate` and `npx agenticool-agents sync` with the matching package version, then commit the results. Maintainers build this artifact with `npm run action:build`; `npm run action:check` verifies its bundled runtime and resources.
