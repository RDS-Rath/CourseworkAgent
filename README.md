# CourseworkAgent

A Windows workspace for reading coursework briefs, checking requirements against the source and developing an editable work plan with a local AI model.

**[Download the Windows installer](https://github.com/RDS-Rath/CourseworkAgent/releases/tag/v0.1.0-preview.2)** · [Build from source](DESKTOP.md) · [Feature list](featurelist.md)

## Example: a community art studio

A spatial design student has a 12 m × 8 m shell to turn into an art studio. The fictional brief asks for a dimensioned floor plan and a 300-word rationale. The room schedule allocates 48 m² to a workshop, 24 m² to a gallery and the rest to storage, circulation and services. [Try the two sample files](examples/studio-floor-plan)

![Dark desktop workspace showing the original studio brief beside three marking criteria, with spatial layout highlighted](docs/images/studio-brief-dark.png)

Clicking **Spatial layout: 40%** highlights the sentence in the brief. The student can then ask for a work plan, request changes and approve a copy under **Work**.

![Dark desktop workspace with the approved studio work plan in the editor and the model conversation beside it](docs/images/studio-plan-dark.png)

The approved document is a plan for completing the assignment. Drawing the floor plan is the student's next task.

## Try it

Install the unsigned preview on a writable D: drive with WebView2. Open **New project** and drop the two files from the installer's **Examples** folder onto the upload button. **Link a local folder** at the bottom lets you browse a folder and import individual files later. Local AI chat works with Magnitude or Ollama.

Copyright © 2026 Rishidevrath Shetty. All rights reserved. [Personal preview licence](LICENSE).
