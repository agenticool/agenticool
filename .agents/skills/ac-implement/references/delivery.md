# Agenticool leaf delivery

This file is the one source for delivering a leaf issue or reworking one of its PRs in `agenticool/agenticool`. The delivery owner follows it: an isolated implementer by default, or the main thread for an explicit `inline` small leaf or rework. Only the owner does each step below. Run autonomously within the assignment; ask only for a material missing decision or authority. Read `.agents/evidence.md` and `.agents/worktree-isolation.md` once before you start, and follow them throughout.

## Inputs

The assignment from implement's Dispatch supplies the target, trunk and base SHAs, ledger line, ownership exclusions, and effort decision, and may add acceptance criteria, accepted decisions, verified prerequisites, validation requirements, and `reviewer` overrides. Confirm the dispatched effort and the same rule/reason in your first progress message. Return BLOCKED when you cannot establish the issue or its acceptance criteria.

## Read

- When the loaded `AGENTS.md` may come from a stale checkout, follow `git show origin/main:AGENTS.md` instead.
- Use the startup checklist below before making tracker reads. Retrieve missing or stale facts through REST: `gh api repos/agenticool/agenticool/issues/<N>` for the body, `/comments` for accepted decisions and claims, `/parent` (404 when there is none), `/dependencies/blocked_by`, and `/sub_issues` for relationships. An issue with native sub-issues is a container: follow [queue.md](queue.md) instead, or return `BLOCKED: container` when you are an isolated implementer.
- Open `AGENTS.md` only when the loaded instructions lack a check command or rule you need, or when the task changes them. Read `.github/pull_request_template.md` when you open the PR.

## Startup checklist

Use the existing assignment, ledger line, and `dispatch` metadata as evidence. An explicit `none` or empty list applies to the scope of the query that produced it. An omitted field is unknown.

- Reuse supplied acceptance criteria and accepted decisions when complete and current. Read the issue body or relevant comments for anything missing, ambiguous, or changed since intake. A `ready` ledger row alone supplies neither criteria nor decisions.
- Reuse explicit parent and sub-issue relationships from intake, including a verified leaf classification. Use current `dispatch.dependencies` for blocked-by edges and `dispatch.prerequisites` for each blocker's tracker status. A current `met: true` satisfies the blocked-by edge in the tracker. If delivery requires a merge, deployment, or infrastructure apply, verify that outcome separately before passing Gate. A bare `ready` label leaves missing relationships and prerequisite evidence unknown.
- Reuse the actual `dispatch.base` branch/SHA and verified prerequisite SHAs when they agree with the assignment. For an unmerged prerequisite, use its supplied PR, branch, head, approval base (`base`), and `stackReady` result to locate the evidence. Before claiming, confirm the remote head matches the current PR head and verify the PR is open and ready for review, its checks pass, and its approval record covers that head. Apply the queue's closing PR rule to the current PR. Its author association must be `OWNER`, `MEMBER`, or `COLLABORATOR`, and its body must contain a closing keyword reference that `closingIssues` recognizes for the specific blocker in this repository. Verify these facts even if the head SHA matches the assignment. If the closing reference was removed or points to another issue, the PR fails Gate for that blocker. Reuse verified ancestry for an unchanged approval pair and verify ancestry again if either SHA in the pair changed. If the prerequisite head moved, confirm the new eligible base with the dispatcher. Return BLOCKED if the prerequisite fails Gate or you cannot confirm the new eligible base.
- Reuse supplied claim, PR, branch, ownership, and `Owned by other running leaves:` facts for the one Claim check when current and scoped to the target. The ledger's `PR=none` means it found no qualifying PR that closes the issue. If intake did not check PRs by the target head branch, make that targeted lookup. Refresh the affected mutable ownership, eligibility, or refs before claiming when resuming, after a delay or intervening delivery, or when new evidence suggests a change. Check the local worktree registry as Worktree requires. A fresh competing claim or overlapping ownership blocks delivery.
- Retrieve only missing or stale facts when the handoff is incomplete. Resolve inconsistent facts against their current source before using them. If required evidence is inaccessible or the conflict remains unresolved, return BLOCKED. Run Gate with the reconciled facts; incomplete, stale, or inconsistent inputs never waive it.

