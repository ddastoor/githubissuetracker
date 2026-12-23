import type { GitHubLabel } from '../../api/types';
import { getLabelTextColor, normalizeHexColor } from '../../services/issueService';

export function LabelPill({ label }: { label: Pick<GitHubLabel, 'name' | 'color' | 'description'> }) {
  const bg = normalizeHexColor(label.color);
  const fg = getLabelTextColor(label.color);

  return (
    <span
      title={label.description || label.name}
      style={{ backgroundColor: bg, color: fg }}
      className="inline-flex items-center rounded-full px-2 py-0.5 text-[0.72rem] font-medium leading-tight"
    >
      {label.name}
    </span>
  );
}
