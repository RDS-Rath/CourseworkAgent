# Coding workflow

Use Devin first for implementation tasks. Start one scoped task at a time and give it the relevant acceptance criteria from ROADMAP.md. Keep working changes in this repository so Codex can continue from the same files.

If Devin reports a daily or weekly quota limit, let it stop and use Codex for the rest of the task. Capture any available summary, inspect the working tree and diff, and finish from the last usable change. A quota failure requires no fresh session or paid upgrade. If Devin is still editing, wait for it to stop before Codex edits the same files. Use Devin again for a later task once its allowance resets.

At each handoff, record the current objective, working directory or branch, files changed, outstanding work and checks actually run. If Devin cannot produce a summary, reconstruct it from the diff and task history. Keep partial changes and avoid publishing unfinished work.

## Development environment

Reuse the existing Windows virtual environment. Run Python and pip through `& ./.venv/Scripts/python.exe` and `& ./.venv/Scripts/python.exe -m pip`. Install project Python dependencies there from the committed dependency manifest once it exists. On Linux or CI use the equivalent `.venv/bin/python`. Keep lockfiles in Git and generated dependencies out of Git. Node dependencies belong in the frontend's `node_modules` and AWS tools have their own runtimes. Deployment packages are built for Lambda independently of the Windows environment. End users need only a browser.

## Architecture

Follow DESIGN.md and ROADMAP.md. Keep Python domain logic independent of AWS SDKs, HTTP events and provider SDKs. The application layer owns use cases and persistence contracts. AWS and provider adapters implement those contracts. Put tenant ownership checks in application use cases and use tenant-scoped storage keys. The React client consumes versioned API contracts and never receives AWS credentials. Keep runtime agent adapters separate from Devin and Codex's role as project development tools.
