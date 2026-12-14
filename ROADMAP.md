# Implementation roadmap

The first release focuses on the AWS upload and status flow. Use one repository and one deployment stack, with modules that can be deployed independently as load grows.

| Directory | Responsibility |
|---|---|
| frontend/ | React and TypeScript views and typed API client |
| backend/src/coursework_agent/domain/ | Assignments, source versions, run states and evidence rules |
| backend/src/coursework_agent/application/ | Use cases and contracts for storage, queues, retrieval and providers |
| backend/src/coursework_agent/adapters/ | DynamoDB, S3 and agent provider implementations |
| backend/src/coursework_agent/entrypoints/ | Lambda HTTP and async handlers |
| infra/ | Terraform stack and deployment configuration |
| fixtures/ | Synthetic briefs and deterministic demo data |

Depend inward from entrypoints and adapters to application and domain. The infrastructure stack supplies configuration and permissions. Keep synchronous API requests short. As the pipeline grows, enqueue ingestion and put long-running work behind Step Functions. Store large inputs and outputs in S3. Use DynamoDB conditional writes for state transitions and idempotency. Introduce separate workers only where work has a different execution or scaling profile.

## Delivery sequence

The [feature list](feturelist.md) records the evidence and outstanding checks for each milestone. This roadmap defines the order and acceptance tests. Start one small PR at a time. Work already present on a feature branch needs verification before it can be marked complete.

| Stage | State | Completion test |
| --- | --- | --- |
| 1. Intake and ownership | Preview | Sign in, upload, reload, retry and prove that another tenant cannot read the file or status. |
| 2. Understand the assignment | Partial | Parse the university, course, module, assessment instructions and optional advice. Link extracted requirements back to the named file. Ask for corrections only where ambiguity affects the work. |
| 3. Internal retrieval and MCP | Partial | Retrieve relevant passages across permitted documents. Prove isolation, distinguish full from partial coverage and reject out-of-scope tool calls. |
| 4. Draft and assess | Local pipeline | Run planner, author, critic, reviser and grader on a synthetic assignment. Check every required artifact, citation and criterion. Flag unsupported claims without inventing evidence. |
| 5. Browser review | Preview | Check Home, breadcrumbs or parent links, drafts, slides, feedback and plan on mobile and desktop. A citation should reopen Sources, center the exact named passage and highlight it for three seconds. |
| 6. Topic and outline | In review | Complete the three separate tasks below. A user can direct the work without completing a questionnaire. |
| 7. Course research and tools | Planned | Add permission-scoped course materials and academic references. Show the provenance of each source. Isolate untrusted documents and tool output from instructions. |
| 8. Hosted execution | Planned | Connect browser intake to queued work, status, cancellation, resumable runs and downloads. Simulate a worker crash and duplicate delivery. Recover without duplicate writes or unbounded provider calls. |
| 9. Provider choice | Planned | Add hosted bring-your-own-agent connections for supported providers. Show usage before starting, test revocation and keep credentials away from the browser. End users need no local runtime. |
| 10. Verification and release | Planned | Run untrusted coursework checks in isolation, enforce resource limits and verify tenant boundaries, retention, grading quality and export privacy. Test restore and rollback before release. |
| 11. Portfolio benchmarks | Planned | Publish reproducible synthetic evaluation, failure recovery, retrieval quality, throughput, latency and cost. Link measured evidence to the architecture. Separate funded experiments from the free baseline. |

## Stage 6 acceptance checks

### 6a. Choose a topic

Build on the review workspace in `feature/project-home`. Replace the question queue with a short explanation of what was read and what is missing. Offer distinct, source-linked topic options and a custom choice. Explain why a recommended topic fits. Respect a fixed prompt. Test with unrelated synthetic documents so no course-specific values can be hardcoded.

### 6b. Review an outline

Generate a structure from the selected topic and required deliverables. Offer inline editing, approval and a route back to topic selection. Keep edits when inspecting a source. A topic change must invalidate approval. Show any existing drafts as earlier versions.

### 6c. Confirm and review

Use the approved plan in all five roles. Identify the provider, data and maximum call count before requesting confirmation. Test rejection, retry and stale versions with a fake provider. Preserve the previous assessment if generation fails. Ask for missing personal facts only when necessary.

### Browser acceptance for stages 5 and 6

Start with synthetic data. Visit every tab, draft and slide. Verify focus, responsive layout, the logo, parent navigation, source search and repeated source jumps. Check the exported documents for internal prompts and trace data. Run the private pilot separately with only the original HTML and explicit user confirmation for any model call. Commit only synthetic evidence.

## Original intake milestone

Read DESIGN.md and AGENTS.md. Implement the browser upload and status flow in small steps. Use the existing .venv for Python. Put the cloud resources in a Terraform stack with Cognito, private S3, Lambda and DynamoDB. Give the React UI an explicitly labelled synthetic mode for development. Keep live model execution disabled during this milestone. Leave changes ready for review in the repository.

Acceptance for this task requires an authenticated user to create an assignment, upload an allowed file using a short-lived signed S3 POST with a size limit, and reopen the dashboard to see the persisted status. Derive ownership from validated authentication. A second tenant must be unable to access the assignment. Report observed upload status from the cloud and keep unprocessed work distinct from verified work. Document installation, deployment, billing assumptions and cleanup.

Keep development offline using synthetic data and emulated services. The AWS spending budget is £0. Live deployment requires explicit authorization and verified Free plan eligibility. A credit balance alone cannot authorize deployment.

## 12. Dynamic execution after the existing backlog

Use one agent loop across assignments. The planner maps the actual brief to artifacts, constraints and checks. It discovers authorized capabilities from MCP tool descriptions, the worker runtime and user connections. It delegates each ready task to a worker with only the inputs and permissions needed. An independent verifier compares returned artifacts and execution evidence with the rubric.

1. Test an unfamiliar tool through a synthetic capability manifest. The planner must be able to select it without adding a new assignment type or application-specific workflow.
2. Match runtime requirements to available resources. A user may offer a managed notebook such as Colab or a remote cluster. Verify supported access, resource limits, data permissions and cost before sending anything. If a connection is unavailable, show the missing capability. Offer a portable notebook or job bundle where appropriate.
3. Record the input hashes, environment, logs, metrics and files. Never infer a training result from generated code. Test lost connections, revoked credentials, failed jobs and cancellation.
4. Demonstrate a mixed assignment with a reproducible experiment, data summary, slides and report. A separate phone application is outside scope.
