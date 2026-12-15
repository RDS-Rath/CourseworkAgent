# Desktop delivery roadmap

Continue with **D1.4**. [D1.1 through D1.3](https://github.com/RDS-Rath/CourseworkAgent/pull/24) passed the initial Windows preview checks. The browser work is on [feature/ide-chat at 079d50e](https://github.com/RDS-Rath/CourseworkAgent/tree/079d50ec2f98678a13118a5087791642f736f304). Treat it as a source of reusable components and tests. The milestones below describe acceptance criteria. Track their status in [featurelist.md](featurelist.md) and follow the [architecture](DESIGN.md).

## D1 · Launch a local desktop workspace

Deliver these changes separately so each can be reviewed and reverted.

1. **Windows shell.** Bootstrap Tauri 2 around a React and TypeScript interface. Start on an empty purple Home screen with New project. Document development, build and launch steps in the README. Verify the packaged app opens offline without AWS credentials, a model or a Python installation.
2. **Project navigation.** Create an in-memory project, open a chat and add a second conversation. Switch only through Chats in the collapsible sidebar. Keep Sources and Work under the project. Verify that the logo goes Home and project navigation returns to the correct workspace.
3. **Workspace layout.** Create a scratch document, open it in the centre and keep chat on the right. Verify that switching chats preserves the document and closing it expands chat. Resize both dividers with mouse and keyboard. Test narrow windows, long filenames, text scaling and focus order.
4. **Appearance.** Start with purple actions. Offer System, Light and Dark modes, a custom action colour and reset. Verify readable contrast and that layout changes survive resizing.

**Exit check** — Record the Windows build, launch result and a walkthrough of the above with temporary data. Label session-only work clearly until D2. Keep sample projects, fabricated replies, static report tabs and live providers out of the default app.

## D2 · Persist local projects

Store project metadata, chats, settings and layout in SQLite. Save immutable source snapshots and versioned work on disk. Add reopen, rename, backup, recovery and explicit removal.

**Exit check** — Restart with two projects containing identically named files. Confirm the files, chats, widths and theme reopen correctly without mixing projects. Interrupt a save and recover the last complete version. Test migration and restore against a copy.

## D3 · Import and read actual instructions

Accept multiple files and optional university, course and module context. Start with text, Markdown and safe HTML. Add further readers through adapters and explain unsupported formats. Extract requirements, preserve source locators and build a local search index.

**Exit check** — A citation reuses the formatted source view, highlights the exact passage for three seconds and returns to the prior document. Test repeated text, altered versions, a missing locator and an offline HTML document with scripts disabled. Confirm another project's sources cannot appear.

## D4 · Ground the conversation in the project

Add a supervised Python worker, retrieval and one deterministic test provider. Compare keyword retrieval with hybrid search. Support dynamic planning, guided and autonomous modes, scoped specialist activity and individual or group work as instructed.

**Exit check** — Replay unrelated synthetic assignments, including a fixed programming task and an open-ended design task. Only the second needs a design decision. Ask one question at a time. Show which sources were used and which were skipped. Stop the worker and verify that the editor stays responsive.

## D5 · Connect tools and run work safely

Add one permission-scoped provider adapter, then approved MCP tools and an isolated executor. Discover available capabilities before proposing local or remote execution. Treat hosted models, CLI tools, notebooks and clusters as optional integrations.

**Exit check** — With test doubles, deny a transfer and verify zero calls. Approve one file and verify no others are sent. Cancel a run, reject stale output, test a timeout and show an honest fallback when no runtime is available. Live tests require separate consent.

## D6 · Review and package

Support direct edits, proposed changes, accept or reject, history, independent review against the actual criteria and export in the required formats. Keep final submission with the student.

**Exit check** — Edit a previously checked file and confirm the old evidence is invalidated. Restore a version, rerun checks and export. Reopen the package and verify filenames, contents, unresolved criteria and absence of private traces.

## D7 · Optional cloud and infrastructure work

Only start when a use case requires shared storage or durable remote execution. Keep D1–D6 usable locally. Follow the £0 budget, eligibility and approval rules in [AGENTS.md](AGENTS.md).

- Test authenticated, bounded uploads against emulators. Reject cross-tenant reads and writes. Reopen the assignment and confirm the verified receipt status survives restart.
- Demonstrate remote job recovery after disconnect, duplicate delivery and worker failure. Reject expired leases. Collect content-free traces, queue age, retries and latency.
- Version synthetic benchmarks with expected evidence, seeded errors and repeatable workload sizes. Compare Recall@5, ranking quality, latency and memory before adopting heavier infrastructure. Publish measured results with environment and revision.
- Before any approved cloud trial, document the infrastructure plan, service limits, cleanup and residual-resource check. Keep experimental GPU or cluster work outside the default deployment.
