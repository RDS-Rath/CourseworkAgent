# CourseworkAgent feature list

This file is the handoff between contributors. The development snapshot is [a2f52a0](https://github.com/RDS-Rath/CourseworkAgent/tree/a2f52a026c58d6163e9122e73ac231fdb15acc81). The default branch has a separate review process. A feature on a branch may still need a browser check, a merge or a deployment.

## How to update this file

Pick one open item. Link its branch or PR here, record what you tested and leave a specific next step for anything unverified. Use **Planned**, **In review**, **Verified** or **Blocked**. For partial work, say exactly which part works. Keep dates and commits accurate. Include the tracker update in the same PR as the feature when possible.

## Next for Devin

1. **Topic selection** · Planned. Start from the private review UI on `feature/project-home`. Replace the mandatory question queue with a summary of the supplied instructions, coverage and any missing marking scheme. Offer several distinct options drawn from the actual document, link each to its passage and allow a custom topic. Explain the recommended choice. Skip suggestions for a prescribed topic. Test new and old reports, split passages, no examples and fixed topics.
2. **Outline approval** · Planned after topic selection. Build an editable outline for the chosen topic from applicable requirements. Switching to Sources and back preserves edits. Changing topics invalidates approval. Keep old drafts accessible. Ask only for information that cannot be inferred. Do not invent personal evidence or require the user to write the assignment in a form.
3. **Run the approved plan** · Planned after approval. Show what will be sent, to which provider and the call limit. Only an explicit review confirmation may start generation. Pass the approved direction to the planner, author, critic, reviser and grader. Test cancellation, changed topics, retries, duplicate submissions, unavailable providers and previous versions with a fake provider.
4. **Browser walkthrough** · Blocked on a working browser connection. Check Home, Overview, the topic flow, Feedback, Drafts, Plan and Sources at phone and desktop widths. Check every draft and slide, keyboard focus, long headings, no overlap, no raw markers, no internal traces, real download contents and refresh. Record the browser and viewport sizes. Never publish private screenshots.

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
| Revisions | In review · `16dab1b`. Version-bound replies and consent-gated reassessment exist in the private viewer. Replace repetitive prompts through steps 1–3 above. |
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

The Home branch was verified remotely at `a2f52a0`. Six report routes passed static rendering checks and the frontend production build passed. The previous source-reader change passed 133 backend tests. Interactive browser checks remain open. The next development task is topic selection. No live model run or cloud deployment is part of this handoff.