## Gate

Before claiming, check for one logical outcome, testable acceptance criteria, a validation plan, satisfied dependencies, and size XS, S, or M. Independent outcomes become native sub-issues through the ac-create-github-issue skill and the original becomes a container; never invent scope or epics. You may build on an unmerged blocker only if its PR is open and ready for review, passes its checks, and has a pre-PR APPROVE: base your branch on its pushed head and record that SHA in the claim. Anything that needs merged, deployed, or applied-infrastructure behavior stays blocked.

## Worktree

Use the fresh fetch already recorded; fetch again only if the base may have moved. Print the branch name with `npx agenticool-dispatch branch-name <issue> --actor agent` (add `--layer <n>` for layer 2 and up).

After `git fetch origin` and before any `git worktree add` or `git switch`, run `git worktree list --porcelain` and find the target branch: a new branch, a resumed claim's branch, or a stacked layer. When another worktree, at any location, has it checked out, stop and report that worktree's path, and never work around the conflict, as `.agents/worktree-isolation.md` forbids. Rework is not blocked, because it detaches at `origin/<branch>` instead of checking the branch out.

Use the actual clean owned checkout provided by Codex CLI (`codex --worktree`, `codex exec --worktree`, or `/worktree`), respecting its default or configured root as `.agents/worktree-isolation.md` describes. Run `git switch -c <branch> <base-SHA>` there after verifying ownership, cleanliness, and branch conflicts. When the runner cannot provision one, run `git worktree add -b <branch> <path> <base-SHA>` at an isolated writable fallback location selected by that procedure. Every later command runs with `exec_command.workdir` set to that worktree. Use default permissions first; escalate only after an observed sandbox denial.

