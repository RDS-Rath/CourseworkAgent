# Desktop delivery roadmap

Milestone 5 is in preview on [PR #55](https://github.com/RDS-Rath/CourseworkAgent/pull/55). The next acceptance check is to connect ChatGPT to the synthetic studio project, search its brief, read the cited passage and open that citation in Pantheon. See the [build log](docs/build-log.md) for outstanding provider checks.

I can now close the app and pick up where I left off. I can also import a brief and ask a local model about it. Next I want to see which requirements the model found and which ones it missed. See the [feature list](featurelist.md) for what works and [handoff](HANDOFF.md) for the active branches.

## Coursework milestone 3

The Windows intake check is complete for the [library booking assignment](examples/milestone-3). Drop all eight files into New project. Check the deadline, read the OCR label on page 2 of the mixed PDF and click the accessibility requirement in the Word rubric. The expected passages are listed with the samples.

## Coursework milestone 6

Verified guided and autonomous coordination with local Magnitude on Windows. A pending planner question or finished stage survives restart. A student's answer goes through the normal chat composer. Each proposal is tied to the original Work text so accepting one preserves competing edits as separate proposals. [Checks and limitations](HANDOFF.md#milestone-6-agent-coordination)

## Coursework milestone 7

Verified the first approved external tool workflow with Windows PowerShell. [Success and failure evidence](HANDOFF.md#milestone-7-software-verification)

## D1 Â· Launch a local desktop workspace

Deliver these changes separately so each can be reviewed and reverted.

1. **Windows shell.** Bootstrap Tauri 2 around a React and TypeScript interface. Start on an empty purple Home screen with New project. Document development, build and launch steps in the README. Verify the packaged app opens offline without AWS credentials, a model or a Python installation.
2. **Project navigation.** Create an in-memory project, open a chat and add a second conversation. Switch only through Chats in the collapsible sidebar. Keep Sources and Work under the project. Verify that the logo goes Home and project navigation returns to the correct workspace.
3. **Workspace layout.** Create a scratch document, open it in the centre and keep chat on the right. Verify that switching chats preserves the document and closing it expands chat. Resize both dividers with mouse and keyboard. Test narrow windows, long filenames, text scaling and focus order.
4. **Appearance.** Start with purple actions. Offer System, Light and Dark modes, a custom action colour and reset. Verify readable contrast and that layout changes survive resizing.

5. **Project settings and Trash.** Edit the title, institution, module and deadline. Move projects, chats and documents to Trash. Restore them with their contents intact and confirm permanent deletion by name.

### How I test it

Record the Windows build, launch result and a walkthrough of the above with temporary data. Label session-only work clearly until D2. Keep sample projects, fabricated replies, static report tabs and live providers out of the default app.

## D2 Â· Persist local projects

1. **D2.1** Save the workspace in SQLite. Restore the last project, notes, drafts, documents, Trash, theme and panel sizes. Check the last edit reaches disk when the window closes.
2. **D2.2** Test recovery after an interrupted save, a damaged snapshot or a schema upgrade. Keep the previous good copy available.
3. **D2.3** Keep original sources and file versions on disk. Track which version each citation refers to.

### How I test it

Restart with two projects containing identically named files. Confirm the files, chats, widths and theme reopen correctly without mixing projects. Interrupt a save and recover the last complete version. Test migration and restore against a copy.

## D3 Â· Import and read actual instructions

Offer coursework upload first. Suggest editable project details and show deadline evidence. Keep manual entry available. After creation, open the first accepted file and keep Add sources available. Keep the same action in the sidebar. Explain that entering a university does not grant access to its course portal. Accept multiple files and optional university, course and module context. Start with text, Markdown and safe HTML. Add further readers through adapters and explain unsupported formats. Extract requirements, preserve source locators and build a local search index.

### How I test it

A citation reuses the formatted source view, highlights the exact passage for three seconds and returns to the prior document. Test repeated text, altered versions, a missing locator and an offline HTML document with scripts disabled. Confirm another project's sources cannot appear.

## D4 Â· Ground the conversation in the project

Keep private Notes separate from AI chat. Connect to a local model only when the user asks. Show the model, which passages were used and whether any files were skipped. Preserve earlier notes and drafts through upgrades. Check unavailable models, failed sends and project switches. Ask one useful question at a time.

Add a supervised Python worker, retrieval and one deterministic test provider. Compare keyword retrieval with hybrid search. Support dynamic planning, guided and autonomous modes, scoped specialist activity and individual or group work as instructed.

### How I test it

Replay unrelated synthetic assignments, including a fixed programming task and an open-ended design task. Only the second needs a design decision. Ask one question at a time. Show which sources were used and which were skipped. Stop the worker and verify that the editor stays responsive.

## D5 Â· Connect tools and run work safely

Add one permission-scoped provider adapter, then approved MCP tools and an isolated executor. Discover available capabilities before proposing local or remote execution. Treat hosted models, CLI tools, notebooks and clusters as optional integrations.

### How I test it

With test doubles, deny a transfer and verify zero calls. Approve one file and verify no others are sent. Cancel a run, reject stale output, test a timeout and show an honest fallback when no runtime is available. Live tests require separate consent.

## D6 Â· Review and package

Support direct edits, proposed changes, accept or reject, history, independent review against the actual criteria and export in the required formats. Keep final submission with the student.

### How I test it

Edit a previously checked file and confirm the old evidence is invalidated. Restore a version, rerun checks and export. Reopen the package and verify filenames, contents, unresolved criteria and absence of private traces.

## D7 Â· Optional cloud and infrastructure work

Only start when a use case requires shared storage or durable remote execution. Keep D1â€“D6 usable locally. Follow the Â£0 budget, eligibility and approval rules in [AGENTS.md](AGENTS.md).

- Test authenticated, bounded uploads against emulators. Reject cross-tenant reads and writes. Reopen the assignment and confirm the verified receipt status survives restart.
- Demonstrate remote job recovery after disconnect, duplicate delivery and worker failure. Reject expired leases. Collect content-free traces, queue age, retries and latency.
- Version synthetic benchmarks with expected evidence, seeded errors and repeatable workload sizes. Compare Recall@5, ranking quality, latency and memory before adopting heavier infrastructure. Publish measured results with environment and revision.
- Before any approved cloud trial, document the infrastructure plan, service limits, cleanup and residual-resource check. Keep experimental GPU or cluster work outside the default deployment.

Milestone 5 adds project-scoped source tools for CLI agents. Milestone 6 follows with planner delegation, guided and autonomous runs, pause, cancel, resume and conflict checks for concurrent work.

Milestone 9 starts with evidence from actual submission files and a ZIP that records outstanding requirements. Check the two studio deck revisions separately. The desktop studio demo now inspects SVG geometry and labels, scores explicit rules and exports a verified complete package. Unreadable or unsupported criteria can withhold a grade. [Run the demo](examples/studio-review/complete)
