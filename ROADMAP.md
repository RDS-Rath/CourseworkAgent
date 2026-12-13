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

## First Devin task

Read DESIGN.md and AGENTS.md. Implement the browser upload and status flow in small steps. Use the existing .venv for Python. Put the cloud resources in a Terraform stack with Cognito, private S3, Lambda and DynamoDB. Give the React UI an explicitly labelled synthetic mode for development. Keep live model execution disabled during this milestone. Leave changes ready for review in the repository.

Acceptance for this task requires an authenticated user to create an assignment, upload an allowed file using a short-lived signed S3 POST with a size limit, and reopen the dashboard to see the persisted status. Derive ownership from validated authentication. A second tenant must be unable to access the assignment. Report observed upload status from the cloud and keep unprocessed work distinct from verified work. Document installation, deployment, billing assumptions and cleanup.

Next add durable import jobs, source citations and the fixture workflow. Then add scoped MCP, live hosted agent adapters and isolated verification. Add the funded infrastructure experiments after the serverless baseline has measurable usage and reliability.
