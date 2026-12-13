# CourseworkAgent

The first milestone is a browser workspace for coursework briefs. Users sign in, create an assignment, upload one file and reopen the dashboard to check receipt. The dashboard supports search, status filters and retries. Uploaded means S3 reported the expected byte count. Content analysis, agent execution, RAG and verification are future milestones in [ROADMAP.md](ROADMAP.md).

## Review a brief

Expand an uploaded assignment and choose **Review requirements**. The authenticated API reads UTF-8 TXT, Markdown, HTML or HTM files up to 256 KiB on demand. HTML is parsed as text only: head, script, style and template content is ignored, and block elements and table cells are reviewed separately. The response returns rule-based matches for deadlines, deliverables, constraints and assessment weights with line numbers (the start line of the block for HTML) and a SHA-256 fingerprint of the original bytes. Mandatory wording such as must, need to, have to, required to and a leading Ensure counts as a constraint. Suggestions such as should, could and can do not. Review the original for missed instructions. The response marks truncation at 80 matches or 500 characters per quote. PDF, DOCX and ZIP support currently covers upload only.

## Generate drafts with a hosted model (offline pipeline, not wired to the API)

`coursework_agent.entrypoints.agent` runs a five-step pipeline over one TXT, Markdown or HTML brief. Each step is one provider call: planner, author, critic, reviser and grader. The brief is indexed in memory and read only through the scoped MCP `knowledge.search` and `knowledge.open` tools. A short brief (up to 256 chunks and 24,000 characters) is read in full, including lines no rule flagged. A longer one is sampled and searched, and the result says so.

- `run_generation(provider, filename, content)` takes any object with `complete(role: str, prompt: str) -> str` and returns `{"status": "complete" | "incomplete" | "failed", "artifacts": {...}, "trace": {...}}`.
- `run_hosted_generation(filename, content, *, consent)` builds the hosted provider first. It reads `CA_*` settings from the root `.env` and from the process environment. Non-empty process values win. It fails closed unless `CA_PROVIDER=openai-compatible`, `CA_MODEL`, `CA_API_URL` (https, no credentials), and `CA_API_KEY` are set, `CA_MAX_CALLS` is at least 5 and `consent=True`. Consent means you agree to send the brief and the generated drafts to that provider.
- Copy `.env.example` to `.env` and fill it in. `.env` is ignored by Git. The code never logs its contents, and the tests use only synthetic files.
- The provider uses HTTPS chat completions, follows no redirects, and counts every attempt against `CA_MAX_CALLS`. A response cut off at `CA_MAX_OUTPUT_TOKENS` is an error, not a partial result.

Results:

- **Deliverables:** one Markdown document per planned deliverable, each with a SHA-256, the brief lines it cites, and automated checks. Citations to sources that were not retrieved are removed and recorded. Anything only the student can supply is left as `[TO BE COMPLETED BY STUDENT: ...]`. Claims of consent, approvals or work performed are flagged, never assumed.
- **Plan:** when the brief lets the student choose between options, the planner picks one feasible route and records it as an assumption to confirm. Optional guidance is kept apart from criteria. Related checks are grouped, up to 8 deliverables and 20 criteria. Anything over the limit is listed as not evaluated and the status becomes `incomplete`.
- **Assessment:** formative, with a Met, Partly met, Not met or Cannot judge verdict per criterion and the evidence cited. It gives no marks. If the brief states weights, they are shown as context only. Unused options and optional guidance are not penalised.
- **Trace:** brief hash, coverage, evidence labels with chunk IDs and lines, what each role saw, tool calls, and a hash, size and role for each provider call. Prompts and outputs are not stored.

## Try the dashboard

For development, use Node 24 and npm 11. From the repository root in PowerShell run

```powershell
npm ci --prefix frontend
$env:VITE_DEMO = "true"
npm run dev --prefix frontend
```

Open the loopback URL printed by Vite. New workspaces start empty. Select **Open a review** to read a run file in the browser, answer questions and export draft revisions. Save replies before closing the tab. Demo mode stores assignment metadata in browser local storage. File bytes stay on the device. Use a fresh shell for the production build or explicitly set VITE_DEMO to false.

## Check the API

Use Python 3.13 and the repository virtual environment. Create it with `py -3.13 -m venv .venv` on a fresh Windows checkout. The tests use Moto and generated RSA keys to exercise the Lambda handler, JWT validation, database and storage adapters.

```powershell
& ./.venv/Scripts/python.exe -m pip install -r backend/requirements.txt "moto[s3,dynamodb]==5.2.7"
$env:PYTHONPATH = "backend/src"
& ./.venv/Scripts/python.exe -m unittest discover -s backend/tests -v
```

