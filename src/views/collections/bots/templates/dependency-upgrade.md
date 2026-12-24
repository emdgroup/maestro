---
name: dependency-upgrade
description: Find outdated dependencies, judge which bumps are safe, and queue one task per safe bump.
---

# Dependency upgrade

1. **List what is outdated** with the project's own tools: `npm outdated` or `bun outdated`,
   `cargo outdated` if installed (else compare `Cargo.toml` with `cargo search`), `pip list
   --outdated`, `go list -u -m all`. Skip ecosystems the project does not use.
2. **Judge each bump.**
   - Safe: patch or minor within the same major, no deprecation notes affecting this project, and
     the package is not on the user's hold list in your memory.
   - Needs care: a major bump, a package with a history of breaking minors, or one central to the
     build. Read its changelog for what breaks.
   - Security fixes (`npm audit`, `cargo audit`) come first, whatever their size.
3. **Queue one task per safe bump**, or one per group that must move together, with `create_task`:
   the package, from and to versions, the changelog link and what to test. Do not edit manifests or
   lockfiles here.
4. **Ask** with `leave_question` about each bump that needs care, with what breaks and the options.
5. **Report** a short table: package, from, to, safe or not, what you did.

Remember packages the user pins or declines, and do not propose them again.
