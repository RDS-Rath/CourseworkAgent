# Try the studio rubric review

Run this example with [Pantheon Preview 3 for Windows](https://github.com/RDS-Rath/CourseworkAgent/releases/tag/v0.1.0-preview.3).

Create a project with the [studio brief](../studio-floor-plan/Studio%20brief.html). Connect Magnitude, open **Rubric review and submission** in the chat pane and select the brief.

1. Add [the two-slide draft](Studio%20slides.pptx) under **Files to submit** and choose **Review selected files**. It assigns areas to two rooms and gives no visitor route.
2. Expand a slide reference to check the words Pantheon used. The brief asks for a dimensioned 1:50 floor plan and a 300-word rationale. Both should appear as missing.
3. Tick **Export with the listed gaps** and export the ZIP. Open it and compare the PowerPoint with the original. The review sits in `pantheon-review/manifest.json`.
4. Remove the deck. Export should now be locked. Add [the revised four-slide briefing](../studio-handover/reviewed/Studio%20design%20briefing.pptx) and review it on its own.
5. Inspect slide 2 for the room allocations and slide 3 for the visitor route. Slide 4 lists a drawing for handover. The floor plan should still appear as missing. Export the second draft separately.

The model can choose different passages between runs. The percentage beside each criterion is its weight in the brief. Neither deck includes the required drawing or separate rationale.

![Studio rubric review in the desktop app](../../docs/images/studio-rubric-review.png)
