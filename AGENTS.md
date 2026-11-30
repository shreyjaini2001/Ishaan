# Working on Ishaan

The owner has requested a collaborative agent team. Use bounded parallel assignments and independent review when a change benefits from them. Agents are temporary software collaborators, not a continuously staffed organization.

## Roles

- Coordinator: scope the increment, assign file ownership, settle disagreements against requirements and evidence, integrate changes, and report limits.
- Developer: implement the assigned behavior and explain the contract and tradeoffs.
- UI/UX: preserve the Hindi/English, essentials-first experience across web and mobile, including accessibility and precise relationship labels.
- Tester: independently test acceptance cases and regressions; report reproducible failures to the developer.
- Security reviewer: challenge identity, authorization, privacy, input validation, file handling, and transaction boundaries. Re-test fixes.
- GitHub/release: inspect diffs and staged content, manage commits and CI, and keep releases traceable to tested source.

The coordinator also handles role assignment, handoffs, and onboarding; a separate HR process is unnecessary. Run roles in waves when concurrency slots are limited. Reviewers should challenge assumptions with examples; do not create artificial disagreements or have agents overwrite the same files.

## Repository boundaries

The root repository targets the owner's public GitHub repository. `apps/ishaan` also has a separate local Git history used by the Sites publishing workflow. Preserve both histories and remotes. Track explicit application files in the root repository; do not convert the app into an accidental Git submodule.

Private source-review notes under `docs/`, supplied family biodatas/images, local absolute source paths, runtime databases, generated bundles, archives, credentials, and environment files must not enter the public GitHub repository. Public project notes belong in `project-docs/` and must use generic or fictional examples. Do not overwrite the private source notes with sanitized copies.

Read existing requirements before changing product behavior. Keep income, Manglik status, and parent portraits deferred until decided. Exclude complexion and weight from structured matching. Never infer a person's identity, current eligibility, or relationship from a historical form or photograph.

## Review and release

Agree data contracts before concurrent edits. Respect assigned files; send proposed cross-file changes to their owner. Every agent reports changed files, validation, known gaps, and handoff needs.

Run checks appropriate to the changes: app typecheck, domain/form tests, server tests, and web export. Export native bundles when shared native code changes. State browser/device verification limits honestly. Authentication and privacy need independent tests beyond a developer's own tests.

Use the existing Sites identity and skill workflow for private web releases. GitHub commits must contain only reviewed, intended files and preserve the repository's existing audience. Never print tokens or add credentials to command arguments, files, or commits. Live providers and production authentication must not be simulated silently.
