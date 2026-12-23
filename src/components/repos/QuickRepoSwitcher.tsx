import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  Check,
  ChevronDown,
  FolderGit2,
  Lock,
  Search,
  Star,
  X,
} from 'lucide-react';
import { useGitHub } from '../../context/GitHubContext';
import { useSettings } from '../../context/SettingsContext';
import { filterAndSortRepositories } from '../../services/repoService';

export function QuickRepoSwitcher({
  activeRepo,
  compact = false,
}: {
  activeRepo: string | null;
  compact?: boolean;
}) {
  const { repositories, repoSync } = useGitHub();
  const { settings, recordRecentRepo } = useSettings();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const favSet = useMemo(
    () => new Set(settings.favouriteRepos.map((r) => r.toLowerCase())),
    [settings.favouriteRepos],
  );

  const visibleRepos = useMemo(
    () =>
      filterAndSortRepositories(repositories, {
        query,
        filter: 'all',
        favouriteRepos: settings.favouriteRepos,
        recentRepos: settings.recentRepos,
        defaultRepo: settings.defaultRepo,
      }).slice(0, 25),
    [repositories, query, settings.favouriteRepos, settings.recentRepos, settings.defaultRepo],
  );

  function handleSelect(fullName: string) {
    recordRecentRepo(fullName);
    setOpen(false);
    navigate(`/repos/${fullName}/issues`);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid={compact ? 'mobile-repo-switcher' : 'desktop-repo-switcher'}
        aria-label={activeRepo ? `${activeRepo} — Switch repository` : 'Select repository'}
        className={`touch-btn flex min-w-0 items-center justify-between gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-left text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] ${
          compact ? 'max-w-[68vw]' : 'w-full'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <FolderGit2 className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
          <span className="truncate">{activeRepo || 'Select repository'}</span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-3 pt-12 sm:pt-20"
          role="dialog"
          aria-modal="true"
          aria-label="Switch repository"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xl">
            <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2.5">
              <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search repositories by owner or name…"
                aria-label="Search repositories"
                className="min-h-10 min-w-0 flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close repository switcher"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto divide-y divide-[var(--border-subtle)]">
              {repoSync.state === 'loading' && repositories.length === 0 && (
                <div className="p-4 text-center text-sm text-[var(--text-secondary)]">
                  Loading repositories…
                </div>
              )}

              {repoSync.state !== 'loading' && visibleRepos.length === 0 && (
                <div className="p-4 text-center text-sm text-[var(--text-secondary)]">
                  No matching repositories found.
                </div>
              )}

              {visibleRepos.map((repo) => {
                const isActive =
                  activeRepo !== null &&
                  activeRepo.toLowerCase() === repo.full_name.toLowerCase();
                const isFav = favSet.has(repo.full_name.toLowerCase());
                return (
                  <button
                    key={repo.id}
                    type="button"
                    onClick={() => handleSelect(repo.full_name)}
                    className={`density-row flex w-full items-center justify-between gap-2 text-left hover:bg-[var(--bg-subtle)] ${
                      isActive ? 'bg-[var(--accent-soft)]' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {repo.owner.type === 'Organization' && (
                          <Building2
                            className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                            aria-label="Organization"
                          />
                        )}
                        <span className="truncate text-sm font-medium text-[var(--text-primary)]">
                          {repo.full_name}
                        </span>
                        {repo.private && (
                          <Lock
                            className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                            aria-label="Private"
                          />
                        )}
                      </div>
                      {repo.description && (
                        <p className="truncate text-xs text-[var(--text-secondary)]">
                          {repo.description}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {isFav && (
                        <Star
                          className="h-3.5 w-3.5 fill-amber-400 text-amber-500"
                          aria-label="Favourite"
                        />
                      )}
                      {isActive && (
                        <Check
                          className="h-4 w-4 text-[var(--accent-primary)]"
                          aria-label="Current repository"
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 flex items-center justify-between text-xs">
              <span className="text-[var(--text-muted)]">
                {repositories.length} accessible repo{repositories.length === 1 ? '' : 's'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  navigate('/repos');
                }}
                className="font-medium text-[var(--accent-soft-text)] hover:underline"
              >
                Manage all repositories
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