Follow the shared software-installation permission rule for every setup command, including `npx` commands that can fetch missing packages. Check for installed tools first and use them without fetching. When the checks need Node dependencies, obtain explicit permission for installing them in this worktree before running `npm ci`, unless that specific install is already authorized. Rework uses a detached worktree instead, as [Rework](#rework) describes.

Register the verified owned worktree with `npx agenticool-dispatch worktree register <path> --owner <delivery-agent> --received-from <claude|codex>` before coding, including rework. For a fallback created through `worktree create <path> <branch> <base-SHA> --owner <delivery-agent>`, reuse its returned registration. Save the returned run ID in the claim and fixed result. Registration is required even when cleanup is off. A directory name never establishes ownership.

## Claim

Reuse current metadata and verified prerequisites from intake or the queue as the [Startup checklist](#startup-checklist) directs for the one check of existing claims, PRs, and branches. For a small fix, the issue criteria, a brief approach, and planned checks are enough. An existing claim owned by this delivery stands on resume or rework. Post one useful claim comment (agent, branch, worktree, approach, likely files, planned checks, effort/rule/evidence/reason, and the machine-readable `claim` and `effort` records in [queue.md](queue.md)) with `gh api repos/agenticool/agenticool/issues/<N>/comments -F body=@<file>`. Do not add status-only comments or repeat the claim. Assign the issue to the authenticated account: read its login with `gh api user --jq .login`, then `gh api repos/agenticool/agenticool/issues/<N>/assignees -f 'assignees[]=<login>'`.

## Build

Write code plus meaningful tests for changed behavior, and update the nearest docs for contract or operator changes, keeping docs and comments to the current state as the `AGENTS.md` hard rules require.

While editing, run focused tests for changed behavior. Before the first push, run every required scope-appropriate check from `AGENTS.md` and fix failures. After fixes, rerun affected checks and broaden validation when changed scope, dependencies, configuration, or new evidence warrants it. Meaningful behavioral tests and required checks remain mandatory: never skip them or weaken assertions, and report pre-existing failures as such. If the same command or blocker fails twice without new evidence, stop and return BLOCKED. Inspect edits before each push as `.agents/evidence.md` describes. Keep a terse record of commands, results, and tested revision for the review packet and PR.

## Escalation

When a medium attempt exposes a qualifying unresolved correctness problem under the rubric in `.agents/policy.json`, stop implementation and send the parent a compact escalation request: stable rule ID, evidence, why medium with the written plan is insufficient, branch/head, completed checks, and open work. Never raise your own effort or spawn another implementer; the parent decides under implement's Later escalation.

## Stack

Split into stacked layers only when each layer is reviewable on its own. Consider one at roughly 400 changed production lines against the immediate parent (tests, docs, generated files, and lockfiles excluded); line count alone does not require it. Early layers reference the issue; only the final layer closes it. Run every stack operation yourself with the ac-stack skill, in the worktree you own under `.agents/worktree-isolation.md`: building or adopting layers, stacking on a prerequisite, linking PRs, cascading rebases, and syncing after a merge. Resolve semantic conflicts yourself. When the skill finds the `gh stack` extension missing, an isolated implementer returns `BLOCKED: gh stack not installed` as [Result](#result) describes, and inline delivery asks the person to install it.

Load it as `$ac-stack`.

## Pre-PR review

This gate applies to the initial submission only. Commit, push, and confirm no PR exists for the branch (`gh api 'repos/agenticool/agenticool/pulls?state=all&head=<owner>:<branch>'` returns none).

Independent review is required for changes across components, shared contracts, security boundaries, and other substantial behavior changes. It is always required, however small the diff, for changes to agent instructions (`.agents/`, `.claude/`, `.codex/`, and `AGENTS.md`), `.github/workflows/`, or anything else that changes how prod or shared resources are planned, applied, locked, deployed, or gated. Outside those paths, a localized low-risk change, documentation, or a mechanical edit may skip it, and the PR body then says `Pre-PR review: skipped (<reason>)`.

For each Codex dispatch, call the active session's `list_agent_models` tool immediately before resolution. Save only the models it offers for spawning and their explicitly supported reasoning efforts to a temporary JSON file outside the repository, with shape `{"source":"list_agent_models","models":[{"slug":"<model ID>","efforts":["<supported effort>"]}]}`. Add `--catalog <file>` to the resolver command below. Use the tool output as evidence; never infer omitted models or efforts. A separate `codex debug models` process, cached files, and bundled catalogs do not establish availability in this session. If the tool is absent or omits effort support, stop and report that active-runtime availability and capability information is unavailable; no fallback is configured. Never use `--advisory` for a spawn.

Resolve the reviewer settings with `npx agenticool-agents resolve --tool <tool> --role ac-code-reviewer`, adding `--model` or `--effort` only for a `reviewer` override; if it exits non-zero, return BLOCKED with its message. Spawn a fresh ac-code-reviewer with the resolved model and effort and the review packet, with `review_mode=pre_pr`, your branch as the remote ref, your worktree path, and its resolved `Policy:` line (`Policy: tool=<tool> role=ac-code-reviewer model=<model> effort=<effort> (model: <source>, effort: <source>)`). Review packet: `review_mode=pre_pr|requested`, repo, the URL of every issue that supplies criteria (or `none` when the criteria come from the request), the acceptance criteria for this layer, the remote ref (a branch, or `pull/<N>/head` for a requested PR review), the immediate base SHA, the pushed head SHA, a worktree path that already has the objects, and the reviewer's own resolved `Policy:` line are required. It also carries the accepted decisions, a changed-file summary, the relevant validation results, and verified prerequisites when applicable, each with an explicit `none` or unavailable result, plus the remaining fields from `.agents/review.md`. A re-review packet adds the previous and current base/head SHAs, prior findings with their locations and requested fixes, updated evidence, and a reference to the complete previous report readable by both agents. If that reference is unavailable, supply the complete report inline; `.agents/review.md` sets the recovery and review scope. Leave out your self-assessment.

Spawn with `spawn_agent`: `agent_type`, `model`, and `reasoning_effort` from the resolver's `spawn` object, and `fork_turns: "none"`. Always pass both settings, as implement's Dispatch explains, and stop on an unknown `agent_type`.

If Codex refuses nested reviewer depth, send the packet path to the main thread for implement's review-depth fallback and handle every finding in the complete report at the returned reference. If the reference is unreadable, request a readable copy or the complete report inline before acting on its verdict. Preserve the reviewed base/head pair and every requested settings line from the compact handoff. You need APPROVE for that exact base/head pair. On REQUEST CHANGES: fix, rerun the affected gates, push, and re-review with the re-review packet `.agents/review.md` defines. After two rejected rounds, return BLOCKED with the open findings instead of looping. Any base/head change before the PR opens invalidates the approval. Never self-approve, and never review your own diff in place of the reviewer.

## PR

Only the delivery owner opens PRs. Load the ac-plain-language skill, write the body to a file, and open the PR ready for review through REST: `gh api repos/agenticool/agenticool/pulls -f title='<title>' -f head=<branch> -f base=<base branch> -F body=@<file>`. Follow the `AGENTS.md` title and body rules (`Closes #N` on the final layer only) and the repository template. Include the immediate base, validation evidence with `Pre-PR review: APPROVE; base=<full SHA>; head=<full SHA>`, the effort decision with explicit constraints, the settings lines from your result, and the usage the tool exposes for parent, implementer, and reviewer separately (input, cached input, output, and reasoning tokens, naming unavailable metrics), without savings claims or inline comparisons. Then link stacked PRs bottom-to-top with the ac-stack skill. Once a PR exists, never invoke ac-code-reviewer for that branch again; rework goes through your checks plus formal review, and replies to review comments go on the PR.

## Rework

For a PR URL, read the PR's state, head, base, review comments, and closing issue, and check with `git ls-remote origin <branch>` that the branch is at the PR head. Work detached at `origin/<branch>`: `git switch --detach origin/<branch>` in the clean owned worktree supplied for this delivery, or `git worktree add --detach <path> origin/<branch>` when a new worktree is needed. Select and verify the worktree through `.agents/worktree-isolation.md`, including its writable fallback when the runner cannot provision one. The branch is yours under the ac-stack skill's rework and resume rule, and the existing claim stands: post no second claim. Fix what the review asks within the issue's scope, rerun the affected gates, and inspect your edits as [Build](#build) describes. Push with `git push --force-with-lease=<branch>:<head you started from> origin HEAD:<branch>`, or a plain push when history did not change, and stop if the lease rejects it. Rebase onto a moved parent with the ac-stack skill's detached-HEAD rework commands. No pre-PR review runs; reply to review comments on the PR and report the initial approval SHAs as historical.

## Never

Never: merge, enable auto-merge, deploy, apply infrastructure, change repository or workstation settings, invoke ac-security-reviewer, or wait for, poll, or rerun remote CI. Report CI status as-is and hand off. If you stop early, release the claim with a comment, except for `BLOCKED: gh stack not installed`: keep the claim, branch, worktree, and uncommitted work, and resume from the stack step when continued.

## Result

After a successful ready-for-review handoff, report the run ID, PR URL, branch, and pushed head SHA. The dispatcher records and releases the registration only after the implementer has finished. Failed, blocked, and interrupted deliveries keep their active registration for resume. Honor a per-delivery `keep-worktree` request by reporting `Keep worktree: true`. Inline delivery leaves its worktree before recording handoff and running cleanup from outside it.

Return READY FOR REVIEW or BLOCKED with these fixed fields and no narrative. Details go in the PR body. Retain every requested settings line in spawn order.

```text
Status: READY FOR REVIEW | BLOCKED | ESCALATION REQUEST
Issue: #N
PR: <URL or none>
Branch: <name>
Worktree: <path>
Worktree run: <run ID>
Keep worktree: <true|false>
Base: <branch> <SHA>
Head: <SHA>
Stack: <id or none>
Effort: <level>; rule=<default|user override|stable rule ID>; evidence=<reference>; reason=<reason>
Check: <command> | <PASS|FAIL|not run>  (one line per check)
Review: <APPROVE|REQUEST CHANGES|BLOCKED|skipped|historical>; base=<SHA>; head=<SHA>
Blocker: <none or concrete blocker; escalation also names open work; `gh stack not installed` also gives the `gh --version` output>
Requested settings: Policy: <as dispatched, including decision provenance>
Requested settings: Policy: <as sent to each reviewer, in spawn order>
```

Inline delivery substitutes its `Advisory policy:` line for its own requested settings. A review-depth fallback retains the main thread's reviewer settings too. An escalation request includes completed checks and open work before ownership ends; no overlapping replacement work is allowed.
