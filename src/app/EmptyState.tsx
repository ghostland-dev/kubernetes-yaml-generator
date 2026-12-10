import { ArrowRight, FileCheck2, Lock, Plus, ShieldCheck } from 'lucide-react';
import { TEMPLATES, type Template } from '../k8s/templates';
import { Button } from '../ui/Button';

interface EmptyStateProps {
  onTemplate: (template: Template) => void;
  onBrowse: () => void;
}

const PROMISES = [
  {
    icon: ShieldCheck,
    title: 'Secure by default',
    text: 'New workloads run as non-root with a read-only filesystem, no capabilities and resource limits.',
  },
  {
    icon: FileCheck2,
    title: 'Checked as you type',
    text: 'Names, quantities and references are validated, and every resource is reviewed against the Pod Security Standards.',
  },
  {
    icon: Lock,
    title: 'Private',
    text: 'Everything runs in this tab. There is no backend, no tracking and no third-party request.',
  },
];

/** What the editor pane shows before the project has any resource. */
export function EmptyState({ onTemplate, onBrowse }: EmptyStateProps) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
      <h2 className="text-2xl font-semibold tracking-tight text-balance text-ink sm:text-3xl">
        Production-ready Kubernetes manifests, without the boilerplate.
      </h2>
      <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-muted">
        Describe your workload in a form and get clean, validated YAML with a security review
        alongside it.
      </p>

      <div className="mt-8 flex items-center justify-between gap-4">
        <h3 className="text-xs font-medium text-muted">Start from a template</h3>
        <Button variant="secondary" size="sm" onClick={onBrowse}>
          <Plus aria-hidden className="size-3.5" />
          Add a single resource
        </Button>
      </div>
      <ul className="mt-3 grid gap-2.5 sm:grid-cols-2">
        {TEMPLATES.map((template) => (
          <li key={template.id}>
            <button
              type="button"
              onClick={() => {
                onTemplate(template);
              }}
              className="group flex h-full w-full items-start gap-3 rounded-xl border border-line bg-surface p-4 text-left transition-colors hover:border-accent"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">{template.name}</span>
                <span className="mt-1 block text-[13px] leading-relaxed text-muted">
                  {template.summary}
                </span>
              </span>
              <ArrowRight
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-subtle transition-[color,translate] group-hover:translate-x-0.5 group-hover:text-accent"
              />
            </button>
          </li>
        ))}
      </ul>

      <dl className="mt-10 grid gap-6 border-t border-line pt-8 sm:grid-cols-3">
        {PROMISES.map(({ icon: Icon, title, text }) => (
          <div key={title}>
            <dt className="flex items-center gap-2 text-[13px] font-semibold text-ink">
              <Icon aria-hidden className="size-4 text-accent" />
              {title}
            </dt>
            <dd className="mt-1.5 text-xs leading-relaxed text-muted">{text}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
