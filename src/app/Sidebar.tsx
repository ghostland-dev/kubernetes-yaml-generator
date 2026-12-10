import { Plus, Trash2 } from 'lucide-react';
import type { Resource } from '../k8s/schema';
import type { Issue } from '../k8s/validate';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { KindIcon } from '../ui/icons';

interface SidebarProps {
  resources: readonly Resource[];
  selectedId: string | null;
  issues: ReadonlyMap<string, readonly Issue[]>;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onClear: () => void;
}

export function Sidebar({ resources, selectedId, issues, onSelect, onAdd, onClear }: SidebarProps) {
  return (
    <nav aria-label="Resources" className="flex min-h-0 flex-1 flex-col bg-surface">
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-3">
        <h2 className="pl-1 text-[13px] font-semibold text-ink">
          Resources
          {resources.length > 0 && (
            <span className="ml-1.5 font-mono text-xs font-normal text-subtle tabular-nums">
              {resources.length}
            </span>
          )}
        </h2>
        <Button variant="primary" size="sm" onClick={onAdd}>
          <Plus aria-hidden className="size-3.5" />
          Add
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {resources.length === 0 ? (
          <p className="px-2 py-3 text-xs leading-relaxed text-subtle">
            Nothing yet. Add a resource or start from a template.
          </p>
        ) : (
          <ul className="space-y-0.5">
            {resources.map((resource) => {
              const active = resource.id === selectedId;
              const problems = issues.get(resource.id)?.length ?? 0;
              return (
                <li key={resource.id}>
                  <button
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => {
                      onSelect(resource.id);
                    }}
                    className={cx(
                      'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors',
                      active ? 'bg-accent-soft' : 'hover:bg-raised',
                    )}
                  >
                    <KindIcon
                      kind={resource.kind}
                      className={cx('size-4 shrink-0', active ? 'text-accent' : 'text-subtle')}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-[13px] text-ink">
                        {resource.name || <span className="text-subtle">unnamed</span>}
                      </span>{' '}
                      <span className="block truncate text-[11px] text-subtle">
                        {resource.kind}
                      </span>
                    </span>{' '}
                    {problems > 0 && (
                      <span
                        aria-label={`${problems} ${problems === 1 ? 'problem' : 'problems'}`}
                        className="rounded-full bg-bad-soft px-1.5 py-px font-mono text-[11px] font-medium text-bad tabular-nums"
                      >
                        {problems}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="shrink-0 border-t border-line p-2">
        {resources.length > 0 && (
          <Button variant="danger" size="sm" className="w-full justify-start" onClick={onClear}>
            <Trash2 aria-hidden className="size-3.5" />
            Remove all
          </Button>
        )}
        <p className="px-2.5 pt-2 pb-1 text-[11px] leading-relaxed text-subtle">
          Runs entirely in your browser. Nothing is uploaded.
        </p>
      </div>
    </nav>
  );
}
