# CourseworkAgent feature list

This file is the handoff between contributors. The development snapshot is [cd37b58](https://github.com/RDS-Rath/CourseworkAgent/tree/cd37b58dfef3bdb8d4d24d307de34e64c01bd5fa). The default branch has a separate review process. A feature on a branch may still need a browser check, a merge or a deployment.

## How to update this file

Pick one open item. Link its branch or PR here, record what you tested and leave a specific next step for anything unverified. Use **Planned**, **In review**, **Verified** or **Blocked**. For partial work, say exactly which part works. Keep dates and commits accurate. Include the tracker update in the same PR as the feature when possible.

## Delivery queue

| Step | Status | Evidence or next check |
| --- | --- | --- |
| 6a. Topic selection | In review | [PR 15](https://github.com/RDS-Rath/CourseworkAgent/pull/15) replaces the question queue. Three source-linked choices appeared in the private pilot, including a question spanning two passages. |
| 6b. Editable outline | In review | [PR 16](https://github.com/RDS-Rath/CourseworkAgent/pull/16) and [PR 18](https://github.com/RDS-Rath/CourseworkAgent/pull/18). Verified edits survive a visit to Sources and invalidate approval. Starting suggestions still use local heuristics. |
| Browser walkthrough | Verified in local preview | [PR 17](https://github.com/RDS-Rath/CourseworkAgent/pull/17). Checked all six sections, both drafts, eight slides, Home, source highlighting and the optional editor. Verify exports separately. |
| 6c. Approved run | In review | [PR 19](https://github.com/RDS-Rath/CourseworkAgent/pull/19). Synthetic provider checks cover five roles. A real run requires explicit confirmation. |
| 7. Research | Partial | [PR 20](https://github.com/RDS-Rath/CourseworkAgent/pull/20) adds scoped multi-document search and opening by source ID. Next, connect retrieval to MCP and the browser. Show course and module provenance, link each claim to the correct file and test cross-tenant isolation. |
| 8. Hosted jobs | Planned | Queue, resume, retry, cancel and deduplicate work. Check progress after closing the browser and simulate worker failure. |
| 9. Agent connections | Planned | Add revocable provider authorization with an explicit budget and no credentials in the browser. |
| 10. Verification | Planned | Isolate execution and check output files, evidence and privacy. Never report a successful run without artifacts and logs. |
| 11. Portfolio | Planned | Benchmark the baseline with synthetic inputs. Keep funded experiments separate. |
| 12. Dynamic execution | Planned after the existing backlog | Have a planner produce a dependency graph for any combination of code, data analysis, presentation and report. Discover authorized tools at runtime and create scoped workers. See [roadmap](ROADMAP.md). |

## Product status

| Capability | Evidence and remaining acceptance check |
| --- | --- |
| Browser dashboard and intake | In review · `5055692`, `f36beb8`, `25a6746`. Empty workspace, search, filters, retry, assignment, module and university fields. Verify signed upload, persisted status and isolation between accounts in an authorized environment. |
| Course context | Planned · Find relevant university, course and module material with permission. Show provenance and let the user correct uncertain matches. A university field alone does not retrieve context. |
| Instructions | In review · `aa9881a`, `8044a42`. Extract requirements and original lines from supported text and HTML. PDF, DOCX and ZIP still need safe content extraction. |
| Internal retrieval and MCP | In review · `7005149`. Index the supplied document, search and open scoped passages. Test multi-document retrieval, tenant isolation, tool permissions and retrieval quality before connecting further tools. |
| Agents and feedback | In review · `d8c146c`, `2ffdfae`. Parallel requirement review and a five-role generation pipeline exist. Keep optional guidance distinct from assessed criteria. Show evidence, gaps and uncertainty per criterion. A formative assessment is not an official mark. |
| Drafts and privacy | In review · `3e0b3b4`, `c85a956`, `1a3b16a`, `464668c`. Markdown and slide previews, cleaner exports and empty initial state. Check repeated titles, citation visibility, missing sections and presentation layout. |
| Navigation | In review · [PR 12](https://github.com/RDS-Rath/CourseworkAgent/pull/12), [PR 13](https://github.com/RDS-Rath/CourseworkAgent/pull/13). Logo opens Home. App Back follows the parent screen. Browser Back follows visit history. Verify reopening the private project without losing work. |
| Source reader | In review · `bc5a739`. Show the original filename and searchable text. A citation reuses Sources, centers its passage and highlights it yellow for three seconds. Verify repeated clicks and reduced motion. External research references still need a separate verifiable source library. |
| Revisions | In review · `16dab1b`. Version-bound replies and consent-gated reassessment exist in the private viewer. See the approved-run workflow above. |
| Bring your own agent | Planned · Support user-authorized Codex and Claude Code connections in isolated hosted sessions where permitted. Add scoped consent, revocation, provider limits and failure recovery. A local test adapter does not meet the browser-only requirement. |
| Hosted workflow | Planned · Connect intake to durable asynchronous analysis, grading and downloads with progress, resume and cancellation. End users should need only a browser. Test worker failures, idempotency, bounded retries, storage retention and isolated execution before accepting runnable submissions. |
| Portfolio evidence | Planned · Follow [DESIGN.md](DESIGN.md) section 9. Start with synthetic assignments, gold passages and seeded defects. Measure retrieval recall, rubric coverage, failure recovery, latency, throughput and cost. Publish reproducible results, a browser demo and an architecture diagram. Use only measured résumé claims. |
| Optional infrastructure experiments | Blocked on funding · Evaluate queues, tracing and the serverless baseline first. Keep Kubernetes, Java/gRPC, Redis, Ray, GPU training and inference experiments separate. No paid experiments under the current budget. |

## Working agreements

- Use Devin first, one task at a time within the included allowance. Reuse the project virtual environment. Cloud sessions require a published branch and their own Linux environment. Respect the current request to leave implementation with Devin. Record the last confirmed SHA, changes, checks and remaining work at each handoff.
- Keep one publisher per branch. Use a current main branch for independent changes and document any dependency on an unmerged PR. Review, test, push, verify the remote SHA and open a draft PR. Preserve history and use a reviewed revert for regressions.
- Use synthetic fixtures. The private pilot is restricted to the original HTML instructions. Exclude the group presentation, personal data, credentials, generated work and private feedback from Git. Never invoke a real coursework provider in automated tests.
- AWS out-of-pocket budget is **£0**. Develop offline with emulators. The intended region is `eu-north-1`. Confirm Free plan eligibility, service limits and explicit authorization before deployment. Credits and alerts do not enforce a spending cap.
- Follow [AGENTS.md](AGENTS.md), [ROADMAP.md](ROADMAP.md) and [DESIGN.md](DESIGN.md). Keep Python domain logic independent of providers and AWS. Authorize tenant access in application use cases. Keep credentials out of React.

## Latest handoff

Approved-run branch at cd37b58. Backend tests, frontend checks and build passed. No new private model calls or AWS deployment. Multi-source retrieval is on feature/source-collection at bcd0c1d. All 143 backend tests passed. Browser and MCP integration remain open.
