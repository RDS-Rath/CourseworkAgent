# Feature list

Preview 3 ships the tested local coursework workflow. Milestone 5 remains partial. The integration notes below the milestone table record earlier checkpoints.

[Roadmap](ROADMAP.md) gives the acceptance tests. [Design](DESIGN.md) describes how the parts fit together.

**In progress** means implementation or integration is underway. **Next** means the first change to implement. **Planned** means accepted scope without desktop verification. **Optional** means a capability can be absent without blocking local work. Mark an item **Verified** only with a linked change and a recorded desktop check. Split rows as individual features ship.

| ID | Desktop behaviour | Status |
| --- | --- | --- |
| D1.1 | Launch Windows app offline, purple Home, visible New project, no seeded work | Verified |
| D1.2 | Collapsible project tree, AI Chat, Notes, Sources and Work, sidebar thread switching, logo returns Home | Verified |
| D1.3 | Chat-first layout, centre editor, right chat, draggable and keyboard-accessible dividers, collapsible panels | Verified |
| D1.4 | System, light and dark themes, custom accent, reading size and reset | Verified |
| D1.5 | Project settings, optional deadline, Trash, restore and confirmed permanent deletion | Verified |
| D2.1 | Save to SQLite, reopen projects and drafts, remember the layout and theme | Verified |
| D2.2 | Unreadable snapshot recovery and stale writer protection | Verified |
| D2.2b | Interrupted writes and schema migration | Planned |
| D2.3 | Original source snapshots and file versions | Planned |
| D3 | Import HTML, text and Markdown, read the formatted document and search it | Verified |
| D4.1 | Local AI chat, course context and separate private notes | Verified |
| D4 | Hybrid retrieval, source coverage, dynamic plans, guided or autonomous operation, expandable agent activity | Planned |
| D4 | Adapt to the discipline, deliverable and team requirements, ask only relevant questions | Planned |
| D5 | User-selected CLI or model adapters, MCP tool discovery, consent, cancellation and isolated execution | Planned |
| D5 | Authorised remote compute, notebook or cluster adapters and portable fallback | Optional |
| D6 | Editable outputs, version history, review changes, evidence-backed checks, formative feedback and export | Planned |
| D7 | Cloud sync, collaboration and background execution after disconnect | Optional |
| D7 | Reproducible infrastructure benchmarks and operational telemetry | Optional |

## End-to-end coursework milestones

The checks below track the complete student workflow. Individual desktop features can ship before their milestone passes.

