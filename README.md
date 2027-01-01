# Pantheon

Pantheon is a Windows coursework workspace. Start with a brief, follow each requirement back to its source, work with local AI agents and check the finished files against the rubric.

**[Download Pantheon Preview 3 for Windows x64](https://github.com/RDS-Rath/CourseworkAgent/releases/download/v0.1.0-preview.3/Pantheon-0.1.0-preview.3-windows-x64-setup.exe)** · [Release notes and checksum](https://github.com/RDS-Rath/CourseworkAgent/releases/tag/v0.1.0-preview.3)

The unsigned installer requires WebView2 and a writable D: drive. Open **CourseworkAgent.exe** in the install folder to launch Pantheon. For AI chat, connect Magnitude, Ollama or your own provider in Settings. The included studio scoring demo runs locally without a model account.

## Try the studio demo

A design brief asks for a 1:50 floor plan and a 300-word rationale. The installer includes the brief, a supplementary demo marking key and two finished files under **Examples → Community art studio**.

1. Create a project with **Studio brief.html** and **Assessment rubric.txt**.
2. Open **Rubric review and submission** and select both sources. Add **Design rationale.txt** on its own. The drawing is missing and the rationale earns 25/100.
3. Add **Dimensioned floor plan.svg** and review again. Expand a rule to see its evidence or inspect the drawing itself. The complete pair earns 100/100 against the six demo checks.
4. Export the ZIP. It contains the two original files and a manifest with their hashes, the marks and the supporting evidence.

![Pantheon showing the floor plan beside the original studio brief](docs/images/studio-inspection.png)

![Six studio grading checks with their marks in the desktop app](docs/images/studio-grade.png)

## What else can I try?

- Import an assignment folder, scanned PDF, Word rubric or spreadsheet. Follow citations back to their pages or sections. [Library assignment](examples/milestone-3)
- Approve a work plan, answer an agent in chat and resume a paused run. [Studio agent run](docs/images/studio-run-decision.png)
- Run an approved local table audit and inspect the row behind a failure. [Audit examples](examples/table-audit)
- Generate and revise Word, PowerPoint, Python and notebook files. [Studio handover](examples/studio-handover)

[Windows guide](DESKTOP.md) · [Milestones and remaining work](featurelist.md) · [Architecture](DESIGN.md) · [Build log](docs/build-log.md)

Copyright © 2026 Rishidevrath Shetty. All rights reserved. [Personal preview licence](LICENSE).
