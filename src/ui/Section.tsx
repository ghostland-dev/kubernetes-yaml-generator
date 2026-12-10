import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx } from './cx';
import { useErrors } from './errors';

interface SectionProps {
  title: string;
  description?: ReactNode;
  /** Short status shown next to the title, e.g. "3 variables". */
  summary?: string;
  /** Model paths edited inside, so a collapsed section can still signal its errors. */
  paths?: readonly string[];
  defaultOpen?: boolean;
  children: ReactNode;
}

/** A collapsible card grouping the fields of one concern. */
export function Section({
  title,
  description,
  summary,
  paths = [],
  defaultOpen = true,
  children,
}: SectionProps) {
  const errors = useErrors();
  const problems = paths.reduce((total, path) => total + errors.under(path).length, 0);

  return (
    <details open={defaultOpen} className="group rounded-xl border border-line bg-surface">
      <summary className="flex items-center gap-2.5 rounded-xl px-4 py-3 select-none sm:px-5">
        <ChevronRight
          aria-hidden
          className="size-4 shrink-0 text-subtle transition-transform group-open:rotate-90"
        />
        <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
        {summary && <span className="text-xs text-subtle">{summary}</span>}
        {problems > 0 && (
          <span className="ml-auto rounded-full bg-bad-soft px-2 py-0.5 text-[11px] font-medium text-bad">
            {problems} {problems === 1 ? 'problem' : 'problems'}
          </span>
        )}
      </summary>
      <div className="px-4 pb-5 sm:px-5">
        {description && (
          <p className="mb-4 max-w-prose text-xs leading-relaxed text-subtle">{description}</p>
        )}
        {children}
      </div>
    </details>
  );
}

/** Two-column grid that most forms lay their fields out on. */
export function FieldGrid({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx('grid grid-cols-1 gap-x-4 gap-y-4 @md:grid-cols-2', className)}>
      {children}
    </div>
  );
}

/** A heading for a group of fields inside a section. */
export function Subheading({ children }: { children: ReactNode }) {
  return <h4 className="mb-2 text-xs font-medium text-muted">{children}</h4>;
}
