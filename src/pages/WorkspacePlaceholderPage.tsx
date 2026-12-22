import { Link } from 'react-router-dom';
import { FolderGit2, Settings } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function WorkspacePlaceholderPage({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  const { session } = useAuth();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">{description}</p>
      </div>

      <div className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          <FolderGit2 className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          <span>Authenticated as @{session?.user.login}</span>
        </div>
        <p className="text-sm text-[var(--text-secondary)]">
          This section is scheduled for the upcoming milestone release. You can configure your
          appearance, font size, density, and token persistence in Settings right now.
        </p>
        <div>
          <Link
            to="/settings"
            className="touch-btn inline-flex items-center gap-2 rounded-xl bg-[var(--accent-primary)] px-4 text-sm font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)]"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            Open Settings
          </Link>
        </div>
      </div>
    </div>
  );
}
