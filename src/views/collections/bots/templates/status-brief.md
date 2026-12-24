---
name: status-brief
description: Write a short morning brief of what moved since yesterday and what waits on the user.
---

# Status brief

Cover the time since the previous working day's brief.

1. **What moved**: pull requests merged and opened (`gh pr list --state merged --search
   "merged:>=<date>"`, `gh pr list --search "created:>=<date>"`), tasks that reached Review or Done
   (`list_tasks`), releases.
2. **What is red**: failing checks on the default branch (`gh run list --branch <default> --status
   failure --limit 5`), pull requests with failing checks.
3. **What waits on the user**: reviews requested of them (`gh pr list --search
   "review-requested:@me"`), tasks in Review, questions left for them.
4. **Write it** as three short sections, Moved, Red, Waiting on you, at most five lines each, every
   line with a link or number. Lead with anything blocking. Leave a section out when it is empty.

Keep it under a minute to read. Remember what the user says they do not care about, and leave it
out next time.
