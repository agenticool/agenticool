---
name: ac-create-github-issue
description: "Plan and file Agenticool GitHub issues, native sub-issues, and explicitly requested epics using the repository's issue forms and classification labels. Classifies inline by default and asks ac-issue-triager for independent triage when a batch needs independent classification, decomposition, or dependency judgment. Use for create/file/open/draft issue requests in agenticool/agenticool. Does not implement or open PRs."
---
<!-- Generated from @agenticool/agents/sources/workflows/ac-create-github-issue.md by agenticool-agents. Edit the source and run `npx agenticool-agents generate`. -->

# Agenticool create GitHub issues

## Resolve

Repository `agenticool/agenticool`. Read `.agents/issue-creation.md` and the matching `.github/ISSUE_TEMPLATE/*.yml`; `AGENTS.md` is already loaded. Read `ISSUE_TRIAGE.md` when you classify drafts, which is the default. Discover labels (`gh api repos/agenticool/agenticool/labels --paginate`) and native issue types (`gh api orgs/<owner>/issue-types` when the repository owner is an organization; a user-owned repository has none) once per batch, and reuse the results. Every GitHub call you make in this skill is REST through `gh api`; the repository scripts it runs keep their own calls. Repository commands run read-only against the human checkout; do not modify it.

Codex skills cannot set the session model. The repository policy for `issue-creation` is `npx agenticool-agents resolve --tool codex --capability issue-creation --advisory`; state its model and effort in your first message as `Advisory policy: ...`, not as requested settings, because nothing dispatched this session and it runs whatever model Codex started with. To start a session at that policy, collect the active session's `list_agent_models` catalog as described below and run `npx agenticool-agents resolve --tool codex --capability issue-creation --catalog <file>`, adding `--model` or `--effort` for an explicit override. Use its concrete model ID and effort in `codex -m <concrete-model-id> -c model_reasoning_effort=<effort>`. Never pass a `latest:<family>` selector to `codex -m`. If active-session availability or effort evidence is unavailable, report the limitation and keep the policy advisory.

## Plan

For a small fix, use the supplied outcome, criteria, and validation directly; no separate planning document is needed. Reuse current discovery results and verified prerequisites, and retrieve only missing or stale metadata. Search for duplicates first (`gh api -X GET search/issues -f q='repo:agenticool/agenticool is:issue <terms>'`). Well-scoped requests go straight to drafting. For broad ones, plan only outcomes, boundaries, acceptance criteria, and prerequisites, and ask only about material unknowns. Keep supplied decisions. Never invent impact, repro steps, tests, or architecture. Shape leaves, containers, and epics, and pick each one's template, by `ISSUE_TRIAGE.md`. Strip a `[Type]:` title prefix if a template adds one.

## Triage

Classify inline by default: set severity, Priority, Size, labels, and LEAF or CONTAINER for each draft by `ISSUE_TRIAGE.md`.

Spawn one `ac-issue-triager` for the batch instead when the filing needs independent judgment:

- Classification: the request asks for independent triage, or a draft's severity, Size, or leaf-or-container scope stays uncertain after you read `ISSUE_TRIAGE.md`.
- Decomposition: a draft may hold more than one logical outcome, or the batch creates a container or epic.
- Dependency judgment: the batch files two or more leaves, which need blocked-by edges wherever they share files or contracts or build on each other, whether or not they share a container; a new container or epic has two or more leaf children, which need independence groups; or the batch adds blocked-by edges among its new issues.

Record severity, priority and size in the body and as labels, using `severity: <value>`, `priority: P#`, and `size: XS|S|M|L`.

A filing with a single leaf and no other dependency judgment still classifies inline.

For each Codex dispatch, call the active session's `list_agent_models` tool immediately before resolution. Save only the models it offers for spawning and their explicitly supported reasoning efforts to a temporary JSON file outside the repository, with shape `{"source":"list_agent_models","models":[{"slug":"<model ID>","efforts":["<supported effort>"]}]}`. Add `--catalog <file>` to the resolver command below. Use the tool output as evidence; never infer omitted models or efforts. A separate `codex debug models` process, cached files, and bundled catalogs do not establish availability in this session. If the tool is absent or omits effort support, stop and report that active-runtime availability and capability information is unavailable; no fallback is configured. Never use `--advisory` for a spawn.

Resolve the triager settings with `npx agenticool-agents resolve --tool <tool> --role ac-issue-triager`, adding `--model` or `--effort` only for a `triager` override in the request. If it exits non-zero, stop and report its message. Send only the drafts (ref, title, body, parent ref, and planned blocked-by refs), accepted decisions, the discovered label list, which reason above applies, and the `Policy:` line (`Policy: tool=<tool> role=ac-issue-triager model=<model> effort=<effort> (model: <source>, effort: <source>)`). Do not send the transcript or your intended verdict. Apply its severity, Priority, Size, labels, `EDGES` line, and independence groups: every returned edge joins the planned blocked-by edges, and each draft's Dependencies section names its blockers. Once you spawn it, never override its verdict with your own. On SPLIT_REQUIRED, split and re-triage only the affected drafts, plus their sibling leaves when the split changes a new container's leaves. There is no second pass otherwise. Only the triager forms independence groups.

Spawn with `spawn_agent`: `agent_type: ac-issue-triager`, `model` and `reasoning_effort` from the resolver's `spawn` object, `fork_turns: "none"`. Always pass both values; the agent file carries neither. An unknown `agent_type` means the project is not trusted in Codex yet; say so and stop.

## Publish

"Draft", "suggest", or "plan" means show the drafts and write nothing. "Create", "file", or "open" authorizes publishing the requested issues and necessary sub-issues, nothing more: no implementation, credentials, or tracker configuration. Load the ac-plain-language skill before writing bodies. Preflight template fields, labels, and repository access. A missing item is a blocker; do not create configuration as a side effect.

Order: parents, then children, then native parent links, then blocked-by edges, planned and triager-returned alike (the waiting issue's `dependencies/blocked_by` gets the blocker's `id`; reject cycles), then the independence record in each new container or epic body for which the triager returned groups (read `.agents/independence-groups.md` for the format only when the triager returned groups; leave the rest of the body unchanged). After relationships are complete, run `npx agenticool-dispatch containers N` per new top-level container. Milestone and assignee only when requested or required by policy. Record each URL as it succeeds. On an ambiguous failure, search before retrying and repair rather than duplicate. REST mechanics: [references/github-operations.md](references/github-operations.md), read only when needed.

## Verify and return

Read back bodies, independence records, labels, parent and dependency direction, and classification metadata. Return URLs, the hierarchy with each blocked-by edge and the triager's reason for the edges it returned, independence groups, either `Triage: inline` or the triager's `Requested settings: Policy: <as dispatched>` line verbatim with the reason you spawned it, and any partial result or uncertainty, compactly.
