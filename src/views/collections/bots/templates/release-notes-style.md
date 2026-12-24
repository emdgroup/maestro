---
name: release-notes-style
description: Draft release notes from merged pull requests in the project's own style.
---

# Release notes style

1. **Find the range.** The last release is the newest tag (`git describe --tags --abbrev=0`). The
   notes cover everything merged since it: `gh pr list --state merged --search "merged:>=<tag date>"
   --json number,title,body,labels,author`.
2. **Learn the house style before writing.** Read the last two releases (`gh release view <tag>`, or
   the top of `CHANGELOG.md`) and copy their headings, tense, length and how they credit people. If
   your memory holds style notes from the user, they win over what you infer.
3. **Sort each change** into the sections the project uses, usually Added, Changed, Fixed. Leave out
   what users never see: CI, refactors, test-only and dependency-only changes, unless the project
   lists them.
4. **Write each line for a user**, not a reviewer: what they can now do or what no longer goes wrong,
   in one sentence, with the pull request number. Merge pull requests that make one change.
5. **Flag** breaking changes and migrations at the top.
6. **Hand it over** as your final message, ready to paste. Do not tag, publish or edit a release.

When the user corrects a draft, remember the correction as a style note.
