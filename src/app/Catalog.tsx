import { Search } from 'lucide-react';
import { useState } from 'react';
import { KIND_CATALOG, KIND_GROUPS } from '../k8s/kinds';
import type { Kind } from '../k8s/schema';
import { TEMPLATES, type Template } from '../k8s/templates';
import { KindIcon } from '../ui/icons';
import { Modal } from '../ui/Modal';

interface CatalogProps {
  onClose: () => void;
  onKind: (kind: Kind) => void;
  onTemplate: (template: Template) => void;
}

const CARD =
  'flex w-full items-start gap-3 rounded-xl border border-line p-3 text-left transition-colors hover:border-accent hover:bg-accent-soft';

export function Catalog({ onClose, onKind, onTemplate }: CatalogProps) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const matches = (...texts: string[]) =>
    needle === '' || texts.some((text) => text.toLowerCase().includes(needle));

  const templates = TEMPLATES.filter((template) => matches(template.name, template.summary));
  const kinds = KIND_CATALOG.filter((info) => matches(info.kind, info.summary, info.group));

  return (
    <Modal
      title="Add to your project"
      description="Start from a template, or add a single resource."
      onClose={onClose}
    >
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle"
        />
        <input
          type="search"
          data-autofocus
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
          placeholder="Search templates and resource kinds"
          aria-label="Search templates and resource kinds"
          autoComplete="off"
          spellCheck={false}
          className="field pl-9"
        />
      </div>

      {templates.length === 0 && kinds.length === 0 && (
        <p className="py-10 text-center text-[13px] text-muted">
          Nothing matches “{query.trim()}”.
        </p>
      )}

      {templates.length > 0 && (
        <section aria-labelledby="catalog-templates" className="mt-5">
          <h3 id="catalog-templates" className="mb-2 text-xs font-medium text-muted">
            Templates
          </h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {templates.map((template) => (
              <li key={template.id}>
                <button
                  type="button"
                  className={CARD}
                  onClick={() => {
                    onTemplate(template);
                  }}
                >
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold text-ink">
                      {template.name}
                    </span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-muted">
                      {template.summary}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {KIND_GROUPS.map((group) => {
        const inGroup = kinds.filter((info) => info.group === group);
        if (inGroup.length === 0) return null;
        const headingId = `catalog-${group.replace(/\W+/g, '-').toLowerCase()}`;
        return (
          <section key={group} aria-labelledby={headingId} className="mt-5">
            <h3 id={headingId} className="mb-2 text-xs font-medium text-muted">
              {group}
            </h3>
            <ul className="grid gap-2 sm:grid-cols-2">
              {inGroup.map((info) => (
                <li key={info.kind}>
                  <button
                    type="button"
                    className={CARD}
                    onClick={() => {
                      onKind(info.kind);
                    }}
                  >
                    <KindIcon kind={info.kind} className="mt-0.5 size-4 shrink-0 text-accent" />
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold text-ink">{info.kind}</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted">
                        {info.summary}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </Modal>
  );
}