| Order | Milestone | Status and remaining acceptance check |
| --- | --- | --- |
| 1 | Understand the brief and rubric | Verified on a guide-only research project and a weighted coding brief. Open passages for deliverables, marking criteria, constraints and deadlines. Needs checking flags absent categories, missing percentage weights, multiple submission dates and differing weights for the same label. |
| 2 | Guide the first decision and build a plan | Verified for fixed and open topics. Request a draft directly, or explore three suggested topics and supply a custom choice. Revise in chat and approve a copy in Work. |
| 3 | Read more coursework formats | Verified on Windows with [eight sample files](examples/milestone-3). Imported a native PDF, a scan, a mixed PDF, two Word documents, XLSX, CSV and TSV together. Checked page numbers, nested Word citations, tables and the saved submission time. |
| 4 | Improve retrieval and source history | Verified. Search full imported text and show skipped sources per reply. Reimporting a changed filename creates a numbered copy. A saved citation still opened its original passage after a same-name reimport in the Windows test. |
| 5 | Provider connections and project MCP tools | Partial. Local source search, passage lookup, citation reopening and per-project tunnel settings are implemented. Remaining acceptance checks are live OpenAI and Anthropic replies and a complete ChatGPT web connector search, read and citation round trip. |
| 6 | Coordinate agents | Verified in the packaged Windows app with local Magnitude. The planner asks in chat, two specialists draft concurrently and the reviewer checks their work. Restart restored a pending question and a paused stage. Applying one proposal blocked the other from overwriting it. [Run walkthrough](HANDOFF.md#milestone-6-agent-coordination) |
| 7 | Run software and verify results | Verified in the Windows app. Discovered PowerShell, approved a real CSV audit, inspected counts and checked a malformed row against the error record and line. [Try both inputs](examples/table-audit) |
| 8 | Create and revise deliverables | Verified for Word, PowerPoint, Python and Jupyter exports in the Windows app. Preview a new file or compare a revision, accept it into Work, then restore a saved version after reopening the project. [Try the studio handover](examples/studio-handover) |
| 9 | Review against the rubric and export | Complete for supported SVG drawings, text, Office evidence and explicit scoring rules or text bands. Verified a missing plan, a wrong shell dimension, automatic local regrading after edits and a complete ZIP with original files and cited marks. |

## Current checklist

- [x] Start on Home, drop files into a project and reconnect to a linked local folder after restarting.

- [x] Group matching brief passages and open their source. Offer topic exploration or plan drafting. Checked with fixed coding and open research briefs in [PR #35](https://github.com/RDS-Rath/CourseworkAgent/pull/35).

- [x] Publish the Windows build and verify its checksum.
- [x] Reopen two projects with matching filenames and separate drafts.
- [x] Confirm recovery and permanent deletion with sample data.
- [x] Start with coursework files, review suggested details and check conflicting deadlines before creation.
- [x] Import files after creating a project and reopen them after restart.
- [x] Move existing threads to Notes and give AI chat a separate entry.
- [x] Test a real reply with a sample brief and follow its citation back to the file.

## Windows checks on main

- [Portable storage #30](https://github.com/RDS-Rath/CourseworkAgent/pull/30) keeps new workspaces under a local folder. Existing Preview 1 data can still be opened.
- [Import #26](https://github.com/RDS-Rath/CourseworkAgent/pull/26) accepted an HTML guide and Markdown rubric, flagged a PDF, removed active scripts from the reader and reopened the files after restart.
- [Local models #31](https://github.com/RDS-Rath/CourseworkAgent/pull/31) and [workspace #32](https://github.com/RDS-Rath/CourseworkAgent/pull/32) passed the frontend build and 27 Rust tests. Qwen3.5 2B via Magnitude identified a recording due on 14 March. I switched projects, checked the unavailable Ollama guidance, reopened an unsent draft and followed a saved source link. The highlight cleared after three seconds.

## Windows preview checks

[Desktop preview PR #24](https://github.com/RDS-Rath/CourseworkAgent/pull/24) introduced the first desktop shell. The MSVC release ran in WebView2 using bundled assets. The checks used temporary synthetic data.

- [D1.1](https://github.com/RDS-Rath/CourseworkAgent/commit/a56c76e83f94be96cc36c1fb4f123f41bbe3dfc3) opened on an empty Home screen, rejected a missing title, created a project and reopened it in the same session.
- [D1.2](https://github.com/RDS-Rath/CourseworkAgent/commit/f00ee42b17e6a27f4972124f75c0774333d6fd39) kept drafts separate across two chats and retained them after hiding the explorer and returning Home. Threads hold local notes only.
- [D1.3](https://github.com/RDS-Rath/CourseworkAgent/commit/da7420b8f9d314941f4d6a5c3917e2d7e31f9ec0) retained edits across chat switches and after closing and reopening the document. Both dividers responded to drag and arrow keys. Inspected the workspace at 1180 × 760 and 880 × 600.

- [D1.4](https://github.com/RDS-Rath/CourseworkAgent/commit/60a2e42) switched to Dark, applied a custom purple and changed the reading size in the Windows editor.
- [D1.5](https://github.com/RDS-Rath/CourseworkAgent/commit/22e854cff426cc6e9f986741b2a69cc77d58db0a) renamed a project, checked the deadline from Home, restored a deleted project, document and conversation, and verified the unsent draft. I cancelled permanent deletion once before confirming it.

- [D2.1 and D2.2](https://github.com/RDS-Rath/CourseworkAgent/pull/27) passed the two-project restart check, including separate notes, the last keystroke, appearance, both divider positions and Trash. I tested a stale save, recovered a damaged test snapshot and checked that permanent deletion cleared the previous copy.

All 15 [native storage tests](https://github.com/RDS-Rath/CourseworkAgent/pull/25) passed. I downloaded [Preview 1](https://github.com/RDS-Rath/CourseworkAgent/releases/tag/v0.1.0-preview.1) without signing in and verified the SHA-256 checksum.

## Existing work to evaluate for reuse

The [browser prototype](https://github.com/RDS-Rath/CourseworkAgent/tree/079d50ec2f98678a13118a5087791642f736f304) contains a chat workspace, a separate cloud upload flow, original HTML source navigation, brief parsing, retrieval, provider adapters and formative review code. Inspect and test each component before reuse. Browser behaviour does not establish desktop support.

The interactive mockup established the visual direction, including purple actions, resizable panels and sidebar chat selection. Its example assignments, sample replies and simulated actions stay out of production.

## CLI agent connections

The desktop assistant can prepare a read-only snapshot for Codex or Claude Code. Search and passage lookup return versioned citations. Paste a citation into the assistant to reopen its source. The protocol tests use a synthetic brief. End-to-end checks with signed-in clients are pending.

The composer has one agent dropdown. Magnitude and Ollama use local chat. Codex and Claude Code open provider-specific setup on demand. Verified all four choices and Escape dismissal in the Windows desktop build.

The desktop checks the native CLI sign-in status when its menu entry opens. Sign-in uses the provider CLI. Students can launch a project session without copying a command. Verified existing Codex sign-in and the suggested deliverables prompt using a synthetic roof-garden brief and local Magnitude.

Short briefs are included in full within the desktop context budget. Longer inputs combine ranked passages with versioned requirement offsets cached locally. Verified cache reuse and source replacement. Confirmed packaged Codex discovery with a restricted PATH, and the official browser login endpoint and localhost callback startup.

Pantheon full-window settings has model providers and web connection sections. OpenAI and Anthropic keys are held in native memory for the current session. The Windows preview verified key set, clear and missing-key rejection. Live paid model calls and an installed ChatGPT tunnel call are pending.

Milestone 5 acceptance remains open until both live providers and a configured official web connector complete a synthetic question and source citation. Added provider error messages, session-key removal, model filtering, request validation and successful response parsing tests. Web connections prepares project snapshots and verifies returned citation versions. Native suite passed 29 tests.

| Milestone 5 preview | Status |
| --- | --- |
| Connect and disconnect a project's read-only source snapshot from Web connections using a masked runtime key | Implemented in the local Windows preview |
| Retrieve the roof garden brief through search_sources and read_passage | Checked locally |
| Run the same search from ChatGPT through the official tunnel | Awaiting live verification |
| Remember and forget a tunnel key per project and tunnel ID, with opt-in reconnect on opening the project | Verified in the Windows studio walkthrough with a local test tunnel |
| Save an OpenAI or Claude key and connect in one action, then restore the provider and model after restart | Windows build, credential storage and model selection tests passed. Live provider reply pending |
