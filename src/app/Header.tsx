import { Moon, Redo2, ShieldCheck, Sun, Undo2 } from 'lucide-react';
import type { AuditReport } from '../k8s/audit';
import { IconButton } from '../ui/Button';
import { cx } from '../ui/cx';
import { GitHubMark, Logo } from '../ui/icons';
import { REPOSITORY_URL } from './links';
import type { Theme } from './theme';

interface HeaderProps {
  report: AuditReport | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onReview: () => void;
  theme: Theme;
  onToggleTheme: () => void;
}

export function Header({
  report,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onReview,
  theme,
  onToggleTheme,
}: HeaderProps) {
  const tone = report
    ? report.score >= 75
      ? 'text-good bg-good-soft'
      : report.score >= 40
        ? 'text-warn bg-warn-soft'
        : 'text-bad bg-bad-soft'
    : '';

  return (
    <header className="flex h-13 shrink-0 items-center gap-2 border-b border-line bg-surface px-3 sm:px-4">
      <Logo className="size-7 shrink-0" />
      <h1 className="truncate text-sm font-semibold tracking-tight text-ink">
        <span className="sm:hidden">K8s</span>
        <span className="hidden sm:inline">Kubernetes</span> YAML Generator
      </h1>
      <span className="hidden rounded border border-line px-1.5 py-px font-mono text-[11px] text-subtle sm:inline">
        v{__APP_VERSION__}
      </span>

      <div className="ml-auto flex items-center gap-0.5">
        {report && (
          <button
            type="button"
            onClick={onReview}
            aria-label={`Security review: grade ${report.grade}, ${report.score} out of 100`}
            title="Open the security review"
            className={cx(
              'mr-1.5 inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold transition-opacity hover:opacity-80',
              tone,
            )}
          >
            <ShieldCheck aria-hidden className="size-3.5" />
            {report.grade}
            <span className="font-mono font-normal tabular-nums opacity-80">{report.score}</span>
          </button>
        )}
        <IconButton label="Undo" disabled={!canUndo} onClick={onUndo}>
          <Undo2 aria-hidden className="size-4" />
        </IconButton>
        <IconButton label="Redo" disabled={!canRedo} onClick={onRedo}>
          <Redo2 aria-hidden className="size-4" />
        </IconButton>
        <span aria-hidden className="mx-1 h-5 w-px bg-line" />
        <IconButton
          label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          onClick={onToggleTheme}
        >
          {theme === 'dark' ? (
            <Sun aria-hidden className="size-4" />
          ) : (
            <Moon aria-hidden className="size-4" />
          )}
        </IconButton>
        <a
          href={REPOSITORY_URL}
          target="_blank"
          rel="noreferrer"
          aria-label="Source code on GitHub"
          title="Source code on GitHub"
          className="inline-flex size-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-raised hover:text-ink"
        >
          <GitHubMark className="size-4" />
        </a>
      </div>
    </header>
  );
}
