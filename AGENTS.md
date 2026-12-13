# Coding workflow

The AWS out-of-pocket budget for this project is £0. Use the synthetic demo and emulated services during development. Before any real deployment confirm the target has an active Free plan, the services are eligible and the user has authorized deployment. Avoid paid upgrades, automatic upgrade triggers and metered extras. If the plan is unknown or paid, keep working offline. Treat alerts and credit balances as information only. Keep credentials and account details out of the repository.

Use Devin first for implementation tasks. Choose an available model within the included allowance for each task. Use local sessions for work that needs the existing checkout or virtual environment. Cloud sessions need a branch accessible from the remote and their own Linux virtual environment. Give each concurrent writer a separate branch and non-overlapping scope. Include the relevant acceptance criteria from ROADMAP.md.

Before starting a Codex coding task or taking over from Devin, check the account usage meter when available. If either the five-hour or weekly allowance is at least 50% used, select Astra Medium for new Codex tasks that support effort selection. Otherwise use Astra High. Recheck at task boundaries. Missing usage data is unknown. If the current chat is still on High after reaching the threshold and its effort cannot be changed, tell the user once. This workflow depends on the host's controls and does not change a running turn.

If Devin reports a daily or weekly quota limit, let it stop and use Codex for the rest of the task. Capture any available summary, inspect the working tree and diff, and finish from the last usable change. A quota failure requires no fresh session or paid upgrade. If Devin is still editing, wait for it to stop before Codex edits the same files. Use Devin again for a later task once its allowance resets.

At each handoff, record the current objective, working directory or branch, files changed, outstanding work and checks actually run. If Devin cannot produce a summary, reconstruct it from the diff and task history. Keep partial changes and avoid publishing unfinished work.

## Development environment

Reuse the existing Windows virtual environment. Run Python and pip through `& ./.venv/Scripts/python.exe` and `& ./.venv/Scripts/python.exe -m pip`. Install project Python dependencies there from the committed dependency manifest once it exists. On Linux or CI use the equivalent `.venv/bin/python`. Keep lockfiles in Git and generated dependencies out of Git. Node dependencies belong in the frontend's `node_modules` and AWS tools have their own runtimes. Deployment packages are built for Lambda independently of the Windows environment. End users need only a browser.

## Architecture

Follow DESIGN.md and ROADMAP.md. Keep Python domain logic independent of AWS SDKs, HTTP events and provider SDKs. The application layer owns use cases and persistence contracts. AWS and provider adapters implement those contracts. Put tenant ownership checks in application use cases and use tenant-scoped storage keys. The React client consumes versioned API contracts and never receives AWS credentials. Keep runtime agent adapters separate from Devin and Codex's role as project development tools.

## Git workflow

For both Devin and Codex, publish one independently reviewable change at a time. Assign a single publisher per branch. Check the diff, run the relevant checks, commit just that change, then push that branch immediately. Verify the remote tip matches the new commit before starting the next change. If a push or check fails, resolve it before continuing. At each handoff include the last confirmed remote SHA and check results.

Use separate pull requests for changes that can ship independently. Preserve individual commits when merging dependent changes. For a regression, branch from the affected tip, revert the faulty commit, check the affected paths and publish the fix for review. Preserve shared history. Track any database or infrastructure rollback separately because a Git revert alone cannot restore deployed data.

Keep main ready to deploy. Start each scoped change from current main on a feature branch such as feature/aws-upload. Keep related changes together in small commits and review the diff before opening a pull request into main. Include the scope, checks performed and deployment impact in the PR. Merge through the PR after review. Do not commit directly to main or include local environments, credentials, coursework uploads or generated build output.

When Devin hands work to Codex, continue on the same feature branch. Record its name and whether changes are committed. If the worktree contains unrelated edits, preserve them and use a separate checkout for the new task.

<!-- BEGIN AWS Agent Toolkit rules -->
## AWS project guidance

Adapted from the [AWS starter rules](https://github.com/aws/agent-toolkit-for-aws/blob/main/rules/aws-starter-rules.md). The project budget and repository instructions above take precedence.

- Use the new AWS experience vocabulary of projects and team members. Use AWS Settings for project details, permissions, credits and plan status. Use the AWS Management Console for resources. Leave human access under AWS management.
- Confirm the selected Region in AWS Settings under the project’s Additional info and match the named CLI profile. This project uses Stockholm (`eu-north-1`). Keep regional resources there. Global CloudFront dependencies may require WAF or logs in `us-east-1`. Include those in inventories. Avoid cross-region replication, routing and keys, Lambda@Edge and StackSets.
- For AWS tasks, search the AWS MCP documentation with topic `agent_skills` and retrieve the relevant skill. Use official documentation and the CLI skill catalog when MCP is unavailable. Check regional availability before selecting a service.
- Check plan eligibility and the [supported services](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html) before proposing changes. For unexpected access failures check spend controls and managed policies. Keep the Free plan. Identify cleanup options for any authorized resources and confirm before removing them.
- Keep MCP profiles and machine-specific paths local. The project MCP connection uses read-only mode. CLI commands have separate credentials and permissions.
<!-- END AWS Agent Toolkit rules -->
