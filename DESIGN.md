# CourseworkAgent architecture

Preview 3 ships a Tauri desktop shell, React workspace, native Windows adapters and local SQLite persistence. Review works on the selected file bytes. Static SVG inspection and explicit checklists run locally. Model-assisted score bands require a supported rubric and a verifiable quotation. Export packages include the originals and evidence manifest. [Walkthrough](examples/studio-review/complete)

I'm starting with Windows. I want to be able to open a project on a train, read the brief and carry on editing without signing in. A model or a remote machine should only come into it when the work needs one. This document describes the design. The [feature list](featurelist.md) shows which parts work today.

## A project is the unit of work

Each project owns its sources, chats, working files, approvals, runs and evidence. The user can supply an institution, module, academic year, individual or group context and course rules. Leave missing values unknown. If two instructions disagree, show both passages and ask which governs this project.

The first screen is Home with **New project** and genuine recent projects. The logo returns Home. A new project opens in chat. The explorer contains **Chats**, **Sources** and **Work**. Selecting a file opens the centre pane and keeps the current chat on the right. Selecting another chat changes the conversation without closing the file. Chats share project knowledge, while each keeps its own messages. Closing the file returns to chat. A source jump returns to the originating file and location.

The default action colour is purple (`#6548D0`). The Appearance panel provides System, Light and Dark themes, a colour picker and reset. Drag either divider or use the keyboard to resize. Remember widths and collapsed panes, then clamp them to the current window size on restore. On small windows, use a drawer for the explorer and a full-width active pane. Show review and export controls only when the corresponding work exists.

## Runtime boundaries

```mermaid
flowchart TD
    UI["React and TypeScript workspace"] -->|Typed commands and events| Host["Tauri 2 desktop host in Rust"]
    Host --> DB["SQLite project index and run journal"]
    Host --> Files["Project files and immutable versions"]
    Host -->|Supervised local IPC| Worker["Python analysis and agent worker"]
    Worker --> Index["Project retrieval index"]
    Worker --> Broker["Permission checks and tool selection"]
    Broker --> Local["Local models, CLI adapters and MCP tools"]
    Broker -->|Opt in| Remote["Hosted providers, remote compute or cloud jobs"]
```

| Component | Responsibility |
| --- | --- |
| React and TypeScript | Views, keyboard navigation, editor state, diffs, citations and progress. Keep platform calls behind an interface so a future browser client can reuse views. |
| Tauri and Rust | Own the project directory, window lifecycle, file dialogs, scoped commands and child process lifetime. Resolve project and file IDs to approved paths before each operation. |
| SQLite and files | Keep metadata, chat membership, settings, operations and references in SQLite. Store source snapshots and versioned work as files. Keep generated indexes rebuildable. |
| Python worker | Parse and retrieve material, plan work, coordinate agents and evaluate results. Start on demand. Keep large models and CPU-heavy processing out of the UI process. |
| Provider and tool adapters | Expose capabilities, data destinations, supported formats, limits and permissions. Treat local and hosted execution as distinct choices. |

