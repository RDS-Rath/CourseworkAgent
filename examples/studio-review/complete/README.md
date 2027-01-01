# Grade the complete studio submission

Run this example with [Pantheon Preview 3 for Windows](https://github.com/RDS-Rath/CourseworkAgent/releases/tag/v0.1.0-preview.3).

Create a project with [the studio brief](../../studio-floor-plan/Studio%20brief.html) and [the supplementary demo marking key](Assessment%20rubric.txt). The original brief sets weights of 40%, 35% and 25%. I wrote the six scoring rules separately for this example so the grade is reproducible.

Open **Rubric review and submission**. Select both sources. Add [the dimensioned drawing](Dimensioned%20floor%20plan.svg) and [the rationale](Design%20rationale.txt) under **Files to submit**. Choose **Review selected files**. Open a rule to see its evidence, or open **Inspect Dimensioned floor plan.svg** to view the sheet.

| Submission | Expected grade |
| --- | --- |
| Rationale alone | 25/100. The plan is missing. |
| Both files, with the shell rectangle changed from 240 mm to 234 mm wide | 80/100. The printed dimension label still says 12 m, but the geometry fails the size check. |
| Both original files | 100/100 against this key. The shell is 240 × 160 mm on paper, the line is 20 mm long and the rationale contains 300 words. |

Export the complete submission. Open the ZIP to find the original two files and `pantheon-review/manifest.json` with their hashes, the score and evidence for each rule. The brief and the marking key stay in the project.

![Formative grade with all six checks](../../../docs/images/studio-grade.png)

The inspector measures supported static SVG shapes and reads visible text labels. It does not establish colour contrast, accessibility compliance or the academic quality of the proposal. The score reflects only the six listed rules. In a text assignment with explicit alternative score bands, the reviewer can choose a listed band with a verifiable quotation. A weights-only brief gives feedback without a numerical mark.

[See the installed preview with the plan missing](../../../docs/images/studio-missing-plan.png)
