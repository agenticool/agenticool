## Delivery binding

Issue tracker: GitHub Issues. This marker turns on the GitHub issue flows (`implement #N`, GitHub issue filing), which run through the skills and agents in Repository agent workflows.

Repo `{{repository}}`, trunk `main`.

- PR titles use Conventional Commits with a component scope, e.g. `fix(<component>): ...`. Body: `Closes #N`, plus `Parent issue or epic: #P` when one exists.
- Claim an issue by assigning it to the authenticated account and posting the claim comment, as [leaf delivery](.agents/skills/ac-implement/references/delivery.md#claim) describes.
- Every request needs an issue before work starts. Search for an existing one first; if none exists, file it with `ac-create-github-issue` (`$ac-create-github-issue` in Codex), then claim it and do the work.
- Issue titles follow `{{docs.triage}}`. For issue filing, follow `.agents/issue-creation.md`.
