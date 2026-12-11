import {
  CircleAlert,
  CircleCheck,
  Copy,
  Download,
  FileArchive,
  Link2,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { AuditReport } from '../../k8s/audit';
import { buildArchive, BUNDLE_BASENAME, fileNameFor } from '../../k8s/export';
import type { Resource } from '../../k8s/schema';
import { encodeShareFragment, hasSecretValues } from '../../k8s/share';
import type { Issue } from '../../k8s/validate';
import { bundleToYaml, toYaml } from '../../k8s/yaml';
import { Button, IconButton } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Segmented } from '../../ui/fields';
import { Architecture } from '../map/Architecture';
import { copy, download, shareUrl } from './actions';
import { SecurityReview } from './SecurityReview';
import { YamlView } from './YamlView';

export type OutputTab = 'yaml' | 'review' | 'map';
type Scope = 'selected' | 'all';

/** A status message that clears itself after a moment. */
function useFlash(): [string, (message: string) => void] {
  const [message, setMessage] = useState('');
  const timer = useRef<number | undefined>(undefined);

  const flash = useCallback((text: string) => {
    window.clearTimeout(timer.current);
    setMessage(text);
    timer.current = window.setTimeout(() => {
      setMessage('');
    }, 3200);
  }, []);

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
    },
    [],
  );

  return [message, flash];
}

interface OutputPanelProps {
  resources: readonly Resource[];
  selected: Resource | null;
  issues: ReadonlyMap<string, readonly Issue[]>;
  report: AuditReport;
  tab: OutputTab;
  onTab: (tab: OutputTab) => void;
  /** Selects a resource and brings its form into view. */
  onOpen: (resourceId: string) => void;
  /** Selects a resource without leaving the panel. */
  onSelect: (resourceId: string) => void;
  onChange: (resource: Resource) => void;
}

