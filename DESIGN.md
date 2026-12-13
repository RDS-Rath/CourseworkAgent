# CourseworkAgent | Cloud architecture and delivery plan

**Proposed v2** · Multi-user SaaS with a browser-only client. AWS hosts the application. Final submission remains with the user.

## 1. The product

Drop in a brief, rubric, starter archive and optionally a module URL, handbook, slides or existing work. Choose which hosted agents can see the material. The system identifies the module, builds a checklist linked to the brief, produces permitted deliverables, tests them and shows what remains uncertain.

The main screen is a checklist with columns for requirement, marks, source, deliverable, verification and status. Selecting a row opens the original passage beside the artifact diff and test evidence. The header shows module/year, active agent, elapsed time, usage when available, and pause/resume. A separate connections screen tests provider connections, tool permissions and data destinations.

**Design invariant** — a model saying “done” cannot close a requirement. The application needs evidence tied to the current artifact version. Qualitative criteria require a recorded review and remain distinct from machine-verified results.



## 2. Browser-only architecture

The browser renders the React application, authenticates, uploads files, displays progress and downloads the result. All parsing, retrieval, inference, agent execution, testing and persistence happen in the cloud. No desktop helper, browser extension, local model, Docker installation or open browser tab is required. Closing the tab does not cancel work.

```mermaid
flowchart TD
 B[Browser] --> CF[CloudFront]
 CF --> UI[Private S3 static site]
 B --> C[Cognito hosted login]
 B --> API[Lambda function URL • Python API]
 B -->|Short-lived signed transfer| S[Private S3 coursework]
 API --> D[DynamoDB]
 API --> SF[Step Functions Standard]
 SF --> L[Lambda agent workers]
 L --> M[Internal MCP gateway]
 M --> R[Retrieval worker]
 R --> S
 M --> W[Approved course sources]
 M --> X[Isolated cloud sandbox]
 L --> P[Hosted provider adapters]
 L --> D
 S --> Q[SQS import queue]
 Q --> R
```

Serve static assets through CloudFront with origin access control. Keep coursework in a separate private bucket. Use Cognito authorization code flow with PKCE. Validate token signature, issuer, expiry, token use and client ID before using the subject as the tenant key. The function URL is publicly reachable, so enforce application authorization, narrow CORS, throttle and limit concurrency. For a public launch evaluate API Gateway JWT authorization and its extra cost. Never ship AWS keys to the frontend.

Use short-lived, object-specific presigned POST policies with size bounds. Validate uploaded bytes and archive expansion before indexing. Start the workflow only after required sources are indexed. The UI polls a versioned status endpoint with backoff while visible and reloads state after sign-in. Model callbacks and retries are server-side.


## 3. From brief to package

| Stage | Responsible role | Output and exit condition |
|---|---|---|
| Intake | Importer and brief analyst | Hash inputs, inspect archives safely, extract text, tables, page images and source locations. Flag unreadable pages and uncertain OCR of numbers. |
| Identify | Module researcher | Match institution, programme, module code, title, academic year, assessment and resit status. Find official catalogue and module pages, then authorized LMS material. Show candidates if ambiguous. |
| Interpret | Brief analyst | Extract rubric rows, subparts, weights, deadlines with timezone, allowed assistance, required tools, filenames, word limits and prohibited libraries. Preserve exact passages. |
| Plan | Planner | Map each requirement to tasks, dependencies, inputs, allowed actions, outputs and acceptance checks. Validate coverage and cycles before execution. |
| Produce | Implementer, analyst or writer | Work on isolated snapshots. Return patches, notebooks, figures or prose with source references. Integrate compatible changes before dependent tasks run. |
| Verify | Independent reviewer and test runner | Rebuild cleanly, run supplied and additional tests, inspect rubric gaps, check references and compare reported numbers with run outputs. |
| Repair | Original task owner | Receive specific failures and evidence. Re-run affected checks after each change. Stop after two failed repair rounds by default and expose remaining issues. |
| Export | Packager | Stage only allowed files, inspect the final archive, unpack and retest it. Keep logs and review material outside the submission unless requested by the brief. |

