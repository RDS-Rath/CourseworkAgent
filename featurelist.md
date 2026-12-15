# Feature list

[Roadmap](ROADMAP.md) gives the acceptance tests. [Design](DESIGN.md) describes how the parts fit together.

**Next** means the first change to implement. **Planned** means accepted scope without desktop verification. **Optional** means a capability can be absent without blocking local work. Mark an item **Verified** only with a linked change and a recorded desktop check. Split rows as individual features ship.

| ID | Desktop behaviour | Status |
| --- | --- | --- |
| D1.1 | Launch Windows app offline, purple Home, visible New project, no seeded work | Next |
| D1.2 | Collapsible project tree, Chats, Sources and Work, multiple conversations, sidebar-only chat switching, logo returns Home | Planned |
| D1.3 | Chat-first layout, centre editor, right chat, draggable and keyboard-accessible dividers, collapsible panels | Planned |
| D1.4 | Appearance settings, themes, custom action colour, reset | Planned |
| D2 | Reopen projects, recover files, persist chats, theme and divider positions | Planned |
| D3 | Multiple source files, optional university and module, original document navigation, timed citation highlight | Planned |
| D4 | Project-scoped retrieval, source coverage, dynamic plans, guided or autonomous operation, expandable agent activity | Planned |
| D4 | Adapt to the discipline, deliverable and team requirements, ask only relevant questions | Planned |
| D5 | User-selected CLI or model adapters, MCP tool discovery, consent, cancellation and isolated execution | Planned |
| D5 | Authorised remote compute, notebook or cluster adapters and portable fallback | Optional |
| D6 | Editable outputs, version history, review changes, evidence-backed checks, formative feedback and export | Planned |
| D7 | Cloud sync, collaboration and background execution after disconnect | Optional |
| D7 | Reproducible infrastructure benchmarks and operational telemetry | Optional |

## Existing work to evaluate for reuse

The [browser prototype](https://github.com/RDS-Rath/CourseworkAgent/tree/079d50ec2f98678a13118a5087791642f736f304) contains a chat workspace, a separate cloud upload flow, original HTML source navigation, brief parsing, retrieval, provider adapters and formative review code. Inspect and test each component before reuse. Browser behaviour does not establish desktop support.

The interactive mockup established the visual direction, including purple actions, resizable panels and sidebar chat selection. Its example assignments, sample replies and simulated actions stay out of production.