export function OutputPanel({
  resources,
  selected,
  issues,
  report,
  tab,
  onTab,
  onOpen,
  onSelect,
  onChange,
}: OutputPanelProps) {
  const [scope, setScope] = useState<Scope>('selected');
  const [expanded, setExpanded] = useState(false);
  const [status, flash] = useFlash();
  const tabsId = useId();

  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [expanded]);

  // What the code view holds: one resource, or the whole project in a single file.
  const single =
    resources.length === 1 ? (resources[0] ?? null) : scope === 'selected' ? selected : null;
  const yaml = useMemo(
    () => (single ? toYaml(single) : bundleToYaml(resources)),
    [single, resources],
  );
  const fileName = single ? fileNameFor(single) : `${BUNDLE_BASENAME}.yaml`;

  const empty = resources.length === 0;
  const problems = [...issues.values()].reduce((total, list) => total + list.length, 0);
  const firstInvalid = resources.find((resource) => issues.has(resource.id));
  const flagged = report.findings.filter((finding) => finding.severity !== 'info').length;

  const tabs: { id: OutputTab; label: string }[] = [
    { id: 'yaml', label: 'YAML' },
    { id: 'review', label: 'Security review' },
    { id: 'map', label: 'Architecture' },
  ];

  return (
    <section
      aria-label="Output"
      className={cx(
        '@container flex flex-col bg-surface',
        // Full screen covers the whole app, which leaves room for a demo.
        expanded ? 'fixed inset-0 z-40' : 'relative min-h-0 flex-1',
      )}
    >
      <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-line px-3 sm:px-4">
        <div role="tablist" aria-label="Output" className="flex h-full items-stretch gap-1">
          {tabs.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`${tabsId}-${id}`}
              aria-selected={tab === id}
              aria-controls={`${tabsId}-panel`}
              onClick={() => {
                onTab(id);
              }}
              className={cx(
                '-mb-px inline-flex items-center gap-2 border-b-2 px-2 text-[13px] font-medium transition-colors',
                tab === id
                  ? 'border-accent text-ink'
                  : 'border-transparent text-muted hover:text-ink',
              )}
            >
              {label}
              {id === 'review' && !empty && (
                <span
                  className={cx(
                    'rounded-full px-1.5 py-px font-mono text-[11px] tabular-nums',
                    flagged === 0 ? 'bg-good-soft text-good' : 'bg-warn-soft text-warn',
                  )}
                >
                  {flagged === 0 ? report.grade : flagged}
                </span>
              )}
            </button>
          ))}
        </div>
        {tab === 'yaml' && selected && resources.length > 1 && (
          <Segmented
            label="Show"
            value={scope}
            onChange={setScope}
            options={[
              { value: 'selected', label: 'Selected' },
              { value: 'all', label: `All ${resources.length}` },
            ]}
          />
        )}
        {(tab === 'map' || expanded) && (
          <IconButton
            label={expanded ? 'Exit full screen' : 'Full screen'}
            onClick={() => {
              setExpanded(!expanded);
            }}
          >
            {expanded ? (
              <Minimize2 aria-hidden className="size-4" />
            ) : (
              <Maximize2 aria-hidden className="size-4" />
            )}
          </IconButton>
        )}
      </div>

      {tab === 'yaml' && (
        <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-3 sm:px-4">
          <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted">
            {empty ? 'No resources yet' : fileName}
          </span>
          <div className="flex shrink-0 items-center">
            <Button
              variant="ghost"
              size="sm"
              disabled={empty}
              onClick={() => {
                void copy(yaml).then((ok) => {
                  flash(ok ? 'Copied to clipboard' : 'Copy failed: select the text instead');
                });
              }}
            >
              <Copy aria-hidden className="size-3.5" />
              Copy
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={empty}
              title={`Download ${fileName}`}
              onClick={() => {
                download(fileName, yaml, 'text/yaml');
                flash(`Saved ${fileName}`);
              }}
            >
              <Download aria-hidden className="size-3.5" />
              Download
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={empty}
              title="One file per resource, with a kustomization.yaml"
              onClick={() => {
                const archive = buildArchive(resources);
                download(`${BUNDLE_BASENAME}.zip`, archive.slice().buffer, 'application/zip');
                flash(`Saved ${BUNDLE_BASENAME}.zip`);
              }}
            >
              <FileArchive aria-hidden className="size-3.5" />
              Zip
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={empty}
              title="Copy a link that reopens this project"
              onClick={() => {
                const redacted = hasSecretValues(resources);
                void copy(shareUrl(encodeShareFragment(resources))).then((ok) => {
                  flash(
                    ok
                      ? `Link copied${redacted ? ', without secret values' : ''}`
                      : 'Could not copy the link',
                  );
                });
              }}
            >
              <Link2 aria-hidden className="size-3.5" />
              Share
            </Button>
          </div>
        </div>
      )}

      <div
        role="tabpanel"
        id={`${tabsId}-panel`}
        aria-labelledby={`${tabsId}-${tab}`}
        className={cx('min-h-0 flex-1 overflow-auto', tab === 'review' && 'bg-canvas')}
      >
        {tab === 'map' ? (
          <Architecture
            resources={resources}
            selected={selected}
            onSelect={onSelect}
            onOpen={(id) => {
              setExpanded(false);
              onOpen(id);
            }}
            onChange={onChange}
          />
        ) : tab === 'review' ? (
          <SecurityReview report={report} empty={empty} onOpen={onOpen} />
        ) : empty ? (
          <p className="p-6 font-mono text-[12.5px] text-subtle">
            # Your manifests will appear here.
          </p>
        ) : (
          <YamlView yaml={yaml} />
        )}
      </div>

      {/* Always mounted so screen readers announce each new message. */}
      <p
        role="status"
        className={cx(
          'pointer-events-none absolute bottom-12 left-1/2 max-w-[calc(100%-2rem)] -translate-x-1/2 truncate rounded-full bg-ink px-3.5 py-1.5 text-xs font-medium text-canvas shadow-pop transition-opacity duration-200',
          status ? 'opacity-100' : 'opacity-0',
        )}
      >
        {status}
      </p>

      {!empty && (
        <footer className="flex h-9 shrink-0 items-center gap-2 border-t border-line px-3 text-xs sm:px-4">
          {problems > 0 && firstInvalid ? (
            <button
              type="button"
              onClick={() => {
                onOpen(firstInvalid.id);
              }}
              className="inline-flex items-center gap-1.5 rounded font-medium text-bad hover:underline"
            >
              <CircleAlert aria-hidden className="size-3.5" />
              {problems} {problems === 1 ? 'problem' : 'problems'} to fix before applying
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-medium text-good">
              <CircleCheck aria-hidden className="size-3.5" />
              Valid
            </span>
          )}
          <span className="ml-auto font-mono text-subtle tabular-nums">
            {resources.length} {resources.length === 1 ? 'resource' : 'resources'}
            {tab === 'yaml' && ` · ${yaml.split('\n').length - 1} lines`}
          </span>
        </footer>
      )}
    </section>
  );
}