## Prepare the AWS stack

The project has a £0 out-of-pocket budget. Use demo mode until you have confirmed an active Free plan. Keep paid services, paid upgrades and automatic upgrade triggers disabled. See [AWS plan conditions](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html).

Use Terraform 1.6 or later and a current AWS CLI v2 with permission for `freetier:GetAccountPlanState`. Use the same AWS profile for both tools. Normal Terraform plans check the live account type, status and identity. A missing CLI, denied lookup, paid plan or account mismatch blocks planning. Always use a fresh full plan. A saved plan or targeted operation can skip this check. It cannot limit an AWS bill or detect later changes to your plan.

The default deployment region is London. Build the Linux package before validation. The package script downloads pinned binary wheels for Lambda and copies the Python application into dist/api.zip.

```powershell
& ./.venv/Scripts/python.exe backend/package_lambda.py
terraform -chdir=infra init
terraform -chdir=infra validate
terraform -chdir=infra plan
```

Review the plan and account billing limits. The stack uses a public Lambda function URL with Cognito token verification in the handler. Requests consume compute even when rejected. S3 storage, requests, logs, data transfer and usage above applicable allowances can incur charges. DynamoDB uses five provisioned read and five write units. Keep Terraform state private and retain it for updates and cleanup.

## Deploy a private beta

The following commands create AWS resources and publish the web build. Terraform generates the callback origin and public client configuration. Invite users through the Cognito console for the pool in the output. This is an invite-only configuration.

```powershell
terraform -chdir=infra apply
if ($LASTEXITCODE -ne 0) { throw "Deployment stopped" }
$config = terraform -chdir=infra output -json frontend_config | ConvertFrom-Json
$env:VITE_API_URL = $config.VITE_API_URL
$env:VITE_USER_POOL_ID = $config.VITE_USER_POOL_ID
$env:VITE_CLIENT_ID = $config.VITE_CLIENT_ID
$env:VITE_AUTH_URL = $config.VITE_AUTH_URL
$env:VITE_DEMO = "false"
npm ci --prefix frontend
npm run build --prefix frontend
if ($LASTEXITCODE -ne 0) { throw "Dashboard build failed" }
$bucket = terraform -chdir=infra output -raw web_bucket
aws s3 sync frontend/dist/ "s3://$bucket/" --exclude index.html
aws s3 cp frontend/dist/index.html "s3://$bucket/index.html" --cache-control "no-cache"
terraform -chdir=infra output -raw dashboard
```

Check sign-in from the CloudFront address. Upload a small PDF, DOCX, TXT, MD, HTML, HTM or ZIP (up to 10 MiB) and reopen the dashboard in another session. The API creates a tenant-scoped record and issues a five-minute S3 form restricted to its object key and declared size. Opening a pending item through the API checks storage. The dashboard does this on load and refresh. If a transfer failed, expand the row and select Resume upload with the original file. File type checks use extensions at intake. Treat the bytes as untrusted until the ingestion stage validates them.

## Cleanup

Export any needed assignments and account data before retiring the stack. Empty only the two buckets created by this stack after confirming their names in Terraform state. Review `terraform -chdir=infra plan -destroy` and use `terraform -chdir=infra destroy` when ready to retire the deployment. This also removes the user pool and assignment table.


## Answer questions and request a second review

Build the frontend first. Keep the brief, original results and all subsequent reviews in a private location excluded from Git. The local viewer serves one selected run on a random loopback URL. It never serves the containing directory. To use it from the repository root in PowerShell, set $results and $brief to the respective file paths and run

```powershell
$env:PYTHONPATH = "backend/src"
& ./.venv/Scripts/python.exe backend/review_server.py --results $results --brief $brief
```

Without a provider flag the viewer works offline. **Questions** separates feedback on criteria from requests for specific missing text. Reply to the questions you can verify. Draft answers appear immediately in **Drafts**. **Save replies** exports a private file bound to this version. Use **Resume from file** to load it again. The original assessment still applies to the original drafts.

For an explicitly authorised local session add either `--enable-codex-review` (signed-in Codex CLI) or `--enable-hosted-review` (configured HTTPS provider). These are local development options. Open the printed address, choose **Revise and reassess** and confirm to send the brief, drafts and replies to the selected provider. This uses three calls and can consume quota or incur charges. The server preserves the plan, checks the source fingerprint and creates a new review file next to the original. Only runs with full source coverage support revisions. Keep the address private and stop the process when done.

For a standalone offline copy use `--results $results --export $output` with a new HTML filename. This file contains the private work and brief excerpts. Keep it private. It cannot run live agents.
