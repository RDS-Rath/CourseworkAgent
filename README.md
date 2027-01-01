# Pantheon

A Windows workspace for reading coursework briefs, checking requirements against the source and developing an editable work plan with a local AI model.

**[Download the Windows installer](https://github.com/RDS-Rath/CourseworkAgent/releases/tag/v0.1.0-preview.2)** Â· [Build from source](DESKTOP.md) Â· [Feature list](featurelist.md)

## Example: a community art studio

A spatial design student has a 12 m Ã— 8 m shell to turn into an art studio. The fictional brief asks for a dimensioned floor plan and a 300-word rationale. The room schedule allocates 48 mÂ² to a workshop, 24 mÂ² to a gallery and the rest to storage, circulation and services. [Try the two sample files](examples/studio-floor-plan)

![Dark desktop workspace showing the original studio brief beside three marking criteria, with spatial layout highlighted](docs/images/studio-brief-dark.png)

Clicking **Spatial layout: 40%** highlights the sentence in the brief. The student can then ask for a work plan, request changes and approve a copy under **Work**.

![Dark desktop workspace with the approved studio work plan in the editor and the model conversation beside it](docs/images/studio-plan-dark.png)

The approved document is a plan for completing the assignment. Drawing the floor plan is the student's next task.

## In the current source build

Drop a scanned brief, a Word rubric and supporting spreadsheets into one project. Pantheon reads scanned pages locally on Windows and shows the page or Word section beside a finding. [Try the library assignment](examples/milestone-3) Â· [See a Word citation](docs/images/library-word-citation.png)

Start an agent run with Magnitude. The planner reads your brief, two specialists develop proposals and the reviewer checks them. Answer a question in chat or choose autonomous mode. Pause after a step and pick up after restarting. [See the studio run](docs/images/studio-run-decision.png)

The source build can also remember an OpenAI or Claude API key and a project's tunnel key on your Windows account, if you ask it to. This is implemented but not yet verified. [Setup and limits](DESKTOP.md#saved-keys)

Run a local quality check on an imported spreadsheet saved as CSV or TSV. Pantheon shows the runtime and asks for approval, then flags malformed records by line. [Try the studio audit](examples/table-audit)

Generate a Word handover report or a PowerPoint deck from the project brief. Review the proposed contents, compare revisions and restore earlier drafts in Work. [Try the studio handover](examples/studio-handover)

Open **Rubric review and submission** to compare a finished deck with the brief. Expand a slide reference to read its supporting quote. You can export a draft ZIP with the original files and a record of any gaps. [Compare the two studio decks](examples/studio-review)

Inspect the actual floor plan, check the rationale against a six-rule marking key and export the complete package. [Try the graded studio submission](examples/studio-review/complete)

## Interview walkthrough

Open the studio example from the two included sample files. Select the spatial-layout criterion to highlight its source, ask Magnitude for a plan, then approve the plan into Work. Use the screenshots above to show the same path offline. The public Preview 2 installer still uses the original CourseworkAgent name.

## Try it

Install the unsigned preview on a writable D: drive with WebView2. Open **New project** and drop the two files from the installer's **Examples** folder onto the upload button. **Link a local folder** at the bottom lets you browse a folder and import individual files later. Local AI chat works with Magnitude or Ollama.

Copyright Â© 2026 Rishidevrath Shetty. All rights reserved. [Personal preview licence](LICENSE).