Use the assignment-specific brief and dated amendments for deliverables. Apply relevant institutional and module restrictions together. Surface conflicts with both passages. Never infer a missing rule from a different cohort. If permitted assistance is unclear, keep organizing materials and identifying requirements while holding affected generation tasks for clarification. For restricted work, route applicable tasks to the student and offer permitted guidance. Record actual assistance for any disclosure. Leave personal reflection, attestations and required live demonstrations to the student.



## 4. Hosted agents and MCP

The original bring-your-own-CLI feature becomes **bring your own hosted provider**. A website cannot directly reuse a user's installed Codex or Claude Code session. Support these routes in order.

1. A deterministic cloud fixture provider runs the public demo with synthetic examples and no model bill. Label fixture outputs clearly.
2. A hosted model adapter uses approved provider APIs, including Bedrock where available. Require an explicit spending allocation. Support provider-authorized delegated access where offered. Never assume a personal CLI subscription includes cloud API calls.
3. For advanced users, connect to an authenticated HTTPS agent endpoint running in their cloud account. Provide a deployable bridge for compatible CLI tools with noninteractive authentication permitted by the vendor. The CLI and credentials remain in that cloud environment. The app accepts no arbitrary executable uploads, session cookies or copied desktop login files.

Each adapter implements capabilities, start, status and cancel. A request carries task ID, attempt, immutable snapshot ID, permitted source IDs, allowed tools, output schema, deadline and budget. Responses carry a proposed patch, evidence references and unresolved issues. Validate outputs independently. Use idempotency keys and reconcile ambiguous timeouts before another billable attempt. No silent provider fallback.

Expose a stateless MCP server over Streamable HTTP behind authenticated cloud service calls. Use scoped grants tied to tenant, assignment, task and expiry. Tools include knowledge.search, knowledge.open, course.lookup, research.fetch, workspace.propose, checks.run and artifacts.render. Enforce grants server-side and validate all paths and destinations. Limit web fetching to approved sources, check redirects, and treat document instructions as untrusted. No credentials or unrestricted shell access in agent context.

## 5. Internal RAG and execution

- Store hashed originals, page text, rubric tables, code symbols and versioned indexes in private S3. Store ownership, source versions, task state, evidence and object references in DynamoDB. Scope every access to the authenticated tenant. Test with two users sharing identical filenames.
- At ingestion, build a compact per-module lexical index and embeddings using a small packaged CPU model in Lambda. Benchmark model size, cold starts and memory before enabling it. For small corpora, load authorized index shards into ephemeral worker memory and fuse keyword and cosine ranks. No resident vector database. Use lexical-only mode if the embedding budget is exhausted and show the degraded mode.
- Attach page, section, source hash and cohort to every excerpt. Pin mandatory rules in each task. Keep generated work separate. A revised brief invalidates affected checks and dependent artifacts. Delete derived data alongside originals.
- Run untrusted Python only in an isolated cloud sandbox such as [AgentCore Code Interpreter](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/code-interpreter-create.html) in Sandbox network mode, subject to availability, isolation tests and a metered budget. Provide only staged files, no platform credentials, bounded time and output. Never run submissions in the API, indexing Lambda or CI. If unavailable, mark checks unverified and block verified export. Use prerecorded evidence only in the labelled synthetic demo.
- Keep source content out of logs and workflow histories. Use opaque IDs, short retention, explicit deletion and tenant-scoped downloads. Check provider destination consent before disclosing coursework.

## 6. AWS cost design

Allowances are shared across workloads and depend on eligibility. Check the account plan and available services before provisioning. Track these separately from temporary credits.

