# Desktop handoff

## Windows Preview 3 release

The release integrates the tested desktop work through `fd2d1ec` with the existing main history. Packaging includes the synthetic studio demo, project licence and versioned tunnel runtime notices. The older branch handoffs below record what was known at the time. The current outstanding milestone is the live provider and ChatGPT connector round trip. [Public release](https://github.com/RDS-Rath/CourseworkAgent/releases/tag/v0.1.0-preview.3)

## Milestone 9 completion

On `feature/complete-rubric-grading`, based on `cb103e5`, the desktop reviewer inspects static SVG geometry, displays drawings and grades explicit checklist rules or qualitative score bands. The studio example uses a separate synthetic marking key. Original source weights alone give no grade.

In the packaged Windows app, the rationale alone scored 25, a plan with the wrong shell width scored 80, and the complete submission scored 100. Editing the rationale in Work from 300 to 301 words changed 100 to 90 automatically. Restoring the text restored the score. The no-gap ZIP contains the original two files and a manifest recording the checks, points and hashes. Local edits can regrade automatically. For hosted model calls, use the review button to authorize a fresh call.

Verification included 91 frontend tests, 63 native tests, a production build, a qualitative report through Magnitude and independent ZIP inspection. The QA projects are preserved. Preview 3 now distributes this change.

The accepted scope is documented in [the complete studio walkthrough](examples/studio-review/complete). Pixel-level visual assessment and arbitrary file formats remain outside this version.

## Milestone 9 studio review

The branch `feature/rubric-submission-review` follows the substantive Office drafts at `1d854db`. The desktop review takes a rubric and selected submission files. It reads actual slides in display order, checks the original wording behind a citation and records outstanding deliverables separately.

The packaged app test uses the thin and revised studio decks with the original floor plan brief and local Magnitude. It checks the weighted criteria, missing floor plan and rationale, consent before draft export and stale-selection lockout. Each ZIP contains one original PowerPoint and the JSON review manifest. The fixture and walkthrough are in [the studio comparison](examples/studio-review). The tests use synthetic work only.

This is a formative text review. Next steps include visual evidence inspection, rubric-supported grading and a complete studio submission through the desktop export path. Review selections and results live in the current app session. Exported packages retain the evidence after closing the app.

## Milestone 8 deliverables

Branch `feature/work-deliverable-revisions` follows milestone 7 at `076509e`. In the packaged Windows app I used the installed Qwen 2B model through Magnitude and the synthetic studio handover. Word opened the exported DOCX and PowerPoint opened the two-slide PPTX. I checked both room areas in the exported Python and notebook. I reviewed a proposed report revision, accepted it, restarted the app, restored the original text and checked that the revised text remained available in history.

The frontend release build, 28 JavaScript tests and 61 native tests passed. Coverage includes changed or renamed targets, unchanged proposals, restoring versions, invalid notebooks and export containment. Each export has its own directory under the D: workspace. Up to 10 versions are retained; the history size limit may retain fewer. Existing files over 5,000 characters cannot be revised in a single model request. The model can miss requirements. The student reviews the content before accepting it. Rubric grading is tracked under milestone 9.

## Milestone 7 software verification

Branch `feature/verified-software-run` builds on `2958fe6`. In a packaged Windows build, I imported two studio room schedules, opened Local tools and cancelled the approval once for each. Neither ran until approved. Windows PowerShell 5.1.26100.10248 returned four data rows and three columns for the valid file. The invalid file returned two rows, three columns and one problem at record 3, line 3. Both reports took 0.4 seconds. [Successful result](docs/images/table-audit-passed.png) · [Failed result](docs/images/table-audit-failed.png)

The frontend production build, 47 Rust tests and offline release build passed. Native tests include timeouts, non-zero process exits, capped output, quoted and multiline data. The first supported tool runs locally on Windows. Results are session-only.

## Milestone 6 agent coordination

Branch `feature/integrate-agent-coordination` follows the document intake change at `67da063`. Claude Code ported the earlier coordination branch to the current desktop chat, settings and source reader. The Windows test used the local Qwen3.5 2B model through Magnitude and synthetic studio briefs.

* **Guided run.** Closed the app with the garden decision outstanding, reopened the project and reconnected Magnitude. Sent a choice of a quiet reading garden with an accessible shaded bench using Enter in the usual chat box. The two specialist proposals and reviewer completed. [Saved decision](docs/images/studio-run-decision.png)
* **Autonomous run.** Paused after the planner, closed and reopened the app, then resumed with one stage already complete. Both specialists proposed changes to the same Work file. Applied one, verified that the other could no longer replace it, then saved the other as a copy. [Proposals](docs/images/studio-run-proposals.png)
* **Cancellation and stalls.** Cancelled during local inference and verified that a late reply did not reopen the run. A deterministic test supplied a model promise that never resolved and checked the timeout and retained checkpoint. The coordinator waits up to 190 seconds per request. Cancelling releases the UI immediately. An already dispatched model call may finish in the background.

The production frontend build, 13 JavaScript tests, 37 native tests and locked Windows release build passed. Projects persist completed stages; an interrupted stage starts again on resume. Existing Work documents up to 2,500 characters can be revision targets. Longer documents can receive a separate proposal. The local D: preview includes this work. The published Preview 2 installer predates it.

## Library document intake

Branch `feature/scanned-briefs-word-sections` builds on `feature/remember-connections`. The frontend production build, 37 Rust tests, locked offline release build and synthetic file checks passed. The packaged Windows app saved eight sources together with the deadline 12 March 2027 at 16:00. Only the middle page of the mixed PDF needed OCR. Selecting the accessibility constraint opened the highlighted Word passage under Assessment overview and Criterion A. [Desktop screenshot](docs/images/library-word-citation.png)

OCR uses an installed Windows recognizer and attempts up to 50 pages per file. Review dates and numbers against the original scan. Word body headings and tables are covered. Headers and footnotes are reported as omitted. Existing imports keep their previous extracted text until reimported. The public Preview 2 installer predates this work.

## Studio preview

PR #41 added folder linking, drop and Home startup. The Windows walkthrough used a synthetic studio brief and room schedule. The second preview includes an unsigned NSIS installer, the samples and dark screenshots. The folder test used a real persistent handle with a substituted picker. Verify manual folder selection on another Windows installation.

## Approved plans

On codex/approved-plans I checked the guide-only research project through topic selection, revision and approval, then tested a fixed coding brief with conflicting assessment information. The test used the local model and an isolated SQLite workspace. The Windows release build and 27 native tests passed. Source matching relies on explicit wording. Keep checking with unfamiliar rubric layouts.

## Brief review

Verified branch codex/brief-review at 0ce4cae, merged through PR #35. The Windows walkthrough exercised two synthetic briefs, action selection and passage links. Frontend build and 27 native tests passed. Next check plan quality on longer briefs and preserve user decisions across revisions.

## Upload first

The codex/upload-first branch adds local metadata suggestions before project creation. I checked an HTML brief, a Markdown rubric, unsupported files, a conflicting deadline and manual corrections in an isolated Windows workspace. The public ZIP still predates this flow.

## Earlier verified build

I tested the Windows build at [7ff7322](https://github.com/RDS-Rath/CourseworkAgent/commit/7ff7322bf8ee3251aecc9bfe324529f9c42ffc4d), merged into main at b076c81. [Preview 1](https://github.com/RDS-Rath/CourseworkAgent/releases/tag/v0.1.0-preview.1) is still the earlier download at 971f0fe.

| Branch and tip | Change | Checked |
| --- | --- | --- |
| codex/portable-data cf009c2 | Rust storage paths and local scratch folders | 18 native tests |
| codex/source-reader 51ff8e4 | Project intake, source reader and snapshot version 2 | Windows file picker, mixed file types, search, restart |
| codex/desktop-assistant aca6311 | Local model commands and ranked visible text | Frontend build and 27 Rust tests |
| codex/assistant-workspace 7ff7322 | AI Chat, Notes and version 3 source references | Native local answer, unavailable provider, stored drafts, project isolation and restart |

Devin reached its weekly limit during integration. I finished the two existing code branches with Codex, then updated the guides on codex/intake-progress. I used synthetic projects throughout. See [featurelist.md](featurelist.md) for the test details.

## Next checks

Test a second live runtime, duplicate passages, very large sources, and interrupted writes. Show the user which parts of a brief the assistant could read. Keep grading and specialist runs separate until there's evidence for each criterion. Review a new release package before replacing the Preview 1 download.

### Milestone 5 tunnel settings

Branch feature/pantheon-tunnel-settings extends the provider completion preview. Windows release and frontend builds passed, along with 30 native tests. A local MCP search and passage read returned the annotated floor plan, 500-word rationale and all three assessment weights from the synthetic roof garden brief. The desktop build includes the runtime key field and checks the official client readiness endpoint. Live ChatGPT discovery and a web tool call still require private key entry and workspace access.

Uncommitted on top of 054009e: tunnel IDs are saved per project beside the database instead of in the temp folder, and Open ChatGPT uses the default HTTPS handler. The Windows release build and studio walkthrough still need to run on these changes.
Windows verification: frontend and release builds passed, 32 native tests passed. The studio desktop walkthrough saved distinct IDs in two projects and restored both after restarting the app. The project MCP server searched the exported brief, returned the accessibility passage, and Pantheon opened and highlighted its citation. Open ChatGPT was clicked with Chrome registered as the default HTTPS browser. Live ChatGPT tool invocation remains pending.

### One-time connection setup

Branch feature/remember-connections, uncommitted on top of 72be5bf. Objective: remember keys with Windows DPAPI, explicit forget, opt-in tunnel reconnect per project, and one-action OpenAI setup.

Files: in `frontend/src-tauri/src`, new `credentials.rs` and changes to `tunnel.rs`, `hosted.rs`, `main.rs` and `paths.rs`. In `frontend/src`, new `useAutoReconnect.ts`, `sharedSources.ts`, `models.ts` and `models.test.mjs` under `assistant`, plus changes to `AssistantPane.tsx`, `WebProject.tsx`, `ollama.ts`, `App.tsx`, `ProjectScreen.tsx` and `TrashDialog.tsx`. README, DESKTOP and the feature list are updated.

Checks run: none. Nothing has been compiled, type-checked or tested. No Rust toolchain was on PATH and running Node needed an approval that wasn't available.

Remaining: from `frontend`, run `npm run build` and `node --test src/assistant/models.test.mjs src-tauri/src/project-mcp.test.mjs`. From `frontend/src-tauri`, run `cargo test --locked`. Then check on the Windows build with synthetic projects: save, restart and forget for both key types, reconnect on open, disconnect staying off, two projects, and narrow settings windows. Live provider and ChatGPT calls remain unverified.
Parent validation: Windows release and frontend builds passed, 37 native tests passed, and the two model selection tests and project MCP test passed. In an isolated studio workspace the Windows app connected to a local test tunnel with a synthetic runtime key, automatically reconnected on the next launch when the project opened, and stayed disconnected on the third launch after forgetting the key. Hosted provider calls and live ChatGPT discovery have not been verified in this build.

## Office draft content and layout

The first studio demo asked for a report under 65 words and one brief bullet per room. That proved file compatibility but left out layout reasoning and useful handover checks. The updated walkthrough imports three documents and asks for a coordinator report and decision briefing. In the packaged app, Magnitude generated a sectioned report and four slides. The drafts contained unsupported site details, including skylights. I corrected them in Work before export. The reviewed deck includes two native diagrams added in PowerPoint. [Reviewed examples](examples/studio-handover/reviewed)

Checked the report as a rendered Word page and inspected all four PowerPoint slides. The production frontend, 37 JavaScript tests, 61 native tests and Windows release build passed. The thin-draft check is based on text structure and wording. It cannot verify factual correctness or grade an assignment. A local model can make one additional attempt; hosted generation does not send a second request automatically.
