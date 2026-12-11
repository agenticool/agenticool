# GitHub operations

Every call here is REST through `gh api`. `gh issue` and `gh api graphql` spend the GraphQL limit, so none of them appear here. When `gh api` needs an option you are unsure of, check `gh api --help`.

Create: write the body to a scratch file outside the repository (real newlines; protects backticks and `$`), then:
`gh api repos/agenticool/agenticool/issues -f title='T' -F body=@/abs/body.md -f 'labels[]=L' [-f type='NativeType'] [-f 'assignees[]=LOGIN'] [-F milestone=NUMBER] --jq '"\(.number) \(.id) \(.html_url)"'`
Repeat `-f 'labels[]=...'` once per label. Add `type` only for a discovered native type. Record the number, the numeric `id`, and the URL from the response. GitHub silently drops labels, type, assignees, and milestone it will not set, so the read-back confirms them. Do not rely on templates to fill forms or metadata.

Relationships use the numeric `id` of the other issue, from the create response or `gh api repos/agenticool/agenticool/issues/N --jq .id`. Never use a displayed number or a `node_id` in its place.

- Parent link: `gh api repos/agenticool/agenticool/issues/PARENT/sub_issues -F sub_issue_id=CHILD_ID`, where PARENT is the parent's number.
- Blocked-by edge: `gh api repos/agenticool/agenticool/issues/BLOCKED/dependencies/blocked_by -F issue_id=BLOCKER_ID`, where BLOCKED is the number of the issue that waits. The blocker's `id` goes in the body; do not reverse the direction.

Independence record: after the children exist, read the container's current body with `gh api repos/agenticool/agenticool/issues/N --jq .body`, where N is the container's number. Write that whole body, with the section appended, to a scratch file, then update it with `gh api -X PATCH repos/agenticool/agenticool/issues/N -F body=@/abs/body.md`.

Read back with REST:

- `gh api repos/agenticool/agenticool/issues/N` for the title, body, labels, type, assignees, and milestone.
- `gh api repos/agenticool/agenticool/issues/N/sub_issues --paginate`, `gh api repos/agenticool/agenticool/issues/N/parent` (404 when the issue has no parent), `gh api repos/agenticool/agenticool/issues/N/dependencies/blocked_by --paginate`, and `gh api repos/agenticool/agenticool/issues/N/dependencies/blocking --paginate` to confirm direction.
