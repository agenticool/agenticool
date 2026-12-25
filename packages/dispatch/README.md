# @agenticool/dispatch

Read the delivery queue for an issue tree (order, claims, effort, independence groups, stacking) and print canonical branch names. GitHub calls use REST through `gh api`. The queue uses only `GET` requests and keeps no cache, so each run reads current issues, pull requests, branches, checks, and classification labels.

## Bins

`agenticool-dispatch <command>`, run from the repository root so it finds `.agents/policy.json` and the `origin` remote. `agenticool-dispatch <command> --help` prints each command's options.

### `queue <issue> [--next] [--resume <issue>] [--actor <delivery-agent>]`

Walks the native sub-issues under `<issue>` and prints one ledger line per leaf, in dependency order with a numeric tie break:

```text
#<n> | <state> | effort=...; rule=...; evidence=...; reason=... | branch=...; head=...; PR=...; size=... | claim=... | dispatch={...}[ | <blocker>]
```

- States: `done`, `in review`, `resume`, `owned elsewhere`, `waiting`, `ready`.
- `--next` prints only the next leaf: the first `resume` row, else the first `owned elsewhere` or `ready` row.
- `--resume <issue>` treats that claimed leaf as resumable.
- `--actor <id>` treats a claim as resumable when its agent is `<id>` and its worktree appears in `git worktree list`.
- `dispatch` carries the implementation base (trunk `main`, or the one stack-ready prerequisite branch), dependencies, prerequisites, independence groups, ownership notes, and parallel candidates.
- An inaccessible issue, a dependency cycle, a cross-repository relationship, or a malformed record blocks only its own rows; each problem is also printed to stderr as `BLOCKED: ...` and the exit code is 1.

Only comments and pull requests from an `OWNER`, `MEMBER`, or `COLLABORATOR` count. The queue reads these records:

| Record | Where | Meaning |
| --- | --- | --- |
| `<!-- claim {json} -->` | Issue comment | Claim (`agent`, `branch`, `worktree`), or release with `released: true` |
| `<!-- effort {json} -->` | Issue comment | Implementation effort decision, checked against the `implementationEffort` rubric |
| `<!-- independence-groups -->` ... `<!-- /independence-groups -->` | Container issue body | Lines `- gN: #a #b` naming leaves in the container's subtree; older lines without `gN:` number the groups in order |
| `Pre-PR review: APPROVE; base=<sha>; head=<sha>` | Pull request body | Approved base and head for stacking; the older `APPROVE for <base>..<head>` form is also read |

Comments that open with `Claimed`, `Claiming`, `Re-claimed`, or `Re-claiming` are read as legacy claims, and ones that open with `Releasing`, `Released`, `Claim released`, or `Pausing this claim` release a legacy claim written by the same account.

#### Independence groups and parallel candidates

A container's record may name any leaf in its subtree, so a spec plan's root container can carry one plan-wide record whose groups mix leaves of different phase epics, while each epic or container may keep its own record. Every record is validated on its own and ignored, adding no groups, when it is malformed, names an issue outside the container's subtree or one that is not a leaf, lists an issue twice, or puts in different groups two leaves linked by a chain of blocked-by edges or sharing a blocker that is still open. `groups` lists the leaf's group in each valid record that names it, as `<container>/gN`.

`parallelWith` lists another leaf when both are `ready`, sized `M`, and have complete implementation notes (backticked `Files:` and a `Contracts:` or `Provides:` line), some valid record puts them in different groups and none puts them in the same group, their `Files` do not overlap (a glob counts from its literal prefix), and they share no contract. Each entry carries the other leaf's issue, its group in that record, and its files and contracts.

### `branch-name <issue> [--layer <n>] [--actor <login>]`

Prints `<actor>/<issue>-<slug>`, with `-part-<n>` for layer 2 and up. The slug is the issue title in lowercase, with accents dropped, every run of other characters turned into `-`, "part N" joined into `partN`, and the result cut to 40 characters at a word boundary; it is `issue` when the title has no ASCII letters or digits. `--actor` defaults to `agent`.

### `containers <issue> | --sweep [--repo <owner/repo>]`