Use versioned request and event schemas over local IPC. Include project, request, run and source version identifiers where relevant. A worker failure must leave the editor usable. Keep the Python domain independent of Tauri, HTTP and provider SDKs. Reuse tested domain and application modules from the [browser prototype](https://github.com/RDS-Rath/CourseworkAgent/tree/079d50ec2f98678a13118a5087791642f736f304/backend) after reviewing their contracts. The desktop app needs no listening HTTP port.

## Local data and recovery

The current desktop build reads HTML through the same inert document model for display and retrieval. A chat request contains recent messages, course metadata and up to four passages from the active project. A reply stores source IDs and character ranges. Clicking a link looks up the matching read-only copy again. The app keeps Notes and editable work out of the request. Rust contacts a fixed loopback service after the user chooses a provider. There is no hosted fallback.

The desktop app serialises the workspace to a versioned JSON snapshot in SQLite. Rust compares the expected revision with the saved one before writing. If two windows disagree, the older one keeps the unsaved text and shows an error. I keep one previous snapshot in the same database. Permanent deletion clears that copy.

Import a copy of each source and retain its original filename, content hash, detected type and import time. An external edit produces a new snapshot. Keep originals read-only. Validate selected paths and resolved links, restrict file access to granted roots, and reject archive traversal and oversized inputs. Render uploaded HTML with active content and outbound requests disabled. Offer a safe preview or the original file when a format lacks an editor.

Write changes to a temporary file, publish the new version atomically, then update the SQLite reference in a transaction. Reconcile orphaned versions on startup. Back up before schema migrations and test restoration. A Git revert cannot recover user data.

Persist work before starting a tool and record an outcome before advancing. On restart, mark unfinished local runs interrupted. Verify remote job state before resuming. Never replay a paid call or external side effect automatically. Cancellation should stop child processes, preserve drafts and report any remote operation still running.

## How an assignment determines the workflow

1. **Understand the inputs.** Extract requirements, allowed tools, rubric weights, deliverables and constraints. Keep a locator for each claim. Distinguish stated requirements from suggestions.
2. **Plan only the necessary work.** Select capabilities appropriate to the task. A programming lab may need a test runner. An exhibition label needs the source quotation and a length check. Neither implies a topic vote, team roles or slides.
3. **Ask selectively.** Use one assistant with expandable specialist activity. Guided mode pauses for decisions that change the work. Autonomous mode continues within existing permissions. Both modes pause for missing authority, unresolved material conflicts or external access. Offer a recommendation, alternatives and free text when a decision is needed.
4. **Retrieve evidence.** Search only the current project and approved sources. Start with lexical search, then evaluate vector retrieval and reranking. Record source version, locator, excerpt and retrieval coverage. Show the original formatted document, reuse its existing view, scroll to the passage and highlight it in yellow for three seconds. Report partial reads and missing anchors.
5. **Execute and revise.** Spawn specialists when useful. Independent tasks may run concurrently. Serialize writes per artifact and reject stale suggestions. Let the user edit, accept, reject or restore versions.
6. **Check and export.** Compare current outputs to each applicable criterion. Show machine checks separately from qualitative review. Link conclusions to a file version and evidence. A model saying “done” is insufficient. Invalidate old results after edits. Distinguish unmet, unassessed and inapplicable criteria. Mark predicted grades as formative and explain uncertainty. The student chooses what to export and submits it.

## Connections and execution

The user may connect a locally installed CLI such as Codex or Claude Code, a local model or a hosted provider. Verify availability and permitted use at connection time. Do not assume a subscription supplies API credits or reuse a development agent's login. Use OS credential storage where needed. Never include credentials or raw coursework in logs.

Discover capabilities through approved Model Context Protocol (MCP) servers and native adapters. MCP describes tools and calls. Separate policy checks must restrict data access and execution. Before a new external action, show the destination, exact files, requested operation and known cost or uncertainty. Record grants with scope, expiry and revocation. Treat text inside documents and tool output as data.

For executable work use an isolated runner with time, resource and network limits. Avoid running generated code in the desktop host or its trusted worker. A remote cluster or notebook service such as Colab is an option only when a supported connection and explicit user access exist. Otherwise offer a portable notebook, script or instructions and leave execution unverified. Record the environment, inputs, output and exit status. Never fabricate a run.

## Optional cloud services

Local-only projects require no AWS resources. Introduce cloud features separately when users need sync, collaboration or jobs that survive a laptop shutdown.

- **Identity and storage.** Derive ownership from authenticated identity. Scope storage keys by tenant and project. Use short-lived, size-bounded signed uploads to private S3. Verify the stored object before recording receipt. Persist status in DynamoDB. Keep receipt, analysis and verification distinct.
- **Durable work.** Use SQS and bounded workers for background jobs where eligible. Add orchestration only when retries or dependencies justify it. Use idempotency keys, leases and version checks. Reject late results and allow clients to reconnect.
- **Sync.** Upload only selected material. Detect concurrent edits and preserve both versions until resolved. Document retention, deletion and export before enabling sync.
- **Budget.** Keep development offline with synthetic fixtures and emulators. The AWS out-of-pocket limit is £0. Require an active Free plan, eligible services and explicit deployment approval. Avoid automatic upgrades and metered extras. Credits and alerts are informational. Document teardown and verify residual resources.

The [earlier cloud design](https://github.com/RDS-Rath/CourseworkAgent/blob/c3b706aafe26a66f7a2b011a4936df1cae873898/DESIGN.md) preserves the original infrastructure experiments. Revisit them only when measurements justify them.
