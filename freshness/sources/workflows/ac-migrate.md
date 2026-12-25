---
name: ac-migrate
description: "Migrate existing agent instruction files in {{repository}} onto AGENTICOOL.md while preserving repository-specific rules. Use when agenticool-agents init refuses existing instruction files or a person asks to consolidate agent instructions."
argument-hint: "[repository or migration constraints]"
codex:
  display_name: "{{label}}: Migrate instructions"
  short_description: "Preserve local rules and migrate shared instructions onto AGENTICOOL.md"
  default_prompt: "Use $ac-migrate to migrate this repository's existing agent instructions onto AGENTICOOL.md."
---
# {{label}} migrate instructions

Move shared rules into the generated `AGENTICOOL.md` and keep every repository-specific rule in repository-owned files. This is a semantic migration performed by the agent, not a command that deletes matching sections. Never treat a marker, heading, or similarity to an older template as proof that a rule is covered.

## Establish the branch and inventory

Read and follow `.agents/worktree-isolation.md` before using a worktree; when it is not generated yet, read `@agenticool/agents/sources/worktree-isolation.md` from the installed package. Use the current delivery's owned branch and worktree when one exists. Otherwise fetch the repository's trunk, follow its issue and claim requirements, and create an isolated owned worktree and branch from fresh trunk. Never edit the human checkout. Follow the repository's branch naming rules, using `npx agenticool-dispatch branch-name <issue> --actor agent` for issue work. Keep the migration in one reviewable pull request; do not merge it.

If this skill is not generated yet, read the installed `@agenticool/agents/sources/workflows/ac-migrate.md` directly. Do not run `init` again or generate over existing files to bootstrap the skill before inspecting them.

Inventory every instruction file before editing. Start with `rg --files --hidden --no-ignore` in the repository, excluding `.git`, dependency installs, build output, and other worktrees. Look for root, nested, ignored, and local variants of `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`, `AGENTS.override.md`, `opencode.json`, and other tool instruction files or configuration. Read the instruction paths, globs, and imports in those files and tool configurations, and follow them to the rules they load. Inspect existing `AGENTICOOL.md`, `.agents/policy.json`, and old synced blocks too. Record unreadable or unavailable inputs and ask for them before changing rules that depend on them. Do not follow a symlink into another checkout or edit a file outside the owned worktree.

A new worktree does not contain ignored or untracked local instructions from the original checkout. Inspect that checkout read-only for those files too, record their scope, and preserve originals there unchanged. If local copies need pointers, prepare them only in the owned worktree and report that the person must apply those private changes locally after the PR; do not claim those original local files were migrated.

Keep an inventory outside tracked paths with each source path, scope, rule text, and planned destination. Local or ignored instructions may contain private rules: preserve them locally and keep their contents out of commits and the PR body. Report private changes by path and count only.

## Compare and ask

Use the installed package's `renderSync` export with the intended policy to inspect the exact prospective `AGENTICOOL.md` without writing it. If `.agents/policy.json` is missing, use a disposable clone or temporary consumer with the same origin and a minimal policy `{"binding":{"features":{}}}` to render the candidate. Keep an existing policy and its settings unchanged unless the person requests a change.

Classify every rule in the inventory:

- Covered: cite the specific generated section and equivalent rule. Remove only the text whose full meaning and scope the generated rule covers. List each removal with its source and covering section. Retain narrower exceptions and extra requirements.
- Repository-specific: keep the rule in its repository-owned file below the pointer, preserving wording and scope. Move handwritten rules out of `AGENTICOOL.md` before sync, since sync replaces that entire file. Root rules can move to root `AGENTS.md`; nested and local rules must remain in files with the same applicability and privacy.
- Conflict: list both rules, their source paths, scopes, and the consequence of each choice. Ask the person which rule wins for each conflict before writing any migration edits. Wait for explicit answers; silence is not consent. Never silently choose precedence or delete a repository-specific rule. Record the selected precedence explicitly below the pointer for either choice. If they select a shared rule over a local rule, retain the local requirement and the explicit decision in a repository-owned explanation below the pointer so no repository-specific rule is lost. If the decision cannot be expressed without changing the shared package, stop and report the required upstream change.

Uncertain coverage counts as repository-specific until resolved. Old marked blocks can contain handwritten additions, so compare their contents rule by rule before removing their markers. Account for existing files that `sync` owns beyond instruction files, including templates, workflows, and triage docs: inspect the prospective `renderSync` outputs and preserve repository-specific content in suitable repository-owned files before overwriting it. Ask about any conflicting behavior first. Apply the same ownership check to generated agent and skill paths; do not overwrite a file the generator does not own.

## Write and verify

After all conflict answers arrive, apply the inventory's plan:

1. Create `.agents/policy.json` only if missing, with `{"binding":{"features":{}}}`. Preserve existing settings in tool configuration, instruction arrays, policy, and repository files.
2. Keep repository-specific Markdown instructions below a pointer to the root `AGENTICOOL.md`. Root `CLAUDE.md` uses `@AGENTICOOL.md`; root `AGENTS.md` uses `Read and follow [AGENTICOOL.md](AGENTICOOL.md).`. For nested and local Markdown instruction files, use the equivalent import or link with the relative path from that file to the root document. Do not move nested rules to root or broaden their scope.
3. Keep all existing OpenCode `instructions` entries and other settings. Add the root `AGENTICOOL.md` entry to root `opencode.json`; for nested OpenCode configurations add the equivalent relative path. Preserve referenced instruction files and their repository-specific rules. For other discovered instruction formats, use the tool's supported reference mechanism without changing rule scope; stop and ask if it is unknown.
4. Run `npx agenticool-agents generate`, then `npx agenticool-agents sync` from the root. Sync creates missing root `CLAUDE.md`, `AGENTS.md`, and `opencode.json`, and writes fresh `AGENTICOOL.md`. It only manages root pointers; the agent adds and verifies the nested and local pointers.
5. Compare every original rule against the resulting files and the inventory. Every repository-specific rule must still be present, every instruction file must load the shared document, and every removed passage must have a covering rule recorded. Inspect the full diff, including old markers, unrelated settings, and files outside the instruction inventory. Keep private instructions untracked.
6. Run `npx agenticool-agents check` and the repository's required checks. Fix stale output through the source, policy, generate, or sync; never patch generated files by hand. Do not open a PR claiming success if preservation or checks fail.

## Open the pull request

Load `ac-plain-language` before writing the PR. Follow the repository's delivery and independent review requirements, including the exact-SHA pre-PR gate when its leaf delivery procedure applies. Commit and push the migration branch, then open a ready-for-review PR. Use `Closes #<issue>` when delivering an issue and include its parent when applicable.

The body must list what moved (source -> destination), what stayed (path and retained rules), and every covered removal (source passage and the generated section that covers it). Include each conflict and the person's explicit decision, the preservation audit, and check results. For private files, list only paths and counts, keeping rule text and decisions that disclose it out of the PR. Report the PR URL and any remaining blocker. Never merge, deploy, or change workstation or repository settings.
