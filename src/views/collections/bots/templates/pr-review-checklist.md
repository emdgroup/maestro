---
name: pr-review-checklist
description: Review a pull request against a fixed checklist and report findings by severity.
---

# Pull request review checklist

1. **Read the intent first**: the title, the description and the linked issue. Review against what
   it claims to do.
2. **Read the whole diff** (`gh pr diff <n>`), then the files around the changed lines where the
   change depends on them.
3. **Check, in order:**
   - Correctness: does it do what it claims, including empty, error and boundary cases?
   - Breakage: callers of changed functions, changed signatures, migrations, config.
   - Security: input from outside validated, no secrets in code or logs, no new injection paths.
   - Tests: the change is covered, and the tests would fail without it.
   - Scope: nothing unrelated slipped in.
   - Readability: names, dead code, comments that no longer match.
   - CI: `gh pr checks <n>`; a failing check is a finding.
4. **Report** findings as `file:line`, severity (blocking, should fix, nit) and a one-line reason,
   blocking first. Say plainly when there is nothing blocking.
5. Do not approve, request changes, comment on the forge or merge unless the user asked. Remember
   the project conventions the user confirms, so later reviews apply them.