Walks the changed issue's native parent chain in one run. A container closes with reason `completed` when every direct sub-issue is closed and reopens when any sub-issue is open. Each update is visible before the command checks the next ancestor. The command reads no policy and requires only a token with `issues: write`.

`--sweep` checks every open issue and its ancestors, closing finished containers and reopening ancestors with open children. Lists are paginated. `--repo` defaults to the origin remote. The command prints each changed container's URL and state and exits nonzero on an API failure.

`dispatch-containers.yml`, written by `agenticool-agents sync`, runs the reusable `_dispatch-containers.yml` workflow on issue close/reopen events, a daily sweep, or manual dispatch. It uses `GITHUB_TOKEN`. External callers install the latest published Dispatch package independently of the Agents release. All runs share one concurrency group with `queue: max`, which serializes ancestor writes and keeps up to 100 pending runs. A single run handles the whole ancestor chain because events from `GITHUB_TOKEN` do not start further workflow runs.

## Exports

| Export | What it does |
| --- | --- |
| `deliveryQueue(policy, issue, { api?, resume?, actor?, worktrees? })` | Returns `{ rows, errors }` for the issue tree |
| `runQueue(argv, { api?, base?, worktrees? })` | The `queue` command: returns `{ lines, errors }` |
| `nextLeaf(rows)`, `ledgerLine(row)` | The `--next` choice and one printed ledger line |
| `claimRecord(comments)`, `effortRecord(comments, policy)` | The active claim and the effort decision from issue comments |
| `orderLeaves(leaves, nodes)` | Dependency order and cycle components |
| `approvalPair(pr)`, `stackReady(pr, checks, statuses, verifiedAncestor)` | The recorded pre-PR approval and whether a prerequisite PR can be stacked on |
| `ownershipNotes(body)` | `Files:` and `Contracts:` (or `Provides:`) from an issue's implementation notes |
| `restClient(run?)` | The read-only REST client the queue uses by default |
| `reconcileContainers({ repository, issue?, sweep?, run? })`, `runContainers(argv, { base?, run? })` | Reconcile containers through REST and run the CLI |
| `closingIssues(body, repository)` | Issues a pull request body closes with a closing keyword |
| `branchName({ issue, title, actor?, layer? })`, `slugify(title)`, `isCanonicalBranch(name)` | Branch name rules |
| `runBranchName(argv, { api?, base? })`, `parseArguments(argv)` | The `branch-name` command |

## Config keys

The repository whose issues, pull requests, and branches `queue` and `branch-name` read is the one the `origin` remote points at; `branch-name` reads no policy. `queue` reads `.agents/policy.json` through `@agenticool/core`:

| Key | Meaning |
| --- | --- |
| `implementationEffort` | Optional effort rubric for recorded decisions; defaults to the one that ships in `@agenticool/core` |

Priority and size come from `priority: P#` and `size: XS|S|M|L` labels.

## Optional worktree cleanup

Cleanup is off unless the person runs `git config --local agenticool.worktreeCleanup true` in this clone. Do not enable it automatically.

- `worktree create <path> <branch> <base> --owner <id>` creates and registers an Agenticool-owned linked worktree.
- `worktree register <path> --owner <id> --received-from <claude|codex>` registers a tool-provided worktree after the delivery owner verifies ownership. Never register a human checkout or another delivery’s worktree.
- Both return a run ID and canonical path, Git identity, and owner. Records live in the clone’s common Git directory, under `agenticool-worktrees/`.
- After the worker stops and the dispatcher records READY FOR REVIEW, `worktree handoff <run> --pr <url> --branch <branch> --head <sha> [--keep]` releases its active registration. Failed and interrupted deliveries retain their registration.
- From outside the worktree, `worktree cleanup <run> [--keep] [--dry-run]` verifies ownership, clean files, the ready PR’s current head, and local HEAD before calling `git worktree remove` without force. The branch stays. Ignored files are preserved except the explicit disposable root `node_modules/` tree.

Each command takes a clone-wide filesystem lock. Concurrent calls skip safely; repeated successful cleanup reports `Already removed`. Interrupted operations leave the lock for inspection and preserve remaining data. The dispatcher reports skip reasons. A per-delivery `keep-worktree` request sets the handoff’s keep option.
