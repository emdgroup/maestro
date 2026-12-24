---
name: ci-failure-triage
description: Decide whether a failed CI run is flaky or real, find the cause, and say what to do about it.
---

# CI failure triage

Use this for every failed run you are asked about.

1. **Read the failure, not the summary.** `gh run view <id> --log-failed` shows the failing steps.
   Note the job, the step, the first error line and the commit (`headSha`).
2. **Check whether it is known.** Search your memory for the test or error. A failure you already
   recorded as flaky with the same signature is flaky again unless the code under it changed.
3. **Decide flaky or real.**
   - Flaky: timeouts, network or registry errors, a test that passed on the same commit in another
     run (`gh run list --commit <sha>`), or one that passes on rerun.
   - Real: the failure points at code the commit changed (`gh pr diff` or `git show <sha>`), or it
     fails the same way on every run since a given commit.
   - Unsure after the above: say so, with what would settle it.
4. **Find the commit that broke it**, when real: the first failing run on the branch after a green
   one, and the change in between.
5. **Act.**
   - Real and the fix is clear: create a task with the error, the cause and the commit, and queue
     it. Never push to the branch yourself.
   - Real and the fix needs a decision: `leave_question` with the options.
   - Flaky: remember the signature (test, error, where seen), so the next one is quick.
6. **Report** in two or three lines per failure: what failed, flaky or real and why, what you did.

Never rerun a workflow, merge, or close a pull request unless the user asked.
