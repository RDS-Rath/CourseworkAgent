import { countLabel } from "../projectMeta";
import { problemText } from "../sources/intake";
import type { IntakeNotice as IntakeNoticeData } from "../sources/useSourceIntake";

interface IntakeNoticeProps {
  notice: IntakeNoticeData;
  onDismiss: () => void;
}

export default function IntakeNotice({ notice, onDismiss }: IntakeNoticeProps) {
  const summary =
    notice.added > 0
      ? `Added ${countLabel(notice.added, "source")} to “${notice.projectTitle}”.`
      : "No sources were added.";
  const problems = [
    ...notice.rejected.map((item, index) => ({
      key: `rejected-${index}`,
      text: `${item.filename}: ${problemText(item.problem)}`,
    })),
    ...notice.renamed.map((item, index) => ({
      key: `renamed-${index}`,
      text: `${item.from}: Saved as “${item.to}” because that name was already in this project.`,
    })),
  ];

  return (
    <div className={notice.added === 0 ? "intake-notice is-error" : "intake-notice"} role="status">
      <div className="intake-text">
        <p>{summary}</p>
        {problems.length > 0 && (
          <ul>
            {problems.map((item) => (
              <li key={item.key}>{item.text}</li>
            ))}
          </ul>
        )}
      </div>
      <button type="button" className="btn btn-secondary btn-small" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  );
}