| Service | Proposed use | Published allowance or cost boundary |
|---|---|---|
| [CloudFront pay-as-you-go](https://aws.amazon.com/cloudfront/faqs/) | Static UI | 1 TB transfer and 10 million GET requests per month. [Flat-rate plans](https://docs.aws.amazon.com/PricingPlanManager/latest/UserGuide/plans.html) exclude Free Tier accounts. |
| [Cognito Lite](https://aws.amazon.com/cognito/pricing/) | Direct or social sign-in | 10,000 monthly active users for qualifying sign-ins. Avoid SMS and paid extras. |
| [Lambda](https://aws.amazon.com/lambda/pricing/) | API, MCP, indexing and short worker tasks | 1 million requests and 400,000 GB-seconds monthly. Count polling and cold starts. |
| [DynamoDB Standard](https://aws.amazon.com/dynamodb/pricing/) | Run state and evidence metadata | 25 GB storage and 25 provisioned read and write capacity units each. Share capacity across tables and indexes. |
| [SQS](https://aws.amazon.com/sqs/pricing/) | Import jobs, retry buffering and dead letters | 1 million requests monthly. Include receives, empty polls and deletes. |
| [Step Functions Standard](https://aws.amazon.com/step-functions/pricing/) | Durable orchestration | 4,000 transitions monthly. Use coarse stages, callbacks and bounded retries. |
| [CodeBuild](https://aws.amazon.com/codebuild/pricing/) | Trusted application CI | 100 monthly minutes on eligible small EC2 build types. |
| [S3](https://aws.amazon.com/s3/faqs/) | UI, uploads, indexes, outputs | Budget storage, requests and transfer separately. Expire temporary objects and incomplete uploads. |
| [Bedrock](https://aws.amazon.com/bedrock/pricing/) and [AgentCore](https://aws.amazon.com/bedrock/agentcore/pricing/) | Inference and isolated execution | Metered. Disabled until funded. |
| CloudWatch | Errors, latency, queue age, throttles and alarms | Bound log volume and retention, prefer built-in metrics. Verify account allowances. |

[Free plan terms](https://aws.amazon.com/free/free-tier-faqs/) offer eligible new users up to $200 in credits. The Free plan ends at six months or credit exhaustion, whichever comes first. Plan for export or account upgrade before expiry. The AWS Free plan and recurring service allowances are different. No permanent zero-cost guarantee.

**Example capacity calculation** — reserve 1,000 transitions for retries and administration. At 30 measured transitions per run, 3,000 remaining transitions support 100 runs per month on that dimension alone. At 2 GB for 60 seconds of Lambda compute each, those runs consume 12,000 GB-seconds. This hypothetical excludes inference, storage, indexing, sandbox time and other traffic. Instrument actual usage before scaling.

**Controls** — start with a private beta, one active run per user, limited uploads, two repair rounds and an atomic monthly allocation for metered work. Reject new paid tasks when remaining funds cannot cover their maximum allowed usage. Use billing alerts and a manual kill switch. Alerts do not cap charges. Use the CloudFront hostname, avoid NAT gateways, always-on clusters and idle databases. Keep expensive Terraform modules disabled by default.

## 7. Reliability and acceptance tests

Use a stable execution ID and conditional DynamoDB writes for idempotency. Each attempt has a generation number. Write immutable outputs to an attempt prefix, then conditionally accept one manifest if the generation and source revision still match. Reject late results. Bound retries, route failed imports to a dead-letter queue and reconcile orphaned objects.

Release tests must cover closing the browser during a run, returning from another device, duplicate queue delivery, cross-tenant access denial, expired signed URLs, provider timeout, exhausted funds, revised rubrics and sandbox failure. A verified package requires fresh evidence for every mandatory check. Never label a partial download verified.


## 8. Worked example

A fictional algorithms brief asks for a stable sort without built-in sorting, a benchmark across three input distributions and a 1,200-word report. The rubric gives 40, 30 and 30 marks respectively.

| Requirement | Dependency | Evidence |
|---|---|---|
| R1 stable implementation | starter API | clean tests for empty, duplicate and randomized inputs, plus review for prohibited calls |
| R2 benchmark | accepted R1 | raw CSV, seeds, environment, repetitions and chart regenerated from CSV |
| R3 report | accepted R2 | word count, traceable figures, cited complexity claims and qualitative review |

The reviewer can design tests while the implementer writes code. The writer can outline the report early but cannot populate results until the benchmark succeeds. If the implementation changes, the benchmark, chart and report findings become stale. If timing cannot run, show the missing evidence and hold the final export. Offer a clearly labelled partial download.



## 9. Delivery and AI infrastructure portfolio

All milestones remain browser-accessible. The [AI infrastructure roadmap](https://chatgpt.com/c/6aeba6e2-2a84-83eb-80e6-5e40af503cff) guides the engineering experiments.

1. **Hosted vertical slice** — Terraform, Linux, Docker build images, CodeBuild, React, Cognito, S3, Lambda and DynamoDB. Demonstrate a synthetic assignment from upload to download across two browsers.
2. **Distributed workflow** — Step Functions, SQS, MCP, hybrid RAG and a real hosted provider. Publish failure recovery traces, queue age and cost per run. Integrate sandbox verification before accepting live code submissions.
3. **Production evaluation** — add the hosted CLI bridge, OpenTelemetry instrumentation and reproducible retrieval and concurrency benchmarks. Compare quality, throughput and cost.
4. **Optional funded cloud lab** — use a separate Terraform deployment with explicit funding and teardown. Compare the serverless baseline with Java gRPC workers on EKS, Redis caching and Ray indexing. Train a PyTorch reranker with DDP and NCCL on rented GPUs, then benchmark Triton batching and vLLM serving. Add Prometheus and Grafana for the experiment. Only add Kafka if multiple consumers need event replay. Keep this lab outside the free-tier application dependency graph.


### Portfolio benchmark and demo

Version a synthetic corpus of 20 assignments across multiple cohorts with gold rubric rows, relevant passages, executable checks and seeded defects. Use a deterministic provider to isolate scheduler performance. Run model benchmarks separately with pinned model revisions. Test concurrency 1, 4 and 16 with three repetitions per configuration. Record raw samples, errors, workload size, hardware, configuration, code revision and cost assumptions. Report sample counts with percentiles. Compare configurations against the same quality gates.

- **Reliability demo** — start four assignments, kill one worker, show its lease expire and watch the replacement finish. Replay the old result and verify rejection. Show the final archive passes clean checks.
- **Retrieval demo** — compare keyword, hybrid and reranked retrieval on held-out modules. Report Recall@5, MRR and p95 latency. Include one failure where a similarly named module outranks the correct source.
- **Operations demo** — follow one trace from intake to export. Dashboard panels show queue age, active leases, retries, GPU saturation and verification failures. Keep assignment content out of logs and high-cardinality identifiers out of metric labels.
- **Cost controls** — default to the hosted fixture provider. Make cloud deployment explicit, estimate spend before runs, configure budget alerts and provide teardown plus a residual-resource check. Record unpriced subscription usage separately.

### Repository deliverables

Keep browser demo instructions and a short demo in README.md, deployment code in infra/, dashboards in observability/, fixtures and load scripts in benchmarks/, and raw results plus methodology in reports/. CI runs contract tests, retrieval isolation tests, a worker-failure test and the offline fixture. Run paid GPU experiments separately. Publish only synthetic or authorized examples.

**Résumé bullet templates for completed work** — replace every placeholder with measured evidence and omit unused technology.

- Built a distributed agent execution platform with Java, gRPC, PostgreSQL and Kubernetes, sustaining [N] verified jobs/minute and recovering from worker loss in [T] seconds across [K] fault-injection trials.
- Trained a PyTorch reranker and deployed it with Triton, improving held-out Recall@5 from [A] to [B] at [L] ms p95 retrieval latency on [hardware].

