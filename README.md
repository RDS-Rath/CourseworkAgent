# CourseworkAgent

CourseworkAgent turns a coursework guide into a plan, draft deliverables and feedback linked to the original instructions. The goal is a browser workspace where students choose a direction, review the outline and supply only the evidence that needs their input.

**Development status** · The [working preview branch](https://github.com/RDS-Rath/CourseworkAgent/tree/feature/approved-run) contains the application. The default branch is still at the planning stage. The browser demo works without an AWS account or model key. Live generation and grading run separately from the cloud upload API.

[Feature checklist](feturelist.md) · [Roadmap](ROADMAP.md) · [Architecture](DESIGN.md) · [Contributor workflow](AGENTS.md)

## Try it locally

Use Node 24 and npm 11 in a new checkout. The following PowerShell commands select the preview branch and start a synthetic dashboard.

```powershell
git clone --branch feature/approved-run https://github.com/RDS-Rath/CourseworkAgent.git
Set-Location CourseworkAgent
npm ci --prefix frontend
$env:VITE_DEMO = "true"
npm run dev --prefix frontend
```

1. Open the local address printed by Vite. The empty dashboard is intentional.
2. Choose **Open a review** and select `frontend/fixtures/synthetic-results.json` from the checkout. This opens saved synthetic work without contacting a model.
3. Use **Topic** to choose a direction, edit an outline and approve it. Offline mode keeps this local. Compare **Feedback** with **Drafts**. Open an individual draft, then use the in-app Back button to return to its parent. **Plan** shows assumptions and requirements. **Sources** shows available passages. Older reports may only include excerpts.
4. Select the CourseworkAgent logo to return home. Stop the development server with Ctrl+C. Use a fresh shell for a production build.

## How the pieces fit

| Component | Responsibility |
| --- | --- |
| React and TypeScript | Assignment dashboard, review screens and document previews |
| Python domain and application layers | Extract requirements, scope evidence, orchestrate roles and validate outcomes |
| Internal retrieval and MCP | Find and open passages in the supplied document with source identifiers |
| Agent adapters | A planner, author, critic, reviser and grader produce evidence-linked formative feedback |
| Terraform and AWS adapters | Cognito authentication, scoped S3 upload, Lambda handlers and DynamoDB metadata |

The dashboard and the generation pipeline are separate today. The planned hosted workflow will connect them. Feedback identifies missing evidence and cannot award an official university grade.

## Check a development checkout

Run from the project root. On Windows with Python 3.13, create the virtual environment only if it does not already exist.

```powershell
if (-not (Test-Path .venv)) { py -3.13 -m venv .venv }
& ./.venv/Scripts/python.exe -m pip install -r backend/requirements.txt "moto[s3,dynamodb]==5.2.7"
$env:PYTHONPATH = "backend/src"
& ./.venv/Scripts/python.exe -m unittest discover -s backend/tests
node frontend/tests/results.check.mjs
npm run build --prefix frontend
```

## Privacy and cost

Use synthetic files for demos, tests and screenshots. Keep private coursework, provider credentials, generated outputs and the root `.env` out of Git. The demo needs no credentials. Consult the [preview setup notes](https://github.com/RDS-Rath/CourseworkAgent/blob/feature/approved-run/README.md) for optional provider configuration and limits.

The project has a **£0 AWS spending budget**. The quickstart does not deploy infrastructure. Leave AWS resources unprovisioned until plan eligibility, service limits and deployment permission are confirmed.
