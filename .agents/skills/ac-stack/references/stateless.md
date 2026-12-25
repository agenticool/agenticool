# Stateless stack operations

Read [Inspect before every mutation](../SKILL.md#inspect-before-every-mutation) and [Never run](../SKILL.md#never-run) in the calling skill for its ownership, ancestry, and lease rules. Apply those rules with the explicit inputs below in place of its extension check and stack registry. Treat trunk, merged layers and prerequisites owned by others as read-only anchors.

## Assignment

Start from this packet on every run. If a required fact is missing or contradicts Git or GitHub, return BLOCKED and report the mismatch.

- Repository, owner and claim or PR that proves the owner's authority, operation (`inspect`, `build`, `link`, `rebase`, or `sync`), and the policy checkout path and SHA containing this procedure. Provide the delivery worktree's verified path and Git common directory, and an owned checkout for the stacker or permission for a detached fallback.
- Trunk ref and current full SHA. Give each layer bottom to top with its full branch ref, starting commit SHA, expected remote SHA or explicit `absent`, previous parent ref and full SHA at the branch point, desired parent ref, and PR number or explicit `none`. Supply the desired parent SHA for any parent outside the operation. For each PR give the expected current base ref. For sync, give the merged PR number and its old head SHA. Owners can include read-only layers for inspection and as anchors.
- The exact refs the owner lends for writes, initial local ref SHAs or `absent`, the exact PRs and any permitted old-to-new base changes, and explicit authorization for native linking if requested. When a supplied starting commit includes unpublished work, require the owner to identify and authorize that range. Its verified remote head must be an ancestor of the supplied starting commit. For a build supply the starting commit for each branch, even when it is the parent commit. Include the resolved `Policy:` line.

## Verify before each mutation

1. Verify the GitHub origin's fetch and push destinations both name the supplied repository and each resolves to one URL. Use the verified URL explicitly for Git transport, so remote-specific refspecs and push settings cannot update local refs. Set `repo` to the supplied GitHub owner/repo, `remote_url` to the verified URL, and `trunk_ref` to the full trunk ref. Run Git from the verified owned, clean, detached stacker worktree. Confirm the top level and the common directory. Check for an unfinished Git operation even when status looks clean. If a fallback is needed, inspect the registry and check the remote trunk SHA before using `git -C <verified delivery worktree> worktree add --detach <new path> <verified trunk SHA>` under the owner's authorization. This bootstrap only creates and registers the new stacker checkout. Never use the human checkout to create it or change an existing worktree.
2. For each branch to write, use the calling skill's creation or resume rules to match the owner's claim or PR. The handoff must cover the whole mutation. Compare the current local ref to the recorded local SHA or absence and stop if it changed. Define `branch_ref` as its full `refs/heads/...` name and `expected_remote` as the recorded full SHA (empty only for explicit `absent`). Run the target and remote checks below. A registry entry for the branch blocks a write, even when it is prunable or belongs to the delivery owner. A mismatch or failed lookup blocks the write. Use the same remote check for the trunk and any parent refs whose head the operation depends on. The expected SHAs come from the packet or earlier writes in this run.
3. Fetch only the required named refs if commit objects are missing. With `source_ref` set to a verified full ref, the fetch below reads objects without moving local refs or remote-tracking refs. Require full commit SHAs and confirm each object is a commit. If the old parent object is missing, fetch it from a surviving ref or the supplied PR's `refs/pull/<n>/head` and verify the commit. Stop if the supplied object cannot be recovered. Verify the old parent is an ancestor of the supplied head with `git merge-base --is-ancestor "$old_parent" "$old_head"`. Verify each old parent against the supplied chain. Use the actual old parent boundary even when the current parent ref moved or was deleted.
4. For a supplied PR, use `gh api --hostname github.com "repos/$repo/pulls/$pr"`. Cross-check the head repo, branch, SHA, base repo and ref, state, and author where needed. For an expected missing PR, check the repository's open PRs for the exact head and stop on an unexpected match. A closed PR is neither a live layer nor a merged anchor. Inspect GitHub and Git together. A PR head inconsistent with the exact remote head requires a fresh read or a stop.
5. Recheck the target and remote heads immediately before rebase and publication, including the intended parent's current expected SHA. After publishing, query the remote again and verify the new head and parent. If a parent moved during a write, report the changes that already took effect and stop. Never refresh an expected lease after a rejection. Git's lease protects the target branch during the write.

Run these Bash checks with the inputs above. Stop if any command fails.

```bash
verify_target() {
  local registry occupied
  case "$branch_ref" in
    refs/heads/*) ;;
    *) return 1 ;;
  esac
  git check-ref-format "$branch_ref" || return 1
  if [ "$branch_ref" = "$trunk_ref" ]; then
    printf 'Cannot write trunk %s\n' "$branch_ref" >&2
    return 1
  fi
  registry=$(git worktree list --porcelain) || return 1
  occupied=$(printf '%s\n' "$registry" | awk -v ref="$branch_ref" '
    /^worktree / { path = substr($0, 10) }
    $0 == "branch " ref { print path }
  ') || return 1
  if [ -n "$occupied" ]; then
    printf '%s is checked out at %s\n' "$branch_ref" "$occupied" >&2
    return 1
  fi
}

verify_remote() {
  local actual
  actual=$(git ls-remote --refs "$remote_url" "$1") || return 1
  actual=$(printf '%s\n' "$actual" | awk -v ref="$1" '$2 == ref { print $1 }') || return 1
  if [ "$actual" != "$2" ]; then
    printf '%s expected %s, found %s\n' "$1" "${2:-absent}" "${actual:-absent}" >&2
    return 1
  fi
}
```

```bash
git fetch --no-tags --no-prune --no-recurse-submodules --no-auto-maintenance --no-write-fetch-head "$remote_url" "$source_ref"
```

## Choose the extension path

Probe once with the following command. An unavailable extension leaves Git and PR bases sufficient. Never install software.

```bash
if gh stack --help >/dev/null 2>&1; then
  printf 'gh stack available\n'
else
  printf 'gh stack unavailable\n'
fi
```

For native linking, a command requires evidence for the exact installed version and invocation. It must work in a linked worktree, require and write no persistent local stack state, and limit every remote side effect to the authorization. Help text alone is insufficient. No installed version is assumed safe. In v0.2.1, even PR-URL-only `link` enters stack mutation setup in a linked worktree and can migrate shared state. `view` can migrate it too. Use the Git and PR-base path for this version or when evidence is missing. See [v0.2.1 stack mutation setup](https://github.com/github/gh-stack/blob/v0.2.1/cmd/worktree_utils.go).

If an invocation is verified safe in a later version, use it only for an authorized link of already-open PRs whose URLs, order, bases and heads you verified. Require every affected PR to be in the packet. Use full PR URLs, the explicit base and remote, and skip any flag that opens or creates PRs. Only use native linking when the existing bases already match and the invocation cannot retarget them. After an error or ambiguous response, reread GitHub before reporting or doing anything else.

## Operations

- **Inspect.** Compare the supplied chain with Git ancestry and the existing PR bases. Report any mismatch with the exact refs and SHAs. Leave refs and PRs unchanged.
- **Build.** Use only supplied, delivery-owned branch names and commit SHAs. An existing published layer must match its expected head and ancestry. For each new layer, verify the desired parent SHA is an ancestor of its starting commit. Detach at that starting commit and publish with the explicit empty lease below. When the starting commit is the parent tip, the delivery owner adds the layer's changes after the handoff.
- **Rebase.** Work bottom to top, using each parent's new verified head and the child's old parent boundary from the packet. Detach at `old_head`. Run the rebase command below without naming a branch. Verify the new parent is an ancestor of the detached result. Compare the old and new layer ranges for unexpected dropped or extra changes before publishing. The owner must authorize any conflict resolution that needs a decision. Report conflicted files using `git diff --name-only --diff-filter=U`. Abort only the stacker's rebase in its worktree when blocked.
- **Sync.** Verify GitHub reports the supplied parent PR as merged, with the supplied old parent head, and that the recorded merge commit is reachable from the verified trunk SHA. Use the supplied old parent head as the boundary and current trunk as the new parent for the first surviving layer. Rebase and publish that layer, then cascade. Leave the merged branch intact. GitHub may have already retargeted the surviving PR. Apply the PR-base procedure only when a retarget remains necessary.
- **Link.** Verify the existing PRs from bottom to top. When no native command qualifies, use their immediate-parent PR bases as the stack. If a base needs changing and the packet authorizes the exact transition, use the PR-base procedure below. Report GitHub's resulting base chain and whether a native link was applied.

```bash
git switch --detach "$old_head" &&
  git -c rebase.updateRefs=false -c rebase.autoStash=false -c notes.rewrite.rebase=false rebase --rebase-merges --onto "$new_parent" "$old_parent"
```

Publish only the supplied branch after the checks, with an explicit lease for either a previously verified SHA or remote absence. This command uses the full detached commit SHA in `new_head`. A push may have succeeded even when the client reports an error. Read back the target and stop with the observed value.

```bash
git push --no-follow-tags --no-recurse-submodules "--force-with-lease=$branch_ref:$expected_remote" "$remote_url" "$new_head:$branch_ref"
```

### PR bases

Only change an existing open PR explicitly authorized by number, old base, and new base. The branch and PR must belong to the delivery owner under the calling skill's rules. A shared GitHub login alone does not convey authority. Verify the PR again immediately before writing. Require the verified head and repository and the expected old base. If the desired base is already in effect, report it and skip the write. Check the desired parent's remote SHA and the head's ancestry first. Use the short base branch name in `new_base` with the command below. GitHub's base edit has no expected-head lease, so read back the state, head and base and stop on concurrent changes or an uncertain result. Never overwrite a third base or retry a change you cannot verify. Leave PR creation, draft or review state, and merges to their owners.

```bash
gh api --hostname github.com -X PATCH "repos/$repo/pulls/$pr" -f "base=$new_base"
```

## Return authority

Stop issuing writes before returning. Include the operation and status, writer worktree path, ordered refs and PR numbers, input and observed output heads and bases, completed mutations, any unpublished detached SHA and how to find it, and any failed or uncertain mutation. List conflicts and moved heads, and name the layers requiring new checks or review. Include `Write authority: released` and `Requested settings: Policy: <as dispatched>`. The delivery owner reconciles local refs and acknowledges return before writing again.
