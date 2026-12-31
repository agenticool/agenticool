# Stateless stack operations

Read [Inspect before every mutation](../SKILL.md#inspect-before-every-mutation) and [Never run](../SKILL.md#never-run) in the calling skill for its ownership, ancestry, and lease rules. Apply those rules with the explicit inputs below in place of its extension check and stack registry. Treat trunk, merged layers and prerequisites owned by others as read-only anchors.

## Assignment

Start from this packet on every run. If a required fact is missing or contradicts Git or GitHub, return BLOCKED and report the mismatch.

- Repository, owner and claim or PR that proves the owner's authority, operation (`inspect`, `build`, `link`, `rebase`, or `sync`), and the policy checkout path and SHA containing this procedure. Provide the delivery worktree's verified path and Git common directory, its recorded HEAD for a write handoff, and an owned checkout for the stacker or permission for a detached fallback.
- Trunk ref and current full SHA. Give each layer bottom to top with its full branch ref, starting commit SHA, expected remote SHA or explicit `absent`, previous parent ref and full SHA at the branch point, desired parent ref, and PR number or explicit `none`. Supply the desired parent SHA for any parent outside the operation. For each PR give the expected current base ref. For sync, give the merged PR number and its old head SHA. Owners can include read-only layers for inspection and as anchors.
- The exact refs the owner lends for writes, initial local ref SHAs or `absent`, the exact PRs and any permitted old-to-new base changes, and explicit authorization for native linking if requested. When a supplied starting commit includes unpublished work, require the owner to identify and authorize that range. For a build supply the starting commit for each branch, even when it is the parent commit. Include the resolved `Policy:` line.

## Verify before each mutation

1. Read the effective fetch and push URLs with `git remote get-url --all origin` and `git remote get-url --push --all origin`. Each must identify one URL for the supplied GitHub repository. Set `repo` to the GitHub owner/repo, `remote_url` to the verified effective push URL, and `trunk_ref` to the full trunk ref. Use the same command-local transport below for fetch, head checks, and push. Its explicit push URL prevents a `pushInsteadOf` rewrite, and the effective URL checks catch an `insteadOf` rewrite. It has no tracking refspec. Treat a destination mismatch as a blocker.
2. Use a clean, owned worktree and verify the top level, the common directory, and that no Git operation is in progress. Use the verified delivery worktree only for read-only queries, fetching trunk objects and creating the detached fallback when needed. Leave its checkout untouched. Start both tool-managed and fallback worktrees at the verified trunk commit. Set `trunk_sha` from the packet and `stacker_path` to the new fallback path before running the bootstrap below. Check the registry before creating the fallback. For a tool-managed worktree, run the same trunk verification there before safely detaching at the verified commit.
3. For each branch to write, apply the calling skill's ownership rules to the supplied claim or PR. Compare its local ref to the recorded local SHA or absence and stop if it changed. Set `branch_ref` to the full branch ref and `expected_remote` to the recorded full SHA (empty only for explicit `absent`). A target branch held in any worktree blocks a write, including during a paused rebase or bisect or when a paused rebase has scheduled a ref update. A missing checkout does not free a branch held in the registry or in its Git metadata. A failed lookup or head mismatch also blocks the write. Before a rebase, compare the starting commit `old_head` to the expected remote head. For a published target these must match unless the packet authorizes a specific unpublished range and the verified remote head is its ancestor. Leave `unpublished_authorized` unset unless that range was authorized.
4. Fetch named refs as needed to read commit objects. Set `source_ref` to a verified full ref and use `fetch_ref "$source_ref"`. Require full SHAs and confirm their objects are commits. If the old parent is missing, fetch it from a surviving ref or the supplied PR's `refs/pull/<n>/head` and verify the commit. Stop if the supplied object cannot be recovered. Verify each old parent boundary against the supplied chain with `git merge-base --is-ancestor "$old_parent" "$old_head"`. Use the actual old boundary when the live parent advanced or its branch was deleted.
5. For a supplied PR, use `gh api --hostname github.com "repos/$repo/pulls/$pr"`. Cross-check the head repo, branch, SHA, base repo and ref, state, and author where needed. For a missing PR, check the repository's open PRs for the exact head and stop on an unexpected match. Compare the head of an open layer to that layer's live branch. When sync has a merged anchor verify it through its PR as described below. The deleted branch does not need to resolve.
6. Recheck the target and remote heads immediately before rebase and publication, including any live parent ref the operation depends on. After publishing, check the new head and parent remotely. If a parent moved during a write, report the changes that already took effect and stop. An explicit lease protects the target branch during the write. Keep that expectation if the lease rejects.

Run these Bash checks with the packet inputs. Stop if any command fails.

```bash
stack_git() {
  git -c "remote.agenticool-stateless.url=$remote_url" \
    -c "remote.agenticool-stateless.pushurl=$remote_url" "$@"
}

verify_transport() {
  local remotes actual expected
  if git config --get-regexp '^remote\.agenticool-stateless\.' >/dev/null; then
    printf 'Remote configuration already uses agenticool-stateless\n' >&2
    return 1
  elif [ "$?" -ne 1 ]; then
    return 1
  fi
  remotes=$(stack_git remote -v) || return 1
  actual=$(printf '%s\n' "$remotes" | awk -F '\t' '$1 == "agenticool-stateless" { print $2 }') || return 1
  expected=$(printf '%s (fetch)\n%s (push)' "$remote_url" "$remote_url")
  if [ "$actual" != "$expected" ]; then
    printf 'Git rewrote the stack transport destination\n' >&2
    return 1
  fi
}

verify_target() {
  local record path main_path complete common_dir git_dir state held checkout_file
  case "$branch_ref" in
    refs/heads/*) ;;
    *) return 1 ;;
  esac
  git check-ref-format "$branch_ref" || return 1
  if [ "$branch_ref" = "$trunk_ref" ]; then
    printf 'Cannot write trunk %s\n' "$branch_ref" >&2
    return 1
  fi
  main_path=
  complete=
  while IFS= read -r -d '' record; do
    case "$record" in
      'worktree '*)
        path=${record#worktree }
        if [ -z "$main_path" ]; then
          main_path=$path
        fi
        ;;
      "branch $branch_ref")
        printf '%s is checked out at %s\n' "$branch_ref" "$path" >&2
        return 1
        ;;
      registry-complete) complete=yes ;;
    esac
  done < <(git worktree list --porcelain -z && printf 'registry-complete\0')
  [ "$complete" = yes ] || return 1

  # A paused operation can hold branch refs while the registry shows detached HEAD.
  common_dir=$(git rev-parse --path-format=absolute --git-common-dir) || return 1
  for git_dir in "$common_dir" "$common_dir"/worktrees/*; do
    [ -d "$git_dir" ] || continue
    for state in rebase-merge/head-name rebase-apply/head-name BISECT_START rebase-merge/update-refs; do
      [ -e "$git_dir/$state" ] || continue
      if [ "$state" = rebase-merge/update-refs ]; then
        # Each pending update records the full ref and two object IDs.
        held=$(awk -v ref="$branch_ref" 'NR % 3 == 1 && $0 == ref { print } END { if (NR % 3) exit 1 }' "$git_dir/$state") || return 1
      else
        held=$(cat "$git_dir/$state") || return 1
      fi
      if [ "$held" != "$branch_ref" ] && [ "$held" != "${branch_ref#refs/heads/}" ]; then
        continue
      fi
      path=$main_path
      if [ "$git_dir" != "$common_dir" ]; then
        checkout_file=$(cat "$git_dir/gitdir") || return 1
        case "$checkout_file" in
          /*) path=${checkout_file%/.git} ;;
          *) path="$git_dir/${checkout_file%/.git}" ;;
        esac
      fi
      printf '%s is held by %s at %s\n' "$branch_ref" "$state" "$path" >&2
      return 1
    done
  done
}

verify_delivery_head() {
  local actual
  if git symbolic-ref --quiet HEAD >/dev/null; then
    printf 'Delivery checkout HEAD is no longer detached\n' >&2
    return 1
  elif [ "$?" -ne 1 ]; then
    return 1
  fi
  actual=$(git rev-parse --verify HEAD) || return 1
  if [ "$actual" != "$delivery_head" ]; then
    printf 'Delivery checkout HEAD moved from %s to %s\n' "$delivery_head" "$actual" >&2
    return 1
  fi
}

verify_delivery_resume() {
  local retained
  verify_delivery_head || return 1
  if [ "$delivery_head" = "${accounted_head:-}" ] ||
    git merge-base --is-ancestor "$delivery_head" "$returned_head"; then
    return 0
  fi
  retained=$(git for-each-ref --contains "$delivery_head" --format='%(refname)' refs/heads/) || return 1
  if [ -n "$retained" ]; then
    return 0
  fi
  if [ -n "${retaining_ref:-}" ] && [ -n "${retaining_sha:-}" ]; then
    case "$retaining_ref" in
      refs/heads/*) ;;
      *) return 1 ;;
    esac
    git check-ref-format "$retaining_ref" || return 1
    if git merge-base --is-ancestor "$delivery_head" "$retaining_sha"; then
      verify_remote "$retaining_ref" "$retaining_sha"
      return
    fi
  fi
  printf 'Delivery checkout would leave unpublished HEAD %s without a branch\n' "$delivery_head" >&2
  return 1
}

verify_remote() {
  local actual
  verify_transport || return 1
  actual=$(stack_git ls-remote --refs agenticool-stateless "$1") || return 1
  actual=$(printf '%s\n' "$actual" | awk -v ref="$1" '$2 == ref { print $1 }') || return 1
  if [ "$actual" != "$2" ]; then
    printf '%s expected %s, found %s\n' "$1" "${2:-absent}" "${actual:-absent}" >&2
    return 1
  fi
}

verify_start() {
  if [ -z "$expected_remote" ] || [ "$old_head" = "$expected_remote" ]; then
    return 0
  fi
  if [ "${unpublished_authorized:-no}" = yes ] && git merge-base --is-ancestor "$expected_remote" "$old_head"; then
    return 0
  fi
  printf 'Starting commit %s does not contain the verified head %s under the assigned authority\n' "$old_head" "$expected_remote" >&2
  return 1
}

fetch_ref() {
  verify_transport &&
    stack_git fetch --refmap= --no-tags --no-prune --no-recurse-submodules --no-auto-maintenance --no-write-fetch-head agenticool-stateless "$1"
}

verify_trunk_commit() {
  verify_remote "$trunk_ref" "$trunk_sha" || return 1
  if [ "$(git cat-file -t "$trunk_sha" 2>/dev/null)" != commit ]; then
    fetch_ref "$trunk_ref" || return 1
  fi
  [ "$(git cat-file -t "$trunk_sha")" = commit ] &&
    verify_remote "$trunk_ref" "$trunk_sha"
}
```

In the verified delivery worktree, create the fallback only after verifying the trunk commit as an object.

```bash
verify_trunk_commit && git worktree add --detach "$stacker_path" "$trunk_sha"
```

## Choose the extension path

Read the installed extension list without invoking the extension. Use the listed version to assess an eligible command. Use Git and PR bases if the listing fails or has no matching GitHub extension. Never install software.

```bash
stack_version=
if extensions=$(gh extension list); then
  stack_version=$(printf '%s\n' "$extensions" | awk -F '\t' '$1 == "gh stack" && $2 == "github/gh-stack" { print $3 }')
fi
if [ -n "$stack_version" ]; then
  printf 'gh stack available\n'
else
  printf 'gh stack unavailable\n'
fi
```

For native linking, a command requires evidence for the exact installed version and invocation. It must work in a linked worktree, require and write no persistent local stack state, and limit every remote side effect to the authorization. The extension listing identifies the installed version. Require separate evidence for the exact command before invoking it, including any help or version flag. No installed version is assumed safe. In v0.2.1, even PR-URL-only `link` enters stack mutation setup in a linked worktree and can migrate shared state. `view` can migrate it too. Use the Git and PR-base path for this version or when evidence is missing. See [v0.2.1 stack mutation setup](https://github.com/github/gh-stack/blob/v0.2.1/cmd/worktree_utils.go).

If an invocation is verified safe in a later version, use it only for an authorized link of already-open PRs whose URLs, order, bases and heads you verified. Require every affected PR to be in the packet. Use full PR URLs, the explicit base and remote, and skip any flag that opens or creates PRs. Only use native linking when the existing bases already match and the invocation cannot retarget them. After an error or ambiguous response, reread GitHub before reporting or doing anything else.

## Operations

- **Inspect.** Compare the supplied chain with Git ancestry and the existing PR bases. Report any mismatch with the exact refs and SHAs. Leave refs and PRs unchanged.
- **Build.** Use only supplied, delivery-owned branch names and commit SHAs. An existing published layer must match its expected head and ancestry. For each new layer, verify the desired parent SHA is an ancestor of its starting commit. Detach at that starting commit and publish with the explicit empty lease below. When the starting commit is the parent tip, the delivery owner adds the layer's changes after the handoff.
- **Rebase.** Work bottom to top, using each parent's new verified head and the child's old parent boundary from the packet. Detach at `old_head`. Run the rebase command below without naming a branch. Verify the new parent is an ancestor of the detached result. Compare the old and new layer ranges for unexpected dropped or extra changes before publishing. The owner must authorize any conflict resolution that needs a decision. Report conflicted files using `git diff --name-only --diff-filter=U`. Abort only the stacker's rebase in its worktree when blocked.
- **Sync.** Verify GitHub reports the supplied parent PR as merged, with the supplied old parent head, repository, and expected PR base. The expected PR base may be another layer. Verify that its recorded merge commit is reachable from the verified trunk SHA. Recover the old parent through the PR ref when needed and skip the live-branch equality check for that merged anchor. For the check below, set `merged_pr`, `old_parent_ref`, and the full historical PR base ref `merged_base_ref` from the packet. Set `merge_commit` from GitHub. Use the supplied old parent head as the boundary and current trunk as the new parent for the first surviving layer. Rebase and publish that layer, then cascade. Leave the merged branch intact. GitHub may have already retargeted the surviving PR. Apply the PR-base procedure only when a retarget remains necessary.
- **Link.** Verify the existing PRs from bottom to top. When no native command qualifies, use their immediate-parent PR bases as the stack. If a base needs changing and the packet authorizes the exact transition, use the PR-base procedure below. Report GitHub's resulting base chain and whether a native link was applied.

```bash
verify_target && verify_start && git switch --detach "$old_head" &&
  git -c rebase.updateRefs=false -c rebase.autoStash=false -c notes.rewrite.rebase=false rebase --rebase-merges --onto "$new_parent" "$old_parent"
```

Publish only the supplied branch after the checks, with an explicit lease for either a previously verified SHA or remote absence. This command uses the full detached commit SHA in `new_head`. A push may have succeeded even when the client reports an error. Read back the target and stop with the observed value.

```bash
verify_target && verify_transport &&
  stack_git push --no-follow-tags --no-recurse-submodules "--force-with-lease=$branch_ref:$expected_remote" agenticool-stateless "$new_head:$branch_ref"
```

### PR bases

Only change an existing open PR explicitly authorized by number, old base, and new base. The branch and PR must belong to the delivery owner under the calling skill's rules. A shared GitHub login alone does not convey authority. Set `pr`, `branch_ref`, `verified_head` and `new_parent` from the verified plan and the new commit SHAs. Set `old_base` and `new_base` to the short branch names from the authorized transition. The checks below verify the open PR and the live branch and parent immediately before the write. If the desired base is already in effect, report it and skip the write. GitHub's base edit has no expected-head lease. Read back the PR state, head and base and check the live branch and new parent SHAs after the PATCH, including after an error. If either ref moved, report the observed SHAs and PR base and stop, including any base change that took effect. Never overwrite a third base or retry a change you cannot verify. Leave PR creation, draft or review state, and merges to their owners.

```bash
verify_merged_anchor() {
  local actual expected
  actual=$(gh api --hostname github.com "repos/$repo/pulls/$merged_pr" --jq \
    '[.state, .merged, .head.repo.full_name, .head.ref, .head.sha, .base.repo.full_name, .base.ref, .merge_commit_sha] | @tsv') || return 1
  expected=$(printf 'closed\ttrue\t%s\t%s\t%s\t%s\t%s\t%s' "$repo" "${old_parent_ref#refs/heads/}" "$old_parent" "$repo" "${merged_base_ref#refs/heads/}" "$merge_commit")
  if [ "$actual" != "$expected" ]; then
    printf 'Merged PR #%s verification failed. Expected [%s], found [%s]\n' "$merged_pr" "$expected" "$actual" >&2
    return 1
  fi
  git merge-base --is-ancestor "$merge_commit" "$trunk_sha"
}

read_pr_state() {
  gh api --hostname github.com "repos/$repo/pulls/$pr" --jq \
    '[.state, .head.repo.full_name, .head.ref, .head.sha, .base.repo.full_name, .base.ref] | @tsv'
}

verify_pr() {
  local actual=$1 expected
  expected=$(printf 'open\t%s\t%s\t%s\t%s\t%s' "$repo" "${branch_ref#refs/heads/}" "$verified_head" "$repo" "$2")
  if [ "$actual" != "$expected" ]; then
    printf 'PR #%s verification failed. Expected [%s], found [%s]\n' "$pr" "$expected" "$actual" >&2
    return 1
  fi
}

change_pr_base() {
  local observed patch_status=0 verification_status=0
  verify_target &&
    verify_remote "$branch_ref" "$verified_head" &&
    verify_remote "refs/heads/$new_base" "$new_parent" &&
    git merge-base --is-ancestor "$new_parent" "$verified_head" &&
    observed=$(read_pr_state) &&
    verify_pr "$observed" "$old_base" || return 1
  gh api --hostname github.com -X PATCH "repos/$repo/pulls/$pr" -f "base=$new_base" >/dev/null || patch_status=$?
  if observed=$(read_pr_state); then
    printf 'PR #%s now targets %s\n' "$pr" "${observed##*$'\t'}"
    verify_pr "$observed" "$new_base" || verification_status=1
  else
    verification_status=1
  fi
  verify_remote "$branch_ref" "$verified_head" || verification_status=1
  verify_remote "refs/heads/$new_base" "$new_parent" || verification_status=1
  [ "$verification_status" -eq 0 ] || return 1
  return "$patch_status"
}
```

## Return authority

Stop issuing writes before returning. Include the operation and status, writer worktree path, ordered refs and PR numbers, input and observed output heads and bases, completed mutations, any unpublished detached SHA and how to find it, and any failed or uncertain mutation. List conflicts and moved heads, and name the layers requiring new checks or review. Include `Write authority: released` and `Requested settings: Policy: <as dispatched>`. The delivery owner reconciles local refs and acknowledges return before writing again.
