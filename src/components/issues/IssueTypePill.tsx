import type { GitHubIssueType } from '../../api/types';
import { getIssueTypeDotClass } from '../../services/issueService';

export function IssueTypePill({
  type,
  testId,
}: {
  type: Pick<GitHubIssueType, 'name' | 'color' | 'description'>;
  testId?: string;
}) {
  return (
    <span
      data-testid={testId}
      title={type.description || `Issue type: ${type.name}`}
      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-primary)]"
    >
      <span
        aria-hidden="true"
        className={`h-2 w-2 shrink-0 rounded-full ${getIssueTypeDotClass(type.color)}`}
      />
      <span>{type.name}</span>
    </span>
  );
}
