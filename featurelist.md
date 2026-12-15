# Feature list

[Roadmap](ROADMAP.md) gives the acceptance tests. [Design](DESIGN.md) describes how the parts fit together.

**Next** means the first change to implement. **Planned** means accepted scope without desktop verification. **Optional** means a capability can be absent without blocking local work. Mark an item **Verified** only with a linked change and a recorded desktop check. Split rows as individual features ship.

| ID | Desktop behaviour | Status |
| --- | --- | --- |
| D1.1 | Launch Windows app offline, purple Home, visible New project, no seeded work | Verified |
| D1.2 | Collapsible project tree, Chats, Sources and Work, multiple conversations, sidebar-only chat switching, logo returns Home | Verified |
| D1.3 | Chat-first layout, centre editor, right chat, draggable and keyboard-accessible dividers, collapsible panels | Verified |
| D1.4 | Appearance settings, themes, custom action colour, reset | Next |
| D2 | Reopen projects, recover files, persist chats, theme and divider positions | Planned |
| D3 | Multiple source files, optional university and module, original document navigation, timed citation highlight | Planned |
| D4 | Project-scoped retrieval, source coverage, dynamic plans, guided or autonomous operation, expandable agent activity | Planned |
| D4 | Adapt to the discipline, deliverable and team requirements, ask only relevant questions | Planned |
| D5 | User-selected CLI or model adapters, MCP tool discovery, consent, cancellation and isolated execution | Planned |
| D5 | Authorised remote compute, notebook or cluster adapters and portable fallback | Optional |
| D6 | Editable outputs, version history, review changes, evidence-backed checks, formative feedback and export | Planned |
| D7 | Cloud sync, collaboration and background execution after disconnect | Optional |
| D7 | Reproducible infrastructure benchmarks and operational telemetry | Optional |

## Windows preview checks

[Desktop preview PR #24](https://github.com/RDS-Rath/CourseworkAgent/pull/24) is separate from this planning branch. The MSVC release ran in WebView2 using bundled assets. The checks used temporary synthetic data.

- [D1.1](https://github.com/RDS-Rath/CourseworkAgent/commit/a56c76e83f94be96cc36c1fb4f123f41bbe3dfc3) opened on an empty Home screen, rejected a missing title, created a project and reopened it in the same session.
- [D1.2](https://github.com/RDS-Rath/CourseworkAgent/commit/f00ee42b17e6a27f4972124f75c0774333d6fd39) kept drafts separate across two chats and retained them after hiding the explorer and returning Home. Threads hold local notes only.
- [D1.3](https://github.com/RDS-Rath/CourseworkAgent/commit/da7420b8f9d314941f4d6a5c3917e2d7e31f9ec0) retained edits across chat switches and after closing and reopening the document. Both dividers responded to drag and arrow keys. Inspected the workspace at 1180 × 760 and 880 × 600.

The app has no durable storage yet. Closing the window discards projects, notes and work. Source ingestion, model replies and appearance controls are pending.

## Existing work to evaluate for reuse

The [browser prototype](https://github.com/RDS-Rath/CourseworkAgent/tree/079d50ec2f98678a13118a5087791642f736f304) contains a chat workspace, a separate cloud upload flow, original HTML source navigation, brief parsing, retrieval, provider adapters and formative review code. Inspect and test each component before reuse. Browser behaviour does not establish desktop support.

The interactive mockup established the visual direction, including purple actions, resizable panels and sidebar chat selection. Its example assignments, sample replies and simulated actions stay out of production.
