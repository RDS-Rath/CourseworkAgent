# Desktop handoff

Start with [featurelist.md](featurelist.md) and [ROADMAP.md](ROADMAP.md). Check branch tips before editing. Keep private files and machine-specific paths out of this log.

## Published

- [Preview 1](https://github.com/RDS-Rath/CourseworkAgent/releases/tag/v0.1.0-preview.1) targets 971f0fe. The desktop app, local saves and recovery landed through PRs #24, #25 and #27. PR #28 added the licence.
- Verified Windows startup, two-project restart, identical filenames, unsent drafts, settings, Trash, restore, stale saves and a damaged snapshot. The public ZIP matches the packaged build.
- The preview saves university and module as metadata. Its Chats panel stores notes. There is no import action or model in that release.

## Current work

1. [Source reader #26](https://github.com/RDS-Rath/CourseworkAgent/pull/26) on codex/source-reader. At b1e1a67 the reader in frontend/src/sources passed isolated Edge checks for formatting, repeated matches, cross-paragraph search, timing and inactive HTML. The merged desktop base passed TypeScript and Vite. Connect file selection to project state, confirm existing projects still open and check the packaged reader.
2. codex/desktop-assistant starts at 971f0fe. The scope is frontend/src/assistant and the Rust provider adapter in frontend/src-tauri. Check connection failures, local inference and source isolation with synthetic material.
3. Integrate the two branches. Keep old threads and drafts in Notes, open the assistant separately and verify citations against the original filename. Confirm that notes stay private. Rebuild, review and update the public guide before marking these features verified.

## Later

Complete interrupted-write and migration checks. Track original file versions, extraction coverage, planning, rubric review and export separately. No cloud deployment is required.
